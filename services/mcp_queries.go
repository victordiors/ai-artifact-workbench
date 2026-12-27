package services

import (
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"ai-artifact-workbench/internal/config"
	"ai-artifact-workbench/internal/mcpserver"
	"ai-artifact-workbench/internal/model"
)

func mcpErrorFields(code, message, nextStep string, candidates []mcpserver.ItemCandidate) mcpserver.ErrorFields {
	if candidates == nil {
		candidates = []mcpserver.ItemCandidate{}
	}
	return mcpserver.ErrorFields{ErrorCode: code, Message: message, NextStep: nextStep, Candidates: candidates}
}

func truncateRunes(text string, max int) string {
	runes := []rune(text)
	if len(runes) <= max {
		return text
	}
	return string(runes[:max]) + "…"
}

func candidateFromDetail(d model.ItemDetail, folders []model.Folder, paths map[string]string) mcpserver.ItemCandidate {
	fp := ""
	inTrash := d.DeletedAt != nil
	if inTrash {
		fp = d.OriginalFolderPathSnapshot
		if fp == "" && d.FolderID != nil {
			fp = paths[*d.FolderID]
		}
	} else {
		fp = folderPathForID(folders, d.FolderID)
	}
	return mcpserver.ItemCandidate{
		ID: d.ID, Name: d.Name, FolderPath: fp,
		Description: truncateRunes(d.Description, 80), InTrash: inTrash,
	}
}

func findActiveFolderByPath(folders []model.Folder, rawPath string) *model.Folder {
	cleaned := strings.TrimSpace(strings.ReplaceAll(rawPath, "\\", "/"))
	cleaned = strings.Trim(cleaned, "/")
	if cleaned == "" {
		return nil
	}
	paths := buildFolderPaths(folders)
	for i := range folders {
		f := &folders[i]
		if f.DeletedAt != nil {
			continue
		}
		if strings.EqualFold(paths[f.ID], cleaned) {
			copied := *f
			return &copied
		}
	}
	return nil
}

func splitFolderPath(raw string) ([]string, string) {
	normalized := strings.TrimSpace(strings.ReplaceAll(raw, "\\", "/"))
	normalized = strings.Trim(normalized, "/")
	if normalized == "" {
		return nil, "目录路径不能为空。"
	}
	parts := strings.Split(normalized, "/")
	segs := make([]string, 0, len(parts))
	for i, part := range parts {
		seg := strings.TrimSpace(part)
		if seg == "" {
			return nil, fmt.Sprintf("路径「%s」中存在空的目录段（第 %d 段），请检查后重试。", raw, i+1)
		}
		if err := model.ValidateFolderName(seg); err != nil {
			return nil, fmt.Sprintf("路径第 %d 段「%s」不合法：%v", i+1, seg, err)
		}
		segs = append(segs, seg)
	}
	return segs, ""
}

// ensureFolderPathLocked 逐级查找或创建目录路径；不记录动态日志，由调用方按身份决定。
func (s *WorkbenchService) ensureFolderPathLocked(rawPath, leafLinked, leafIcon, leafColor string) (*model.Folder, []string, []string, error) {
	segs, msg := splitFolderPath(rawPath)
	if msg != "" {
		return nil, nil, nil, fmt.Errorf("%s", msg)
	}
	folders, err := s.store.Folders()
	if err != nil {
		return nil, nil, nil, err
	}
	var parentID *string
	createdIDs := []string{}
	createdPaths := []string{}
	fullPath := ""
	for idx, seg := range segs {
		if fullPath == "" {
			fullPath = seg
		} else {
			fullPath = fullPath + "/" + seg
		}
		var existing *model.Folder
		for i := range folders {
			f := &folders[i]
			if f.DeletedAt != nil {
				continue
			}
			sameParent := (f.ParentID == nil && parentID == nil) || (f.ParentID != nil && parentID != nil && *f.ParentID == *parentID)
			if sameParent && strings.EqualFold(f.Name, seg) {
				copied := *f
				existing = &copied
				break
			}
		}
		if existing == nil {
			input := model.FolderInput{Name: seg, ParentID: parentID}
			isLeaf := idx == len(segs)-1
			if isLeaf {
				if leafLinked != "" {
					linked := leafLinked
					input.LinkedPath = &linked
				}
				if leafIcon != "" {
					icon := leafIcon
					input.Icon = &icon
				}
				if leafColor != "" {
					color := leafColor
					input.IconColor = &color
				}
			}
			created, createErr := s.store.CreateFolderAllowingMissingLinkedPath(input)
			if createErr != nil {
				return nil, createdIDs, createdPaths, fmt.Errorf("创建目录「%s」失败：%w", fullPath, createErr)
			}
			folders = append(folders, created)
			existing = &created
			createdIDs = append(createdIDs, created.ID)
			createdPaths = append(createdPaths, fullPath)
		}
		id := existing.ID
		parentID = &id
	}
	if parentID == nil {
		return nil, createdIDs, createdPaths, fmt.Errorf("未解析出有效目录。")
	}
	final, err := s.store.FolderByID(*parentID)
	if err != nil || final == nil {
		return nil, createdIDs, createdPaths, fmt.Errorf("读取新建目录失败。")
	}
	return final, createdIDs, createdPaths, nil
}

