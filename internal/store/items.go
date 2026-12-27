package store

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"sort"
	"strings"

	"github.com/google/uuid"
	"golang.org/x/text/collate"
	"golang.org/x/text/language"

	"ai-artifact-workbench/internal/model"
)

func encodeJSON(value any, fallback string) string {
	data, err := json.Marshal(value)
	if err != nil || string(data) == "null" {
		return fallback
	}
	return string(data)
}

func normalizeCommand(cmd string) string {
	return strings.ToLower(strings.Join(strings.Fields(strings.TrimSpace(cmd)), " "))
}

func userHomeDir() string {
	if home, err := os.UserHomeDir(); err == nil {
		return home
	}
	return ""
}

func effectiveWorkDir(d model.ItemDetail, folders []model.Folder) string {
	if strings.TrimSpace(d.WorkDir) != "" {
		return d.WorkDir
	}
	if d.FolderID != nil {
		for _, f := range folders {
			if f.ID == *d.FolderID && strings.TrimSpace(f.LinkedPath) != "" {
				return f.LinkedPath
			}
		}
	}
	return userHomeDir()
}

func (s *Store) fallbackWorkDir(d model.ItemDetail, folders []model.Folder) string {
	if strings.TrimSpace(d.WorkDir) != "" {
		return d.WorkDir
	}
	if d.FolderID != nil {
		for _, f := range folders {
			if f.ID == *d.FolderID && strings.TrimSpace(f.LinkedPath) != "" {
				return f.LinkedPath
			}
		}
	}
	return userHomeDir()
}

