package store

import (
	"database/sql"
	"fmt"
	"sort"

	"ai-artifact-workbench/internal/model"
)

type trashEntity struct {
	id       string
	kind     string // folder | item
	name     string
	batchID  *string
	parentID *string
}

// expandBatchIDs 与前端回收站逻辑保持一致：按选中条目扩展同批次后代，或以批次号整体展开。
func expandBatchIDs(folders []model.Folder, items []model.ItemDetail, ids []string) map[string]bool {
	entities := []trashEntity{}
	for _, f := range folders {
		if f.DeletedAt == nil {
			continue
		}
		parent := f.OriginalParentID
		if parent == nil {
			parent = f.ParentID
		}
		entities = append(entities, trashEntity{id: f.ID, kind: "folder", name: f.Name, batchID: f.DeletionBatchID, parentID: parent})
	}
	for _, d := range items {
		if d.DeletedAt == nil {
			continue
		}
		parent := d.OriginalFolderID
		if parent == nil {
			parent = d.FolderID
		}
		entities = append(entities, trashEntity{id: d.ID, kind: "item", name: d.Name, batchID: d.DeletionBatchID, parentID: parent})
	}
	result := map[string]bool{}
	queue := append([]string{}, ids...)
	for len(queue) > 0 {
		id := queue[0]
		queue = queue[1:]
		if result[id] {
			continue
		}
		result[id] = true
		var direct *trashEntity
		for i := range entities {
			if entities[i].id == id {
				direct = &entities[i]
				break
			}
		}
		if direct != nil && direct.kind == "folder" && direct.batchID != nil {
			for i := range entities {
				e := &entities[i]
				if e.batchID != nil && *e.batchID == *direct.batchID && e.parentID != nil && *e.parentID == id && !result[e.id] {
					queue = append(queue, e.id)
				}
			}
		}
		asBatch := false
		for i := range entities {
			if entities[i].batchID != nil && *entities[i].batchID == id {
				asBatch = true
				break
			}
		}
		if asBatch {
			for i := range entities {
				e := &entities[i]
				if e.batchID != nil && *e.batchID == id && !result[e.id] {
					queue = append(queue, e.id)
				}
			}
		}
	}
	return result
}

// TrashEntries 返回回收站相关条目（供恢复/清理内部使用）。
func (s *Store) ExpandTrashIDs(ids []string) (map[string]bool, error) {
	folders, err := s.Folders()
	if err != nil {
		return nil, err
	}
	items, err := s.listItemsRaw()
	if err != nil {
		return nil, err
	}
	return expandBatchIDs(folders, items, ids), nil
}