func (s *WorkbenchService) liveExistsLocked(d model.ItemDetail) bool {
	if d.Kind != model.KindFile {
		return d.Exists
	}
	if strings.TrimSpace(d.FilePath) == "" {
		return false
	}
	info, err := os.Stat(d.FilePath)
	return err == nil && !info.IsDir()
}

func (s *WorkbenchService) selectItemLocked(id, name, folderID, folderPath string) (*model.ItemDetail, *mcpserver.ErrorFields) {
	folders, _ := s.store.Folders()
	paths := buildFolderPaths(folders)
	if trimID := strings.TrimSpace(id); trimID != "" {
		d, err := s.store.GetItemRaw(trimID)
		if err != nil {
			ef := mcpErrorFields("internal_error", "读取产物记录失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。", nil)
			return nil, &ef
		}
		if d == nil {
			ef := mcpErrorFields("not_found", fmt.Sprintf("未找到 ID 为「%s」的产物。", trimID), "请先调用 list_items 查看可用产物及其 id。", nil)
			return nil, &ef
		}
		if d.DeletedAt != nil {
			c := candidateFromDetail(*d, folders, paths)
			c.InTrash = true
			ef := mcpErrorFields("not_found", fmt.Sprintf("产物「%s」（id：%s）在回收站中，默认不返回也不参与操作。", d.Name, d.ID),
				"请先在工作台界面的「回收站」恢复该记录后再重试。", []mcpserver.ItemCandidate{c})
			return nil, &ef
		}
		return d, nil
	}
	qname := strings.TrimSpace(name)
	if qname == "" {
		ef := mcpErrorFields("invalid_argument", "请提供 id 或 name 来定位产物。", "请先调用 list_items 或 workbench_guide 查看产物后再调用本工具。", nil)
		return nil, &ef
	}
	var filterFolderID *string
	if fid := strings.TrimSpace(folderID); fid != "" {
		f, _ := s.store.FolderByID(fid)
		if f == nil || f.DeletedAt != nil {
			ef := mcpErrorFields("not_found", fmt.Sprintf("未找到限定目录（folderId：%s），可能已被移入回收站。", fid), "请先调用 list_directories 查看有效目录 ID。", nil)
			return nil, &ef
		}
		id := f.ID
		filterFolderID = &id
	} else if fp := strings.TrimSpace(folderPath); fp != "" {
		f := findActiveFolderByPath(folders, fp)
		if f == nil {
			ef := mcpErrorFields("not_found", fmt.Sprintf("未找到路径为「%s」的目录。", fp), "请先调用 list_directories 查看目录树与可用路径。", nil)
			return nil, &ef
		}
		id := f.ID
		filterFolderID = &id
	}
	details, _ := s.store.ItemsDetailed()
	type scored struct {
		detail model.ItemDetail
		score  int
		path   string
	}
	matches := []model.ItemDetail{}
	for _, d := range details {
		if d.DeletedAt != nil {
			continue
		}
		if !strings.EqualFold(strings.TrimSpace(d.Name), qname) {
			continue
		}
		if filterFolderID != nil {
			if d.FolderID == nil || *d.FolderID != *filterFolderID {
				continue
			}
		}
		matches = append(matches, d)
	}
	if len(matches) == 1 {
		out := matches[0]
		return &out, nil
	}
	if len(matches) > 1 {
		sort.Slice(matches, func(i, j int) bool {
			pi := folderPathForID(folders, matches[i].FolderID)
			pj := folderPathForID(folders, matches[j].FolderID)
			if pi != pj {
				return pi < pj
			}
			return matches[i].ID < matches[j].ID
		})
		candidates := make([]mcpserver.ItemCandidate, 0, len(matches))
		for _, d := range matches {
			candidates = append(candidates, candidateFromDetail(d, folders, paths))
		}
		ef := mcpErrorFields("ambiguous", fmt.Sprintf("找到 %d 个同名产物「%s」，请确认要操作哪一个。", len(matches), qname),
			"请从 candidates 中选择要操作的条目，把它的 id 作为参数重试本工具（不要自行猜测）。", candidates)
		return nil, &ef
	}

	// 0 个精确匹配：按名称包含、前缀、标签与说明给出最多 5 条相似候选，并提示回收站中的记录。
	lowerQ := strings.ToLower(qname)
	activeScored := []scored{}
	for _, d := range details {
		if d.DeletedAt != nil {
			continue
		}
		score := 0
		lowerName := strings.ToLower(d.Name)
		if strings.Contains(lowerName, lowerQ) {
			score += 6
		} else if common := commonPrefixRunes(lowerName, lowerQ); common >= 1 {
			score += 2 + common
		}
		for _, tag := range d.Tags {
			if strings.Contains(strings.ToLower(tag), lowerQ) {
				score += 3
				break
			}
		}
		if d.Description != "" && strings.Contains(strings.ToLower(d.Description), lowerQ) {
			score++
		}
		if score > 0 {
			activeScored = append(activeScored, scored{detail: d, score: score})
		}
	}
	sort.Slice(activeScored, func(i, j int) bool {
		if activeScored[i].score != activeScored[j].score {
			return activeScored[i].score > activeScored[j].score
		}
		if activeScored[i].detail.Name != activeScored[j].detail.Name {
			return activeScored[i].detail.Name < activeScored[j].detail.Name
		}
		return activeScored[i].detail.ID < activeScored[j].detail.ID
	})
	trashScored := []scored{}
	for _, d := range details {
		if d.DeletedAt == nil {
			continue
		}
		lowerName := strings.ToLower(d.Name)
		score := 0
		if lowerName == lowerQ {
			score = 10
		} else if strings.Contains(lowerName, lowerQ) || strings.Contains(lowerQ, lowerName) {
			score = 5
		}
		if score > 0 {
			trashScored = append(trashScored, scored{detail: d, score: score})
		}
	}
	sort.Slice(trashScored, func(i, j int) bool {
		if trashScored[i].score != trashScored[j].score {
			return trashScored[i].score > trashScored[j].score
		}
		return trashScored[i].detail.ID < trashScored[j].detail.ID
	})
	candidates := []mcpserver.ItemCandidate{}
	for _, sItem := range trashScored {
		if len(candidates) >= 5 {
			break
		}
		candidates = append(candidates, candidateFromDetail(sItem.detail, folders, paths))
	}
	for _, sItem := range activeScored {
		if len(candidates) >= 5 {
			break
		}
		candidates = append(candidates, candidateFromDetail(sItem.detail, folders, paths))
	}
	message := fmt.Sprintf("未找到名称匹配的产物「%s」。", qname)
	nextStep := "请先调用 list_items 或 workbench_guide 查看可用产物名称与目录，再使用精确名称或 id 重试。"
	if len(trashScored) > 0 {
		message = fmt.Sprintf("未找到正常产物「%s」；回收站中有同名或相似记录，默认不返回。", qname)
		nextStep = "请先在工作台界面的「回收站」恢复对应记录，或从 candidates 中确认后重试。"
	}
	ef := mcpErrorFields("not_found", message, nextStep, candidates)
	return nil, &ef
}