// ResolveInput 将输入补齐为完整默认记录（不写库）。
func (s *Store) ResolveInput(input model.ItemInput, folders []model.Folder) (model.ItemDetail, error) {
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return model.ItemDetail{}, errors.New("请填写名称。")
	}
	filePath := ""
	if input.FilePath != nil {
		filePath = strings.TrimSpace(*input.FilePath)
	}
	command := ""
	if input.Command != nil {
		command = *input.Command
	}
	kind := ""
	if input.Kind != nil {
		kind = strings.TrimSpace(*input.Kind)
	}
	if kind == "" {
		if command != "" {
			kind = model.KindCommand
		} else {
			kind = model.KindFile
		}
	}
	if !model.ContainsString(model.ValidKinds, kind) {
		return model.ItemDetail{}, errors.New("产物类型不合法，只能是文件或启动命令。")
	}
	subtype := ""
	if input.Subtype != nil {
		subtype = strings.TrimSpace(*input.Subtype)
	}
	if subtype == "" {
		if kind == model.KindCommand {
			subtype = "command"
		} else if filePath != "" {
			subtype = model.InferSubtypeFromPath(filePath)
		} else {
			subtype = "other"
		}
	}
	if !model.ContainsString(model.ValidSubtypes, subtype) {
		return model.ItemDetail{}, errors.New("产物细分类型不合法，请重新选择。")
	}
	shell := ""
	if input.Shell != nil {
		shell = strings.TrimSpace(*input.Shell)
	}
	if shell == "" {
		if subtype == "script_ps" {
			shell = model.ShellPowerShell
		} else {
			shell = model.ShellCMD
		}
	}
	if !model.ContainsString(model.ValidShells, shell) {
		return model.ItemDetail{}, errors.New("命令解释器类型不合法，请选择 CMD 或 PowerShell。")
	}
	runMode := model.RunModeInApp
	if input.RunMode != nil && strings.TrimSpace(*input.RunMode) != "" {
		runMode = strings.TrimSpace(*input.RunMode)
	}
	if !model.ContainsString(model.ValidRunModes, runMode) {
		return model.ItemDetail{}, errors.New("运行方式不合法，请选择工作台内运行或独立窗口运行。")
	}
	workDir := ""
	if input.WorkDir != nil {
		workDir = model.NormalizeWindowsPath(*input.WorkDir)
	}
	if workDir == "" && kind == model.KindFile && filePath != "" {
		workDir = model.GetParentPath(model.NormalizeWindowsPath(filePath))
	}
	description := ""
	if input.Description != nil {
		description = *input.Description
	}
	if runes := []rune(description); len(runes) > 120 {
		description = string(runes[:120])
	}
	pageURL := ""
	if input.PageURL != nil {
		normalizedURL, urlErr := model.NormalizePageURL(*input.PageURL)
		if urlErr != nil {
			return model.ItemDetail{}, urlErr
		}
		pageURL = normalizedURL
	}
	tags := model.SanitizeTags(input.Tags)
	env := map[string]string{}
	for k, v := range input.Env {
		key := strings.TrimSpace(k)
		if key == "" {
			continue
		}
		env[key] = v
	}
	autoLaunch := false
	if input.AutoLaunch != nil {
		autoLaunch = *input.AutoLaunch
	}
	delay := 0
	if input.AutoDelaySec != nil {
		delay = *input.AutoDelaySec
	}
	if err := model.ValidateAutoDelay(delay); err != nil {
		return model.ItemDetail{}, err
	}
	allowConcurrent := false
	if input.AllowConcurrent != nil {
		allowConcurrent = *input.AllowConcurrent
	}
	keepWindowOpen := false
	if input.KeepWindowOpen != nil {
		keepWindowOpen = *input.KeepWindowOpen
	}
	icon := model.DefaultIconForSubtype(subtype)
	if input.Icon != nil && strings.TrimSpace(*input.Icon) != "" {
		icon = strings.TrimSpace(*input.Icon)
	}
	iconColor := model.DefaultColorForSubtype(subtype)
	if input.IconColor != nil && strings.TrimSpace(*input.IconColor) != "" {
		iconColor = strings.TrimSpace(*input.IconColor)
	}
	favorite := false
	if input.Favorite != nil {
		favorite = *input.Favorite
	}
	source := model.SourceManual
	if input.Source != nil && model.ContainsString(model.ValidSources, *input.Source) {
		source = *input.Source
	}
	clientKey := "manual"
	if input.SourceClientKey != nil && model.ContainsString(model.ValidSourceClients, *input.SourceClientKey) {
		clientKey = *input.SourceClientKey
	}
	launchArgs := ""
	if input.LaunchArguments != nil {
		launchArgs = *input.LaunchArguments
	}
	var folderID *string
	if input.FolderID != nil && strings.TrimSpace(*input.FolderID) != "" {
		id := strings.TrimSpace(*input.FolderID)
		folderID = &id
	}
	if folderID != nil {
		found := false
		for _, f := range folders {
			if f.ID == *folderID && f.DeletedAt == nil {
				found = true
				break
			}
		}
		if !found {
			return model.ItemDetail{}, errors.New("所选归属目录不存在或已在回收站中，请重新选择目录。")
		}
	}
	if kind == model.KindFile && filePath == "" {
		return model.ItemDetail{}, errors.New("请填写或选择文件路径。")
	}
	if kind == model.KindCommand && strings.TrimSpace(command) == "" {
		return model.ItemDetail{}, errors.New("请填写完整命令内容。")
	}
	return model.ItemDetail{
		Name:            name,
		Kind:            kind,
		Subtype:         subtype,
		FolderID:        folderID,
		FilePath:        filePath,
		WorkDir:         workDir,
		Command:         command,
		Shell:           shell,
		Description:     description,
		PageURL:         pageURL,
		Tags:            tags,
		RunMode:         runMode,
		LaunchArguments: launchArgs,
		Env:             env,
		AutoLaunch:      autoLaunch,
		AutoDelaySec:    delay,
		AllowConcurrent: allowConcurrent,
		KeepWindowOpen:  keepWindowOpen,
		Icon:            icon,
		IconColor:       iconColor,
		Favorite:        favorite,
		Source:          source,
		SourceClientKey: clientKey,
	}, nil
}

func (s *Store) findIdempotentMatch(base model.ItemDetail, folders []model.Folder) *model.ItemDetail {
	items, err := s.listItemsRaw()
	if err != nil {
		return nil
	}
	active := make([]model.ItemDetail, 0, len(items))
	for _, d := range items {
		if d.DeletedAt == nil {
			active = append(active, d)
		}
	}
	if base.Kind == model.KindFile && strings.TrimSpace(base.FilePath) != "" {
		key := model.PathKey(base.FilePath)
		for i := range active {
			d := &active[i]
			if d.Kind == model.KindFile && d.FilePath != "" && model.PathKey(d.FilePath) == key {
				return d
			}
		}
		return nil
	}
	if base.Kind == model.KindCommand && strings.TrimSpace(base.Command) != "" {
		cmd := normalizeCommand(base.Command)
		newWork := model.PathKey(effectiveWorkDir(base, folders))
		var byName *model.ItemDetail
		for i := range active {
			d := &active[i]
			if d.Kind != model.KindCommand {
				continue
			}
			sameFolder := (d.FolderID == nil && base.FolderID == nil) || (d.FolderID != nil && base.FolderID != nil && *d.FolderID == *base.FolderID)
			if !sameFolder {
				continue
			}
			if normalizeCommand(d.Command) == cmd && model.PathKey(effectiveWorkDir(*d, folders)) == newWork {
				return d
			}
			if strings.EqualFold(d.Name, base.Name) && byName == nil {
				byName = d
			}
		}
		return byName
	}
	return nil
}

