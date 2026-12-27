package services

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"ai-artifact-workbench/internal/mcpserver"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/runner"
)

func pathKeyOf(p string) string {
	return strings.ToLower(model.NormalizeWindowsPath(p))
}

func sanitizeEnvMap(in map[string]string) map[string]string {
	if in == nil {
		return nil
	}
	out := make(map[string]string, len(in))
	for k, v := range in {
		key := strings.TrimSpace(k)
		if key == "" {
			continue
		}
		out[key] = v
	}
	return out
}

func mergeMaskedEnv(existing, incoming map[string]string) (map[string]string, []string) {
	merged := map[string]string{}
	var maskedMissing []string
	for k, v := range incoming {
		key := strings.TrimSpace(k)
		if key == "" {
			continue
		}
		if v == model.MaskedValue {
			if old, ok := existing[key]; ok {
				merged[key] = old
				continue
			}
			merged[key] = v
			maskedMissing = append(maskedMissing, key)
			continue
		}
		merged[key] = v
	}
	return merged, maskedMissing
}

func normalizeCommandKey(command string) string {
	return strings.Join(strings.Fields(strings.TrimSpace(command)), " ")
}

func normalizeWorkDirKey(dir string) string {
	trimmed := strings.TrimSpace(dir)
	if trimmed == "" {
		return ""
	}
	return pathKeyOf(trimmed)
}

func (s *WorkbenchService) checkMcpConflictLocked(excludeID string, folderID *string, name, kind, filePath, command, workDir string) *model.ItemDetail {
	details, _ := s.store.ItemsDetailed()
	trimName := strings.TrimSpace(name)
	cmdKey := normalizeCommandKey(command)
	workDirKey := normalizeWorkDirKey(workDir)
	pathKey := ""
	if kind == model.KindFile && strings.TrimSpace(filePath) != "" {
		pathKey = pathKeyOf(filePath)
	}
	for i := range details {
		d := &details[i]
		if d.DeletedAt != nil || d.ID == excludeID {
			continue
		}
		sameFolder := (d.FolderID == nil && folderID == nil) || (d.FolderID != nil && folderID != nil && *d.FolderID == *folderID)
		if sameFolder && strings.EqualFold(strings.TrimSpace(d.Name), trimName) {
			copied := *d
			return &copied
		}
		if pathKey != "" && d.Kind == model.KindFile && pathKeyOf(d.FilePath) == pathKey {
			copied := *d
			return &copied
		}
		if cmdKey != "" && d.Kind == model.KindCommand && sameFolder &&
			normalizeCommandKey(d.Command) == cmdKey && normalizeWorkDirKey(d.WorkDir) == workDirKey {
			copied := *d
			return &copied
		}
	}
	return nil
}

// resolvePushFolderLocked 解析 push_item 的目标目录；不存在时按 autoCreateFolder 逐级创建并记录用户动态。
func (s *WorkbenchService) resolvePushFolderLocked(in mcpserver.PushItemIn) (*model.Folder, *mcpserver.ErrorFields, error) {
	folderID := strings.TrimSpace(in.FolderID)
	if folderID != "" {
		f, err := s.store.FolderByID(folderID)
		if err != nil {
			ef := mcpErrorFields("internal_error", "读取归属目录失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。", nil)
			return nil, &ef, err
		}
		if f == nil || f.DeletedAt != nil {
			ef := mcpErrorFields("not_found", fmt.Sprintf("未找到归属目录（folderId：%s），可能已被移入回收站。", folderID),
				"请先调用 list_directories 查看可用目录 ID 后重推。", nil)
			return nil, &ef, nil
		}
		return f, nil, nil
	}
	fp := strings.TrimSpace(in.FolderPath)
	if fp == "" {
		return nil, nil, nil
	}
	folders, err := s.store.Folders()
	if err != nil {
		ef := mcpErrorFields("internal_error", "读取目录失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。", nil)
		return nil, &ef, err
	}
	if existing := findActiveFolderByPath(folders, fp); existing != nil {
		return existing, nil, nil
	}
	autoCreate := true
	if in.AutoCreateFolder != nil {
		autoCreate = *in.AutoCreateFolder
	}
	if !autoCreate {
		ef := mcpErrorFields("not_found", fmt.Sprintf("目录「%s」不存在，且 autoCreateFolder=false，未自动创建。", fp),
			"请先把 autoCreateFolder 设为 true 让工作台逐级创建，或先调用 create_directory 创建目录后重推。", nil)
		return nil, &ef, nil
	}
	folder, createdIDs, createdPaths, ensureErr := s.ensureFolderPathLocked(fp, "", "", "")
	if ensureErr != nil {
		ef := mcpErrorFields("invalid_argument", ensureErr.Error(),
			"请检查目录路径中每一段的名称（不能包含 / \\ : * ? \" < > | 等字符）后重推。", nil)
		return nil, &ef, ensureErr
	}
	for i, cid := range createdIDs {
		label := cid
		if i < len(createdPaths) {
			label = createdPaths[i]
		}
		targetID := cid
		s.addActivityLocked(model.ActivityEntry{
			Actor: model.ActorMe, SourceClientKey: "manual", Action: "push",
			TargetID: &targetID, TargetKind: "folder", TargetName: label,
			FolderID: folder.ParentID,
			Summary:  fmt.Sprintf("自动创建了目录「%s」", label),
		})
	}
	return folder, nil, nil
}