// RestoreTrashEntries 从回收站恢复选中的条目与目录，父缺失回根、同级重名自动改名。
func (s *Store) RestoreTrashEntries(ids []string) (model.RestoreResult, error) {
	result := model.RestoreResult{
		Messages:    []string{},
		Renamed:     []model.RenamedEntry{},
		MovedToRoot: []string{},
	}
	folders, err := s.Folders()
	if err != nil {
		return result, err
	}
	items, err := s.listItemsRaw()
	if err != nil {
		return result, err
	}
	targetIDs := expandBatchIDs(folders, items, ids)
	now := s.nowMillis()

	folderByID := map[string]*model.Folder{}
	for i := range folders {
		folderByID[folders[i].ID] = &folders[i]
	}
	itemByID := map[string]*model.ItemDetail{}
	for i := range items {
		itemByID[items[i].ID] = &items[i]
	}

	selectedFolders := []model.Folder{}
	for _, f := range folders {
		if f.DeletedAt != nil && targetIDs[f.ID] {
			selectedFolders = append(selectedFolders, f)
		}
	}
	selectedFolders = sortFoldersByDepth(selectedFolders)

	err = s.withTx(func(tx *sql.Tx) error {
		for _, folder := range selectedFolders {
			originalParent := folder.OriginalParentID
			if originalParent == nil {
				originalParent = folder.ParentID
			}
			var targetParent *string
			if originalParent != nil {
				parent := folderByID[*originalParent]
				parentActive := parent != nil && parent.DeletedAt == nil
				if !parentActive {
					result.MovedToRoot = append(result.MovedToRoot, folder.Name)
					result.Messages = append(result.Messages, fmt.Sprintf("目录「%s」的父目录不在原位置，已恢复到根级目录", folder.Name))
				} else {
					pid := *originalParent
					targetParent = &pid
				}
			}
			taken := []string{}
			for _, other := range folderByID {
				if other.ID == folder.ID || other.DeletedAt != nil {
					continue
				}
				sameParent := (other.ParentID == nil && targetParent == nil) || (other.ParentID != nil && targetParent != nil && *other.ParentID == *targetParent)
				if sameParent {
					taken = append(taken, other.Name)
				}
			}
			finalName := model.UniqueSiblingName(folder.Name, taken)
			if finalName != folder.Name {
				result.Renamed = append(result.Renamed, model.RenamedEntry{From: folder.Name, To: finalName})
				result.Messages = append(result.Messages, fmt.Sprintf("同级已有同名目录，「%s」已改名为「%s」", folder.Name, finalName))
			}
			if _, err := tx.Exec(`UPDATE folders SET name = ?, parent_id = ?, deleted_at = NULL, deletion_batch_id = NULL,
				original_parent_id = NULL, original_path_snapshot = '', updated_at = ? WHERE id = ?`,
				finalName, targetParent, now, folder.ID); err != nil {
				return fmt.Errorf("恢复目录失败：%w", err)
			}
			updated := folderByID[folder.ID]
			updated.Name = finalName
			updated.ParentID = targetParent
			updated.DeletedAt = nil
			updated.DeletionBatchID = nil
			updated.OriginalParentID = nil
			updated.OriginalPathSnapshot = ""
			updated.UpdatedAt = now
			result.RestoredCount++
		}

		for i := range items {
			item := &items[i]
			if item.DeletedAt == nil || !targetIDs[item.ID] {
				continue
			}
			originalFolder := item.OriginalFolderID
			if originalFolder == nil {
				originalFolder = item.FolderID
			}
			var targetFolder *string
			if originalFolder != nil {
				folder := folderByID[*originalFolder]
				if folder != nil && folder.DeletedAt == nil {
					fid := *originalFolder
					targetFolder = &fid
				} else {
					result.MovedToRoot = append(result.MovedToRoot, item.Name)
					result.Messages = append(result.Messages, fmt.Sprintf("「%s」的原所属目录不在原位置，已恢复到根级目录", item.Name))
				}
			}
			taken := []string{}
			for _, other := range itemByID {
				if other.ID == item.ID || other.DeletedAt != nil {
					continue
				}
				sameFolder := (other.FolderID == nil && targetFolder == nil) || (other.FolderID != nil && targetFolder != nil && *other.FolderID == *targetFolder)
				if sameFolder {
					taken = append(taken, other.Name)
				}
			}
			finalName := model.UniqueSiblingName(item.Name, taken)
			if finalName != item.Name {
				result.Renamed = append(result.Renamed, model.RenamedEntry{From: item.Name, To: finalName})
				result.Messages = append(result.Messages, fmt.Sprintf("同级已有同名记录，「%s」已改名为「%s」", item.Name, finalName))
			}
			if _, err := tx.Exec(`UPDATE items SET name = ?, folder_id = ?, deleted_at = NULL, deletion_batch_id = NULL,
				original_folder_id = NULL, original_folder_path_snapshot = '', updated_at = ? WHERE id = ?`,
				finalName, targetFolder, now, item.ID); err != nil {
				return fmt.Errorf("恢复产物记录失败：%w", err)
			}
			item.Name = finalName
			item.FolderID = targetFolder
			item.DeletedAt = nil
			item.DeletionBatchID = nil
			item.OriginalFolderID = nil
			item.OriginalFolderPathSnapshot = ""
			item.UpdatedAt = now
			result.RestoredCount++
		}
		return nil
	})
	if err != nil {
		return model.RestoreResult{}, err
	}
	return result, nil
}

