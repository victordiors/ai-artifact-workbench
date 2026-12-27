package services

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/runner"
	"ai-artifact-workbench/internal/store"
	"ai-artifact-workbench/internal/syswin"
)

func modeLabel(mode string) string {
	if mode == model.RunModeExternal {
		return "独立窗口"
	}
	return "工作台内"
}

// launchCore 负责启动前的记录校验、运行引擎调用与动态记录；调用时不持有服务锁。
func (s *WorkbenchService) launchCore(itemID string, opts runner.LaunchOptions, actor, sourceClientKey string) (model.LaunchResult, error) {
	s.mu.Lock()
	if err := s.isReadyLocked(); err != nil {
		s.mu.Unlock()
		return model.LaunchResult{}, err
	}
	detail, err := s.store.GetItemRaw(itemID)
	if err != nil {
		s.mu.Unlock()
		return model.LaunchResult{}, err
	}
	if detail == nil {
		s.mu.Unlock()
		return model.LaunchResult{}, errors.New("未找到该产物记录，可能已被移除。")
	}
	if detail.DeletedAt != nil {
		s.mu.Unlock()
		return model.LaunchResult{}, errors.New("该产物记录在回收站中，请先恢复后再运行。")
	}
	s.mu.Unlock()

	res, launchErr := s.runner.Launch(*detail, opts)
	if launchErr != nil {
		return model.LaunchResult{}, launchErr
	}
	if res.Kind == "already_running" {
		return res, nil
	}

	s.mu.Lock()
	if s.store != nil && !s.closed {
		tid := detail.ID
		summary := fmt.Sprintf("启动了「%s」（%s）", detail.Name, modeLabel(res.Mode))
		if res.Kind == "opened" {
			summary = fmt.Sprintf("使用系统默认程序打开了「%s」", detail.Name)
		}
		if actor == model.ActorAI {
			summary = "由 AI 执行：" + summary
		}
		s.addActivityLocked(model.ActivityEntry{
			Actor: actor, SourceClientKey: sourceClientKey, Action: "launch",
			TargetID: &tid, TargetKind: "item", TargetName: detail.Name, FolderID: detail.FolderID,
			Summary: summary,
		})
		s.scheduleChangedLocked()
	}
	s.mu.Unlock()
	return res, nil
}

// LaunchItem 启动产物（UI 入口）；runModeOverride 为空时使用条目自身运行方式。
func (s *WorkbenchService) LaunchItem(id string, runModeOverride string) (model.LaunchResult, error) {
	opts := runner.LaunchOptions{ModeOverride: strings.TrimSpace(runModeOverride), InitiatedBy: "manual"}
	return s.launchCore(id, opts, model.ActorMe, "manual")
}

// StopRun 停止指定运行任务。
func (s *WorkbenchService) StopRun(runID string) error {
	s.mu.Lock()
	if err := s.isReadyLocked(); err != nil {
		s.mu.Unlock()
		return err
	}
	var target *model.RunSession
	if snap, ok := s.runner.SessionSnapshot(runID); ok {
		target = &snap
	}
	s.mu.Unlock()
	if err := s.runner.StopRun(runID); err != nil {
		return err
	}
	if target != nil {
		s.mu.Lock()
		if s.store != nil && !s.closed {
			tid := target.ItemID
			s.addActivityLocked(model.ActivityEntry{
				Actor: model.ActorMe, SourceClientKey: "manual", Action: "stop",
				TargetID: &tid, TargetKind: "item", TargetName: target.ItemName, FolderID: target.FolderID,
				Summary: fmt.Sprintf("停止了「%s」的运行", target.ItemName),
			})
			s.scheduleChangedLocked()
		}
		s.mu.Unlock()
	}
	return nil
}

