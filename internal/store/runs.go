package store

import (
	"database/sql"
	"errors"
	"fmt"

	"ai-artifact-workbench/internal/model"
)

// RunRecord 是 run_history 表中的一条记录。
type RunRecord struct {
	ID           string
	ItemID       string
	ItemName     string
	Mode         string
	PID          int
	StartedAt    int64
	EndedAt      *int64
	ExitCode     *int
	Status       string
	ErrorMessage string
	InitiatedBy  string
}

// InsertRun 写入一条运行历史记录。
func (s *Store) InsertRun(run model.RunSession, initiatedBy string) error {
	_, err := s.db.Exec(`INSERT INTO run_history(id, item_id, item_name, run_mode, pid, started_at, ended_at, exit_code, status, error_message, initiated_by)
		VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		run.ID, run.ItemID, run.ItemName, run.Mode, run.PID, run.StartedAt, run.EndedAt, run.ExitCode, run.Status, "", initiatedBy)
	if err != nil {
		return fmt.Errorf("写入运行历史失败：%w", err)
	}
	return nil
}

// UpdateRunResult 回填运行状态、结束时间与退出码。
func (s *Store) UpdateRunResult(runID, status string, endedAt *int64, exitCode *int, errMsg string) error {
	_, err := s.db.Exec("UPDATE run_history SET status = ?, ended_at = ?, exit_code = ?, error_message = ? WHERE id = ?",
		status, endedAt, exitCode, errMsg, runID)
	if err != nil {
		return fmt.Errorf("更新运行历史失败：%w", err)
	}
	return nil
}

func scanRunRecord(scanner interface{ Scan(dest ...any) error }) (RunRecord, error) {
	var r RunRecord
	var pid, exitCode sql.NullInt64
	var endedAt sql.NullInt64
	if err := scanner.Scan(&r.ID, &r.ItemID, &r.ItemName, &r.Mode, &pid, &r.StartedAt, &endedAt, &exitCode, &r.Status, &r.ErrorMessage, &r.InitiatedBy); err != nil {
		return r, err
	}
	if pid.Valid {
		r.PID = int(pid.Int64)
	}
	if endedAt.Valid {
		v := endedAt.Int64
		r.EndedAt = &v
	}
	if exitCode.Valid {
		v := int(exitCode.Int64)
		r.ExitCode = &v
	}
	return r, nil
}

const runColumns = "id, item_id, item_name, run_mode, pid, started_at, ended_at, exit_code, status, error_message, initiated_by"

// RunRecordByID 按运行编号读取记录，不存在时返回 nil。
func (s *Store) RunRecordByID(id string) (*RunRecord, error) {
	row := s.db.QueryRow("SELECT "+runColumns+" FROM run_history WHERE id = ?", id)
	r, err := scanRunRecord(row)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("读取运行历史失败：%w", err)
	}
	return &r, nil
}

// RunRecordsForItem 按开始时间倒序返回指定条目的运行历史。
func (s *Store) RunRecordsForItem(itemID string) ([]RunRecord, error) {
	rows, err := s.db.Query("SELECT "+runColumns+" FROM run_history WHERE item_id = ? ORDER BY started_at DESC, id DESC", itemID)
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

// LatestRunRecordForItem 返回指定条目最近一次运行记录。
func (s *Store) LatestRunRecordForItem(itemID string) (*RunRecord, error) {
	records, err := s.RunRecordsForItem(itemID)
	if err != nil {
		return nil, err
	}
	if len(records) == 0 {
		return nil, nil
	}
	return &records[0], nil
}

// RecoverRunningRuns 在程序启动时修正上次遗留的 running 记录：
// 应用内任务记为 failed，独立窗口任务记为 exited 且保留 exit_code 为空。
func (s *Store) RecoverRunningRuns() (int, error) {
	now := s.nowMillis()
	res1, err := s.db.Exec(`UPDATE run_history SET status = 'failed', ended_at = ?, error_message = '上次运行因程序退出而中断'
		WHERE status = 'running' AND run_mode = 'in_app'`, now)
	if err != nil {
		return 0, fmt.Errorf("修正遗留运行记录失败：%w", err)
	}
	n1, _ := res1.RowsAffected()
	res2, err := s.db.Exec(`UPDATE run_history SET status = 'exited', ended_at = ?, exit_code = NULL
		WHERE status = 'running' AND run_mode = 'external_window'`, now)
	if err != nil {
		return 0, fmt.Errorf("修正遗留运行记录失败：%w", err)
	}
	n2, _ := res2.RowsAffected()
	return int(n1 + n2), nil
}
