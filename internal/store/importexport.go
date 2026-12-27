package store

import (
	"database/sql"
	"fmt"
	"sort"
	"strings"

	"github.com/google/uuid"

	"ai-artifact-workbench/internal/model"
)

// ImportMerge 将导入内容合并到现有数据：目录按 ID 或同级同名复用，条目按 ID 或同路径更新。
func (s *Store) ImportMerge(incoming model.NormalizedImport) error {
	foldersAll, err := s.Folders()
	if err != nil {
		return err
	}
	itemsAll, err := s.listItemsRaw()
	if err != nil {
		return err
	}
	now := s.nowMillis()
	folderMap := map[string]*model.Folder{}
	for i := range foldersAll {
		folderMap[foldersAll[i].ID] = &foldersAll[i]
	}
	itemMap := map[string]*model.ItemDetail{}
	for i := range itemsAll {
		itemMap[itemsAll[i].ID] = &itemsAll[i]
	}
	folderIDMap := map[string]string{}

	return s.withTx(func(tx *sql.Tx) error {
		for _, f := range incoming.Folders {
			var mappedParent *string
			if f.ParentID != nil {
				if mapped, ok := folderIDMap[*f.ParentID]; ok {
					pid := mapped
					mappedParent = &pid
				} else if parent := folderMap[*f.ParentID]; parent != nil && parent.DeletedAt == nil {
					pid := *f.ParentID
					mappedParent = &pid
				}
			}
			var byID *model.Folder
			if existing := folderMap[f.ID]; existing != nil && existing.DeletedAt == nil {
				byID = existing
			}
			var byName *model.Folder
			for _, candidate := range folderMap {
				if candidate.DeletedAt != nil {
					continue
				}
				sameParent := (candidate.ParentID == nil && mappedParent == nil) || (candidate.ParentID != nil && mappedParent != nil && *candidate.ParentID == *mappedParent)
				if sameParent && strings.EqualFold(candidate.Name, f.Name) {
					byName = candidate
					break
				}
			}
			existing := byID
			if existing == nil {
				existing = byName
			}
			if existing != nil {
				folderIDMap[f.ID] = existing.ID
				if f.LinkedPath != "" {
					existing.LinkedPath = f.LinkedPath
				}
				if f.Icon != "" {
					existing.Icon = f.Icon
				}
				if f.IconColor != "" {
					existing.IconColor = f.IconColor
				}
				existing.UpdatedAt = now
				if _, err := tx.Exec(`UPDATE folders SET linked_directory_path = ?, icon = ?, color = ?, updated_at = ? WHERE id = ?`,
					existing.LinkedPath, existing.Icon, existing.IconColor, now, existing.ID); err != nil {
					return fmt.Errorf("合并导入目录失败：%w", err)
				}
				continue
			}
			id := f.ID
			if _, clash := folderMap[id]; clash || strings.TrimSpace(id) == "" {
				id = uuid.NewString()
			}
			created := f
			created.ID = id
			created.ParentID = mappedParent
			created.DeletedAt = nil
			created.DeletionBatchID = nil
			created.UpdatedAt = now
			if created.CreatedAt == 0 {
				created.CreatedAt = now
			}
			if created.Icon == "" {
				created.Icon = "folder"
			}
			if created.IconColor == "" {
				created.IconColor = "#0B7268"
			}
			if _, err := tx.Exec(`INSERT INTO folders(id, parent_id, name, icon, color, linked_directory_path, sort_order, created_at, updated_at)
				VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				created.ID, created.ParentID, created.Name, created.Icon, created.IconColor, created.LinkedPath,
				created.SortOrder, created.CreatedAt, created.UpdatedAt); err != nil {
				return fmt.Errorf("合并导入目录失败：%w", err)
			}
			copied := created
			folderMap[id] = &copied
			folderIDMap[f.ID] = id
		}

		for _, item := range incoming.Details {
			var folderTarget *string
			if item.FolderID != nil {
				fid := *item.FolderID
				if mapped, ok := folderIDMap[fid]; ok {
					fid = mapped
				}
				if folder := folderMap[fid]; folder != nil && folder.DeletedAt == nil {
					target := fid
					folderTarget = &target
				}
			}
			var existing *model.ItemDetail
			if d := itemMap[item.ID]; d != nil && d.DeletedAt == nil {
				existing = d
			}
			if existing == nil && item.Kind == model.KindFile && item.FilePath != "" {
				key := model.PathKey(item.FilePath)
				for _, candidate := range itemMap {
					if candidate.DeletedAt == nil && candidate.Kind == model.KindFile && candidate.FilePath != "" && model.PathKey(candidate.FilePath) == key {
						existing = candidate
						break
					}
				}
			}
			if existing != nil {
				next := item
				next.ID = existing.ID
				next.NumericID = existing.NumericID
				next.FolderID = folderTarget
				next.Env = model.MergeSensitiveEnv(existing.Env, item.Env)
				next.Tags = model.SanitizeTags(item.Tags)
				next.ExternalID = existing.ExternalID
				next.Source = model.SourceImport
				next.SourceClientKey = "import"
				next.DeletedAt = nil
				next.DeletionBatchID = nil
				next.OriginalFolderID = nil
				next.OriginalFolderPathSnapshot = ""
				next.UpdatedAt = now
				if next.CreatedAt == 0 {
					next.CreatedAt = existing.CreatedAt
				}
				if err := updateItemTx(tx, next); err != nil {
					return err
				}
				copied := next
				itemMap[next.ID] = &copied
				continue
			}
			id := item.ID
			if _, clash := itemMap[id]; clash || strings.TrimSpace(id) == "" {
				id = uuid.NewString()
			}
			created := item
			created.ID = id
			created.FolderID = folderTarget
			created.Env = model.SanitizeEnv(item.Env)
			created.Tags = model.SanitizeTags(item.Tags)
			created.Source = model.SourceImport
			created.SourceClientKey = "import"
			created.DeletedAt = nil
			created.DeletionBatchID = nil
			created.OriginalFolderID = nil
			created.OriginalFolderPathSnapshot = ""
			created.UpdatedAt = now
			if created.CreatedAt == 0 {
				created.CreatedAt = now
			}
			if created.Icon == "" {
				created.Icon = model.DefaultIconForSubtype(created.Subtype)
			}
			if created.IconColor == "" {
				created.IconColor = model.DefaultColorForSubtype(created.Subtype)
			}
			if created.SortOrder == 0 {
				created.SortOrder = 1000
			}
			if err := insertItemTx(tx, &created); err != nil {
				return err
			}
			copied := created
			itemMap[created.ID] = &copied
		}
		return nil
	})
}

// ImportReplace 清空现有目录与产物后整体写入导入内容（替换前备份由服务层负责）。
func (s *Store) ImportReplace(incoming model.NormalizedImport) error {
	return s.withTx(func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM items"); err != nil {
			return fmt.Errorf("替换导入失败：%w", err)
		}
		currentFolders, err := listFoldersTx(tx)
		if err != nil {
			return err
		}
		sort.SliceStable(currentFolders, func(i, j int) bool {
			return depthOf(currentFolders, currentFolders[i].ID) > depthOf(currentFolders, currentFolders[j].ID)
		})
		for _, f := range currentFolders {
			if _, err := tx.Exec("DELETE FROM folders WHERE id = ?", f.ID); err != nil {
				return fmt.Errorf("替换导入失败：%w", err)
			}
		}
		now := s.nowMillis()
		finalFolderIDs := map[string]string{}
		seenFolderIDs := map[string]bool{}
		for _, f := range incoming.Folders {
			id := f.ID
			if strings.TrimSpace(id) == "" || seenFolderIDs[id] {
				id = uuid.NewString()
			}
			seenFolderIDs[id] = true
			if _, mapped := finalFolderIDs[f.ID]; !mapped {
				finalFolderIDs[f.ID] = id
			}
		}
		type folderWithFinal struct {
			final   model.Folder
			origKey string
		}
		prepared := make([]folderWithFinal, 0, len(incoming.Folders))
		for _, f := range incoming.Folders {
			finalID := finalFolderIDs[f.ID]
			origKey := f.ID
			if strings.TrimSpace(f.ID) == "" {
				origKey = finalID
			}
			var parent *string
			if f.ParentID != nil {
				if mapped, ok := finalFolderIDs[*f.ParentID]; ok && mapped != finalID {
					pid := mapped
					parent = &pid
				}
			}
			final := f
			final.ID = finalID
			final.ParentID = parent
			final.DeletedAt = nil
			final.DeletionBatchID = nil
			final.OriginalParentID = nil
			final.OriginalPathSnapshot = ""
			if final.Icon == "" {
				final.Icon = "folder"
			}
			if final.IconColor == "" {
				final.IconColor = "#0B7268"
			}
			if final.CreatedAt == 0 {
				final.CreatedAt = now
			}
			final.UpdatedAt = now
			prepared = append(prepared, folderWithFinal{final: final, origKey: origKey})
		}
		// 按父级深度排序，保证先插入父目录再插入子目录。
		depthByName := map[string]int{}
		for i := range prepared {
			depth := 0
			current := prepared[i].final.ParentID
			seen := map[string]bool{prepared[i].final.ID: true}
			for current != nil && !seen[*current] {
				seen[*current] = true
				depth++
				found := false
				for j := range prepared {
					if prepared[j].final.ID == *current {
						current = prepared[j].final.ParentID
						found = true
						break
					}
				}
				if !found {
					break
				}
			}
			depthByName[prepared[i].final.ID] = depth
		}
		sort.SliceStable(prepared, func(i, j int) bool {
			return depthByName[prepared[i].final.ID] < depthByName[prepared[j].final.ID]
		})
		insertedFolderIDs := map[string]bool{}
		for _, pf := range prepared {
			f := pf.final
			if f.ParentID != nil && !insertedFolderIDs[*f.ParentID] {
				f.ParentID = nil
			}
			if _, err := tx.Exec(`INSERT INTO folders(id, parent_id, name, icon, color, linked_directory_path, sort_order, created_at, updated_at)
				VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				f.ID, f.ParentID, f.Name, f.Icon, f.IconColor, f.LinkedPath, f.SortOrder, f.CreatedAt, f.UpdatedAt); err != nil {
				return fmt.Errorf("替换导入目录失败：%w", err)
			}
			insertedFolderIDs[f.ID] = true
		}
		seenItemIDs := map[string]bool{}
		for _, item := range incoming.Details {
			id := item.ID
			if strings.TrimSpace(id) == "" || seenItemIDs[id] {
				id = uuid.NewString()
			}
			seenItemIDs[id] = true
			var folderTarget *string
			if item.FolderID != nil {
				if mapped, ok := finalFolderIDs[*item.FolderID]; ok && insertedFolderIDs[mapped] {
					fid := mapped
					folderTarget = &fid
				}
			}
			created := item
			created.ID = id
			created.FolderID = folderTarget
			created.Env = model.SanitizeEnv(item.Env)
			created.Tags = model.SanitizeTags(item.Tags)
			created.Source = model.SourceImport
			created.SourceClientKey = "import"
			created.DeletedAt = nil
			created.DeletionBatchID = nil
			created.DeletedAt = nil
			created.OriginalFolderID = nil
			created.OriginalFolderPathSnapshot = ""
			if created.CreatedAt == 0 {
				created.CreatedAt = now
			}
			created.UpdatedAt = now
			if created.Icon == "" {
				created.Icon = model.DefaultIconForSubtype(created.Subtype)
			}
			if created.IconColor == "" {
				created.IconColor = model.DefaultColorForSubtype(created.Subtype)
			}
			if err := insertItemTx(tx, &created); err != nil {
				return err
			}
		}
		return nil
	})
}