// RerunRun 按既有运行记录的方式重新启动对应产物。
func (s *WorkbenchService) RerunRun(runID string) (model.LaunchResult, error) {
	s.mu.Lock()
	if err := s.isReadyLocked(); err != nil {
		s.mu.Unlock()
		return model.LaunchResult{}, err
	}
	record, err := s.store.RunRecordByID(runID)
	s.mu.Unlock()
	if err != nil {
		return model.LaunchResult{}, err
	}
	if record == nil {
		return model.LaunchResult{}, errors.New("未找到该运行记录，可能已随数据清理被移除。")
	}
	res, launchErr := s.launchCore(record.ItemID, runner.LaunchOptions{ModeOverride: record.Mode, InitiatedBy: "rerun"}, model.ActorMe, "manual")
	if launchErr != nil {
		return model.LaunchResult{}, launchErr
	}
	return res, nil
}

// SendRunInput 向允许交互的工作台内任务发送一行输入。
func (s *WorkbenchService) SendRunInput(runID string, text string) error {
	if err := s.ensureRunner(); err != nil {
		return err
	}
	return s.runner.SendRunInput(runID, text)
}

func (s *WorkbenchService) ensureRunner() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return err
	}
	return nil
}

// GetRunOutput 返回运行输出的当前全量快照（用于面板初始化或重连）。
func (s *WorkbenchService) GetRunOutput(runID string) model.RunOutputPayload {
	s.mu.Lock()
	run := s.runner
	s.mu.Unlock()
	if run == nil {
		return model.RunOutputPayload{RunID: runID, Seq: 0, Lines: []string{}}
	}
	payload := run.GetRunOutput(runID)
	if payload.Lines == nil {
		payload.Lines = []string{}
	}
	return payload
}

// ClearRunOutput 清空指定运行任务的输出缓冲。
func (s *WorkbenchService) ClearRunOutput(runID string) {
	s.mu.Lock()
	run := s.runner
	s.mu.Unlock()
	if run == nil {
		return
	}
	run.ClearRunOutput(runID)
	s.requestChanged()
}

// ClearFinishedRuns 从运行面板移除已结束的会话。
func (s *WorkbenchService) ClearFinishedRuns() {
	s.mu.Lock()
	run := s.runner
	s.mu.Unlock()
	if run == nil {
		return
	}
	run.ClearFinishedRuns()
	s.requestChanged()
}

// OpenRunDirectory 在资源管理器中打开运行任务的当前工作目录，并返回该目录路径。
func (s *WorkbenchService) OpenRunDirectory(runID string) (string, error) {
	s.mu.Lock()
	if err := s.isReadyLocked(); err != nil {
		s.mu.Unlock()
		return "", err
	}
	run := s.runner
	s.mu.Unlock()
	workDir := ""
	if snap, ok := run.SessionSnapshot(runID); ok {
		workDir = snap.WorkDir
	} else {
		s.mu.Lock()
		record, _ := s.store.RunRecordByID(runID)
		if record != nil {
			if detail, _ := s.store.GetItemRaw(record.ItemID); detail != nil {
				workDir = detail.WorkDir
				if workDir == "" && detail.Kind == model.KindFile {
					workDir = filepath.Dir(detail.FilePath)
				}
			}
		}
		s.mu.Unlock()
	}
	if strings.TrimSpace(workDir) == "" {
		return "", errors.New("未找到该运行任务的工作目录。")
	}
	info, err := os.Stat(workDir)
	if err != nil || !info.IsDir() {
		return "", fmt.Errorf("运行目录不存在：%s", workDir)
	}
	if err := syswin.OpenDirectory(workDir); err != nil {
		return "", err
	}
	return workDir, nil
}

