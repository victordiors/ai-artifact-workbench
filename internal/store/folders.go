package store

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"strings"

	"github.com/google/uuid"

	"ai-artifact-workbench/internal/model"
)

// Folders 返回全部目录（含回收站）。
func (s *Store) Folders() ([]model.Folder, error) {
	return s.listFolders()
}

// FolderByID 返回指定目录（含回收站）。
func (s *Store) FolderByID(id string) (*model.Folder, error) {
	row := s.db.QueryRow(`SELECT id, parent_id, name, icon, color, linked_directory_path, sort_order,
		created_at, updated_at, deleted_at, deletion_batch_id, original_parent_id, original_path_snapshot
		FROM folders WHERE id = ?`, id)
	var f model.Folder
	var parentID, batchID, originalParent sql.NullString
	var deletedAt sql.NullInt64
	err := row.Scan(&f.ID, &parentID, &f.Name, &f.Icon, &f.IconColor, &f.LinkedPath, &f.SortOrder,
		&f.CreatedAt, &f.UpdatedAt, &deletedAt, &batchID, &originalParent, &f.OriginalPathSnapshot)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("读取目录失败：%w", err)
	}
	if parentID.Valid {
		v := parentID.String
		f.ParentID = &v
	}
	if deletedAt.Valid {
		v := deletedAt.Int64
		f.DeletedAt = &v
	}
	if batchID.Valid {
		v := batchID.String
		f.DeletionBatchID = &v
	}
	if originalParent.Valid {
		v := originalParent.String
		f.OriginalParentID = &v
	}
	return &f, nil
}

func assertActiveFolderTx(tx queryRower, folderID *string) error {
	if folderID == nil {
		return nil
	}
	var deleted sql.NullInt64
	err := tx.QueryRow("SELECT deleted_at FROM folders WHERE id = ?", *folderID).Scan(&deleted)
	if errors.Is(err, sql.ErrNoRows) || (err == nil && deleted.Valid) {
		return errors.New("所选归属目录不存在或已在回收站中，请重新选择目录。")
	}
	if err != nil {
		return fmt.Errorf("读取目录失败：%w", err)
	}
	return nil
}

func assertNoSiblingFolderConflict(q queryRower, name string, parentID *string, excludeID string) error {
	var count int
	var err error
	if parentID == nil {
		err = q.QueryRow(`SELECT COUNT(*) FROM folders WHERE deleted_at IS NULL AND parent_id IS NULL
			AND id <> ? AND name = ? COLLATE NOCASE`, excludeID, name).Scan(&count)
	} else {
		err = q.QueryRow(`SELECT COUNT(*) FROM folders WHERE deleted_at IS NULL AND parent_id = ?
			AND id <> ? AND name = ? COLLATE NOCASE`, *parentID, excludeID, name).Scan(&count)
	}
	if err != nil {
		return fmt.Errorf("检查目录重名失败：%w", err)
	}
	if count > 0 {
		return fmt.Errorf("同级目录下已存在名为「%s」的目录，请换一个名称。", name)
	}
	return nil
}

func validateLinkedPath(linkedPath string) error {
	if linkedPath == "" {
		return nil
	}
	info, err := os.Stat(linkedPath)
	if err != nil || !info.IsDir() {
		return fmt.Errorf("关联的项目目录不存在：%s", linkedPath)
	}
	return nil
}

// CreateFolder 新建目录并校验同级重名、父目录与关联路径。
func (s *Store) CreateFolder(input model.FolderInput) (model.Folder, error) {
	return s.createFolder(input, true)
}

// CreateFolderAllowingMissingLinkedPath 新建目录；关联路径在磁盘上不存在时仅保留不拦截（供 AI 推送目录使用）。
func (s *Store) CreateFolderAllowingMissingLinkedPath(input model.FolderInput) (model.Folder, error) {
	return s.createFolder(input, false)
}

