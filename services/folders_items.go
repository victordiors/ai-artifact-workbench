package services

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"ai-artifact-workbench/internal/config"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/syswin"
)

func buildFolderPaths(folders []model.Folder) map[string]string {
	byID := make(map[string]*model.Folder, len(folders))
	for i := range folders {
		byID[folders[i].ID] = &folders[i]
	}
	cache := make(map[string]string, len(folders))
	var resolve func(id string, seen map[string]bool) string
	resolve = func(id string, seen map[string]bool) string {
		if v, ok := cache[id]; ok {
			return v
		}
		f := byID[id]
		if f == nil || seen[id] {
			return ""
		}
		seen[id] = true
		path := f.Name
		if f.ParentID != nil {
			parentPath := resolve(*f.ParentID, seen)
			if parentPath != "" {
				path = parentPath + "/" + f.Name
			}
		}
		cache[id] = path
		return path
	}
	for _, f := range folders {
		resolve(f.ID, map[string]bool{})
	}
	return cache
}

func folderPathForID(folders []model.Folder, id *string) string {
	if id == nil || *id == "" {
		return ""
	}
	return buildFolderPaths(folders)[*id]
}

func (s *WorkbenchService) folderPathLocked(id *string) string {
	folders, _ := s.store.Folders()
	return folderPathForID(folders, id)
}

func (s *WorkbenchService) folderDisplayLocked(id *string) string {
	p := s.folderPathLocked(id)
	if p == "" {
		return "根目录"
	}
	return p
}

func copyFolderWithResolvedIcon(f model.Folder, convert func(string) string) model.Folder {
	f.Icon = convert(f.Icon)
	return f
}

// CreateFolder 新建目录并写入动态记录。
func (s *WorkbenchService) CreateFolder(input model.FolderInput) (model.Folder, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.Folder{}, err
	}
	if input.Icon != nil {
		stored, err := s.storeIconInputLocked(*input.Icon)
		if err != nil {
			return model.Folder{}, err
		}
		input.Icon = &stored
	}
	s.pushUndoLocked()
	folder, err := s.store.CreateFolder(input)
	if err != nil {
		return model.Folder{}, err
	}
	path := s.folderPathLocked(&folder.ID)
	id := folder.ID
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "push",
		TargetID: &id, TargetKind: "folder", TargetName: folder.Name, FolderID: folder.ParentID,
		Summary: fmt.Sprintf("新建了目录「%s」", path),
	})
	s.scheduleChangedLocked()
	return copyFolderWithResolvedIcon(folder, s.convertIconLocked), nil
}

// UpdateFolder 修改目录资料（名称、父级、关联路径、图标与颜色）。
func (s *WorkbenchService) UpdateFolder(id string, patch model.FolderPatch) (model.Folder, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.Folder{}, err
	}
	if patch.Icon != nil {
		stored, err := s.storeIconInputLocked(*patch.Icon)
		if err != nil {
			return model.Folder{}, err
		}
		patch.Icon = &stored
	}
	s.pushUndoLocked()
	folder, err := s.store.UpdateFolder(id, patch)
	if err != nil {
		return model.Folder{}, err
	}
	path := s.folderPathLocked(&folder.ID)
	fid := folder.ID
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "edit",
		TargetID: &fid, TargetKind: "folder", TargetName: folder.Name, FolderID: folder.ParentID,
		Summary: fmt.Sprintf("更新了目录「%s」的资料", path),
	})
	s.scheduleChangedLocked()
	return copyFolderWithResolvedIcon(folder, s.convertIconLocked), nil
}

// MoveFolder 移动目录到新父级（或根目录）并可选指定位置。
func (s *WorkbenchService) MoveFolder(id string, newParentID *string, position *int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	target, _ := s.store.FolderByID(id)
	if target == nil || target.DeletedAt != nil {
		return errors.New("未找到该目录，可能已被移入回收站。")
	}
	parentLabel := s.folderDisplayLocked(newParentID)
	s.pushUndoLocked()
	if err := s.store.MoveFolder(id, newParentID, position); err != nil {
		return err
	}
	fid := target.ID
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "move",
		TargetID: &fid, TargetKind: "folder", TargetName: target.Name, FolderID: newParentID,
		Summary: fmt.Sprintf("将目录「%s」移动到「%s」", target.Name, parentLabel),
	})
	s.scheduleChangedLocked()
	return nil
}