// PurgeTrashEntries 彻底移除回收站中的数据库记录，绝不删除磁盘原文件。
func (s *Store) PurgeTrashEntries(ids []string) (int, error) {
	folders, err := s.Folders()
	if err != nil {
		return 0, err
	}
	items, err := s.listItemsRaw()
	if err != nil {
		return 0, err
	}
	targetIDs := expandBatchIDs(folders, items, ids)
	return s.purgeInternal(folders, items, targetIDs)
}

// ClearTrash 清空回收站中的全部数据库记录，绝不删除磁盘原文件。
func (s *Store) ClearTrash() (int, error) {
	folders, err := s.Folders()
	if err != nil {
		return 0, err
	}
	items, err := s.listItemsRaw()
	if err != nil {
		return 0, err
	}
	targetIDs := map[string]bool{}
	for _, f := range folders {
		if f.DeletedAt != nil {
			targetIDs[f.ID] = true
		}
	}
	for _, d := range items {
		if d.DeletedAt != nil {
			targetIDs[d.ID] = true
		}
	}
	return s.purgeInternal(folders, items, targetIDs)
}

func (s *Store) purgeInternal(folders []model.Folder, items []model.ItemDetail, targetIDs map[string]bool) (int, error) {
	removed := 0
	deletedFolderIDs := []string{}
	for _, f := range folders {
		if f.DeletedAt != nil && targetIDs[f.ID] {
			deletedFolderIDs = append(deletedFolderIDs, f.ID)
		}
	}
	// 先删除条目，再按深度从深到浅删除目录，避免外键冲突。
	err := s.withTx(func(tx *sql.Tx) error {
		for _, d := range items {
			if d.DeletedAt != nil && targetIDs[d.ID] {
				res, err := tx.Exec("DELETE FROM items WHERE id = ? AND deleted_at IS NOT NULL", d.ID)
				if err != nil {
					return fmt.Errorf("彻底移除记录失败：%w", err)
				}
				if n, _ := res.RowsAffected(); n > 0 {
					removed++
				}
			}
		}
		sorted := sortFoldersByDepth(folders)
		sort.SliceStable(sorted, func(i, j int) bool {
			return depthOf(folders, sorted[i].ID) > depthOf(folders, sorted[j].ID)
		})
		_ = deletedFolderIDs
		for _, f := range sorted {
			if f.DeletedAt == nil || !targetIDs[f.ID] {
				continue
			}
			// 清除仍引用该目录的剩余条目归属（含不在本次清理批次内的回收站条目），避免外键冲突。
			if _, err := tx.Exec("UPDATE items SET folder_id = NULL WHERE folder_id = ?", f.ID); err != nil {
				return fmt.Errorf("清理目录引用失败：%w", err)
			}
			// 仍引用该目录的子目录（可能位于其他回收站批次）解除当前父级引用，保留原父级快照以便恢复时识别父缺失。
			if _, err := tx.Exec("UPDATE folders SET parent_id = NULL WHERE parent_id = ?", f.ID); err != nil {
				return fmt.Errorf("清理子目录引用失败：%w", err)
			}
			res, err := tx.Exec("DELETE FROM folders WHERE id = ? AND deleted_at IS NOT NULL", f.ID)
			if err != nil {
				return fmt.Errorf("彻底移除目录记录失败：%w", err)
			}
			if n, _ := res.RowsAffected(); n > 0 {
				removed++
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return removed, nil
}

func depthOf(folders []model.Folder, id string) int {
	byID := map[string]model.Folder{}
	for _, f := range folders {
		byID[f.ID] = f
	}
	depth := 0
	current, ok := byID[id]
	seen := map[string]bool{id: true}
	for ok && current.ParentID != nil {
		if seen[*current.ParentID] {
			break
		}
		seen[*current.ParentID] = true
		parent, found := byID[*current.ParentID]
		if !found {
			break
		}
		depth++
		current = parent
	}
	return depth
}
