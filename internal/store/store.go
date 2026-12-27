// Package store 是唯一访问 SQLite 的持久化层，负责目录、产物、运行历史、动态与设置。
package store

import (
	"database/sql"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"

	"ai-artifact-workbench/internal/model"
)

//go:embed migrations/*.sql
var migrationFS embed.FS

// Store 封装 SQLite 连接与业务持久化方法。
type Store struct {
	db   *sql.DB
	path string

	mu          sync.Mutex
	existsCache map[string]existsCacheEntry
	nowFunc     func() time.Time
}

type existsCacheEntry struct {
	exists bool
	at     time.Time
}

const existsCacheTTL = 30 * time.Second

// Open 打开数据库、执行 PRAGMA 与迁移。
func Open(dbPath string) (*Store, error) {
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("创建数据库目录失败：%w", err)
	}
	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("打开数据库失败：%w", err)
	}
	db.SetMaxOpenConns(1)
	db.SetMaxIdleConns(1)
	db.SetConnMaxLifetime(0)
	st := &Store{
		db:          db,
		path:        dbPath,
		existsCache: map[string]existsCacheEntry{},
		nowFunc:     time.Now,
	}
	pragmas := []string{
		"PRAGMA journal_mode=WAL;",
		"PRAGMA foreign_keys=ON;",
		"PRAGMA busy_timeout=5000;",
		"PRAGMA synchronous=NORMAL;",
	}
	for _, p := range pragmas {
		if _, err := db.Exec(p); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("初始化数据库连接失败：%w", err)
		}
	}
	if err := st.migrate(); err != nil {
		_ = db.Close()
		return nil, err
	}
	return st, nil
}

// Close 关闭数据库连接。
func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}

// DB 返回底层连接，仅供同模块测试与备份使用。
func (s *Store) DB() *sql.DB { return s.db }

// Path 返回数据库文件路径。
func (s *Store) Path() string { return s.path }

func (s *Store) nowMillis() int64 { return s.nowFunc().UnixMilli() }

type queryRower interface {
	QueryRow(query string, args ...any) *sql.Row
}

type execer interface {
	Exec(query string, args ...any) (sql.Result, error)
}

type queryer interface {
	Query(query string, args ...any) (*sql.Rows, error)
}

// withTx 在单个事务中执行回调，任何错误都会整体回滚。
func (s *Store) withTx(fn func(tx *sql.Tx) error) error {
	tx, err := s.db.Begin()
	if err != nil {
		return fmt.Errorf("开启数据库事务失败：%w", err)
	}
	committed := false
	defer func() {
		if !committed {
			_ = tx.Rollback()
		}
	}()
	if err := fn(tx); err != nil {
		return err
	}
	if err := tx.Commit(); err != nil {
		return fmt.Errorf("提交数据库事务失败：%w", err)
	}
	committed = true
	return nil
}

// CheckpointTruncate 截断 WAL，用于迁移与关闭前。
func (s *Store) CheckpointTruncate() error {
	_, err := s.db.Exec("PRAGMA wal_checkpoint(TRUNCATE);")
	if err != nil {
		return fmt.Errorf("整理数据库日志失败：%w", err)
	}
	return nil
}

// VacuumInto 使用 SQLite 在线一致性快照导出数据库到目标文件。
func (s *Store) VacuumInto(dest string) error {
	if err := os.MkdirAll(filepath.Dir(dest), 0o755); err != nil {
		return fmt.Errorf("创建备份目录失败：%w", err)
	}
	if _, err := os.Stat(dest); err == nil {
		return fmt.Errorf("备份目标文件已存在。")
	}
	escaped := strings.ReplaceAll(dest, "'", "''")
	if _, err := s.db.Exec("VACUUM INTO '" + escaped + "';"); err != nil {
		return fmt.Errorf("生成数据库快照失败：%w", err)
	}
	return nil
}

// listFolders 返回全部目录（含回收站）。
func (s *Store) listFolders() ([]model.Folder, error) {
	rows, err := s.db.Query(`SELECT id, parent_id, name, icon, color, linked_directory_path, sort_order,
		created_at, updated_at, deleted_at, deletion_batch_id, original_parent_id, original_path_snapshot
		FROM folders ORDER BY sort_order ASC, created_at ASC, id ASC`)
	if err != nil {
		return nil, fmt.Errorf("读取目录失败：%w", err)
	}
	defer rows.Close()
	return scanFolders(rows)
}