// ReorderFolder 在同级目录内上移或下移。
func (s *WorkbenchService) ReorderFolder(id string, direction string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	if direction != "up" && direction != "down" {
		return errors.New("不支持的重排方向。")
	}
	if err := s.store.ReorderFolder(id, direction); err != nil {
		return err
	}
	s.scheduleChangedLocked()
	return nil
}

// TrashFolder 把目录及其子目录与产物整体移入回收站（只软删记录）。
func (s *WorkbenchService) TrashFolder(id string) (model.TrashResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.TrashResult{}, err
	}
	target, _ := s.store.FolderByID(id)
	if target == nil || target.DeletedAt != nil {
		return model.TrashResult{}, errors.New("未找到要移入回收站的目录。")
	}
	s.pushUndoLocked()
	res, err := s.store.TrashFolder(id)
	if err != nil {
		return model.TrashResult{}, err
	}
	fid := target.ID
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "remove",
		TargetID: &fid, TargetKind: "folder", TargetName: target.Name, FolderID: target.ParentID,
		Summary: fmt.Sprintf("将目录「%s」及其下级内容移入回收站（未删除原文件）", target.Name),
	})
	s.scheduleChangedLocked()
	return res, nil
}

// CreateItem 新建或幂等更新产物（UI 入口）。
func (s *WorkbenchService) CreateItem(input model.ItemInput, moveToFolder bool) (model.ItemWriteResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.ItemWriteResult{}, err
	}
	if strings.TrimSpace(input.Name) == "" {
		return model.ItemWriteResult{}, errors.New("请填写名称。")
	}
	if input.Icon != nil {
		stored, err := s.storeIconInputLocked(*input.Icon)
		if err != nil {
			return model.ItemWriteResult{}, err
		}
		input.Icon = &stored
	}
	s.pushUndoLocked()
	res, err := s.store.CreateItem(input, moveToFolder)
	if err != nil {
		return model.ItemWriteResult{}, err
	}
	// 新登记的文件类产物未显式指定图标时，自动使用系统原始图标。
	if res.Outcome == "created" && res.Item.Kind == model.KindFile && (input.Icon == nil || strings.TrimSpace(*input.Icon) == "") {
		if stored := s.autoIconForFileLocked(res.Item.FilePath); stored != "" {
			if updated, uerr := s.store.UpdateItem(res.Item.ID, model.ItemPatch{Icon: &stored}); uerr == nil {
				res.Item = updated
			}
		}
	}
	res.Item.Icon = s.convertIconLocked(res.Item.Icon)
	res.Item.IsRunning = s.runner.IsItemRunning(res.Item.ID)
	if res.Item.Tags == nil {
		res.Item.Tags = []string{}
	}
	folderLabel := s.folderDisplayLocked(res.Item.FolderID)
	id := res.Item.ID
	action := "push"
	summary := fmt.Sprintf("添加了「%s」到「%s」", res.Item.Name, folderLabel)
	if res.Outcome == "updated" {
		action = "edit"
		summary = fmt.Sprintf("更新了「%s」的资料", res.Item.Name)
	}
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: action,
		TargetID: &id, TargetKind: "item", TargetName: res.Item.Name, FolderID: res.Item.FolderID,
		Summary: summary,
	})
	s.scheduleChangedLocked()
	return res, nil
}

// UpdateItem 修改产物资料（UI 入口）。
func (s *WorkbenchService) UpdateItem(id string, patch model.ItemPatch) (model.ItemSummary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.ItemSummary{}, err
	}
	if patch.Icon != nil {
		stored, err := s.storeIconInputLocked(*patch.Icon)
		if err != nil {
			return model.ItemSummary{}, err
		}
		patch.Icon = &stored
	}
	if patch.Name != nil && strings.TrimSpace(*patch.Name) == "" {
		return model.ItemSummary{}, errors.New("名称不能为空。")
	}
	s.pushUndoLocked()
	summary, err := s.store.UpdateItem(id, patch)
	if err != nil {
		return model.ItemSummary{}, err
	}
	summary.Icon = s.convertIconLocked(summary.Icon)
	summary.IsRunning = s.runner.IsItemRunning(summary.ID)
	if summary.Tags == nil {
		summary.Tags = []string{}
	}
	tid := summary.ID
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "edit",
		TargetID: &tid, TargetKind: "item", TargetName: summary.Name, FolderID: summary.FolderID,
		Summary: fmt.Sprintf("修改了「%s」的资料", summary.Name),
	})
	s.scheduleChangedLocked()
	return summary, nil
}

