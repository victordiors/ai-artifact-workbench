package store

import (
	"database/sql"
	"fmt"
	"sort"

	"ai-artifact-workbench/internal/model"
)

// StateSnapshot 是撤销栈中保存的目录与产物完整快照。
type StateSnapshot struct {
	Folders []model.Folder
	Items   []model.ItemDetail
}

// ExportState 导出当前目录与产物的完整快照（含回收站内容）。
func (s *Store) ExportState() (StateSnapshot, error) {
	folders, err := s.Folders()
	if err != nil {
		return StateSnapshot{}, err
	}
	items, err := s.listItemsRaw()
	if err != nil {
		return StateSnapshot{}, err
	}
	return StateSnapshot{Folders: folders, Items: items}, nil
}

// RestoreState 在单个事务中按快照重建目录与产物表，保留运行历史、动态与设置。
func (s *Store) RestoreState(snap StateSnapshot) error {
	return s.withTx(func(tx *sql.Tx) error {
		if _, err := tx.Exec("DELETE FROM items"); err != nil {
			return fmt.Errorf("恢复撤销快照失败：%w", err)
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
				return fmt.Errorf("恢复撤销快照失败：%w", err)
			}
		}
		sortedFolders := sortFoldersByDepth(snap.Folders)
		for _, f := range sortedFolders {
			_, err := tx.Exec(`INSERT INTO folders(id, parent_id, name, icon, color, linked_directory_path, sort_order,
				created_at, updated_at, deleted_at, deletion_batch_id, original_parent_id, original_path_snapshot)
				VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				f.ID, f.ParentID, f.Name, f.Icon, f.IconColor, f.LinkedPath, f.SortOrder, f.CreatedAt, f.UpdatedAt,
				f.DeletedAt, f.DeletionBatchID, f.OriginalParentID, f.OriginalPathSnapshot)
			if err != nil {
				return fmt.Errorf("恢复撤销快照失败：%w", err)
			}
		}
		for _, d := range snap.Items {
			var err error
			if d.NumericID > 0 {
				_, err = tx.Exec(`INSERT INTO items(rowid, id, folder_id, name, kind, subtype, file_path, path_key, command,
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
			} else {
				_, err = tx.Exec(`INSERT INTO items(id, folder_id, name, kind, subtype, file_path, path_key, command,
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
			}
			if err != nil {
				return fmt.Errorf("恢复撤销快照失败：%w", err)
			}
		}
		return nil
	})
}

func listFoldersTx(tx *sql.Tx) ([]model.Folder, error) {
	rows, err := tx.Query(`SELECT id, parent_id, name, icon, color, linked_directory_path, sort_order,
		created_at, updated_at, deleted_at, deletion_batch_id, original_parent_id, original_path_snapshot
		FROM folders ORDER BY sort_order ASC, created_at ASC, id ASC`)
	if err != nil {
		return nil, fmt.Errorf("读取目录失败：%w", err)
	}
	defer rows.Close()
	return scanFolders(rows)
}