func scanFolders(rows *sql.Rows) ([]model.Folder, error) {
	result := []model.Folder{}
	for rows.Next() {
		var f model.Folder
		var parentID, batchID, originalParent sql.NullString
		var deletedAt sql.NullInt64
		if err := rows.Scan(&f.ID, &parentID, &f.Name, &f.Icon, &f.IconColor, &f.LinkedPath, &f.SortOrder,
			&f.CreatedAt, &f.UpdatedAt, &deletedAt, &batchID, &originalParent, &f.OriginalPathSnapshot); err != nil {
			return nil, fmt.Errorf("读取目录数据失败：%w", err)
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
		result = append(result, f)
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("读取目录数据失败：%w", err)
	}
	return result, nil
}

const itemColumns = `id, folder_id, name, kind, subtype, file_path, command, working_directory, shell, run_mode,
	keep_window_open, launch_arguments, env_json, icon, color, description, page_url, tags_json, favorite, auto_launch,
	auto_launch_delay_seconds, allow_concurrent, sort_order, source_type, source_client, external_id,
	last_launched_at, launch_count, created_at, updated_at, deleted_at, deletion_batch_id,
	original_folder_id, original_folder_path_snapshot, rowid`

func scanItemDetailRow(scanner interface{ Scan(dest ...any) error }) (model.ItemDetail, error) {
	var d model.ItemDetail
	var folderID, batchID, originalFolder, sourceClient sql.NullString
	var deletedAt, lastLaunched sql.NullInt64
	var keepOpen, favorite, autoLaunch, allowConcurrent int
	var tagsJSON, envJSON string
	if err := scanner.Scan(&d.ID, &folderID, &d.Name, &d.Kind, &d.Subtype, &d.FilePath, &d.Command, &d.WorkDir,
		&d.Shell, &d.RunMode, &keepOpen, &d.LaunchArguments, &envJSON, &d.Icon, &d.IconColor, &d.Description,
		&d.PageURL, &tagsJSON, &favorite, &autoLaunch, &d.AutoDelaySec, &allowConcurrent, &d.SortOrder, &d.Source,
		&sourceClient, &d.ExternalID, &lastLaunched, &d.LaunchCount, &d.CreatedAt, &d.UpdatedAt, &deletedAt,
		&batchID, &originalFolder, &d.OriginalFolderPathSnapshot, &d.NumericID); err != nil {
		return d, err
	}
	if folderID.Valid {
		v := folderID.String
		d.FolderID = &v
	}
	if deletedAt.Valid {
		v := deletedAt.Int64
		d.DeletedAt = &v
	}
	if batchID.Valid {
		v := batchID.String
		d.DeletionBatchID = &v
	}
	if originalFolder.Valid {
		v := originalFolder.String
		d.OriginalFolderID = &v
	}
	if lastLaunched.Valid {
		v := lastLaunched.Int64
		d.LastLaunchedAt = &v
	}
	if sourceClient.Valid {
		d.SourceClientKey = sourceClient.String
	}
	if d.SourceClientKey == "" {
		d.SourceClientKey = "manual"
	}
	d.KeepWindowOpen = keepOpen != 0
	d.Favorite = favorite != 0
	d.AutoLaunch = autoLaunch != 0
	d.AllowConcurrent = allowConcurrent != 0
	d.Tags = []string{}
	if strings.TrimSpace(tagsJSON) != "" {
		_ = json.Unmarshal([]byte(tagsJSON), &d.Tags)
		if d.Tags == nil {
			d.Tags = []string{}
		}
	}
	d.Env = map[string]string{}
	if strings.TrimSpace(envJSON) != "" {
		_ = json.Unmarshal([]byte(envJSON), &d.Env)
		if d.Env == nil {
			d.Env = map[string]string{}
		}
	}
	return d, nil
}

func (s *Store) getItemByID(q queryRower, id string) (*model.ItemDetail, error) {
	row := q.QueryRow("SELECT "+itemColumns+" FROM items WHERE id = ?", id)
	d, err := scanItemDetailRow(row)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, nil
		}
		return nil, fmt.Errorf("读取产物记录失败：%w", err)
	}
	return &d, nil
}

