package runner

import (
	"fmt"
	"os"
	"sort"
	"strings"
	"sync"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

// spawnMu 保护带继承句柄的进程创建过程，避免并发创建时句柄被错误继承。
var spawnMu sync.Mutex

type spawnSpec struct {
	CmdLine    string
	WorkDir    string
	Env        map[string]string
	CaptureIO  bool
	NewConsole bool
}

type spawnedProcess struct {
	PID     int
	Process windows.Handle
	Job     windows.Handle
	Stdin   *os.File
	Stdout  *os.File
	Stderr  *os.File
}

// buildEnvBlock 将当前进程环境与条目覆盖变量合并为 CREATE_UNICODE_ENVIRONMENT 所需的内存块。
func buildEnvBlock(overrides map[string]string) []uint16 {
	type pair struct {
		keyLower string
		line     string
	}
	entries := map[string]pair{}
	for _, kv := range os.Environ() {
		idx := strings.Index(kv, "=")
		if idx <= 0 {
			continue
		}
		key := kv[:idx]
		entries[strings.ToLower(key)] = pair{keyLower: strings.ToLower(key), line: kv}
	}
	for k, v := range overrides {
		trimmedKey := strings.TrimSpace(k)
		if trimmedKey == "" {
			continue
		}
		lower := strings.ToLower(trimmedKey)
		entries[lower] = pair{keyLower: lower, line: trimmedKey + "=" + v}
	}
	keys := make([]string, 0, len(entries))
	for k := range entries {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	block := make([]uint16, 0, len(keys)*16)
	for _, k := range keys {
		line := entries[k].line
		block = append(block, utf16.Encode([]rune(line))...)
		block = append(block, 0)
	}
	block = append(block, 0)
	return block
}

func createInheritablePipe() (readHandle, writeHandle windows.Handle, err error) {
	if err := windows.CreatePipe(&readHandle, &writeHandle, nil, 0); err != nil {
		return 0, 0, err
	}
	return readHandle, writeHandle, nil
}

func closeHandle(h windows.Handle) {
	if h != 0 {
		_ = windows.CloseHandle(h)
	}
}

func closeFile(f *os.File) {
	if f != nil {
		_ = f.Close()
	}
}

// startProcess 使用 CreateProcessW 以挂起状态创建进程，加入 Job Object 后恢复主线程。
func startProcess(spec spawnSpec, killOnClose bool) (*spawnedProcess, error) {
	if strings.TrimSpace(spec.CmdLine) == "" {
		return nil, fmt.Errorf("启动命令为空，无法运行。")
	}

	var (
		childStdinRead  windows.Handle
		parentStdinW    windows.Handle
		parentStdoutR   windows.Handle
		childStdoutW    windows.Handle
		parentStderrR   windows.Handle
		childStderrW    windows.Handle
	)
	cleanupPipes := func() {
		closeHandle(childStdinRead)
		closeHandle(parentStdinW)
		closeHandle(parentStdoutR)
		closeHandle(childStdoutW)
		closeHandle(parentStderrR)
		closeHandle(childStderrW)
	}

	if spec.CaptureIO {
		var err error
		if childStdinRead, parentStdinW, err = createInheritablePipe(); err != nil {
			return nil, fmt.Errorf("创建输入管道失败：%w", err)
		}
		if parentStdoutR, childStdoutW, err = createInheritablePipe(); err != nil {
			cleanupPipes()
			return nil, fmt.Errorf("创建输出管道失败：%w", err)
		}
		if parentStderrR, childStderrW, err = createInheritablePipe(); err != nil {
			cleanupPipes()
			return nil, fmt.Errorf("创建错误流管道失败：%w", err)
		}
		// 仅子进程端允许继承。
		_ = windows.SetHandleInformation(childStdinRead, windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT)
		_ = windows.SetHandleInformation(childStdoutW, windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT)
		_ = windows.SetHandleInformation(childStderrW, windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT)
	}

	cmdLine16, err := windows.UTF16FromString(spec.CmdLine)
	if err != nil {
		cleanupPipes()
		return nil, fmt.Errorf("启动命令编码失败：%w", err)
	}
	var workDirPtr *uint16
	if strings.TrimSpace(spec.WorkDir) != "" {
		workDirPtr, err = windows.UTF16PtrFromString(spec.WorkDir)
		if err != nil {
			cleanupPipes()
			return nil, fmt.Errorf("工作目录编码失败：%w", err)
		}
	}
	envBlock := buildEnvBlock(spec.Env)

	var si windows.StartupInfo
	si.Cb = uint32(unsafe.Sizeof(si))
	flags := uint32(windows.CREATE_UNICODE_ENVIRONMENT | windows.CREATE_SUSPENDED)
	if spec.CaptureIO {
		flags |= windows.CREATE_NO_WINDOW
		si.Flags = windows.STARTF_USESTDHANDLES | windows.STARTF_USESHOWWINDOW
		si.ShowWindow = windows.SW_HIDE
		si.StdInput = childStdinRead
		si.StdOutput = childStdoutW
		si.StdErr = childStderrW
	} else if spec.NewConsole {
		flags |= windows.CREATE_NEW_CONSOLE
		si.Flags = windows.STARTF_USESHOWWINDOW
		si.ShowWindow = windows.SW_SHOWNORMAL
	} else {
		si.Flags = windows.STARTF_USESHOWWINDOW
		si.ShowWindow = windows.SW_HIDE
	}

	var pi windows.ProcessInformation
	spawnMu.Lock()
	err = windows.CreateProcess(
		nil,
		&cmdLine16[0],
		nil,
		nil,
		spec.CaptureIO,
		flags,
		&envBlock[0],
		workDirPtr,
		&si,
		&pi,
	)
	// 立即撤销子进程端的继承标记，避免影响后续进程创建。
	if spec.CaptureIO {
		_ = windows.SetHandleInformation(childStdinRead, windows.HANDLE_FLAG_INHERIT, 0)
		_ = windows.SetHandleInformation(childStdoutW, windows.HANDLE_FLAG_INHERIT, 0)
		_ = windows.SetHandleInformation(childStderrW, windows.HANDLE_FLAG_INHERIT, 0)
	}
	spawnMu.Unlock()
	if err != nil {
		cleanupPipes()
		return nil, fmt.Errorf("启动进程失败：%w", err)
	}
	// 父进程关闭子端句柄。
	closeHandle(childStdinRead)
	closeHandle(childStdoutW)
	closeHandle(childStderrW)

	job, jobErr := createJobObject(killOnClose)
	if jobErr == nil {
		if assignErr := windows.AssignProcessToJobObject(job, pi.Process); assignErr != nil {
			_ = windows.CloseHandle(job)
			job = 0
		}
	} else {
		job = 0
	}

	if _, err := windows.ResumeThread(pi.Thread); err != nil {
		if job != 0 {
			_ = windows.TerminateJobObject(job, 1)
			_ = windows.CloseHandle(job)
		}
		_ = windows.TerminateProcess(pi.Process, 1)
		_ = windows.CloseHandle(pi.Thread)
		_ = windows.CloseHandle(pi.Process)
		closeHandle(parentStdinW)
		closeHandle(parentStdoutR)
		closeHandle(parentStderrR)
		return nil, fmt.Errorf("恢复进程主线程失败：%w", err)
	}
	_ = windows.CloseHandle(pi.Thread)

	result := &spawnedProcess{
		PID:     int(pi.ProcessId),
		Process: pi.Process,
		Job:     job,
	}
	if spec.CaptureIO {
		result.Stdin = os.NewFile(uintptr(parentStdinW), "stdin")
		result.Stdout = os.NewFile(uintptr(parentStdoutR), "stdout")
		result.Stderr = os.NewFile(uintptr(parentStderrR), "stderr")
	}
	return result, nil
}