// BatchMoveItems 批量把产物移动到目标目录（folderID 为 nil 表示根目录）。
func (s *WorkbenchService) BatchMoveItems(ids []string, folderID *string) (model.BatchMoveResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.BatchMoveResult{}, err
	}
	if folderID != nil && strings.TrimSpace(*folderID) == "" {
		folderID = nil
	}
	label := s.folderDisplayLocked(folderID)
	s.pushUndoLocked()
	res, err := s.store.BatchMoveItems(ids, folderID)
	if err != nil {
		return model.BatchMoveResult{}, err
	}
	if res.Count > 0 {
		s.addActivityLocked(model.ActivityEntry{
			Actor: model.ActorMe, SourceClientKey: "manual", Action: "move",
			TargetKind: "item", TargetName: "批量移动", FolderID: folderID,
			Summary: fmt.Sprintf("将 %d 项产物移动到「%s」", res.Count, label),
		})
		s.scheduleChangedLocked()
	}
	return res, nil
}

// BatchSetTags 批量添加或移除标签。
func (s *WorkbenchService) BatchSetTags(ids []string, tags []string, mode string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	clean := model.SanitizeTags(tags)
	if len(clean) == 0 {
		return errors.New("请填写要处理的标签。")
	}
	if mode != "add" && mode != "remove" {
		return errors.New("不支持的标签处理方式。")
	}
	s.pushUndoLocked()
	if err := s.store.BatchSetTags(ids, clean, mode); err != nil {
		return err
	}
	verb := "添加"
	if mode == "remove" {
		verb = "移除"
	}
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "edit",
		TargetKind: "item", TargetName: "批量标签",
		Summary: fmt.Sprintf("批量%s了标签：%s", verb, strings.Join(clean, "、")),
	})
	s.scheduleChangedLocked()
	return nil
}

// SetFavorite 批量收藏或取消收藏。
func (s *WorkbenchService) SetFavorite(ids []string, favorite bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	if err := s.store.SetFavorite(ids, favorite); err != nil {
		return err
	}
	s.scheduleChangedLocked()
	return nil
}

// SetRunMode 切换产物默认运行方式。
func (s *WorkbenchService) SetRunMode(id string, mode string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	detail, _ := s.store.GetItemRaw(id)
	if detail == nil || detail.DeletedAt != nil {
		return errors.New("未找到该产物记录。")
	}
	if err := s.store.SetRunMode(id, mode); err != nil {
		return err
	}
	tid := detail.ID
	label := "工作台内运行"
	if mode == model.RunModeExternal {
		label = "独立窗口运行"
	}
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "edit",
		TargetID: &tid, TargetKind: "item", TargetName: detail.Name, FolderID: detail.FolderID,
		Summary: fmt.Sprintf("将「%s」的运行方式改为「%s」", detail.Name, label),
	})
	s.scheduleChangedLocked()
	return nil
}

// SetAutoLaunch 设置是否随工作台启动自动运行与延迟秒数。
func (s *WorkbenchService) SetAutoLaunch(id string, enabled bool, delaySec *int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	if err := s.store.SetAutoLaunch(id, enabled, delaySec); err != nil {
		return err
	}
	detail, _ := s.store.GetItemRaw(id)
	if detail != nil {
		tid := detail.ID
		summary := fmt.Sprintf("关闭了「%s」的自动运行", detail.Name)
		if enabled {
			summary = fmt.Sprintf("开启了「%s」的自动运行（延迟 %d 秒）", detail.Name, detail.AutoDelaySec)
		}
		s.addActivityLocked(model.ActivityEntry{
			Actor: model.ActorMe, SourceClientKey: "manual", Action: "edit",
			TargetID: &tid, TargetKind: "item", TargetName: detail.Name, FolderID: detail.FolderID,
			Summary: summary,
		})
	}
	s.scheduleChangedLocked()
	return nil
}

// RelocateItem 重新定位失效文件路径。
func (s *WorkbenchService) RelocateItem(id string, newPath string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	detail, _ := s.store.GetItemRaw(id)
	if detail == nil || detail.DeletedAt != nil {
		return errors.New("未找到该产物记录。")
	}
	s.pushUndoLocked()
	if err := s.store.RelocateItem(id, newPath); err != nil {
		return err
	}
	if detail.Kind == model.KindFile {
		if stored := s.autoIconForFileLocked(newPath); stored != "" {
			_, _ = s.store.UpdateItem(id, model.ItemPatch{Icon: &stored})
		}
	}
	tid := detail.ID
	updated, _ := s.store.GetItemRaw(id)
	if updated != nil {
		detail = updated
	}
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "edit",
		TargetID: &tid, TargetKind: "item", TargetName: detail.Name, FolderID: detail.FolderID,
		Summary: fmt.Sprintf("重新定位了「%s」的文件路径", detail.Name),
	})
	s.scheduleChangedLocked()
	return nil
}