// CreateItem 新建产物；命中同路径/同命令时按幂等规则更新既有记录。
func (s *Store) CreateItem(input model.ItemInput, moveToFolder bool) (model.ItemWriteResult, error) {
	folders, err := s.Folders()
	if err != nil {
		return model.ItemWriteResult{}, err
	}
	base, err := s.ResolveInput(input, folders)
	if err != nil {
		return model.ItemWriteResult{}, err
	}
	if existing := s.findIdempotentMatch(base, folders); existing != nil {
		sameFolder := (existing.FolderID == nil && base.FolderID == nil) || (existing.FolderID != nil && base.FolderID != nil && *existing.FolderID == *base.FolderID)
		targetFolderID := existing.FolderID
		if !sameFolder && moveToFolder {
			targetFolderID = base.FolderID
		}
		next := *existing
		next.Name = base.Name
		next.Kind = base.Kind
		next.Subtype = base.Subtype
		next.FilePath = base.FilePath
		next.WorkDir = base.WorkDir
		next.Command = base.Command
		next.Shell = base.Shell
		next.Description = base.Description
		if input.PageURL != nil {
			next.PageURL = base.PageURL
		}
		next.Tags = base.Tags
		next.RunMode = base.RunMode
		next.LaunchArguments = base.LaunchArguments
		next.AutoLaunch = base.AutoLaunch
		next.AutoDelaySec = base.AutoDelaySec
		next.AllowConcurrent = base.AllowConcurrent
		next.KeepWindowOpen = base.KeepWindowOpen
		next.Source = base.Source
		next.SourceClientKey = base.SourceClientKey
		next.FolderID = targetFolderID
		if input.Icon != nil {
			next.Icon = *input.Icon
		}
		if input.IconColor != nil {
			next.IconColor = *input.IconColor
		}
		if input.Favorite != nil {
			next.Favorite = *input.Favorite
		}
		if input.Env != nil {
			next.Env = base.Env
		}
		next.UpdatedAt = s.nowMillis()
		if err := s.saveItem(next, false); err != nil {
			return model.ItemWriteResult{}, err
		}
		message := "已存在相同路径的记录，已更新原资料"
		if !sameFolder {
			if base.Kind == model.KindCommand {
				message = "已存在相同路径的记录，已更新原资料"
			} else {
				message = fmt.Sprintf("该文件已在目录「%s」中，已更新原记录", folderDisplayName(folders, existing.FolderID))
			}
		}
		s.InvalidateExists(existing.FilePath)
		s.InvalidateExists(next.FilePath)
		next.Exists = s.CheckExists(next.Kind, next.FilePath)
		return model.ItemWriteResult{Item: next.Summary(), Outcome: "updated", Message: message}, nil
	}

	now := s.nowMillis()
	detail := base
	detail.ID = uuid.NewString()
	detail.CreatedAt = now
	detail.UpdatedAt = now
	detail.SortOrder = s.nextItemSortOrder()
	detail.ExternalID = strings.TrimSpace(input.ExternalID)
	if err := s.insertItem(&detail); err != nil {
		return model.ItemWriteResult{}, err
	}
	detail.Exists = s.CheckExists(detail.Kind, detail.FilePath)
	return model.ItemWriteResult{
		Item:    detail.Summary(),
		Outcome: "created",
		Message: fmt.Sprintf("已添加「%s」，未移动原文件", detail.Name),
	}, nil
}

func (s *Store) nextItemSortOrder() int {
	var maxOrder sql.NullInt64
	_ = s.db.QueryRow("SELECT MAX(sort_order) FROM items").Scan(&maxOrder)
	if maxOrder.Valid {
		return int(maxOrder.Int64) + 1000
	}
	return 1000
}