func (s *Store) createFolder(input model.FolderInput, validateLinked bool) (model.Folder, error) {
	name := strings.TrimSpace(input.Name)
	if err := model.ValidateFolderName(name); err != nil {
		return model.Folder{}, err
	}
	linkedPath := ""
	if input.LinkedPath != nil {
		linkedPath = model.NormalizeWindowsPath(*input.LinkedPath)
	}
	if validateLinked {
		if err := validateLinkedPath(linkedPath); err != nil {
			return model.Folder{}, err
		}
	}
	icon := "folder"
	if input.Icon != nil && strings.TrimSpace(*input.Icon) != "" {
		icon = strings.TrimSpace(*input.Icon)
	}
	iconColor := "#0B7268"
	if input.IconColor != nil && strings.TrimSpace(*input.IconColor) != "" {
		iconColor = strings.TrimSpace(*input.IconColor)
	}
	var created model.Folder
	err := s.withTx(func(tx *sql.Tx) error {
		if err := assertActiveFolderTx(tx, input.ParentID); err != nil {
			return err
		}
		if err := assertNoSiblingFolderConflict(tx, name, input.ParentID, ""); err != nil {
			return err
		}
		var maxOrder sql.NullInt64
		var err error
		if input.ParentID == nil {
			err = tx.QueryRow(`SELECT MAX(sort_order) FROM folders WHERE deleted_at IS NULL AND parent_id IS NULL`).Scan(&maxOrder)
		} else {
			err = tx.QueryRow(`SELECT MAX(sort_order) FROM folders WHERE deleted_at IS NULL AND parent_id = ?`, *input.ParentID).Scan(&maxOrder)
		}
		if err != nil {
			return fmt.Errorf("读取目录排序失败：%w", err)
		}
		sortOrder := 1000
		if maxOrder.Valid {
			sortOrder = int(maxOrder.Int64) + 1000
		}
		now := s.nowMillis()
		created = model.Folder{
			ID:         uuid.NewString(),
			ParentID:   input.ParentID,
			Name:       name,
			Icon:       icon,
			IconColor:  iconColor,
			LinkedPath: linkedPath,
			SortOrder:  sortOrder,
			CreatedAt:  now,
			UpdatedAt:  now,
		}
		_, err = tx.Exec(`INSERT INTO folders(id, parent_id, name, icon, color, linked_directory_path, sort_order, created_at, updated_at)
			VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			created.ID, created.ParentID, created.Name, created.Icon, created.IconColor, created.LinkedPath,
			created.SortOrder, created.CreatedAt, created.UpdatedAt)
		if err != nil {
			return fmt.Errorf("保存目录失败：%w", err)
		}
		return nil
	})
	if err != nil {
		return model.Folder{}, err
	}
	return created, nil
}

// UpdateFolder 修改目录资料。
func (s *Store) UpdateFolder(id string, patch model.FolderPatch) (model.Folder, error) {
	folders, err := s.Folders()
	if err != nil {
		return model.Folder{}, err
	}
	var current *model.Folder
	for i := range folders {
		if folders[i].ID == id && folders[i].DeletedAt == nil {
			current = &folders[i]
			break
		}
	}
	if current == nil {
		return model.Folder{}, errors.New("未找到该目录，可能已被移入回收站。")
	}
	name := current.Name
	if patch.Name != nil {
		name = strings.TrimSpace(*patch.Name)
	}
	if err := model.ValidateFolderName(name); err != nil {
		return model.Folder{}, err
	}
	parentID := current.ParentID
	if patch.ParentID != nil {
		pid := strings.TrimSpace(*patch.ParentID)
		if pid == "" {
			parentID = nil
		} else {
			parentID = &pid
		}
		if parentID != nil && (parentID == nil || *parentID == id || containsString(collectDescendantIDs(folders, id), *parentID)) {
			return model.Folder{}, errors.New("不能移动到自身或下级目录中。")
		}
	}
	linkedPath := current.LinkedPath
	if patch.LinkedPath != nil {
		linkedPath = model.NormalizeWindowsPath(*patch.LinkedPath)
		if err := validateLinkedPath(linkedPath); err != nil {
			return model.Folder{}, err
		}
	}
	icon := current.Icon
	if patch.Icon != nil && strings.TrimSpace(*patch.Icon) != "" {
		icon = strings.TrimSpace(*patch.Icon)
	}
	iconColor := current.IconColor
	if patch.IconColor != nil && strings.TrimSpace(*patch.IconColor) != "" {
		iconColor = strings.TrimSpace(*patch.IconColor)
	}
	updated := *current
	updated.Name = name
	updated.ParentID = parentID
	updated.LinkedPath = linkedPath
	updated.Icon = icon
	updated.IconColor = iconColor
	updated.UpdatedAt = s.nowMillis()
	err = s.withTx(func(tx *sql.Tx) error {
		if err := assertActiveFolderTx(tx, parentID); err != nil {
			return err
		}
		if err := assertNoSiblingFolderConflict(tx, name, parentID, id); err != nil {
			return err
		}
		_, err := tx.Exec(`UPDATE folders SET parent_id = ?, name = ?, icon = ?, color = ?, linked_directory_path = ?, updated_at = ? WHERE id = ?`,
			updated.ParentID, updated.Name, updated.Icon, updated.IconColor, updated.LinkedPath, updated.UpdatedAt, id)
		if err != nil {
			return fmt.Errorf("保存目录失败：%w", err)
		}
		return nil
	})
	if err != nil {
		return model.Folder{}, err
	}
	return updated, nil
}

func containsString(list []string, target string) bool {
	for _, v := range list {
		if v == target {
			return true
		}
	}
	return false
}

// CanMoveFolder 判断目录能否移动到目标父目录。
func CanMoveFolder(folders []model.Folder, id string, newParentID *string) bool {
	if newParentID == nil {
		return true
	}
	if *newParentID == id {
		return false
	}
	return !containsString(collectDescendantIDs(folders, id), *newParentID)
}

// MoveFolder 移动目录到新父级，可选指定同级位置。
func (s *Store) MoveFolder(id string, newParentID *string, position *int) error {
	folders, err := s.Folders()
	if err != nil {
		return err
	}
	var folder *model.Folder
	for i := range folders {
		if folders[i].ID == id && folders[i].DeletedAt == nil {
			folder = &folders[i]
			break
		}
	}
	if folder == nil {
		return errors.New("未找到要移动的目录。")
	}
	if !CanMoveFolder(folders, id, newParentID) {
		return errors.New("不能移动到自身或下级目录中。")
	}
	sameParent := (folder.ParentID == nil && newParentID == nil) || (folder.ParentID != nil && newParentID != nil && *folder.ParentID == *newParentID)
	if sameParent && position == nil {
		return nil
	}
	return s.withTx(func(tx *sql.Tx) error {
		if err := assertActiveFolderTx(tx, newParentID); err != nil {
			return err
		}
		if err := assertNoSiblingFolderConflict(tx, folder.Name, newParentID, id); err != nil {
			return err
		}
		sortOrder := folder.SortOrder
		if position != nil {
			sortOrder = *position
		} else {
			var maxOrder sql.NullInt64
			var err error
			if newParentID == nil {
				err = tx.QueryRow(`SELECT MAX(sort_order) FROM folders WHERE deleted_at IS NULL AND parent_id IS NULL AND id <> ?`, id).Scan(&maxOrder)
			} else {
				err = tx.QueryRow(`SELECT MAX(sort_order) FROM folders WHERE deleted_at IS NULL AND parent_id = ? AND id <> ?`, *newParentID, id).Scan(&maxOrder)
			}
			if err != nil {
				return fmt.Errorf("读取目录排序失败：%w", err)
			}
			sortOrder = 1000
			if maxOrder.Valid {
				sortOrder = int(maxOrder.Int64) + 1000
			}
		}
		_, err := tx.Exec(`UPDATE folders SET parent_id = ?, sort_order = ?, updated_at = ? WHERE id = ?`,
			newParentID, sortOrder, s.nowMillis(), id)
		if err != nil {
			return fmt.Errorf("移动目录失败：%w", err)
		}
		return nil
	})
}

// ReorderFolder 在同级目录中上移或下移一位。
func (s *Store) ReorderFolder(id string, direction string) error {
	folders, err := s.Folders()
	if err != nil {
		return err
	}
	var target *model.Folder
	for i := range folders {
		if folders[i].ID == id && folders[i].DeletedAt == nil {
			target = &folders[i]
			break
		}
	}
	if target == nil {
		return nil
	}
	siblings := []model.Folder{}
	for _, f := range folders {
		if f.DeletedAt != nil {
			continue
		}
		same := (f.ParentID == nil && target.ParentID == nil) || (f.ParentID != nil && target.ParentID != nil && *f.ParentID == *target.ParentID)
		if same {
			siblings = append(siblings, f)
		}
	}
	idx := -1
	for i, f := range siblings {
		if f.ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return nil
	}
	swapWith := -1
	if direction == "up" {
		swapWith = idx - 1
	} else {
		swapWith = idx + 1
	}
	if swapWith < 0 || swapWith >= len(siblings) {
		return nil
	}
	siblings[idx], siblings[swapWith] = siblings[swapWith], siblings[idx]
	return s.withTx(func(tx *sql.Tx) error {
		for i, f := range siblings {
			if _, err := tx.Exec(`UPDATE folders SET sort_order = ?, updated_at = ? WHERE id = ?`,
				(i+1)*1000, s.nowMillis(), f.ID); err != nil {
				return fmt.Errorf("调整目录顺序失败：%w", err)
			}
		}
		return nil
	})
}

// TrashFolder 将目录及其所有后代目录、其中条目一并软删到同一批次。
func (s *Store) TrashFolder(id string) (model.TrashResult, error) {
	return s.trashFolder(id, "")
}

func (s *Store) trashFolder(id, reason string) (model.TrashResult, error) {
	folders, err := s.Folders()
	if err != nil {
		return model.TrashResult{}, err
	}
	var folder *model.Folder
	for i := range folders {
		if folders[i].ID == id && folders[i].DeletedAt == nil {
			folder = &folders[i]
			break
		}
	}
	if folder == nil {
		return model.TrashResult{}, errors.New("未找到要移入回收站的目录。")
	}
	descendants := collectDescendantIDs(folders, id)
	folderIDs := append([]string{id}, descendants...)
	idSet := map[string]bool{}
	for _, fid := range folderIDs {
		idSet[fid] = true
	}
	now := s.nowMillis()
	batchID := fmt.Sprintf("batch-%d-%s", now, uuid.NewString()[:8])
	result := model.TrashResult{BatchID: batchID}
	err = s.withTx(func(tx *sql.Tx) error {
		for _, fid := range folderIDs {
			fullPath := folderFullPath(folders, &fid)
			res, err := tx.Exec(`UPDATE folders SET deleted_at = ?, deletion_batch_id = ?, original_parent_id = parent_id,
				original_path_snapshot = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`,
				now, batchID, fullPath, now, fid)
			if err != nil {
				return fmt.Errorf("移入回收站失败：%w", err)
			}
			if n, _ := res.RowsAffected(); n > 0 {
				result.Count++
			}
		}
		items, err := listItemsTx(tx)
		if err != nil {
			return err
		}
		for _, d := range items {
			if d.DeletedAt != nil || d.FolderID == nil || !idSet[*d.FolderID] {
				continue
			}
			if _, err := tx.Exec(`UPDATE items SET deleted_at = ?, deletion_batch_id = ?, original_folder_id = folder_id,
				original_folder_path_snapshot = ?, updated_at = ? WHERE id = ?`,
				now, batchID, folderFullPath(folders, d.FolderID), now, d.ID); err != nil {
				return fmt.Errorf("移入回收站失败：%w", err)
			}
			result.Count++
		}
		return nil
	})
	if err != nil {
		return model.TrashResult{}, err
	}
	return result, nil
}

type queryAller interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

func listItemsTx(tx *sql.Tx) ([]model.ItemDetail, error) {
	rows, err := tx.Query("SELECT " + itemColumns + " FROM items ORDER BY sort_order ASC, created_at ASC, id ASC")
	if err != nil {
		return nil, fmt.Errorf("读取产物数据失败：%w", err)
	}
	defer rows.Close()
	result := []model.ItemDetail{}
	for rows.Next() {
		d, err := scanItemDetailRow(rows)
		if err != nil {
			return nil, fmt.Errorf("读取产物数据失败：%w", err)
		}
		result = append(result, d)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("读取产物数据失败：%w", err)
	}
	return result, nil
}
