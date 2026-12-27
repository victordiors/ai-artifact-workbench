package runner

import (
	"fmt"
	"strings"
	"time"

	"golang.org/x/sys/windows"

	"ai-artifact-workbench/internal/model"
)

func (m *Manager) waitForExit(sess *session) {
	sess.mu.Lock()
	proc := sess.process
	sess.mu.Unlock()
	if proc != 0 {
		_, _ = windows.WaitForSingleObject(proc, windows.INFINITE)
	}
	var code uint32
	if proc != 0 {
		_ = windows.GetExitCodeProcess(proc, &code)
	}
	// 给输出读取协程最多 400ms 冲刷缓冲区（避免子进程继承管道导致一直等待）。
	readersDone := make(chan struct{})
	go func() {
		sess.readers.Wait()
		close(readersDone)
	}()
	select {
	case <-readersDone:
	case <-time.After(400 * time.Millisecond):
	}
	sess.mu.Lock()
	stopped := sess.stopping
	sess.mu.Unlock()
	info := sess.markExited(int(code), stopped)
	m.logger.Info("运行结束：%s（%s）状态=%s 退出码=%v", info.ItemName, info.ID, info.Status, info.ExitCode)
}

// GetRunOutput 返回指定运行的当前全量输出快照。
func (m *Manager) GetRunOutput(runID string) model.RunOutputPayload {
	sess := m.findSession(runID)
	if sess == nil {
		return model.RunOutputPayload{RunID: runID, Seq: 0, Lines: []string{}, Reset: false}
	}
	return sess.getOutputSnapshot()
}

// ClearRunOutput 清空某个运行的输出缓冲并通知订阅方重置。
func (m *Manager) ClearRunOutput(runID string) {
	if sess := m.findSession(runID); sess != nil {
		sess.clearOutput()
	}
}

// ClearFinishedRuns 从运行面板移除已结束的会话（保留运行历史与输出缓冲释放）。
func (m *Manager) ClearFinishedRuns() {
	m.mu.Lock()
	kept := make([]string, 0, len(m.sessions))
	for id, sess := range m.sessions {
		if sess.snapshot().Status != model.StatusRunning {
			delete(m.sessions, id)
			if sess.tempDir != "" {
				cleanupTempDir(sess.tempDir)
			}
			continue
		}
		kept = append(kept, id)
	}
	m.order = kept
	m.mu.Unlock()
	m.emitChanged()
}

// StopRun 停止指定运行会话及其整个进程树。
func (m *Manager) StopRun(runID string) error {
	sess := m.findSession(runID)
	if sess == nil {
		return fmt.Errorf("未找到该运行会话。")
	}
	info := sess.snapshot()
	if info.Status != model.StatusRunning {
		return nil
	}
	sess.mu.Lock()
	sess.stopping = true
	pid := info.PID
	job := sess.job
	sess.mu.Unlock()
	if job != 0 {
		_ = windows.TerminateJobObject(job, 1)
	} else {
		fallbackKillTree(pid)
	}
	select {
	case <-sess.done:
	case <-time.After(2 * time.Second):
		fallbackKillTree(pid)
		select {
		case <-sess.done:
		case <-time.After(1 * time.Second):
		}
	}
	return nil
}

// StopRunForMcp 停止由 MCP 指定的运行，返回是否确实停止了仍在运行的任务。
func (m *Manager) StopRunForMcp(runID string) (bool, string, error) {
	status, err := m.StatusOf(runID)
	if err != nil {
		return false, "", err
	}
	if status == nil {
		return false, "未找到对应的运行任务，请检查 runId。", nil
	}
	if status.Status != model.StatusRunning {
		return false, fmt.Sprintf("该任务已结束（状态：%s），无需停止。", status.Status), nil
	}
	if !status.Tracked {
		return false, "该任务已不在本次运行会话中跟踪，无法停止。", nil
	}
	if err := m.StopRun(runID); err != nil {
		return false, "", err
	}
	return true, fmt.Sprintf("已停止「%s」及其子进程。", status.ItemName), nil
}

func hasNonASCII(text string) bool {
	for _, r := range text {
		if r > 127 {
			return true
		}
	}
	return false
}

// SendRunInput 向支持交互的运行会话 stdin 写入一行输入。
func (m *Manager) SendRunInput(runID string, text string) error {
	sess := m.findSession(runID)
	if sess == nil {
		return fmt.Errorf("任务已结束，无法继续发送输入，可点击重跑。")
	}
	sess.mu.Lock()
	info := sess.info
	stdin := sess.stdin
	encoding := sess.stdinEncoding
	sess.mu.Unlock()
	if info.Status != model.StatusRunning {
		return fmt.Errorf("任务已结束，无法继续发送输入，可点击重跑。")
	}
	if !info.AcceptsInput || stdin == nil {
		return fmt.Errorf("该进程不支持交互输入。")
	}
	line := strings.TrimRight(text, "\r\n")
	if strings.TrimSpace(line) == "" {
		return nil
	}
	var payload []byte
	if encoding == "gb18030" && hasNonASCII(line) {
		encoded, err := EncodeGB18030(line + "\n")
		if err != nil {
			return fmt.Errorf("输入编码失败：%w", err)
		}
		payload = encoded
	} else {
		payload = []byte(line + "\n")
	}
	sess.stdinMu.Lock()
	defer sess.stdinMu.Unlock()
	if _, err := stdin.Write(payload); err != nil {
		return fmt.Errorf("输入发送失败，进程可能已退出。")
	}
	return nil
}

// WaitRun 等待指定运行结束或超时，返回最终状态。
func (m *Manager) WaitRun(runID string, waitSeconds int) (*RunStatus, error) {
	if waitSeconds < 0 {
		waitSeconds = 0
	}
	if waitSeconds > 60 {
		waitSeconds = 60
	}
	sess := m.findSession(runID)
	if sess == nil {
		return m.StatusOf(runID)
	}
	if waitSeconds > 0 && sess.snapshot().Status == model.StatusRunning {
		select {
		case <-sess.done:
		case <-time.After(time.Duration(waitSeconds) * time.Second):
		}
	}
	return m.StatusOf(runID)
}

// TailOutput 返回指定运行最近 n 行输出。
func (m *Manager) TailOutput(runID string, n int) []string {
	if n <= 0 {
		n = 50
	}
	sess := m.findSession(runID)
	if sess == nil {
		return []string{}
	}
	return sess.output.Tail(n)
}

// StopAllInAppForShutdown 在程序退出时清理应用内运行的进程树；独立窗口进程保持运行。
func (m *Manager) StopAllInAppForShutdown() {
	m.mu.Lock()
	list := make([]*session, 0, len(m.sessions))
	for _, sess := range m.sessions {
		list = append(list, sess)
	}
	m.mu.Unlock()
	deadline := time.Now().Add(2 * time.Second)
	for _, sess := range list {
		info := sess.snapshot()
		if info.Status != model.StatusRunning || info.Mode != model.RunModeInApp {
			continue
		}
		sess.mu.Lock()
		sess.stopping = true
		job := sess.job
		sess.mu.Unlock()
		if job != 0 {
			_ = windows.TerminateJobObject(job, 1)
		} else {
			fallbackKillTree(info.PID)
		}
		remaining := time.Until(deadline)
		if remaining <= 0 {
			continue
		}
		select {
		case <-sess.done:
		case <-time.After(remaining):
		}
	}
}