// TrashItems 把选中的产物移入回收站（软删）。
func (s *WorkbenchService) TrashItems(ids []string) (model.TrashResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.TrashResult{}, err
	}
	if len(ids) == 0 {
		return model.TrashResult{}, errors.New("请先选择要移入回收站的记录。")
	}
	var first *model.ItemDetail
	countNames := 0
	for _, id := range ids {
		d, _ := s.store.GetItemRaw(id)
		if d != nil && d.DeletedAt == nil {
			if first == nil {
				first = d
			}
			countNames++
		}
	}
	if countNames == 0 {
		return model.TrashResult{}, errors.New("未找到可移入回收站的记录，可能已被移除。")
	}
	s.pushUndoLocked()
	res, err := s.store.TrashItems(ids)
	if err != nil {
		return model.TrashResult{}, err
	}
	summary := fmt.Sprintf("将 %d 项产物移入回收站（未删除原文件）", res.Count)
	var targetID *string
	targetName := "批量移入回收站"
	if res.Count == 1 && first != nil {
		id := first.ID
		targetID = &id
		targetName = first.Name
		summary = fmt.Sprintf("将「%s」移入回收站（未删除原文件）", first.Name)
	}
	var folderID *string
	if first != nil && res.Count == 1 {
		folderID = first.FolderID
	}
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "remove",
		TargetID: targetID, TargetKind: "item", TargetName: targetName, FolderID: folderID, Summary: summary,
	})
	s.scheduleChangedLocked()
	return res, nil
}

// GetItemDetail 返回前端详情抽屉与编辑弹窗使用的完整详情。
func (s *WorkbenchService) GetItemDetail(id string) (model.ItemDetail, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.ItemDetail{}, err
	}
	detail, err := s.store.GetItemRaw(id)
	if err != nil {
		return model.ItemDetail{}, err
	}
	if detail == nil {
		return model.ItemDetail{}, errors.New("未找到该产物记录，可能已被移除。")
	}
	out := *detail
	out.Icon = s.convertIconLocked(out.Icon)
	out.IsRunning = s.runner.IsItemRunning(out.ID)
	if out.Tags == nil {
		out.Tags = []string{}
	}
	if out.Env == nil {
		out.Env = map[string]string{}
	}
	return out, nil
}

// SearchItems 搜索活动产物并返回前端所需命中编号。
func (s *WorkbenchService) SearchItems(query string, options model.SearchOptions) (model.SearchResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.SearchResult{}, err
	}
	opts := options
	if opts.Scope == "" {
		opts.Scope = "all"
	}
	res, err := s.store.SearchItems(query, opts)
	if err != nil {
		return model.SearchResult{}, err
	}
	for i := range res.Items {
		res.Items[i].Icon = s.convertIconLocked(res.Items[i].Icon)
		res.Items[i].IsRunning = s.runner.IsItemRunning(res.Items[i].ID)
		if res.Items[i].Tags == nil {
			res.Items[i].Tags = []string{}
		}
	}
	if res.Items == nil {
		res.Items = []model.ItemSummary{}
	}
	if res.CommandMatchIDs == nil {
		res.CommandMatchIDs = []string{}
	}
	return res, nil
}

// RestoreTrashEntries 从回收站恢复选中项与批次；父缺失回根、重名自动改名。
func (s *WorkbenchService) RestoreTrashEntries(ids []string) (model.RestoreResult, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.RestoreResult{}, err
	}
	if len(ids) == 0 {
		return model.RestoreResult{}, errors.New("请先选择要恢复的记录。")
	}
	res, err := s.store.RestoreTrashEntries(ids)
	if err != nil {
		return model.RestoreResult{}, err
	}
	if res.RestoredCount > 0 {
		s.addActivityLocked(model.ActivityEntry{
			Actor: model.ActorMe, SourceClientKey: "manual", Action: "restore",
			TargetKind: "system", TargetName: "回收站恢复",
			Summary: fmt.Sprintf("从回收站恢复了 %d 项记录", res.RestoredCount),
		})
	}
	s.scheduleChangedLocked()
	return res, nil
}

