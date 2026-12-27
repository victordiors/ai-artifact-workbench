package runner

import (
	"os"
	"sync"
	"time"

	"golang.org/x/sys/windows"

	"ai-artifact-workbench/internal/model"
)

type session struct {
	manager *Manager
	mu      sync.Mutex

	info           model.RunSession
	seq            int64
	flushScheduled bool
	stopping       bool
	exited         bool
	output         outputBuffer
	readers        sync.WaitGroup

	stdin         *os.File
	stdinMu       sync.Mutex
	stdinEncoding string

	process windows.Handle
	job     windows.Handle
	tempDir string

	done     chan struct{}
	doneOnce sync.Once
	exitCode *int
}

func newSession(m *Manager, info model.RunSession, tempDir, stdinEncoding string) *session {
	return &session{
		manager:       m,
		info:          info,
		stdinEncoding: stdinEncoding,
		tempDir:       tempDir,
		done:          make(chan struct{}),
		output:        newOutputBuffer(),
	}
}

func (s *session) snapshot() model.RunSession {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := s.info
	if s.info.EndedAt != nil {
		v := *s.info.EndedAt
		out.EndedAt = &v
	}
	if s.info.ExitCode != nil {
		v := *s.info.ExitCode
		out.ExitCode = &v
	}
	if s.info.FolderID != nil {
		v := *s.info.FolderID
		out.FolderID = &v
	}
	return out
}

func (s *session) pushLine(line string) {
	s.output.Append(line)
	s.mu.Lock()
	if s.flushScheduled {
		s.mu.Unlock()
		return
	}
	s.flushScheduled = true
	s.mu.Unlock()
	time.AfterFunc(50*time.Millisecond, func() {
		s.emitSnapshot(false)
	})
}

func (s *session) emitSnapshot(reset bool) {
	s.mu.Lock()
	s.flushScheduled = false
	s.seq++
	seq := s.seq
	s.mu.Unlock()
	lines := s.output.Snapshot()
	s.manager.emitOutput(model.RunOutputPayload{
		RunID: s.info.ID,
		Seq:   seq,
		Lines: lines,
		Reset: reset,
	})
}

func (s *session) getOutputSnapshot() model.RunOutputPayload {
	s.mu.Lock()
	seq := s.seq
	s.mu.Unlock()
	return model.RunOutputPayload{
		RunID: s.info.ID,
		Seq:   seq,
		Lines: s.output.Snapshot(),
		Reset: false,
	}
}

func (s *session) clearOutput() {
	s.output.Reset()
	s.mu.Lock()
	s.flushScheduled = false
	s.seq++
	seq := s.seq
	s.mu.Unlock()
	s.manager.emitOutput(model.RunOutputPayload{
		RunID: s.info.ID,
		Seq:   seq,
		Lines: []string{},
		Reset: true,
	})
}

// markExited 更新会话终态、写回运行历史并发出事件。
func (s *session) markExited(exitCode int, stopped bool) model.RunSession {
	s.mu.Lock()
	if s.exited {
		info := s.info
		s.mu.Unlock()
		return info
	}
	s.exited = true
	now := s.manager.nowMillis()
	status := model.StatusExited
	if stopped {
		status = model.StatusStopped
	}
	var exitPtr *int
	var historyExit *int
	if s.info.Mode == model.RunModeExternal {
		exitPtr = nil
		historyExit = nil
	} else {
		code := exitCode
		exitPtr = &code
		historyExit = &code
	}
	s.info.Status = status
	s.info.EndedAt = &now
	s.info.ExitCode = exitPtr
	s.info.AcceptsInput = false
	s.exitCode = exitPtr
	info := s.info
	job := s.job
	process := s.process
	stdin := s.stdin
	s.stdin = nil
	s.mu.Unlock()

	if stdin != nil {
		_ = stdin.Close()
	}
	if err := s.manager.store.UpdateRunResult(info.ID, status, &now, historyExit, ""); err != nil {
		s.manager.logger.Error("更新运行记录失败：%v", err)
	}
	if job != 0 {
		_ = windows.CloseHandle(job)
		s.mu.Lock()
		s.job = 0
		s.mu.Unlock()
	}
	if process != 0 {
		_ = windows.CloseHandle(process)
		s.mu.Lock()
		s.process = 0
		s.mu.Unlock()
	}
	s.doneOnce.Do(func() { close(s.done) })
	s.emitSnapshot(false)
	s.manager.emitStatus(model.RunStatusPayload{RunID: info.ID, ItemID: info.ItemID, Status: status, ExitCode: historyExit})
	s.manager.emitChanged()
	s.manager.emitFinished(snapshotCopy(info))
	if s.tempDir != "" {
		dir := s.tempDir
		time.AfterFunc(5*time.Second, func() { cleanupTempDir(dir) })
	}
	return s.snapshot()
}

func snapshotCopy(info model.RunSession) model.RunSession {
	out := info
	if info.EndedAt != nil {
		v := *info.EndedAt
		out.EndedAt = &v
	}
	if info.ExitCode != nil {
		v := *info.ExitCode
		out.ExitCode = &v
	}
	if info.FolderID != nil {
		v := *info.FolderID
		out.FolderID = &v
	}
	return out
}
