package store

import (
	"database/sql"
	"fmt"

	"ai-artifact-workbench/internal/model"
)

// AddActivity 写入一条动态记录并返回生成的编号。
func (s *Store) AddActivity(entry model.ActivityEntry) (model.ActivityEntry, error) {
	if entry.Time == 0 {
		entry.Time = s.nowMillis()
	}
	if entry.Actor == "" {
		entry.Actor = model.ActorMe
	}
	if entry.SourceClientKey == "" {
		entry.SourceClientKey = "manual"
	}
	if entry.TargetKind == "" {
		entry.TargetKind = "system"
	}
	if entry.TargetName == "" {
		entry.TargetName = "工作台"
	}
	var targetID any
	if entry.TargetID != nil {
		targetID = *entry.TargetID
	}
	var folderID any
	if entry.FolderID != nil {
		folderID = *entry.FolderID
	}
	res, err := s.db.Exec(`INSERT INTO activity_log(actor, source_client_key, action, target_id, target_kind, target_name, folder_id, summary, created_at)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		entry.Actor, entry.SourceClientKey, entry.Action, targetID, entry.TargetKind, entry.TargetName, folderID, entry.Summary, entry.Time)
	if err != nil {
		return entry, fmt.Errorf("写入动态记录失败：%w", err)
	}
	id, err := res.LastInsertId()
	if err == nil {
		entry.ID = fmt.Sprintf("act-%d", id)
	}
	return entry, nil
}

// Activities 返回最近的动态记录（按时间倒序，最多 limit 条）。
func (s *Store) Activities(limit int) ([]model.ActivityEntry, error) {
	if limit <= 0 {
		limit = 500
	}
	rows, err := s.db.Query(`SELECT id, actor, source_client_key, action, target_id, target_kind, target_name, folder_id, summary, created_at
		FROM activity_log ORDER BY created_at DESC, id DESC LIMIT ?`, limit)
	if err != nil {
		return nil, fmt.Errorf("读取动态记录失败：%w", err)
	}
	defer rows.Close()
	result := []model.ActivityEntry{}
	for rows.Next() {
		var e model.ActivityEntry
		var rowID int64
		var targetID, folderID sql.NullString
		if err := rows.Scan(&rowID, &e.Actor, &e.SourceClientKey, &e.Action, &targetID, &e.TargetKind, &e.TargetName, &folderID, &e.Summary, &e.Time); err != nil {
			return nil, fmt.Errorf("读取动态记录失败：%w", err)
		}
		e.ID = fmt.Sprintf("act-%d", rowID)
		if targetID.Valid {
			v := targetID.String
			e.TargetID = &v
		}
		if folderID.Valid {
			v := folderID.String
			e.FolderID = &v
		}
		result = append(result, e)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("读取动态记录失败：%w", err)
	}
	return result, nil
}

// ClearActivities 清空动态记录（不删除任何业务数据）。
func (s *Store) ClearActivities() error {
	if _, err := s.db.Exec("DELETE FROM activity_log"); err != nil {
		return fmt.Errorf("清空动态记录失败：%w", err)
	}
	return nil
}