// CreateDirectoryForMcp 实现 create_directory 工具。
func (s *WorkbenchService) createDirectoryForMcp(in mcpserver.CreateDirectoryIn, clientKey string) (mcpserver.CreateDirectoryOut, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.CreateDirectoryOut{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	fail := func(code, msg, next string) mcpserver.CreateDirectoryOut {
		out := mcpserver.CreateDirectoryOut{CreatedIDs: []string{}, Warnings: []string{}}
		out.ErrorFields = mcpErrorFields(code, msg, next, nil)
		out.ToolMeta = mcpserver.ToolMeta{Summary: msg, IsError: true}
		return out
	}
	linkedRaw := strings.TrimSpace(in.LinkedDirectoryPath)
	linkedPath := ""
	if linkedRaw != "" {
		linkedPath = model.NormalizeWindowsPath(linkedRaw)
		if !filepath.IsAbs(linkedPath) {
			return fail("invalid_argument", fmt.Sprintf("linkedDirectoryPath「%s」必须是绝对路径。", linkedRaw),
				"请填写关联项目目录的 Windows 绝对路径（如 D:\\项目目录）后重试。"), nil
		}
	}
	icon := strings.TrimSpace(in.Icon)
	color := strings.TrimSpace(in.Color)
	pathRaw := strings.TrimSpace(in.Path)
	nameRaw := strings.TrimSpace(in.Name)
	parentRaw := strings.TrimSpace(in.ParentID)
	if pathRaw == "" && nameRaw == "" {
		return fail("invalid_argument", "请提供层级路径 path，或提供 parentId + name 的单级写法。",
			"例如传入 path=\"电商项目/部署脚本\"，或传入 parentId 与 name 后重试。"), nil
	}
	var targetFolder *model.Folder
	createdIDs := []string{}
	warnings := []string{}
	alreadyExisted := false
	if pathRaw != "" {
		segs, msg := splitFolderPath(pathRaw)
		if msg != "" {
			return fail("invalid_argument", msg, "请修正路径中不合法的目录段名称后重试。"), nil
		}
		// 检查目标是否已存在（用于 alreadyExisted 标记）。
		foldersBefore, _ := s.store.Folders()
		if existing := findActiveFolderByPath(foldersBefore, pathRaw); existing != nil {
			alreadyExisted = true
			targetFolder = existing
		} else {
			folder, ids, _, err := s.ensureFolderPathLocked(pathRaw, linkedPath, icon, color)
			if err != nil {
				return fail("invalid_argument", err.Error(), "请检查目录路径每一段的名称与父级后重试。"), nil
			}
			targetFolder = folder
			createdIDs = ids
			if len(ids) == 0 {
				alreadyExisted = true
			}
		}
		_ = segs
	} else {
		// parentId + name 写法
		if err := model.ValidateFolderName(nameRaw); err != nil {
			return fail("invalid_argument", fmt.Sprintf("目录名称「%s」不合法：%v", nameRaw, err),
				"请修改目录名称（不能包含 / \\ : * ? \" < > | 等字符，也不能为空或过长）后重试。"), nil
		}
		folders, _ := s.store.Folders()
		var parentID *string
		parentPath := ""
		if parentRaw != "" {
			p, err := s.store.FolderByID(parentRaw)
			if err != nil {
				return fail("internal_error", "读取父目录失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。"), nil
			}
			if p == nil || p.DeletedAt != nil {
				return fail("not_found", fmt.Sprintf("未找到父目录（parentId：%s），可能已被移入回收站。", parentRaw),
					"请先调用 list_directories 查看有效目录 ID 后重试。"), nil
			}
			id := p.ID
			parentID = &id
			parentPath = buildFolderPaths(folders)[p.ID]
		}
		for _, f := range folders {
			if f.DeletedAt != nil {
				continue
			}
			sameParent := (f.ParentID == nil && parentID == nil) || (f.ParentID != nil && parentID != nil && *f.ParentID == *parentID)
			if sameParent && strings.EqualFold(f.Name, nameRaw) {
				copied := f
				targetFolder = &copied
				alreadyExisted = true
				break
			}
		}
		if targetFolder == nil {
			input := model.FolderInput{Name: nameRaw, ParentID: parentID}
			if linkedPath != "" {
				lp := linkedPath
				input.LinkedPath = &lp
			}
			if icon != "" {
				ic := icon
				input.Icon = &ic
			}
			if color != "" {
				co := color
				input.IconColor = &co
			}
			created, err := s.store.CreateFolderAllowingMissingLinkedPath(input)
			if err != nil {
				return fail("invalid_argument", fmt.Sprintf("创建目录「%s」失败：%v", nameRaw, err),
					"请检查目录名称是否与同级目录重复后重试。"), nil
			}
			targetFolder = &created
			createdIDs = []string{created.ID}
			_ = parentPath
		}
	}
	foldersNow, _ := s.store.Folders()
	pathsNow := buildFolderPaths(foldersNow)
	finalPath := pathsNow[targetFolder.ID]
	if finalPath == "" {
		finalPath = targetFolder.Name
	}
	if linkedRaw != "" {
		info, statErr := os.Stat(linkedPath)
		if statErr != nil {
			warnings = append(warnings, fmt.Sprintf("关联的项目目录在磁盘上不存在：%s（可能是尚未挂载的盘符或尚未创建），已保留该路径。", linkedPath))
		} else if !info.IsDir() {
			warnings = append(warnings, fmt.Sprintf("关联路径指向的不是文件夹：%s，已保留该路径。", linkedPath))
		}
	}
	if len(createdIDs) > 0 {
		tid := targetFolder.ID
		s.addActivityLocked(model.ActivityEntry{
			Actor: model.ActorAI, SourceClientKey: clientKey, Action: "push",
			TargetID: &tid, TargetKind: "folder", TargetName: targetFolder.Name, FolderID: targetFolder.ParentID,
			Summary: fmt.Sprintf("由 AI 执行：创建了目录「%s」", finalPath),
		})
		s.scheduleChangedLocked()
	}
	out := mcpserver.CreateDirectoryOut{
		DirectoryID: targetFolder.ID, Path: finalPath, CreatedIDs: createdIDs,
		AlreadyExisted: alreadyExisted, Warnings: warnings,
	}
	if alreadyExisted && len(createdIDs) == 0 {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("目录「%s」已存在（目录 ID：%s），无需重复创建。", finalPath, targetFolder.ID)}
	} else {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("已创建目录「%s」（本次新建 %d 级，目录 ID：%s）。", finalPath, len(createdIDs), targetFolder.ID)}
	}
	return out, nil
}

