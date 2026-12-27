package store

import (
	"database/sql"
	"errors"
	"fmt"
)

const (
	// KVKeyPromptExtra 保存用户附加的 AI 推送约定。
	KVKeyPromptExtra = "promptExtra"
)

// GetKV 读取设置键值，键不存在时 found 为 false。
func (s *Store) GetKV(key string) (string, bool, error) {
	var value string
	err := s.db.QueryRow("SELECT value FROM settings_kv WHERE key = ?", key).Scan(&value)
	if errors.Is(err, sql.ErrNoRows) {
		return "", false, nil
	}
	if err != nil {
		return "", false, fmt.Errorf("读取设置失败：%w", err)
	}
	return value, true, nil
}

// SetKV 写入设置键值。
func (s *Store) SetKV(key, value string) error {
	_, err := s.db.Exec(`INSERT INTO settings_kv(key, value) VALUES(?, ?)
		ON CONFLICT(key) DO UPDATE SET value = excluded.value`, key, value)
	if err != nil {
		return fmt.Errorf("保存设置失败：%w", err)
	}
	return nil
}

// GetPromptExtra 读取附加约定，未设置时返回空字符串。
func (s *Store) GetPromptExtra() (string, error) {
	value, _, err := s.GetKV(KVKeyPromptExtra)
	return value, err
}

// SetPromptExtra 保存附加约定。
func (s *Store) SetPromptExtra(value string) error {
	return s.SetKV(KVKeyPromptExtra, value)
}