// PurgeTrashEntries 彻底移除回收站中的记录（仅删除工作台记录，不触碰磁盘文件）。
func (s *WorkbenchService) PurgeTrashEntries(ids []string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	removed, err := s.store.PurgeTrashEntries(ids)
	if err != nil {
		return err
	}
	if removed > 0 {
		s.addActivityLocked(model.ActivityEntry{
			Actor: model.ActorMe, SourceClientKey: "manual", Action: "purge",
			TargetKind: "system", TargetName: "彻底移除记录",
			Summary: fmt.Sprintf("彻底移除了回收站中的 %d 条记录（电脑原文件未受影响）", removed),
		})
		s.cleanupOrphanIconsLocked()
	}
	s.scheduleChangedLocked()
	return nil
}

// ClearTrash 清空整个回收站。
func (s *WorkbenchService) ClearTrash() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	removed, err := s.store.ClearTrash()
	if err != nil {
		return err
	}
	if removed > 0 {
		s.addActivityLocked(model.ActivityEntry{
			Actor: model.ActorMe, SourceClientKey: "manual", Action: "purge",
			TargetKind: "system", TargetName: "清空回收站",
			Summary: fmt.Sprintf("清空了回收站中的 %d 条记录（电脑原文件未受影响）", removed),
		})
		s.cleanupOrphanIconsLocked()
	}
	s.scheduleChangedLocked()
	return nil
}

// ClearActivity 清空全部动态记录。
func (s *WorkbenchService) ClearActivity() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	if err := s.store.ClearActivities(); err != nil {
		return err
	}
	s.scheduleChangedLocked()
	return nil
}

// UndoLast 撤销最近一次数据变更（最多保留 20 步）。
func (s *WorkbenchService) UndoLast() (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return false, err
	}
	if len(s.undoStack) == 0 {
		return false, nil
	}
	snap := s.undoStack[len(s.undoStack)-1]
	s.undoStack = s.undoStack[:len(s.undoStack)-1]
	if err := s.store.RestoreState(snap); err != nil {
		return false, fmt.Errorf("撤销失败：%w", err)
	}
	s.scheduleChangedLocked()
	return true, nil
}

// ExportData 导出可用于跨机迁移的 JSON 数据（仅活动目录与产物；图标转 data URL）。
func (s *WorkbenchService) ExportData(includeEnv bool) (model.ExportDataFile, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.ExportDataFile{}, err
	}
	folders, err := s.store.Folders()
	if err != nil {
		return model.ExportDataFile{}, err
	}
	activeFolderIDs := map[string]bool{}
	outFolders := make([]model.Folder, 0, len(folders))
	for _, f := range folders {
		if f.DeletedAt != nil {
			continue
		}
		activeFolderIDs[f.ID] = true
		outFolders = append(outFolders, copyFolderWithResolvedIcon(f, s.convertIconLocked))
	}
	details, err := s.store.ItemsDetailed()
	if err != nil {
		return model.ExportDataFile{}, err
	}
	outItems := make([]model.ExportItem, 0, len(details))
	for _, d := range details {
		if d.DeletedAt != nil {
			continue
		}
		if d.FolderID != nil && !activeFolderIDs[*d.FolderID] {
			continue
		}
		item := model.BuildExportItem(d, includeEnv)
		item.Icon = s.convertIconLocked(item.Icon)
		outItems = append(outItems, item)
	}
	return model.ExportDataFile{
		App:        "ai-artifact-workbench",
		Version:    1,
		ExportedAt: time.Now().UnixMilli(),
		Folders:    outFolders,
		Items:      outItems,
	}, nil
}

// PreviewImport 清洗导入内容并与当前数据对比，返回新增/更新/跳过统计。
func (s *WorkbenchService) PreviewImport(parsed any) (model.ImportPreviewSummary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.ImportPreviewSummary{}, err
	}
	incoming, err := model.NormalizeImportPayload(parsed)
	if err != nil {
		return model.ImportPreviewSummary{}, err
	}
	folders, err := s.store.Folders()
	if err != nil {
		return model.ImportPreviewSummary{}, err
	}
	details, err := s.store.ItemsDetailed()
	if err != nil {
		return model.ImportPreviewSummary{}, err
	}
	return model.ComputeImportPreview(folders, details, incoming), nil
}