func (s *Store) insertItem(d *model.ItemDetail) error {
	err := s.withTx(func(tx *sql.Tx) error {
		_, err := tx.Exec(`INSERT INTO items(id, folder_id, name, kind, subtype, file_path, path_key, command,
			working_directory, shell, run_mode, keep_window_open, launch_arguments, env_json, icon, color, description,
			page_url, tags_json, favorite, auto_launch, auto_launch_delay_seconds, allow_concurrent, sort_order, source_type,
			source_client, external_id, last_launched_at, launch_count, created_at, updated_at)
			VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			d.ID, d.FolderID, d.Name, d.Kind, d.Subtype, d.FilePath, model.PathKey(d.FilePath), d.Command,
			d.WorkDir, d.Shell, d.RunMode, boolToInt(d.KeepWindowOpen), d.LaunchArguments, encodeJSON(d.Env, "{}"),
			d.Icon, d.IconColor, d.Description, d.PageURL, encodeJSON(d.Tags, "[]"), boolToInt(d.Favorite), boolToInt(d.AutoLaunch),
			d.AutoDelaySec, boolToInt(d.AllowConcurrent), d.SortOrder, d.Source, d.SourceClientKey, d.ExternalID,
			d.LastLaunchedAt, d.LaunchCount, d.CreatedAt, d.UpdatedAt)
		if err != nil {
			return fmt.Errorf("保存产物记录失败：%w", err)
		}
		if err := tx.QueryRow("SELECT rowid FROM items WHERE id = ?", d.ID).Scan(&d.NumericID); err != nil {
			return fmt.Errorf("读取产物编号失败：%w", err)
		}
		return nil
	})
	return err
}

func (s *Store) saveItem(d model.ItemDetail, preserveRowID bool) error {
	if preserveRowID && d.NumericID > 0 {
		// 仅用于撤销恢复：显式写回 rowid 保持编号稳定。
		return s.withTx(func(tx *sql.Tx) error {
			if _, err := tx.Exec(`DELETE FROM items WHERE id = ?`, d.ID); err != nil {
				return err
			}
			_, err := tx.Exec(`INSERT INTO items(rowid, id, folder_id, name, kind, subtype, file_path, path_key, command,
				working_directory, shell, run_mode, keep_window_open, launch_arguments, env_json, icon, color, description,
				page_url, tags_json, favorite, auto_launch, auto_launch_delay_seconds, allow_concurrent, sort_order, source_type,
				source_client, external_id, last_launched_at, launch_count, created_at, updated_at, deleted_at,
				deletion_batch_id, original_folder_id, original_folder_path_snapshot)
				VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				d.NumericID, d.ID, d.FolderID, d.Name, d.Kind, d.Subtype, d.FilePath, model.PathKey(d.FilePath), d.Command,
				d.WorkDir, d.Shell, d.RunMode, boolToInt(d.KeepWindowOpen), d.LaunchArguments, encodeJSON(d.Env, "{}"),
				d.Icon, d.IconColor, d.Description, d.PageURL, encodeJSON(d.Tags, "[]"), boolToInt(d.Favorite), boolToInt(d.AutoLaunch),
				d.AutoDelaySec, boolToInt(d.AllowConcurrent), d.SortOrder, d.Source, d.SourceClientKey, d.ExternalID,
				d.LastLaunchedAt, d.LaunchCount, d.CreatedAt, d.UpdatedAt, d.DeletedAt, d.DeletionBatchID,
				d.OriginalFolderID, d.OriginalFolderPathSnapshot)
			if err != nil {
				return fmt.Errorf("保存产物记录失败：%w", err)
			}
			return nil
		})
	}
	_, err := s.db.Exec(`UPDATE items SET folder_id = ?, name = ?, kind = ?, subtype = ?, file_path = ?, path_key = ?,
		command = ?, working_directory = ?, shell = ?, run_mode = ?, keep_window_open = ?, launch_arguments = ?,
		env_json = ?, icon = ?, color = ?, description = ?, page_url = ?, tags_json = ?, favorite = ?, auto_launch = ?,
		auto_launch_delay_seconds = ?, allow_concurrent = ?, sort_order = ?, source_type = ?, source_client = ?,
		external_id = ?, last_launched_at = ?, launch_count = ?, created_at = ?, updated_at = ?, deleted_at = ?,
		deletion_batch_id = ?, original_folder_id = ?, original_folder_path_snapshot = ? WHERE id = ?`,
		d.FolderID, d.Name, d.Kind, d.Subtype, d.FilePath, model.PathKey(d.FilePath), d.Command, d.WorkDir, d.Shell,
		d.RunMode, boolToInt(d.KeepWindowOpen), d.LaunchArguments, encodeJSON(d.Env, "{}"), d.Icon, d.IconColor,
		d.Description, d.PageURL, encodeJSON(d.Tags, "[]"), boolToInt(d.Favorite), boolToInt(d.AutoLaunch), d.AutoDelaySec,
		boolToInt(d.AllowConcurrent), d.SortOrder, d.Source, d.SourceClientKey, d.ExternalID, d.LastLaunchedAt,
		d.LaunchCount, d.CreatedAt, d.UpdatedAt, d.DeletedAt, d.DeletionBatchID, d.OriginalFolderID,
		d.OriginalFolderPathSnapshot, d.ID)
	if err != nil {
		return fmt.Errorf("保存产物记录失败：%w", err)
	}
	return nil
}

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
}

