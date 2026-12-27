package store

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"

	"ai-artifact-workbench/internal/model"
)

// TrashRecords 把指定的产物与目录（含目录的全部子目录与产物）移入同一个回收站批次。
func (s *Store) TrashRecords(itemIDs, folderIDs []string) (batchID string, trashedItems int, trashedFolders int, err error) {
	folders, err := s.Folders()
	if err != nil {
		return "", 0, 0, err
	}
	items, err := s.listItemsRaw()
	if err != nil {
		return "", 0, 0, err
	}
	folderByID := map[string]*model.Folder{}
	for i := range folders {
		folderByID[folders[i].ID] = &folders[i]
	}
	// 目标目录集合（含后代目录），仅包含当前活动目录。
	targetFolderSet := map[string]bool{}
	var addFolderTree func(id string)
	addFolderTree = func(id string) {
		if targetFolderSet[id] {
			return
		}
		f, ok := folderByID[id]
		if !ok || f.DeletedAt != nil {
			return
		}
		targetFolderSet[id] = true
		for _, child := range folders {
			if child.DeletedAt == nil && child.ParentID != nil && *child.ParentID == id {
				addFolderTree(child.ID)
			}
		}
	}
	for _, fid := range folderIDs {
		fid = strings.TrimSpace(fid)
		if fid != "" {
			addFolderTree(fid)
		}
	}
	// 待软删目录按父在前、子在后排序，保证 original_path_snapshot 计算稳定。
	targetFolders := []model.Folder{}
	for _, f := range folders {
		if f.DeletedAt == nil && targetFolderSet[f.ID] {
			targetFolders = append(targetFolders, f)
		}
	}
	targetFolders = sortFoldersByDepth(targetFolders)

	// 目标条目：直接选中的活动条目 + 位于目标目录集合内的活动条目。
	seen := map[string]bool{}
	targetItems := []model.ItemDetail{}
	for _, d := range items {
		if d.DeletedAt != nil || seen[d.ID] {
			continue
		}
		direct := false
		for _, id := range itemIDs {
			if strings.TrimSpace(id) == d.ID {
				direct = true
				break
			}
		}
		inFolder := d.FolderID != nil && targetFolderSet[*d.FolderID]
		if direct || inFolder {
			seen[d.ID] = true
			targetItems = append(targetItems, d)
		}
	}
	if len(targetFolders) == 0 && len(targetItems) == 0 {
		return "", 0, 0, nil
	}
	now := s.nowMillis()
	batchID = fmt.Sprintf("batch-%d-%s", now, uuid.NewString()[:8])
	err = s.withTx(func(tx *sql.Tx) error {
		for _, f := range targetFolders {
			fid := f.ID
			fullPath := folderFullPath(folders, &fid)
			res, execErr := tx.Exec(`UPDATE folders SET deleted_at = ?, deletion_batch_id = ?, original_parent_id = parent_id,
				original_path_snapshot = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
				now, batchID, fullPath, now, f.ID)
			if execErr != nil {
				return fmt.Errorf("移入回收站失败：%w", execErr)
			}
			if n, _ := res.RowsAffected(); n > 0 {
				trashedFolders++
			}
		}
		for _, d := range targetItems {
			res, execErr := tx.Exec(`UPDATE items SET deleted_at = ?, deletion_batch_id = ?, original_folder_id = folder_id,
				original_folder_path_snapshot = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
				now, batchID, folderFullPath(folders, d.FolderID), now, d.ID)
			if execErr != nil {
				return fmt.Errorf("移入回收站失败：%w", execErr)
			}
			if n, _ := res.RowsAffected(); n > 0 {
				trashedItems++
			}
		}
		return nil
	})
	if err != nil {
		return "", 0, 0, err
	}
	return batchID, trashedItems, trashedFolders, nil
}

// FindActiveItemByExternalID 按来源客户端与外部幂等键查找活动产物。
func (s *Store) FindActiveItemByExternalID(clientKey, externalID string) (*model.ItemDetail, error) {
	clientKey = strings.TrimSpace(clientKey)
	externalID = strings.TrimSpace(externalID)
	if externalID == "" {
		return nil, nil
	}
	var id string
	err := s.db.QueryRow(`SELECT id FROM items WHERE source_client = ? AND external_id = ? AND deleted_at IS NULL
		ORDER BY updated_at DESC LIMIT 1`, clientKey, externalID).Scan(&id)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("按外部标识查询产物失败：%w", err)
	}
	return s.getItemByID(s.db, id)
}

// SetItemExternalID 更新产物的外部幂等键。
func (s *Store) SetItemExternalID(id, externalID string) error {
	_, err := s.db.Exec("UPDATE items SET external_id = ? WHERE id = ?", strings.TrimSpace(externalID), id)
	if err != nil {
		return fmt.Errorf("保存外部标识失败：%w", err)
	}
	return nil
}

// SetItemMcpIdentity 记录由 MCP 推送的来源客户端与外部幂等键。
func (s *Store) SetItemMcpIdentity(id, clientKey, externalID string) error {
	clientKey = strings.TrimSpace(clientKey)
	if clientKey == "" {
		clientKey = "other_ai"
	}
	_, err := s.db.Exec(`UPDATE items SET source = ?, source_client = ?,
		external_id = CASE WHEN ? <> '' THEN ? ELSE external_id END WHERE id = ?`,
		model.SourceMCP, clientKey, strings.TrimSpace(externalID), strings.TrimSpace(externalID), id)
	if err != nil {
		return fmt.Errorf("保存推送来源信息失败：%w", err)
	}
	return nil
}

// RunRecordsAll 按开始时间倒序返回最近的运行记录。
func (s *Store) RunRecordsAll(limit int) ([]RunRecord, error) {
	if limit <= 0 {
		limit = 200
	}
	rows, err := s.db.Query("SELECT "+runColumns+" FROM run_history ORDER BY started_at DESC, id DESC LIMIT ?", limit)
	if err != nil {
		return nil, fmt.Errorf("读取运行历史失败：%w", err)
	}
	defer rows.Close()
	result := []RunRecord{}
	for rows.Next() {
		r, err := scanRunRecord(rows)
		if err != nil {
			return nil, fmt.Errorf("读取运行历史失败：%w", err)
		}
		result = append(result, r)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("读取运行历史失败：%w", err)
	}
	return result, nil
}