func (s *WorkbenchService) prepareIncomingIconsLocked(incoming *model.NormalizedImport, current []model.ItemDetail, mode string) error {
	for i := range incoming.Folders {
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(incoming.Folders[i].Icon)), "data:image/") {
			stored, err := s.storeIconInputLocked(incoming.Folders[i].Icon)
			if err != nil {
				return fmt.Errorf("目录「%s」的自定义图标无法导入：%v", incoming.Folders[i].Name, err)
			}
			incoming.Folders[i].Icon = stored
		}
	}
	existingIDs := map[string]bool{}
	existingFilePaths := map[string]bool{}
	if mode == "merge" {
		for _, d := range current {
			if d.DeletedAt != nil {
				continue
			}
			existingIDs[d.ID] = true
			if d.Kind == model.KindFile && d.FilePath != "" {
				existingFilePaths[model.PathKey(d.FilePath)] = true
			}
		}
	}
	for i := range incoming.Details {
		d := &incoming.Details[i]
		icon := strings.TrimSpace(d.Icon)
		if strings.HasPrefix(strings.ToLower(icon), "data:image/") {
			stored, err := s.storeIconInputLocked(icon)
			if err != nil {
				return fmt.Errorf("产物「%s」的自定义图标无法导入：%v", d.Name, err)
			}
			d.Icon = stored
			continue
		}
		// 仅对合并导入时新登记的文件类产物自动读取系统原始图标，已有记录保持原状。
		isExisting := mode == "merge" && (existingIDs[d.ID] || (d.Kind == model.KindFile && d.FilePath != "" && existingFilePaths[model.PathKey(d.FilePath)]))
		if !isExisting && d.Kind == model.KindFile && !syswin.IsStoredIconPath(icon) && strings.TrimSpace(d.FilePath) != "" {
			if stored := s.autoIconForFileLocked(d.FilePath); stored != "" {
				d.Icon = stored
			}
		}
	}
	return nil
}

// ImportData 执行导入：merge 合并更新，replace 先自动备份再整体替换。
func (s *WorkbenchService) ImportData(parsed any, mode string) (model.ImportSummary, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return model.ImportSummary{}, err
	}
	if mode != "merge" && mode != "replace" {
		return model.ImportSummary{}, errors.New("不支持的导入方式，请选择合并导入或替换导入。")
	}
	incoming, err := model.NormalizeImportPayload(parsed)
	if err != nil {
		return model.ImportSummary{}, err
	}
	currentFolders, _ := s.store.Folders()
	currentDetails, _ := s.store.ItemsDetailed()
	if err := s.prepareIncomingIconsLocked(&incoming, currentDetails, mode); err != nil {
		return model.ImportSummary{}, err
	}
	preview := model.ComputeImportPreview(currentFolders, currentDetails, incoming)
	s.pushUndoLocked()
	summary := model.ImportSummary{
		AddFolders: preview.AddFolders, AddItems: preview.AddItems, UpdateItems: preview.UpdateItems,
		Skipped: preview.Skipped, TotalFolders: preview.TotalFolders, TotalItems: preview.TotalItems,
	}
	if mode == "merge" {
		if err := s.store.ImportMerge(incoming); err != nil {
			return model.ImportSummary{}, err
		}
		summary.Message = fmt.Sprintf("已合并导入：新增 %d 个目录、%d 项产物，更新 %d 项已有记录", summary.AddFolders, summary.AddItems, summary.UpdateItems)
		if summary.Skipped > 0 {
			summary.Message += fmt.Sprintf("，跳过 %d 条无效记录", summary.Skipped)
		}
	} else {
		if _, err := s.store.BackupTo(s.dataDir, config.PreImportPrefix, time.Now()); err != nil {
			return model.ImportSummary{}, fmt.Errorf("替换导入前自动备份失败，未执行导入：%v", err)
		}
		totalFolders := incoming.TotalFolders
		totalItems := incoming.TotalItems
		if err := s.store.ImportReplace(incoming); err != nil {
			return model.ImportSummary{}, err
		}
		summary.AddFolders = totalFolders
		summary.AddItems = totalItems
		summary.UpdateItems = 0
		summary.Message = fmt.Sprintf("已替换全部数据：共 %d 个目录、%d 项产物", totalFolders, totalItems)
		if summary.Skipped > 0 {
			summary.Message += fmt.Sprintf("，跳过 %d 条无效记录", summary.Skipped)
		}
	}
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorMe, SourceClientKey: "manual", Action: "import",
		TargetKind: "system", TargetName: "导入数据",
		Summary: fmt.Sprintf("导入数据：%s", summary.Message),
	})
	if mode == "replace" {
		s.cleanupOrphanIconsLocked()
	}
	s.scheduleChangedLocked()
	return summary, nil
}

var _ = syswin.IsStoredIconPath