// ItemDetailByID 返回完整详情（含命令与环境变量）。
func (s *Store) ItemDetailByID(id string) (*model.ItemDetail, error) {
	d, err := s.getItemByID(s.db, id)
	if err != nil {
		return nil, err
	}
	if d == nil {
		return nil, errors.New("未找到该产物的详情记录。")
	}
	s.enrichDetail(d)
	return d, nil
}

// GetItemRaw 返回完整详情（不做错误转换），供内部逻辑使用。
func (s *Store) GetItemRaw(id string) (*model.ItemDetail, error) {
	d, err := s.getItemByID(s.db, id)
	if err != nil {
		return nil, err
	}
	if d != nil {
		s.enrichDetail(d)
	}
	return d, nil
}

// ItemsDetailed 返回全部完整记录（含回收站），并填充存在性。
func (s *Store) ItemsDetailed() ([]model.ItemDetail, error) {
	items, err := s.listItemsRaw()
	if err != nil {
		return nil, err
	}
	for i := range items {
		s.enrichDetail(&items[i])
	}
	return items, nil
}

// UpdateItem 修改产物记录，未提供的字段保持原值。
func (s *Store) UpdateItem(id string, patch model.ItemPatch) (model.ItemSummary, error) {
	current, err := s.getItemByID(s.db, id)
	if err != nil {
		return model.ItemSummary{}, err
	}
	if current == nil {
		return model.ItemSummary{}, errors.New("未找到该产物记录，可能已被移除。")
	}
	next := *current
	if patch.Name != nil {
		name := strings.TrimSpace(*patch.Name)
		if name == "" {
			return model.ItemSummary{}, errors.New("名称不能为空。")
		}
		next.Name = name
	}
	if patch.ClearFolder {
		next.FolderID = nil
	} else if patch.FolderID != nil {
		if strings.TrimSpace(*patch.FolderID) == "" {
			next.FolderID = nil
		} else {
			fid := strings.TrimSpace(*patch.FolderID)
			next.FolderID = &fid
		}
	}
	if err := assertActiveFolderTx(s.db, next.FolderID); err != nil {
		return model.ItemSummary{}, err
	}
	if patch.Kind != nil {
		if !model.ContainsString(model.ValidKinds, *patch.Kind) {
			return model.ItemSummary{}, errors.New("产物类型不合法，只能是文件或启动命令。")
		}
		next.Kind = *patch.Kind
	}
	if patch.Subtype != nil {
		if !model.ContainsString(model.ValidSubtypes, *patch.Subtype) {
			return model.ItemSummary{}, errors.New("产物细分类型不合法，请重新选择。")
		}
		next.Subtype = *patch.Subtype
	}
	if patch.FilePath != nil {
		next.FilePath = strings.TrimSpace(*patch.FilePath)
	}
	if patch.WorkDir != nil {
		next.WorkDir = model.NormalizeWindowsPath(*patch.WorkDir)
	}
	if patch.Command != nil {
		next.Command = *patch.Command
	}
	if patch.Shell != nil {
		if !model.ContainsString(model.ValidShells, *patch.Shell) {
			return model.ItemSummary{}, errors.New("命令解释器类型不合法，请选择 CMD 或 PowerShell。")
		}
		next.Shell = *patch.Shell
	}
	if patch.RunMode != nil {
		if !model.ContainsString(model.ValidRunModes, *patch.RunMode) {
			return model.ItemSummary{}, errors.New("运行方式不合法，请选择工作台内运行或独立窗口运行。")
		}
		next.RunMode = *patch.RunMode
	}
	if patch.LaunchArguments != nil {
		next.LaunchArguments = strings.TrimSpace(*patch.LaunchArguments)
	}
	if patch.Description != nil {
		desc := *patch.Description
		if runes := []rune(desc); len(runes) > 120 {
			desc = string(runes[:120])
		}
		next.Description = desc
	}
	if patch.PageURL != nil {
		normalizedURL, urlErr := model.NormalizePageURL(*patch.PageURL)
		if urlErr != nil {
			return model.ItemSummary{}, urlErr
		}
		next.PageURL = normalizedURL
	}
	if patch.Tags != nil {
		next.Tags = model.SanitizeTags(patch.Tags)
	}
	if patch.Env != nil {
		env := map[string]string{}
		for k, v := range patch.Env {
			key := strings.TrimSpace(k)
			if key == "" {
				continue
			}
			env[key] = v
		}
		next.Env = env
	}
	if patch.AutoLaunch != nil {
		next.AutoLaunch = *patch.AutoLaunch
	}
	if patch.AutoDelaySec != nil {
		if err := model.ValidateAutoDelay(*patch.AutoDelaySec); err != nil {
			return model.ItemSummary{}, err
		}
		next.AutoDelaySec = *patch.AutoDelaySec
	}
	if patch.AllowConcurrent != nil {
		next.AllowConcurrent = *patch.AllowConcurrent
	}
	if patch.KeepWindowOpen != nil {
		next.KeepWindowOpen = *patch.KeepWindowOpen
	}
	if patch.Icon != nil && strings.TrimSpace(*patch.Icon) != "" {
		next.Icon = strings.TrimSpace(*patch.Icon)
	}
	if patch.IconColor != nil && strings.TrimSpace(*patch.IconColor) != "" {
		next.IconColor = strings.TrimSpace(*patch.IconColor)
	}
	if patch.Favorite != nil {
		next.Favorite = *patch.Favorite
	}
	if patch.Source != nil && model.ContainsString(model.ValidSources, *patch.Source) {
		next.Source = *patch.Source
	}
	if patch.SourceClientKey != nil && model.ContainsString(model.ValidSourceClients, *patch.SourceClientKey) {
		next.SourceClientKey = *patch.SourceClientKey
	}
	if next.Kind == model.KindFile && strings.TrimSpace(next.FilePath) == "" {
		return model.ItemSummary{}, errors.New("请填写或选择文件路径。")
	}
	if next.Kind == model.KindCommand && strings.TrimSpace(next.Command) == "" {
		return model.ItemSummary{}, errors.New("请填写完整命令内容。")
	}
	next.UpdatedAt = s.nowMillis()
	// 重新读取以保留 numericId 与原始创建时间。
	next.NumericID = current.NumericID
	next.CreatedAt = current.CreatedAt
	if err := s.saveItem(next, false); err != nil {
		return model.ItemSummary{}, err
	}
	s.InvalidateExists(current.FilePath)
	s.InvalidateExists(next.FilePath)
	next.Exists = s.CheckExists(next.Kind, next.FilePath)
	return next.Summary(), nil
}