func commonPrefixRunes(a, b string) int {
	ra := []rune(a)
	rb := []rune(b)
	n := len(ra)
	if len(rb) < n {
		n = len(rb)
	}
	count := 0
	for i := 0; i < n; i++ {
		if ra[i] != rb[i] {
			break
		}
		count++
	}
	return count
}

// ---------------------------------------------------------------------------
// MCP Backend：指南、目录、列表、详情

// PromptExtra 返回当前生效的用户附加约定（读取缓存，供 MCP 构建/刷新说明时无锁调用）。
func (s *WorkbenchService) mcpPromptExtra() string {
	if v, ok := s.promptExtraCache.Load().(string); ok {
		return v
	}
	return ""
}

// mcpLanguage 返回当前界面语言对应的 MCP 提示词语言（读取缓存，避免构建说明时与设置锁互锁）。
func (s *WorkbenchService) mcpLanguage() string {
	if v, ok := s.languageCache.Load().(string); ok {
		return config.NormalizeLanguage(v)
	}
	return "en"
}

// guideSnapshot 为 MCP 指南工具生成当前目录、条目与最近运行快照。
func (s *WorkbenchService) guideSnapshot() (mcpserver.GuideSnapshot, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.GuideSnapshot{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	extra, _ := s.store.GetPromptExtra()
	folders, err := s.store.Folders()
	if err != nil {
		return mcpserver.GuideSnapshot{}, err
	}
	paths := buildFolderPaths(folders)
	details, err := s.store.ItemsDetailed()
	if err != nil {
		return mcpserver.GuideSnapshot{}, err
	}
	counts := map[string]int{}
	for _, d := range details {
		if d.DeletedAt == nil && d.FolderID != nil {
			counts[*d.FolderID]++
		}
	}
	dirs := []mcpserver.GuideDirectory{}
	activeFolders := []model.Folder{}
	for _, f := range folders {
		if f.DeletedAt != nil {
			continue
		}
		activeFolders = append(activeFolders, f)
	}
	sort.Slice(activeFolders, func(i, j int) bool {
		pi := strings.ToLower(paths[activeFolders[i].ID])
		pj := strings.ToLower(paths[activeFolders[j].ID])
		if pi != pj {
			return pi < pj
		}
		return activeFolders[i].ID < activeFolders[j].ID
	})
	for _, f := range activeFolders {
		dirs = append(dirs, mcpserver.GuideDirectory{
			ID: f.ID, Path: paths[f.ID], Name: f.Name, ItemCount: counts[f.ID],
		})
	}
	items := []mcpserver.GuideItem{}
	for _, d := range details {
		if d.DeletedAt != nil {
			continue
		}
		if d.FolderID != nil {
			if _, ok := paths[*d.FolderID]; !ok {
				continue
			}
		}
		gi := mcpserver.GuideItem{
			ID: d.ID, NumericID: d.NumericID, Name: d.Name, Kind: d.Kind, Subtype: d.Subtype,
			FolderPath: folderPathForID(folders, d.FolderID), Description: truncateRunes(d.Description, 120),
			Tags: append([]string{}, d.Tags...), Exists: s.liveExistsLocked(d),
		}
		if recs, err := s.store.RunRecordsForItem(d.ID); err == nil {
			for i := 0; i < len(recs) && i < 5; i++ {
				gi.LastRuns = append(gi.LastRuns, mcpserver.GuideRunInfo{
					Status: recs[i].Status, StartedAt: recs[i].StartedAt, ExitCode: recs[i].ExitCode,
				})
			}
		}
		items = append(items, gi)
	}
	return mcpserver.GuideSnapshot{Directories: dirs, Items: items, PromptExtra: extra}, nil
}

// listDirectoriesForMcp 实现 list_directories 工具。
func (s *WorkbenchService) listDirectoriesForMcp(in mcpserver.ListDirectoriesIn) (mcpserver.ListDirectoriesOut, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.ListDirectoriesOut{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	includeCount := true
	if in.IncludeItemCount != nil {
		includeCount = *in.IncludeItemCount
	}
	includeLinked := true
	if in.IncludeLinkedPath != nil {
		includeLinked = *in.IncludeLinkedPath
	}
	folders, err := s.store.Folders()
	if err != nil {
		out := mcpserver.ListDirectoriesOut{Directories: []mcpserver.DirectoryItem{}}
		out.ToolMeta = mcpserver.ToolMeta{Summary: "读取目录失败，请稍后重试。", IsError: true}
		out.ErrorFields = mcpErrorFields("internal_error", "读取目录失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。", nil)
		return out, nil
	}
	paths := buildFolderPaths(folders)
	counts := map[string]int{}
	if includeCount {
		if details, err := s.store.ItemsDetailed(); err == nil {
			for _, d := range details {
				if d.DeletedAt == nil && d.FolderID != nil {
					counts[*d.FolderID]++
				}
			}
		}
	}
	active := []model.Folder{}
	for _, f := range folders {
		if f.DeletedAt == nil {
			active = append(active, f)
		}
	}
	sort.Slice(active, func(i, j int) bool {
		pi := strings.ToLower(paths[active[i].ID])
		pj := strings.ToLower(paths[active[j].ID])
		if pi != pj {
			return pi < pj
		}
		return active[i].ID < active[j].ID
	})
	dirs := make([]mcpserver.DirectoryItem, 0, len(active))
	for _, f := range active {
		item := mcpserver.DirectoryItem{ID: f.ID, Path: paths[f.ID], Name: f.Name, SortOrder: f.SortOrder}
		if f.ParentID != nil {
			pid := *f.ParentID
			item.ParentID = &pid
		}
		if includeLinked {
			lp := f.LinkedPath
			item.LinkedDirectoryPath = &lp
		}
		if includeCount {
			c := counts[f.ID]
			item.ItemCount = &c
		}
		dirs = append(dirs, item)
	}
	out := mcpserver.ListDirectoriesOut{Directories: dirs}
	if len(dirs) == 0 {
		out.ToolMeta = mcpserver.ToolMeta{Summary: "当前还没有任何目录，可调用 create_directory 创建目录。"}
	} else {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("共 %d 个目录。", len(dirs))}
	}
	return out, nil
}

// listItemsForMcp 实现 list_items 工具，绝不返回 command 字段。
func (s *WorkbenchService) listItemsForMcp(in mcpserver.ListItemsIn) (mcpserver.ListItemsOut, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.ListItemsOut{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	out := mcpserver.ListItemsOut{Items: []mcpserver.ListItemOut{}}
	kind := strings.ToLower(strings.TrimSpace(in.Kind))
	if kind != "" && kind != model.KindFile && kind != model.KindCommand {
		out.ToolMeta = mcpserver.ToolMeta{Summary: "kind 只能是 file 或 command。", IsError: true}
		out.ErrorFields = mcpErrorFields("invalid_argument", "kind 只能是 file 或 command（不传表示全部）。", "请将 kind 改为 file 或 command 后重试。", nil)
		return out, nil
	}
	folders, _ := s.store.Folders()
	paths := buildFolderPaths(folders)
	details, _ := s.store.ItemsDetailed()

	var scope map[string]bool
	scopeLabel := ""
	if fid := strings.TrimSpace(in.FolderID); fid != "" {
		f, _ := s.store.FolderByID(fid)
		if f == nil || f.DeletedAt != nil {
			out.ToolMeta = mcpserver.ToolMeta{Summary: "未找到指定目录，返回空列表。"}
			out.Hint = "未找到该目录（可能已被移除或在回收站）；可先调用 list_directories 查看可用目录与 ID。"
			return out, nil
		}
		scope = subtreeFolderSet(folders, f.ID, in.Recursive)
		scopeLabel = paths[f.ID]
	} else if fp := strings.TrimSpace(in.FolderPath); fp != "" {
		f := findActiveFolderByPath(folders, fp)
		if f == nil {
			out.ToolMeta = mcpserver.ToolMeta{Summary: "未找到指定路径的目录，返回空列表。"}
			out.Hint = fmt.Sprintf("未找到路径为「%s」的目录；可先调用 list_directories 查看目录树与可用路径。", fp)
			return out, nil
		}
		scope = subtreeFolderSet(folders, f.ID, in.Recursive)
		scopeLabel = paths[f.ID]
	}

	query := strings.TrimSpace(in.Query)
	lowerQ := strings.ToLower(query)
	tagFilter := strings.TrimSpace(in.Tag)

	type matchedItem struct {
		detail model.ItemDetail
		score  int
		path   string
	}
	matched := []matchedItem{}
	for _, d := range details {
		if d.DeletedAt != nil {
			continue
		}
		if d.FolderID != nil {
			if folder, ok := findFolderInSlice(folders, *d.FolderID); !ok || folder.DeletedAt != nil {
				continue
			}
		}
		if scope != nil {
			if d.FolderID == nil || !scope[*d.FolderID] {
				continue
			}
		}
		if kind != "" && d.Kind != kind {
			continue
		}
		if in.FavoriteOnly && !d.Favorite {
			continue
		}
		if tagFilter != "" {
			found := false
			for _, t := range d.Tags {
				if t == tagFilter {
					found = true
					break
				}
			}
			if !found {
				continue
			}
		}
		score := 0
		if lowerQ != "" {
			if strings.Contains(strings.ToLower(d.Name), lowerQ) {
				score += 100
			}
			tagHit := false
			for _, t := range d.Tags {
				if strings.Contains(strings.ToLower(t), lowerQ) {
					tagHit = true
					break
				}
			}
			if tagHit {
				score += 50
			}
			if d.Description != "" && strings.Contains(strings.ToLower(d.Description), lowerQ) {
				score += 20
			}
			if score == 0 {
				continue
			}
		}
		matched = append(matched, matchedItem{detail: d, score: score, path: paths[dFolderIDValue(d.FolderID)]})
	}
	sort.Slice(matched, func(i, j int) bool {
		if matched[i].score != matched[j].score {
			return matched[i].score > matched[j].score
		}
		if matched[i].path != matched[j].path {
			return strings.ToLower(matched[i].path) < strings.ToLower(matched[j].path)
		}
		if matched[i].detail.SortOrder != matched[j].detail.SortOrder {
			return matched[i].detail.SortOrder < matched[j].detail.SortOrder
		}
		if matched[i].detail.CreatedAt != matched[j].detail.CreatedAt {
			return matched[i].detail.CreatedAt < matched[j].detail.CreatedAt
		}
		return matched[i].detail.ID < matched[j].detail.ID
	})
	total := len(matched)
	limit := 50
	if in.Limit != nil {
		limit = *in.Limit
		if limit <= 0 {
			limit = 50
		}
	}
	if limit > 200 {
		limit = 200
	}
	offset := 0
	if in.Offset != nil && *in.Offset > 0 {
		offset = *in.Offset
	}
	if offset > total {
		offset = total
	}
	end := offset + limit
	if end > total {
		end = total
	}
	for _, m := range matched[offset:end] {
		d := m.detail
		folderPath := folderPathForID(folders, d.FolderID)
		var folderID *string
		if d.FolderID != nil {
			fid := *d.FolderID
			folderID = &fid
		}
		tags := append([]string{}, d.Tags...)
		if tags == nil {
			tags = []string{}
		}
		out.Items = append(out.Items, mcpserver.ListItemOut{
			ID: d.ID, Name: d.Name, Kind: d.Kind, Subtype: d.Subtype,
			FilePath: d.FilePath, WorkingDirectory: d.WorkDir,
			FolderID: folderID, FolderPath: folderPath,
			Description: d.Description, PageURL: d.PageURL, Tags: tags, Favorite: d.Favorite,
			Icon: s.convertIconLocked(d.Icon), Color: d.IconColor, IsRunning: s.runner != nil && s.runner.IsItemRunning(d.ID),
			Exists: s.liveExistsLocked(d), SourceClient: d.SourceClientKey, UpdatedAt: d.UpdatedAt,
		})
	}
	out.Total = total
	if query != "" {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("按「%s」找到 %d 项产物，显示第 %d-%d 项。", query, total, displayRangeStart(offset, len(out.Items)), offset+len(out.Items))}
	} else if scopeLabel != "" {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("目录「%s」共找到 %d 项产物，显示第 %d-%d 项。", scopeLabel, total, displayRangeStart(offset, len(out.Items)), offset+len(out.Items))}
	} else {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("共找到 %d 项产物，显示第 %d-%d 项。", total, displayRangeStart(offset, len(out.Items)), offset+len(out.Items))}
	}
	if total == 0 && query != "" {
		out.Hint = "没有匹配的产物，可尝试放宽关键词或先调用 list_items 查看全部条目。"
	}
	return out, nil
}