// GetRunHistory 返回指定产物（或全部）的运行历史。
func (s *WorkbenchService) GetRunHistory(itemID string) ([]model.RunHistoryItem, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return nil, err
	}
	var rows []model.RunHistoryItem
	if strings.TrimSpace(itemID) == "" {
		list, err := s.store.RunRecordsAll(200)
		if err != nil {
			return nil, err
		}
		rows = make([]model.RunHistoryItem, 0, len(list))
		for _, rec := range list {
			rows = append(rows, s.runHistoryItemLocked(rec))
		}
		return rows, nil
	}
	list, err := s.store.RunRecordsForItem(itemID)
	if err != nil {
		return nil, err
	}
	rows = make([]model.RunHistoryItem, 0, len(list))
	for _, rec := range list {
		rows = append(rows, s.runHistoryItemLocked(rec))
	}
	return rows, nil
}

func (s *WorkbenchService) runHistoryItemLocked(rec store.RunRecord) model.RunHistoryItem {
	available := false
	if _, ok := s.runner.SessionSnapshot(rec.ID); ok {
		available = true
	}
	now := time.Now().UnixMilli()
	duration := int64(0)
	if rec.EndedAt != nil {
		duration = *rec.EndedAt - rec.StartedAt
	} else if rec.Status == model.StatusRunning && now > rec.StartedAt {
		duration = now - rec.StartedAt
	}
	if duration < 0 {
		duration = 0
	}
	var sessionID *string
	if available {
		id := rec.ID
		sessionID = &id
	}
	return model.RunHistoryItem{
		ID: rec.ID, ItemID: rec.ItemID, ItemName: rec.ItemName, Mode: rec.Mode,
		StartedAt: rec.StartedAt, DurationMs: duration, ExitCode: rec.ExitCode,
		Status: rec.Status, SessionID: sessionID, AvailableInPanel: available,
	}
}

// StartAutoLaunch 在窗口创建后按条目的延迟设置调度自动运行；只调度一次。
func (s *WorkbenchService) StartAutoLaunch() {
	s.mu.Lock()
	if s.store == nil || s.closed || s.autoLaunchStarted {
		s.mu.Unlock()
		return
	}
	s.autoLaunchStarted = true
	details, err := s.store.ItemsDetailed()
	base := s.autoLaunchBase
	stopCh := s.autoLaunchStop
	s.mu.Unlock()
	if err != nil {
		return
	}
	for _, d := range details {
		if d.DeletedAt != nil || !d.AutoLaunch {
			continue
		}
		delaySec := d.AutoDelaySec
		if delaySec < 0 {
			delaySec = 0
		}
		if delaySec > 300 {
			delaySec = 300
		}
		itemID := d.ID
		itemName := d.Name
		wait := base + time.Duration(delaySec)*time.Second
		go func() {
			timer := time.NewTimer(wait)
			defer timer.Stop()
			select {
			case <-stopCh:
				return
			case <-timer.C:
			}
			select {
			case <-stopCh:
				return
			default:
			}
			// 触发前再次确认条目仍存在且仍启用自动运行，避免延迟期间被关闭或删除后误启动。
			s.mu.Lock()
			if s.store == nil || s.closed {
				s.mu.Unlock()
				return
			}
			current, lookupErr := s.store.GetItemRaw(itemID)
			if lookupErr != nil || current == nil || current.DeletedAt != nil || !current.AutoLaunch {
				s.mu.Unlock()
				return
			}
			itemName = current.Name
			s.mu.Unlock()
			res, launchErr := s.launchCore(itemID, runner.LaunchOptions{InitiatedBy: "auto_launch"}, model.ActorMe, "manual")
			if launchErr != nil {
				s.mu.Lock()
				if s.store != nil && !s.closed {
					id := itemID
					s.addActivityLocked(model.ActivityEntry{
						Actor: model.ActorMe, SourceClientKey: "manual", Action: "launch",
						TargetID: &id, TargetKind: "item", TargetName: itemName,
						Summary: fmt.Sprintf("自动运行「%s」失败：%v", itemName, launchErr),
					})
					s.scheduleChangedLocked()
				}
				s.mu.Unlock()
				if s.logger != nil {
					s.logger.Warn("自动运行「%s」失败：%v", itemName, launchErr)
				}
				return
			}
			_ = res
		}()
	}
}