// BatchMoveItems 批量移动条目到指定目录。
func (s *Store) BatchMoveItems(ids []string, folderID *string) (model.BatchMoveResult, error) {
	folders, err := s.Folders()
	if err != nil {
		return model.BatchMoveResult{}, err
	}
	if folderID != nil {
		var target *model.Folder
		for i := range folders {
			if folders[i].ID == *folderID {
				target = &folders[i]
				break
			}
		}
		if target == nil || target.DeletedAt != nil {
			return model.BatchMoveResult{}, errors.New("所选归属目录不存在或已在回收站中，请重新选择目录。")
		}
	}
	unique := []string{}
	seen := map[string]bool{}
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		d, err := s.getItemByID(s.db, id)
		if err != nil {
			return model.BatchMoveResult{}, err
		}
		if d == nil || d.DeletedAt != nil {
			continue
		}
		same := (d.FolderID == nil && folderID == nil) || (d.FolderID != nil && folderID != nil && *d.FolderID == *folderID)
		if same {
			continue
		}
		unique = append(unique, id)
	}
	if len(unique) == 0 {
		return model.BatchMoveResult{Count: 0, Message: "所选记录已经在目标目录中，无需移动"}, nil
	}
	now := s.nowMillis()
	err = s.withTx(func(tx *sql.Tx) error {
		for _, id := range unique {
			if _, err := tx.Exec("UPDATE items SET folder_id = ?, updated_at = ? WHERE id = ?", folderID, now, id); err != nil {
				return fmt.Errorf("批量移动失败：%w", err)
			}
		}
		return nil
	})
	if err != nil {
		return model.BatchMoveResult{}, err
	}
	label := folderDisplayName(folders, folderID)
	return model.BatchMoveResult{Count: len(unique), Message: fmt.Sprintf("已移动到「%s」", label)}, nil
}