func updateItemTx(tx *sql.Tx, d model.ItemDetail) error {
	_, err := tx.Exec(`UPDATE items SET folder_id = ?, name = ?, kind = ?, subtype = ?, file_path = ?, path_key = ?,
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
		return fmt.Errorf("保存导入结果失败：%w", err)
	}
	return nil
}

func insertItemTx(tx *sql.Tx, d *model.ItemDetail) error {
	_, err := tx.Exec(`INSERT INTO items(id, folder_id, name, kind, subtype, file_path, path_key, command,
		working_directory, shell, run_mode, keep_window_open, launch_arguments, env_json, icon, color, description,
		page_url, tags_json, favorite, auto_launch, auto_launch_delay_seconds, allow_concurrent, sort_order, source_type,
		source_client, external_id, last_launched_at, launch_count, created_at, updated_at, deleted_at,
		deletion_batch_id, original_folder_id, original_folder_path_snapshot)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		d.ID, d.FolderID, d.Name, d.Kind, d.Subtype, d.FilePath, model.PathKey(d.FilePath), d.Command,
		d.WorkDir, d.Shell, d.RunMode, boolToInt(d.KeepWindowOpen), d.LaunchArguments, encodeJSON(d.Env, "{}"),
		d.Icon, d.IconColor, d.Description, d.PageURL, encodeJSON(d.Tags, "[]"), boolToInt(d.Favorite), boolToInt(d.AutoLaunch),
		d.AutoDelaySec, boolToInt(d.AllowConcurrent), d.SortOrder, d.Source, d.SourceClientKey, d.ExternalID,
		d.LastLaunchedAt, d.LaunchCount, d.CreatedAt, d.UpdatedAt, d.DeletedAt, d.DeletionBatchID,
		d.OriginalFolderID, d.OriginalFolderPathSnapshot)
	if err != nil {
		return fmt.Errorf("保存导入结果失败：%w", err)
	}
	if err := tx.QueryRow("SELECT rowid FROM items WHERE id = ?", d.ID).Scan(&d.NumericID); err != nil {
		return fmt.Errorf("读取导入产物编号失败：%w", err)
	}
	return nil
}