func displayRangeStart(offset, count int) int {
	if count == 0 {
		return offset
	}
	return offset + 1
}

func dFolderIDValue(id *string) string {
	if id == nil {
		return ""
	}
	return *id
}

func findFolderInSlice(folders []model.Folder, id string) (model.Folder, bool) {
	for _, f := range folders {
		if f.ID == id {
			return f, true
		}
	}
	return model.Folder{}, false
}

func subtreeFolderSet(folders []model.Folder, rootID string, recursive bool) map[string]bool {
	set := map[string]bool{rootID: true}
	if !recursive {
		return set
	}
	changed := true
	for changed {
		changed = false
		for _, f := range folders {
			if f.DeletedAt != nil || f.ParentID == nil || set[f.ID] {
				continue
			}
			if set[*f.ParentID] {
				set[f.ID] = true
				changed = true
			}
		}
	}
	return set
}

// getItemForMcp 实现 get_item 工具。
func (s *WorkbenchService) getItemForMcp(in mcpserver.GetItemIn) (mcpserver.GetItemOut, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.GetItemOut{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	detail, ef := s.selectItemLocked(in.ID, in.Name, in.FolderID, in.FolderPath)
	if ef != nil {
		out := mcpserver.GetItemOut{ErrorFields: *ef}
		out.ToolMeta = mcpserver.ToolMeta{Summary: ef.Message, IsError: true}
		return out, nil
	}
	folders, _ := s.store.Folders()
	env := model.MaskEnvRecord(detail.Env)
	if env == nil {
		env = map[string]string{}
	}
	var folderID *string
	if detail.FolderID != nil {
		fid := *detail.FolderID
		folderID = &fid
	}
	tags := append([]string{}, detail.Tags...)
	if tags == nil {
		tags = []string{}
	}
	item := &mcpserver.ItemDetailOut{
		ID: detail.ID, NumericID: detail.NumericID, Name: detail.Name, Kind: detail.Kind, Subtype: detail.Subtype,
		FilePath: detail.FilePath, WorkingDirectory: detail.WorkDir, Command: detail.Command, Shell: detail.Shell,
		RunMode: detail.RunMode, LaunchArguments: detail.LaunchArguments, Env: env,
		FolderID: folderID, FolderPath: folderPathForID(folders, detail.FolderID), Description: detail.Description,
		PageURL: detail.PageURL, Tags: tags, Favorite: detail.Favorite, Icon: s.convertIconLocked(detail.Icon), Color: detail.IconColor,
		AutoLaunch: detail.AutoLaunch, AutoLaunchDelaySeconds: detail.AutoDelaySec, AllowConcurrent: detail.AllowConcurrent,
		IsRunning: s.runner != nil && s.runner.IsItemRunning(detail.ID), Exists: s.liveExistsLocked(*detail),
		SourceClient: detail.SourceClientKey, UpdatedAt: detail.UpdatedAt,
	}
	summary := fmt.Sprintf("已返回产物「%s」的完整详情（敏感环境变量已脱敏）。", detail.Name)
	out := mcpserver.GetItemOut{Item: item}
	out.ToolMeta = mcpserver.ToolMeta{Summary: summary}
	return out, nil
}

var _ = filepath.IsAbs