// BatchSetTags 批量添加或移除标签。
func (s *Store) BatchSetTags(ids []string, tags []string, mode string) error {
	clean := model.SanitizeTags(tags)
	if len(clean) == 0 {
		return errors.New("请填写要处理的标签。")
	}
	seen := map[string]bool{}
	now := s.nowMillis()
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		d, err := s.getItemByID(s.db, id)
		if err != nil {
			return err
		}
		if d == nil || d.DeletedAt != nil {
			continue
		}
		nextTags := append([]string{}, d.Tags...)
		if mode == "add" {
			for _, t := range clean {
				if !containsString(nextTags, t) {
					nextTags = append(nextTags, t)
				}
			}
		} else {
			filtered := []string{}
			for _, t := range nextTags {
				if !containsString(clean, t) {
					filtered = append(filtered, t)
				}
			}
			nextTags = filtered
		}
		if _, err := s.db.Exec("UPDATE items SET tags_json = ?, updated_at = ? WHERE id = ?", encodeJSON(nextTags, "[]"), now, id); err != nil {
			return fmt.Errorf("批量修改标签失败：%w", err)
		}
	}
	return nil
}

// SetFavorite 批量设置收藏状态。
func (s *Store) SetFavorite(ids []string, favorite bool) error {
	now := s.nowMillis()
	for _, id := range ids {
		if _, err := s.db.Exec("UPDATE items SET favorite = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL",
			boolToInt(favorite), now, id); err != nil {
			return fmt.Errorf("设置收藏失败：%w", err)
		}
	}
	return nil
}

// SetRunMode 切换条目运行方式。
func (s *Store) SetRunMode(id string, mode string) error {
	if !model.ContainsString(model.ValidRunModes, mode) {
		return errors.New("运行方式不合法，请选择工作台内运行或独立窗口运行。")
	}
	res, err := s.db.Exec("UPDATE items SET run_mode = ?, updated_at = ? WHERE id = ?", mode, s.nowMillis(), id)
	if err != nil {
		return fmt.Errorf("保存运行方式失败：%w", err)
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("未找到该产物记录。")
	}
	return nil
}

// SetAutoLaunch 设置自动运行与延迟秒数。
func (s *Store) SetAutoLaunch(id string, enabled bool, delaySec *int) error {
	d, err := s.getItemByID(s.db, id)
	if err != nil {
		return err
	}
	if d == nil {
		return errors.New("未找到该产物记录。")
	}
	delay := d.AutoDelaySec
	if delaySec != nil {
		delay = *delaySec
	}
	if err := model.ValidateAutoDelay(delay); err != nil {
		return err
	}
	if _, err := s.db.Exec("UPDATE items SET auto_launch = ?, auto_launch_delay_seconds = ?, updated_at = ? WHERE id = ?",
		boolToInt(enabled), delay, s.nowMillis(), id); err != nil {
		return fmt.Errorf("保存自动运行设置失败：%w", err)
	}
	return nil
}

// RelocateItem 更新文件类条目的文件路径。
func (s *Store) RelocateItem(id string, newPath string) error {
	d, err := s.getItemByID(s.db, id)
	if err != nil {
		return err
	}
	if d == nil {
		return errors.New("未找到该产物记录。")
	}
	normalized := model.NormalizeWindowsPath(newPath)
	if normalized == "" {
		return errors.New("请填写或选择新的文件路径。")
	}
	workDir := d.WorkDir
	if workDir == "" {
		workDir = model.GetParentPath(normalized)
	}
	s.InvalidateExists(d.FilePath)
	s.InvalidateExists(normalized)
	if _, err := s.db.Exec("UPDATE items SET file_path = ?, path_key = ?, working_directory = ?, updated_at = ? WHERE id = ?",
		normalized, model.PathKey(normalized), workDir, s.nowMillis(), id); err != nil {
		return fmt.Errorf("重新定位路径失败：%w", err)
	}
	return nil
}

