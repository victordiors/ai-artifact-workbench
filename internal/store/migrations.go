package store

import (
	"fmt"
	"io/fs"
	"sort"
	"strconv"
	"strings"
	"time"
)

type migrationFile struct {
	version int
	name    string
}

func (s *Store) migrate() error {
	if _, err := s.db.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		version INTEGER PRIMARY KEY,
		applied_at INTEGER NOT NULL
	);`); err != nil {
		return fmt.Errorf("初始化数据库迁移表失败：%w", err)
	}
	entries, err := fs.ReadDir(migrationFS, "migrations")
	if err != nil {
		return fmt.Errorf("读取数据库迁移脚本失败：%w", err)
	}
	files := []migrationFile{}
	for _, entry := range entries {
		if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".sql") {
			continue
		}
		prefix := strings.SplitN(entry.Name(), "_", 2)[0]
		version, err := strconv.Atoi(prefix)
		if err != nil {
			return fmt.Errorf("数据库迁移脚本命名不合法：%s", entry.Name())
		}
		files = append(files, migrationFile{version: version, name: entry.Name()})
	}
	sort.Slice(files, func(i, j int) bool { return files[i].version < files[j].version })

	applied := map[int]bool{}
	rows, err := s.db.Query("SELECT version FROM schema_migrations")
	if err != nil {
		return fmt.Errorf("读取数据库迁移记录失败：%w", err)
	}
	for rows.Next() {
		var v int
		if err := rows.Scan(&v); err != nil {
			rows.Close()
			return fmt.Errorf("读取数据库迁移记录失败：%w", err)
		}
		applied[v] = true
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return fmt.Errorf("读取数据库迁移记录失败：%w", err)
	}
	rows.Close()

	for _, file := range files {
		if applied[file.version] {
			continue
		}
		script, err := migrationFS.ReadFile("migrations/" + file.name)
		if err != nil {
			return fmt.Errorf("读取数据库迁移脚本失败：%w", err)
		}
		tx, err := s.db.Begin()
		if err != nil {
			return fmt.Errorf("执行数据库迁移失败：%w", err)
		}
		if _, err := tx.Exec(string(script)); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("执行数据库迁移 %s 失败：%w", file.name, err)
		}
		if _, err := tx.Exec("INSERT INTO schema_migrations(version, applied_at) VALUES(?, ?)", file.version, time.Now().UnixMilli()); err != nil {
			_ = tx.Rollback()
			return fmt.Errorf("写入数据库迁移记录失败：%w", err)
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("提交数据库迁移失败：%w", err)
		}
	}
	return nil
}