func folderIDCopy(id *string) *string {
	if id == nil {
		return nil
	}
	v := *id
	return &v
}

func sameFolderAsRequested(folders []model.Folder, existing *model.ItemDetail, in mcpserver.PushItemIn) bool {
	if fid := strings.TrimSpace(in.FolderID); fid != "" {
		return existing.FolderID != nil && *existing.FolderID == fid
	}
	if fp := strings.TrimSpace(in.FolderPath); fp != "" {
		existingPath := folderPathForID(folders, existing.FolderID)
		cleaned := strings.Trim(strings.ReplaceAll(fp, "\\", "/"), "/")
		return strings.EqualFold(existingPath, cleaned)
	}
	return true
}

func hasExplicitFolder(in mcpserver.PushItemIn) bool {
	return strings.TrimSpace(in.FolderID) != "" || strings.TrimSpace(in.FolderPath) != ""
}

// PushItemForMcp 实现 push_item 工具（幂等推送或更新产物）。
func (s *WorkbenchService) pushItemForMcp(in mcpserver.PushItemIn, clientKey string) (mcpserver.PushItemOut, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.PushItemOut{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	fail := func(code, msg, next string, cands []mcpserver.ItemCandidate) mcpserver.PushItemOut {
		out := mcpserver.PushItemOut{Warnings: []string{}}
		out.ErrorFields = mcpErrorFields(code, msg, next, cands)
		out.ToolMeta = mcpserver.ToolMeta{Summary: msg, IsError: true}
		return out
	}
	name := strings.TrimSpace(in.Name)
	kind := strings.ToLower(strings.TrimSpace(in.Kind))
	if kind != model.KindFile && kind != model.KindCommand {
		return fail("invalid_argument", "kind 必填，且只能是 file（文件路径）或 command（一行启动命令）。",
			"请将 kind 设置为 file 或 command 后重推。", nil), nil
	}
	command := strings.TrimSpace(in.Command)
	if name == "" {
		next := "请给这个产物填写简短清晰的中文名称（如「订单服务部署脚本」）后重推"
		if kind == model.KindCommand {
			next = "请给这个命令起个简短中文名称（如「前端开发服务」）后重推"
		}
		return fail("name_required", "缺少产物中文名称（name）。", next, nil), nil
	}
	if kind == model.KindCommand {
		if command == "" {
			return fail("invalid_argument", "kind 为 command 时必须填写完整命令内容（command）。",
				"请把要执行的完整命令原文填入 command 后重推。", nil), nil
		}
		lowerName := strings.ToLower(name)
		lowerCmd := strings.ToLower(command)
		if lowerName == lowerCmd || strings.HasPrefix(lowerCmd, lowerName) {
			return fail("name_required", fmt.Sprintf("名称「%s」不能直接使用命令原文或其前缀，看起来不像中文名称。", name),
				"请给这个命令起个简短中文名称（如「前端开发服务」）后重推", nil), nil
		}
	}
	shell := strings.ToLower(strings.TrimSpace(in.Shell))
	if shell == "" {
		shell = model.ShellCMD
	}
	if shell != model.ShellCMD && shell != model.ShellPowerShell {
		return fail("invalid_argument", "shell 只能是 cmd 或 powershell（默认 cmd）。",
			"请把 shell 改为 cmd 或 powershell 后重推。", nil), nil
	}
	runMode := strings.ToLower(strings.TrimSpace(in.RunMode))
	if runMode == "" {
		runMode = model.RunModeInApp
	}
	if !model.ContainsString(model.ValidRunModes, runMode) {
		return fail("invalid_argument", "runMode 只能是 in_app（工作台内运行）或 external_window（独立窗口运行）。",
			"请把 runMode 改为 in_app 或 external_window 后重推。", nil), nil
	}
	workDir := strings.TrimSpace(in.WorkingDirectory)
	if workDir != "" {
		workDir = model.NormalizeWindowsPath(workDir)
		if !filepath.IsAbs(workDir) {
			if kind == model.KindFile {
				return fail("path_ambiguous", fmt.Sprintf("工作目录「%s」不是绝对路径，无法唯一确定文件位置。", workDir),
					"请提供完整的 Windows 绝对路径（如 D:\\项目\\app.py 与 D:\\项目）后重推。", nil), nil
			}
			return fail("invalid_argument", fmt.Sprintf("工作目录「%s」不是绝对路径。", workDir),
				"请填写 Windows 绝对路径（如 D:\\项目目录）后重推。", nil), nil
		}
	}
	resolvedPath := ""
	if kind == model.KindFile {
		rawPath := strings.TrimSpace(in.FilePath)
		if rawPath == "" {
			return fail("invalid_argument", "kind 为 file 时必须填写文件路径（filePath）。",
				"请填入文件的完整绝对路径（如 D:\\项目\\release\\app.exe）后重推。", nil), nil
		}
		candidate := model.NormalizeWindowsPath(rawPath)
		if !filepath.IsAbs(candidate) {
			if workDir == "" {
				return fail("path_ambiguous", fmt.Sprintf("文件路径「%s」是相对路径且未提供工作目录，禁止猜测安装目录。", rawPath),
					"请改为完整的 Windows 绝对路径，或同时提供绝对路径的 workingDirectory 后重推。", nil), nil
			}
			candidate = model.NormalizeWindowsPath(filepath.Join(workDir, candidate))
		}
		resolvedPath = candidate
	}
	icon := strings.TrimSpace(in.Icon)
	color := strings.TrimSpace(in.Color)
	launchArgs := strings.TrimSpace(in.LaunchArguments)
	pageURL := ""
	if strings.TrimSpace(in.PageURL) != "" {
		normalizedURL, urlErr := model.NormalizePageURL(in.PageURL)
		if urlErr != nil {
			return fail("invalid_argument", fmt.Sprintf("页面地址不合法：%v", urlErr),
				"请填写 http:// 或 https:// 开头的完整网址，或不传 pageUrl 后重推。", nil), nil
		}
		pageURL = normalizedURL
	}
	extID := strings.TrimSpace(in.ExternalID)
	autoLaunch := in.AutoLaunch
	warnings := []string{}
	pathKey := ""
	if kind == model.KindFile {
		pathKey = pathKeyOf(resolvedPath)
	}

	// 1) 外部幂等键优先（仅活动记录）。
	var existing *model.ItemDetail
	matchedByExternal := false
	if extID != "" && clientKey != "" && clientKey != "manual" {
		found, err := s.store.FindActiveItemByExternalID(clientKey, extID)
		if err != nil {
			return fail("internal_error", "按外部幂等键查询产物失败，请稍后重试。",
				"请稍后重试；若持续失败请查看工作台日志。", nil), nil
		}
		if found != nil {
			copied := *found
			existing = &copied
			matchedByExternal = true
		}
	}

	// 2) 文件按同路径匹配（同名更新、回收站自动恢复、其他同路径不同名拒绝覆盖）。
	if existing == nil && kind == model.KindFile {
		details, _ := s.store.ItemsDetailed()
		activeMatches := []model.ItemDetail{}
		trashedMatches := []model.ItemDetail{}
		for _, d := range details {
			if d.Kind != model.KindFile || d.FilePath == "" || pathKeyOf(d.FilePath) != pathKey {
				continue
			}
			if d.DeletedAt == nil {
				activeMatches = append(activeMatches, d)
			} else {
				trashedMatches = append(trashedMatches, d)
			}
		}
		sort.Slice(activeMatches, func(i, j int) bool { return activeMatches[i].ID < activeMatches[j].ID })
		sort.Slice(trashedMatches, func(i, j int) bool { return trashedMatches[i].ID < trashedMatches[j].ID })
		if len(activeMatches) > 0 {
			var sameName *model.ItemDetail
			for i := range activeMatches {
				if strings.EqualFold(strings.TrimSpace(activeMatches[i].Name), name) {
					copied := activeMatches[i]
					sameName = &copied
					break
				}
			}
			if sameName == nil {
				conflict := activeMatches[0]
				folders, _ := s.store.Folders()
				cand := candidateFromDetail(conflict, folders, buildFolderPaths(folders))
				msg := fmt.Sprintf("该文件路径已被其他名称的产物占用：「%s」（id：%s）；已拒绝覆盖。", conflict.Name, conflict.ID)
				return fail("duplicate_conflict", msg,
					"为避免覆盖已有记录未做任何修改；请核对既有条目，或改用 update_item 修改，或更换 name 后重推。",
					[]mcpserver.ItemCandidate{cand}), nil
			}
			existing = sameName
		} else if len(trashedMatches) > 0 {
			var sameTrash *model.ItemDetail
			for i := range trashedMatches {
				if strings.EqualFold(strings.TrimSpace(trashedMatches[i].Name), name) {
					copied := trashedMatches[i]
					sameTrash = &copied
					break
				}
			}
			if sameTrash == nil {
				conflict := trashedMatches[0]
				folders, _ := s.store.Folders()
				cand := candidateFromDetail(conflict, folders, buildFolderPaths(folders))
				msg := fmt.Sprintf("回收站中已存在其他名称的同路径记录「%s」（id：%s）；已拒绝覆盖。", conflict.Name, conflict.ID)
				return fail("duplicate_conflict", msg,
					"请先处理回收站中的旧记录（恢复并改名，或彻底移除）后再推送。", []mcpserver.ItemCandidate{cand}), nil
			}
			if _, rerr := s.store.RestoreTrashEntries([]string{sameTrash.ID}); rerr != nil {
				return fail("internal_error", fmt.Sprintf("自动从回收站恢复同路径记录失败：%v", rerr),
					"请稍后重试，或在界面「回收站」中手动恢复后重推。", nil), nil
			}
			warnings = append(warnings, "原记录在回收站中，已自动恢复并更新。")
			if refreshed, _ := s.store.ItemDetailByID(sameTrash.ID); refreshed != nil {
				copied := *refreshed
				existing = &copied
			}
		}
	}

	// 3) 目标目录解析与命令匹配。
	var targetFolder *model.Folder
	targetFolderResolved := false
	moveFolderTo := (*string)(nil)
	if existing == nil {
		folder, ef, err := s.resolvePushFolderLocked(in)
		if ef != nil {
			return fail(ef.ErrorCode, ef.Message, ef.NextStep, ef.Candidates), nil
		}
		if err != nil {
			return fail("internal_error", "解析目标目录失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。", nil), nil
		}
		targetFolder = folder
		targetFolderResolved = true
		if kind == model.KindCommand {
			var folderID *string
			if targetFolder != nil {
				fid := targetFolder.ID
				folderID = &fid
			}
			details, _ := s.store.ItemsDetailed()
			var sameCmd, sameName *model.ItemDetail
			wantCmdKey := normalizeCommandKey(command)
			wantWorkDirKey := normalizeWorkDirKey(workDir)
			for i := range details {
				d := &details[i]
				if d.DeletedAt != nil || d.Kind != model.KindCommand {
					continue
				}
				same := (d.FolderID == nil && folderID == nil) || (d.FolderID != nil && folderID != nil && *d.FolderID == *folderID)
				if !same {
					continue
				}
				if normalizeCommandKey(d.Command) == wantCmdKey && normalizeWorkDirKey(d.WorkDir) == wantWorkDirKey && sameCmd == nil {
					copied := *d
					sameCmd = &copied
				}
				if strings.EqualFold(strings.TrimSpace(d.Name), name) && sameName == nil {
					copied := *d
					sameName = &copied
				}
			}
			if sameCmd != nil {
				existing = sameCmd
			} else if sameName != nil {
				existing = sameName
				warnings = append(warnings, "按名称匹配更新了已有记录。")
			}
		}
	} else {
		// 已有记录：外部幂等匹配时，若显式提供目录则解析并迁移；文件路径匹配时保留原目录并提示。
		if matchedByExternal && hasExplicitFolder(in) {
			folder, ef, err := s.resolvePushFolderLocked(in)
			if ef != nil {
				return fail(ef.ErrorCode, ef.Message, ef.NextStep, ef.Candidates), nil
			}
			if err != nil {
				return fail("internal_error", "解析目标目录失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。", nil), nil
			}
			targetFolder = folder
			targetFolderResolved = true
			if targetFolder != nil {
				fid := targetFolder.ID
				moveFolderTo = &fid
			}
		} else if matchedByExternal && !hasExplicitFolder(in) {
			targetFolderResolved = true
		} else if kind == model.KindFile && hasExplicitFolder(in) {
			folders, _ := s.store.Folders()
			if !sameFolderAsRequested(folders, existing, in) {
				existingPath := folderPathForID(folders, existing.FolderID)
				if existingPath == "" {
					existingPath = "根目录"
				}
				warnings = append(warnings, fmt.Sprintf("该产物已存在于目录「%s」，已更新原记录，未搬动归属目录。", existingPath))
			}
			targetFolderResolved = true
		} else {
			targetFolderResolved = true
		}
	}

	// 4) 工作目录兜底提醒。
	if workDir == "" {
		fallback := ""
		foldersAll, _ := s.store.Folders()
		pathsAll := buildFolderPaths(foldersAll)
		var folderForFallback *model.Folder
		if targetFolder != nil {
			folderForFallback = targetFolder
		} else if existing != nil && existing.FolderID != nil {
			for i := range foldersAll {
				if foldersAll[i].ID == *existing.FolderID {
					folderForFallback = &foldersAll[i]
					break
				}
			}
		}
		if folderForFallback != nil && strings.TrimSpace(folderForFallback.LinkedPath) != "" {
			fallback = folderForFallback.LinkedPath
		} else if home, herr := os.UserHomeDir(); herr == nil && home != "" {
			fallback = home
		}
		if fallback != "" {
			label := folderPathForID(foldersAll, folderPtrID(folderForFallback))
			if label == "" {
				label = "根目录"
			}
			_ = pathsAll
			warnings = append(warnings, fmt.Sprintf("未填写工作目录，将按归属目录「%s」的关联路径或用户目录兜底为「%s」。", label, fallback))
		}
	}
	if kind == model.KindFile {
		if info, err := os.Stat(resolvedPath); err != nil || info.IsDir() {
			warnings = append(warnings, fmt.Sprintf("当前该文件路径尚不存在，请确认路径无误（%s）。", resolvedPath))
		}
	}
	if kind == model.KindFile && len(in.Env) > 0 {
		warnings = append(warnings, "文件类产物忽略传入的 env，仅命令类产物会保存环境变量。")
	}

	iconVal := icon
	colorVal := color
	desc := strings.TrimSpace(in.Description)
	if len(desc) > 400 {
		desc = truncateRunes(desc, 400)
	}

	// 5) 创建或更新。
	var itemID string
	action := "created"
	if existing == nil {
		var folderID *string
		if targetFolder != nil {
			fid := targetFolder.ID
			folderID = &fid
		}
		input := model.ItemInput{
			Name: name, FolderID: folderID, Tags: in.Tags,
			Source: strPtr(model.SourceMCP), SourceClientKey: strPtr(clientKey), ExternalID: extID,
		}
		kindVal := kind
		input.Kind = &kindVal
		input.Description = &desc
		autoVal := autoLaunch
		input.AutoLaunch = &autoVal
		rmVal := runMode
		input.RunMode = &rmVal
		if launchArgs != "" {
			laVal := launchArgs
			input.LaunchArguments = &laVal
		}
		if pageURL != "" {
			pageVal := pageURL
			input.PageURL = &pageVal
		}
		if iconVal != "" {
			v := iconVal
			input.Icon = &v
		}
		if colorVal != "" {
			v := colorVal
			input.IconColor = &v
		}
		if workDir != "" {
			v := workDir
			input.WorkDir = &v
		}
		if kind == model.KindFile {
			fp := resolvedPath
			input.FilePath = &fp
		} else {
			cmdVal := command
			input.Command = &cmdVal
			shVal := shell
			input.Shell = &shVal
			if envMap := sanitizeEnvMap(in.Env); envMap != nil {
				input.Env = envMap
			}
		}
		res, cerr := s.store.CreateItem(input, true)
		if cerr != nil {
			return fail("invalid_argument", fmt.Sprintf("创建产物失败：%v", cerr),
				"请检查名称、路径、命令与运行方式是否符合要求后重推。", nil), nil
		}
		itemID = res.Item.ID
		if res.Outcome == "updated" {
			action = "updated"
		}
		// 新推送的文件类产物未指定图标时，自动使用系统原始图标。
		if res.Outcome == "created" && kind == model.KindFile && iconVal == "" {
			if stored := s.autoIconForFileLocked(resolvedPath); stored != "" {
				_, _ = s.store.UpdateItem(itemID, model.ItemPatch{Icon: &stored})
			}
		}
		if ierr := s.store.SetItemMcpIdentity(itemID, clientKey, extID); ierr != nil {
			s.logger.Warn("保存 MCP 推送来源信息失败：%v", ierr)
		}
	} else {
		action = "updated"
		patch := model.ItemPatch{
			Name: &name, Description: &desc, Tags: model.SanitizeTags(in.Tags),
			WorkDir: &workDir, RunMode: &runMode, LaunchArguments: &launchArgs, AutoLaunch: &autoLaunch,
		}
		if patch.Tags == nil {
			patch.Tags = []string{}
		}
		if iconVal != "" {
			v := iconVal
			patch.Icon = &v
		}
		if colorVal != "" {
			v := colorVal
			patch.IconColor = &v
		}
		if pageURL != "" {
			v := pageURL
			patch.PageURL = &v
		}
		if existing.Kind != kind {
			kv := kind
			patch.Kind = &kv
			if kind == model.KindFile {
				st := model.InferSubtypeFromPath(resolvedPath)
				patch.Subtype = &st
			}
		}
		if kind == model.KindFile {
			fp := resolvedPath
			patch.FilePath = &fp
		} else {
			cmdVal := command
			patch.Command = &cmdVal
			shVal := shell
			patch.Shell = &shVal
			if in.Env != nil {
				envMap := sanitizeEnvMap(in.Env)
				if envMap == nil {
					envMap = map[string]string{}
				}
				patch.Env = envMap
			}
		}
		if moveFolderTo != nil {
			patch.FolderID = moveFolderTo
		}
		resultFolderID := existing.FolderID
		if patch.FolderID != nil {
			resultFolderID = patch.FolderID
		}
		if conflict := s.checkMcpConflictLocked(existing.ID, resultFolderID, name, kind, resolvedPath, command, workDir); conflict != nil {
			folders, _ := s.store.Folders()
			cand := candidateFromDetail(*conflict, folders, buildFolderPaths(folders))
			msg := fmt.Sprintf("更新后与已有产物「%s」（id：%s）在名称或唯一键上冲突，已取消更新。", conflict.Name, conflict.ID)
			return fail("duplicate_conflict", msg,
				"请更换名称、路径、命令或目标目录后重试，或直接对冲突项调用 update_item。", []mcpserver.ItemCandidate{cand}), nil
		}
		if _, uerr := s.store.UpdateItem(existing.ID, patch); uerr != nil {
			return fail("invalid_argument", fmt.Sprintf("更新产物失败：%v", uerr),
				"请检查推送字段是否符合要求后重推。", nil), nil
		}
		if ierr := s.store.SetItemMcpIdentity(existing.ID, clientKey, extID); ierr != nil {
			s.logger.Warn("保存 MCP 推送来源信息失败：%v", ierr)
		}
		itemID = existing.ID
	}

	finalDetail, _ := s.store.ItemDetailByID(itemID)
	finalName := name
	var finalFolderID *string
	finalFolderPath := ""
	if finalDetail != nil {
		finalName = finalDetail.Name
		finalFolderID = finalDetail.FolderID
		folders, _ := s.store.Folders()
		finalFolderPath = folderPathForID(folders, finalDetail.FolderID)
	}
	if finalFolderPath == "" && targetFolderResolved && targetFolder != nil {
		folders, _ := s.store.Folders()
		finalFolderPath = buildFolderPaths(folders)[targetFolder.ID]
	}
	if finalFolderPath == "" {
		finalFolderPath = ""
	}

	// 6) 动态记录。
	tid := itemID
	summaryPrefix := "由 AI 执行："
	var activitySummary string
	activityAction := "push"
	if action == "created" {
		activitySummary = fmt.Sprintf("%s新建了产物「%s」到「%s」", summaryPrefix, finalName, displayFolderLabel(finalFolderPath))
	} else {
		activityAction = "edit"
		activitySummary = fmt.Sprintf("%s更新了产物「%s」（目录：%s）", summaryPrefix, finalName, displayFolderLabel(finalFolderPath))
	}
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorAI, SourceClientKey: clientKey, Action: activityAction,
		TargetID: &tid, TargetKind: "item", TargetName: finalName, FolderID: finalFolderID,
		Summary: activitySummary,
	})
	s.scheduleChangedLocked()

	if warnings == nil {
		warnings = []string{}
	}
	out := mcpserver.PushItemOut{
		ItemID: itemID, Name: finalName, FolderPath: finalFolderPath,
		Action: action, Warnings: warnings, ResolvedPath: resolvedPath,
	}
	if action == "created" {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("已创建产物「%s」并归入「%s」（id：%s）。", finalName, displayFolderLabel(finalFolderPath), itemID)}
	} else {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("已更新产物「%s」（目录：%s，id：%s）。", finalName, displayFolderLabel(finalFolderPath), itemID)}
	}
	if len(warnings) > 0 {
		out.ToolMeta.Summary += fmt.Sprintf("有 %d 条提醒，详见 warnings。", len(warnings))
	}
	return out, nil
}