// TrashItems 将选中条目软删到同一批次。
func (s *Store) TrashItems(ids []string) (model.TrashResult, error) {
	seen := map[string]bool{}
	targets := []model.ItemDetail{}
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		d, err := s.getItemByID(s.db, id)
		if err != nil {
			return model.TrashResult{}, err
		}
		if d == nil || d.DeletedAt != nil {
			continue
		}
		targets = append(targets, *d)
	}
	if len(targets) == 0 {
		return model.TrashResult{}, nil
	}
	folders, err := s.Folders()
	if err != nil {
		return model.TrashResult{}, err
	}
	now := s.nowMillis()
	batchID := fmt.Sprintf("batch-%d-%s", now, uuid.NewString()[:8])
	err = s.withTx(func(tx *sql.Tx) error {
		for _, d := range targets {
			if _, err := tx.Exec(`UPDATE items SET deleted_at = ?, deletion_batch_id = ?, original_folder_id = folder_id,
				original_folder_path_snapshot = ?, updated_at = ? WHERE id = ?`,
				now, batchID, folderFullPath(folders, d.FolderID), now, d.ID); err != nil {
				return fmt.Errorf("移入回收站失败：%w", err)
			}
		}
		return nil
	})
	if err != nil {
		return model.TrashResult{}, err
	}
	return model.TrashResult{BatchID: batchID, Count: len(targets)}, nil
}

// SetItemRunStats 更新最近启动时间与启动次数。
func (s *Store) SetItemRunStats(id string, lastLaunchedAt int64, launchCount int) error {
	_, err := s.db.Exec("UPDATE items SET last_launched_at = ?, launch_count = ?, updated_at = ? WHERE id = ?",
		lastLaunchedAt, launchCount, s.nowMillis(), id)
	if err != nil {
		return fmt.Errorf("更新启动记录失败：%w", err)
	}
	return nil
}

// SearchItems 按名称、标签、说明（可选命令）搜索活动条目。
func (s *Store) SearchItems(query string, options model.SearchOptions) (model.SearchResult, error) {
	q := strings.ToLower(strings.TrimSpace(query))
	result := model.SearchResult{Items: []model.ItemSummary{}, CommandMatchIDs: []string{}}
	if q == "" {
		return result, nil
	}
	folders, err := s.Folders()
	if err != nil {
		return result, err
	}
	items, err := s.listItemsRaw()
	if err != nil {
		return result, err
	}
	byID := map[string]model.Folder{}
	for _, f := range folders {
		byID[f.ID] = f
	}
	allowedFolder := func(folderID *string) bool {
		if options.Scope == "all" || options.CurrentFolderID == nil {
			return true
		}
		if folderID == nil {
			return false
		}
		if *folderID == *options.CurrentFolderID {
			return true
		}
		return containsString(collectDescendantIDs(folders, *options.CurrentFolderID), *folderID)
	}
	type hit struct {
		summary model.ItemSummary
		rank    int
	}
	hits := []hit{}
	for _, d := range items {
		if d.DeletedAt != nil {
			continue
		}
		if d.FolderID != nil {
			f, ok := byID[*d.FolderID]
			if !ok || f.DeletedAt != nil {
				continue
			}
		}
		if !allowedFolder(d.FolderID) {
			continue
		}
		nameHit := strings.Contains(strings.ToLower(d.Name), q)
		tagHit := false
		for _, t := range d.Tags {
			if strings.Contains(strings.ToLower(t), q) {
				tagHit = true
				break
			}
		}
		descHit := strings.Contains(strings.ToLower(d.Description), q)
		baseHit := nameHit || tagHit || descHit
		cmdHit := options.IncludeCommand && d.Command != "" && strings.Contains(strings.ToLower(d.Command), q)
		if !baseHit && !cmdHit {
			continue
		}
		rank := 3
		if nameHit {
			rank = 0
		} else if tagHit {
			rank = 1
		} else if descHit {
			rank = 2
		}
		s.enrichDetail(&d)
		hits = append(hits, hit{summary: d.Summary(), rank: rank})
		if !baseHit && cmdHit {
			result.CommandMatchIDs = append(result.CommandMatchIDs, d.ID)
		}
	}
	c := collate.New(language.SimplifiedChinese)
	sort.SliceStable(hits, func(i, j int) bool {
		if hits[i].rank != hits[j].rank {
			return hits[i].rank < hits[j].rank
		}
		if hits[i].summary.Favorite != hits[j].summary.Favorite {
			return hits[i].summary.Favorite
		}
		ci := c.CompareString(hits[i].summary.Name, hits[j].summary.Name)
		if ci != 0 {
			return ci < 0
		}
		return hits[i].summary.ID < hits[j].summary.ID
	})
	for _, h := range hits {
		result.Items = append(result.Items, h.summary)
	}
	return result, nil
}