func (s *Store) listItemsRaw() ([]model.ItemDetail, error) {
	rows, err := s.db.Query("SELECT " + itemColumns + " FROM items ORDER BY sort_order ASC, created_at ASC, id ASC")
	if err != nil {
		return nil, fmt.Errorf("读取产物列表失败：%w", err)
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

// CheckExists 按路径缓存 30 秒返回文件是否存在。
func (s *Store) CheckExists(itemKind, filePath string) bool {
	if itemKind != model.KindFile {
		return true
	}
	if strings.TrimSpace(filePath) == "" {
		return false
	}
	key := strings.ToLower(filePath)
	s.mu.Lock()
	if entry, ok := s.existsCache[key]; ok && time.Since(entry.at) < existsCacheTTL {
		s.mu.Unlock()
		return entry.exists
	}
	s.mu.Unlock()
	info, err := os.Stat(filePath)
	exists := err == nil && !info.IsDir()
	s.mu.Lock()
	s.existsCache[key] = existsCacheEntry{exists: exists, at: time.Now()}
	s.mu.Unlock()
	return exists
}

// InvalidateExists 清除指定路径或全部路径的存在性缓存。
func (s *Store) InvalidateExists(path string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if path == "" {
		s.existsCache = map[string]existsCacheEntry{}
		return
	}
	delete(s.existsCache, strings.ToLower(path))
}

// enrichDetail 填充文件存在性与非空切片/映射。
func (s *Store) enrichDetail(d *model.ItemDetail) {
	if d.Tags == nil {
		d.Tags = []string{}
	}
	if d.Env == nil {
		d.Env = map[string]string{}
	}
	d.Exists = s.CheckExists(d.Kind, d.FilePath)
}

// folderFullPath 返回目录在目录树中的完整显示路径。
func folderFullPath(folders []model.Folder, id *string) string {
	if id == nil {
		return "根级目录"
	}
	byID := make(map[string]model.Folder, len(folders))
	for _, f := range folders {
		byID[f.ID] = f
	}
	chain := []string{}
	seen := map[string]struct{}{}
	current := id
	for current != nil {
		f, ok := byID[*current]
		if !ok {
			break
		}
		if _, dup := seen[f.ID]; dup {
			break
		}
		seen[f.ID] = struct{}{}
		chain = append([]string{f.Name}, chain...)
		current = f.ParentID
	}
	if len(chain) == 0 {
		return "根级目录"
	}
	return strings.Join(chain, " / ")
}

// folderDisplayName 返回单层目录名称或根级说明。
func folderDisplayName(folders []model.Folder, id *string) string {
	if id == nil {
		return "未分类（根级）"
	}
	for _, f := range folders {
		if f.ID == *id {
			return f.Name
		}
	}
	return "未知目录"
}

// collectDescendantIDs 返回指定目录的全部后代目录 ID（不含自身）。
func collectDescendantIDs(folders []model.Folder, rootID string) []string {
	children := map[string][]string{}
	for _, f := range folders {
		if f.ParentID != nil {
			children[*f.ParentID] = append(children[*f.ParentID], f.ID)
		}
	}
	result := []string{}
	seen := map[string]struct{}{rootID: {}}
	queue := []string{rootID}
	for len(queue) > 0 {
		current := queue[0]
		queue = queue[1:]
		for _, child := range children[current] {
			if _, ok := seen[child]; ok {
				continue
			}
			seen[child] = struct{}{}
			result = append(result, child)
			queue = append(queue, child)
		}
	}
	return result
}

func sortFoldersByDepth(folders []model.Folder) []model.Folder {
	byID := make(map[string]model.Folder, len(folders))
	for _, f := range folders {
		byID[f.ID] = f
	}
	depth := func(f model.Folder) int {
		d := 0
		current := f.ParentID
		seen := map[string]struct{}{f.ID: {}}
		for current != nil {
			if _, dup := seen[*current]; dup {
				break
			}
			seen[*current] = struct{}{}
			parent, ok := byID[*current]
			if !ok {
				break
			}
			d++
			current = parent.ParentID
		}
		return d
	}
	sorted := append([]model.Folder{}, folders...)
	sort.SliceStable(sorted, func(i, j int) bool {
		di, dj := depth(sorted[i]), depth(sorted[j])
		if di != dj {
			return di < dj
		}
		if sorted[i].SortOrder != sorted[j].SortOrder {
			return sorted[i].SortOrder < sorted[j].SortOrder
		}
		return sorted[i].ID < sorted[j].ID
	})
	return sorted
}