func folderPtrID(f *model.Folder) *string {
	if f == nil {
		return nil
	}
	id := f.ID
	return &id
}

func displayFolderLabel(path string) string {
	if strings.TrimSpace(path) == "" {
		return "根目录"
	}
	return path
}

// UpdateItemForMcp 实现 update_item 工具。
func (s *WorkbenchService) updateItemForMcp(in mcpserver.UpdateItemIn, clientKey string) (mcpserver.UpdateItemOut, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.UpdateItemOut{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	fail := func(code, msg, next string, cands []mcpserver.ItemCandidate) mcpserver.UpdateItemOut {
		out := mcpserver.UpdateItemOut{UpdatedFields: []string{}, Warnings: []string{}}
		out.ErrorFields = mcpErrorFields(code, msg, next, cands)
		out.ToolMeta = mcpserver.ToolMeta{Summary: msg, IsError: true}
		return out
	}
	id := strings.TrimSpace(in.ID)
	if id == "" {
		return fail("invalid_argument", "id 必填：修改前请先用 get_item 或 list_items 获取精确 id。",
			"请先用 list_items 找到目标产物并取得 id，再调用 update_item。", nil), nil
	}
	existing, err := s.store.GetItemRaw(id)
	if err != nil {
		return fail("internal_error", "读取产物记录失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。", nil), nil
	}
	if existing == nil {
		return fail("not_found", fmt.Sprintf("未找到 ID 为「%s」的产物。", id), "请先调用 list_items 查看有效产物 id。", nil), nil
	}
	if existing.DeletedAt != nil {
		folders, _ := s.store.Folders()
		cand := candidateFromDetail(*existing, folders, buildFolderPaths(folders))
		return fail("not_found", fmt.Sprintf("产物「%s」（id：%s）在回收站中，无法修改。", existing.Name, existing.ID),
			"请先在工作台界面的「回收站」恢复该记录后再修改。", []mcpserver.ItemCandidate{cand}), nil
	}
	patch := model.ItemPatch{}
	updatedFields := []string{}
	warnings := []string{}
	newFolderChecked := false
	var newFolderID *string
	resultName := existing.Name
	resultKind := existing.Kind
	resultPath := existing.FilePath
	resultCommand := existing.Command
	resultWorkDir := existing.WorkDir
	keyFieldsChanged := false

	if in.Name != nil {
		trimmed := strings.TrimSpace(*in.Name)
		if trimmed == "" {
			return fail("invalid_argument", "中文名称不能为空；若要清空说明请修改 description，而不是 name。",
				"请提供非空的中文名称后重试。", nil), nil
		}
		patch.Name = &trimmed
		updatedFields = append(updatedFields, "name")
		if !strings.EqualFold(trimmed, existing.Name) {
			keyFieldsChanged = true
		}
		resultName = trimmed
	}
	if in.Description != nil {
		v := strings.TrimSpace(*in.Description)
		patch.Description = &v
		updatedFields = append(updatedFields, "description")
	}
	defaultIcon := model.DefaultIconForSubtype(existing.Subtype)
	defaultColor := model.DefaultColorForSubtype(existing.Subtype)
	if in.Icon != nil {
		v := strings.TrimSpace(*in.Icon)
		if v == "" {
			v = defaultIcon
		}
		patch.Icon = &v
		updatedFields = append(updatedFields, "icon")
	}
	if in.Color != nil {
		v := strings.TrimSpace(*in.Color)
		if v == "" {
			v = defaultColor
		}
		patch.IconColor = &v
		updatedFields = append(updatedFields, "color")
	}
	if in.Tags != nil {
		clean := model.SanitizeTags(*in.Tags)
		if clean == nil {
			clean = []string{}
		}
		patch.Tags = clean
		updatedFields = append(updatedFields, "tags")
	}
	// folderId/folderPath 意图
	fidProvided, fidNull, fidVal := in.FolderIntent()
	fpProvided, fpNull, fpVal := in.FolderPathIntent()
	if fidProvided || fpProvided {
		clear := false
		if fidProvided {
			if fidNull || strings.TrimSpace(fidVal) == "" {
				clear = true
			} else {
				f, _ := s.store.FolderByID(strings.TrimSpace(fidVal))
				if f == nil || f.DeletedAt != nil {
					return fail("not_found", fmt.Sprintf("未找到目标归属目录（folderId：%s），可能已被移入回收站。", fidVal),
						"请先调用 list_directories 查看有效目录 ID 后重试。", nil), nil
				}
				pid := f.ID
				patch.FolderID = &pid
				newFolderID = &pid
				updatedFields = append(updatedFields, "folderId")
			}
		} else if fpProvided {
			if fpNull || strings.TrimSpace(fpVal) == "" {
				clear = true
			} else {
				folders, _ := s.store.Folders()
				f := findActiveFolderByPath(folders, fpVal)
				if f == nil {
					return fail("not_found", fmt.Sprintf("未找到层级路径为「%s」的目标目录。", fpVal),
						"请先调用 create_directory 创建目录，或调用 list_directories 查看已有目录路径后重试。", nil), nil
				}
				pid := f.ID
				patch.FolderID = &pid
				newFolderID = &pid
				updatedFields = append(updatedFields, "folderPath")
			}
		}
		if clear {
			patch.ClearFolder = true
			newFolderID = nil
			newFolderChecked = true
			updatedFields = append(updatedFields, "folderId")
			keyFieldsChanged = true
		}
		if newFolderID != nil {
			if existing.FolderID == nil || *existing.FolderID != *newFolderID {
				keyFieldsChanged = true
			}
		} else if !clear && newFolderID == nil {
			// 无变化
		}
		if existing.FolderID != nil && (clear || (newFolderID != nil && *newFolderID != *existing.FolderID)) {
			keyFieldsChanged = true
		} else if existing.FolderID == nil && newFolderID != nil {
			keyFieldsChanged = true
		}
	}
	_ = newFolderChecked
	if in.FilePath != nil {
		if existing.Kind != model.KindFile {
			return fail("invalid_argument", "只有文件类产物可以修改 filePath；命令类产物请修改 command。",
				"请移除 filePath 参数，或对文件类产物调用本工具。", nil), nil
		}
		v := strings.TrimSpace(*in.FilePath)
		if v == "" {
			return fail("invalid_argument", "文件路径不能为空；文件类产物必须保留有效路径。",
				"请提供完整 Windows 绝对路径后重试；若要移除该记录请使用 move_to_trash。", nil), nil
		}
		v = model.NormalizeWindowsPath(v)
		if !filepath.IsAbs(v) {
			return fail("path_ambiguous", fmt.Sprintf("文件路径「%s」必须是绝对路径。", *in.FilePath),
				"请提供完整的 Windows 绝对路径后重试。", nil), nil
		}
		patch.FilePath = &v
		updatedFields = append(updatedFields, "filePath")
		if pathKeyOf(v) != pathKeyOf(existing.FilePath) {
			keyFieldsChanged = true
		}
		resultPath = v
	}
	if in.WorkingDirectory != nil {
		v := strings.TrimSpace(*in.WorkingDirectory)
		if v != "" {
			v = model.NormalizeWindowsPath(v)
			if !filepath.IsAbs(v) {
				return fail("invalid_argument", fmt.Sprintf("工作目录「%s」必须是绝对路径。", v),
					"请填写 Windows 绝对路径，或传空字符串清空工作目录后重试。", nil), nil
			}
		}
		patch.WorkDir = &v
		updatedFields = append(updatedFields, "workingDirectory")
		if normalizeWorkDirKey(v) != normalizeWorkDirKey(existing.WorkDir) {
			keyFieldsChanged = true
		}
		resultWorkDir = v
	}
	if in.Command != nil {
		if existing.Kind != model.KindCommand {
			return fail("invalid_argument", "只有命令类产物可以修改 command；文件类产物请修改 filePath。",
				"请移除 command 参数后重试。", nil), nil
		}
		v := strings.TrimSpace(*in.Command)
		if v == "" {
			return fail("invalid_argument", "命令内容不能为空；若要移除该产物请使用 move_to_trash。",
				"请提供完整命令内容后重试。", nil), nil
		}
		patch.Command = &v
		updatedFields = append(updatedFields, "command")
		if normalizeCommandKey(v) != normalizeCommandKey(existing.Command) {
			keyFieldsChanged = true
		}
		resultCommand = v
	}
	if in.Shell != nil {
		v := strings.ToLower(strings.TrimSpace(*in.Shell))
		if v != model.ShellCMD && v != model.ShellPowerShell {
			return fail("invalid_argument", "shell 只能是 cmd 或 powershell。", "请把 shell 改为 cmd 或 powershell 后重试。", nil), nil
		}
		patch.Shell = &v
		updatedFields = append(updatedFields, "shell")
	}
	if in.RunMode != nil {
		v := strings.ToLower(strings.TrimSpace(*in.RunMode))
		if !model.ContainsString(model.ValidRunModes, v) {
			return fail("invalid_argument", "runMode 只能是 in_app 或 external_window。", "请把 runMode 改为 in_app 或 external_window 后重试。", nil), nil
		}
		patch.RunMode = &v
		updatedFields = append(updatedFields, "runMode")
	}
	if in.LaunchArguments != nil {
		v := strings.TrimSpace(*in.LaunchArguments)
		patch.LaunchArguments = &v
		updatedFields = append(updatedFields, "launchArguments")
	}
	if in.PageURL != nil {
		normalizedURL, urlErr := model.NormalizePageURL(*in.PageURL)
		if urlErr != nil {
			return fail("invalid_argument", fmt.Sprintf("页面地址不合法：%v", urlErr),
				"请填写 http:// 或 https:// 开头的完整网址，或传空字符串清空后重试。", nil), nil
		}
		patch.PageURL = &normalizedURL
		updatedFields = append(updatedFields, "pageUrl")
	}
	if envProvided, incomingEnv := in.EnvIntent(); envProvided {
		merged, missing := mergeMaskedEnv(existing.Env, incomingEnv)
		patch.Env = merged
		updatedFields = append(updatedFields, "env")
		for _, key := range missing {
			warnings = append(warnings, fmt.Sprintf("环境变量「%s」的值为掩码占位，且原记录中没有对应敏感值，已按字面保存。", key))
		}
	}
	if in.Favorite != nil {
		v := *in.Favorite
		patch.Favorite = &v
		updatedFields = append(updatedFields, "favorite")
	}
	if in.AutoLaunch != nil {
		v := *in.AutoLaunch
		patch.AutoLaunch = &v
		updatedFields = append(updatedFields, "autoLaunch")
	}
	if in.AutoLaunchDelaySeconds != nil {
		if err := model.ValidateAutoDelay(*in.AutoLaunchDelaySeconds); err != nil {
			return fail("invalid_argument", err.Error(), "请把 autoLaunchDelaySeconds 调整为 0~300 之间的整数后重试。", nil), nil
		}
		v := *in.AutoLaunchDelaySeconds
		patch.AutoDelaySec = &v
		updatedFields = append(updatedFields, "autoLaunchDelaySeconds")
	}
	if in.AllowConcurrent != nil {
		v := *in.AllowConcurrent
		patch.AllowConcurrent = &v
		updatedFields = append(updatedFields, "allowConcurrent")
	}
	if in.ID != "" {
		// ID 仅用于定位；保持静默，不参与更新字段。
	}

	if keyFieldsChanged {
		folderIDForCheck := existing.FolderID
		if patch.ClearFolder {
			folderIDForCheck = nil
		} else if patch.FolderID != nil {
			folderIDForCheck = patch.FolderID
		}
		if conflict := s.checkMcpConflictLocked(existing.ID, folderIDForCheck, resultName, resultKind, resultPath, resultCommand, resultWorkDir); conflict != nil {
			folders, _ := s.store.Folders()
			cand := candidateFromDetail(*conflict, folders, buildFolderPaths(folders))
			msg := fmt.Sprintf("修改后与已有产物「%s」（id：%s）在同目录重名或唯一键冲突，已取消修改。", conflict.Name, conflict.ID)
			return fail("duplicate_conflict", msg,
				"请更换名称或目标目录后重试，或直接对冲突项（candidates 中的 id）调用 update_item。",
				[]mcpserver.ItemCandidate{cand}), nil
		}
	}

	if updatedFields == nil {
		updatedFields = []string{}
	}
	if warnings == nil {
		warnings = []string{}
	}
	if len(updatedFields) == 0 {
		out := mcpserver.UpdateItemOut{ItemID: existing.ID, UpdatedFields: []string{}, Warnings: []string{}}
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("未提供需要修改的字段，产物「%s」保持不变。", existing.Name)}
		return out, nil
	}
	s.pushUndoLocked()
	if _, uerr := s.store.UpdateItem(existing.ID, patch); uerr != nil {
		return fail("invalid_argument", fmt.Sprintf("修改产物失败：%v", uerr),
			"请检查所传字段的取值范围后重试。", nil), nil
	}
	final, _ := s.store.ItemDetailByID(existing.ID)
	finalName := resultName
	if final != nil {
		finalName = final.Name
	}
	tid := existing.ID
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorAI, SourceClientKey: clientKey, Action: "edit",
		TargetID: &tid, TargetKind: "item", TargetName: finalName, FolderID: existing.FolderID,
		Summary: fmt.Sprintf("由 AI 执行：更新了产物「%s」的 %d 个字段", finalName, len(updatedFields)),
	})
	s.scheduleChangedLocked()
	out := mcpserver.UpdateItemOut{ItemID: existing.ID, UpdatedFields: updatedFields, Warnings: warnings}
	out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("已更新产物「%s」，共修改 %d 个字段：%s。", finalName, len(updatedFields), strings.Join(updatedFields, "、"))}
	if len(warnings) > 0 {
		out.ToolMeta.Summary += fmt.Sprintf("有 %d 条提醒，详见 warnings。", len(warnings))
	}
	return out, nil
}

var _ = errors.New
var _ = time.Now
var _ = runner.LaunchOptions{}
var _ = sort.Strings
