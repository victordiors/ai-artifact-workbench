package runner

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/syswin"
)

func isScriptSubtype(subtype string) bool {
	switch subtype {
	case "script_cmd", "script_ps", "script_other":
		return true
	}
	return false
}

func combineCommandArgs(item model.ItemDetail, extra string) string {
	parts := []string{}
	if strings.TrimSpace(item.LaunchArguments) != "" {
		parts = append(parts, strings.TrimSpace(item.LaunchArguments))
	}
	if strings.TrimSpace(extra) != "" {
		parts = append(parts, strings.TrimSpace(extra))
	}
	return strings.Join(parts, " ")
}

func quoteWindowsPath(path string) string {
	return `"` + path + `"`
}

func escapePowerShellLiteral(text string) string {
	return strings.ReplaceAll(text, "'", "''")
}

// resolveWorkDir 按「显式覆盖 > 条目 workDir > 脚本所在目录 > 所属目录 linkedPath > 用户目录」解析工作目录。
func (m *Manager) resolveWorkDir(item model.ItemDetail, override string) (string, error) {
	if strings.TrimSpace(override) != "" {
		dir := model.NormalizeWindowsPath(override)
		info, err := os.Stat(dir)
		if err != nil || !info.IsDir() {
			return "", fmt.Errorf("工作目录不存在：%s，请检查或重新设置。", dir)
		}
		return dir, nil
	}
	if strings.TrimSpace(item.WorkDir) != "" {
		dir := model.NormalizeWindowsPath(item.WorkDir)
		info, err := os.Stat(dir)
		if err != nil || !info.IsDir() {
			return "", fmt.Errorf("工作目录不存在：%s，请检查或重新设置。", dir)
		}
		return dir, nil
	}
	if item.Kind == model.KindFile && item.FilePath != "" {
		dir := model.GetParentPath(item.FilePath)
		if dir != "" {
			if info, err := os.Stat(dir); err == nil && info.IsDir() {
				return dir, nil
			}
		}
	}
	if item.FolderID != nil {
		folders, err := m.store.Folders()
		if err == nil {
			for _, f := range folders {
				if f.ID == *item.FolderID && strings.TrimSpace(f.LinkedPath) != "" {
					linked := model.NormalizeWindowsPath(f.LinkedPath)
					if info, statErr := os.Stat(linked); statErr == nil && info.IsDir() {
						return linked, nil
					}
				}
			}
		}
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		return home, nil
	}
	return ".", nil
}

func ensureScriptFileExists(item model.ItemDetail) error {
	info, err := os.Stat(item.FilePath)
	if err != nil || info.IsDir() {
		return fmt.Errorf("「%s」的文件路径已失效，请先重新定位。", item.Name)
	}
	return nil
}

func cmdScriptContent(workDir, command string) string {
	var b strings.Builder
	b.WriteString("@echo off\r\n")
	b.WriteString("setlocal\r\n")
	b.WriteString("cd /d ")
	b.WriteString(quoteWindowsPath(workDir))
	b.WriteString("\r\n")
	b.WriteString(command)
	b.WriteString("\r\n")
	return b.String()
}

func psScriptContent(workDir, command string) string {
	var b strings.Builder
	b.WriteString("[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\r\n")
	b.WriteString("$OutputEncoding = [System.Text.Encoding]::UTF8\r\n")
	b.WriteString("Set-Location -LiteralPath '")
	b.WriteString(escapePowerShellLiteral(workDir))
	b.WriteString("'\r\n")
	b.WriteString(command)
	b.WriteString("\r\n")
	return b.String()
}

func writeGB18030Script(path, content string) error {
	encoded, err := EncodeGB18030(content)
	if err != nil {
		return fmt.Errorf("生成临时脚本失败：%w", err)
	}
	if err := os.WriteFile(path, encoded, 0o644); err != nil {
		return fmt.Errorf("写入临时脚本失败：%w", err)
	}
	return nil
}

func writeUTF8BOMScript(path, content string) error {
	data := append([]byte{0xEF, 0xBB, 0xBF}, []byte(content)...)
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return fmt.Errorf("写入临时脚本失败：%w", err)
	}
	return nil
}

type launchPlan struct {
	spawn         spawnSpec
	tempDir       string
	stdinEncoding string
}

// buildPlan 将条目转换为可执行的进程启动计划，必要时生成临时脚本。
func (m *Manager) buildPlan(item model.ItemDetail, mode, workDirOverride, extraArgs, runID string) (launchPlan, error) {
	workDir, err := m.resolveWorkDir(item, workDirOverride)
	if err != nil {
		return launchPlan{}, err
	}
	args := combineCommandArgs(item, extraArgs)
	plan := launchPlan{
		tempDir:       "",
		stdinEncoding: "utf8",
	}
	plan.spawn.WorkDir = workDir
	plan.spawn.Env = item.Env
	plan.spawn.CaptureIO = mode == model.RunModeInApp
	plan.spawn.NewConsole = mode == model.RunModeExternal

	cleanupOnError := func(err error) (launchPlan, error) {
		if plan.tempDir != "" {
			cleanupTempDir(plan.tempDir)
		}
		return launchPlan{}, err
	}

	shell := item.Shell
	if shell == "" {
		shell = model.ShellCMD
	}

	switch item.Kind {
	case model.KindCommand:
		plan.tempDir = m.tempRunDir(runID)
		if err := os.MkdirAll(plan.tempDir, 0o755); err != nil {
			return launchPlan{}, fmt.Errorf("创建临时脚本目录失败：%w", err)
		}
		commandLine := item.Command
		if args != "" {
			commandLine = commandLine + " " + args
		}
		if shell == model.ShellPowerShell {
			scriptPath := filepath.Join(plan.tempDir, "run.ps1")
			if err := writeUTF8BOMScript(scriptPath, psScriptContent(workDir, commandLine)); err != nil {
				return cleanupOnError(err)
			}
			noExit := ""
			if mode == model.RunModeExternal && item.KeepWindowOpen {
				noExit = "-NoExit "
			}
			plan.spawn.CmdLine = fmt.Sprintf(`powershell.exe %s-NoLogo -NoProfile -ExecutionPolicy Bypass -File %s`, noExit, quoteWindowsPath(scriptPath))
			plan.stdinEncoding = "utf8"
			return plan, nil
		}
		scriptPath := filepath.Join(plan.tempDir, "run.cmd")
		if err := writeGB18030Script(scriptPath, cmdScriptContent(workDir, commandLine)); err != nil {
			return cleanupOnError(err)
		}
		switchFlag := "/c"
		if mode == model.RunModeExternal && item.KeepWindowOpen {
			switchFlag = "/k"
		}
		plan.spawn.CmdLine = fmt.Sprintf(`cmd.exe /d /s %s ""%s""`, switchFlag, scriptPath)
		plan.stdinEncoding = "gb18030"
		return plan, nil

	case model.KindFile:
		switch item.Subtype {
		case "script_cmd":
			if err := ensureScriptFileExists(item); err != nil {
				return launchPlan{}, err
			}
			inner := `call "` + item.FilePath + `"`
			if args != "" {
				inner += " " + args
			}
			switchFlag := "/c"
			if mode == model.RunModeExternal && item.KeepWindowOpen {
				switchFlag = "/k"
			}
			plan.spawn.CmdLine = fmt.Sprintf(`cmd.exe /d /s %s "%s"`, switchFlag, inner)
			plan.stdinEncoding = "gb18030"
			return plan, nil

		case "script_ps":
			if err := ensureScriptFileExists(item); err != nil {
				return launchPlan{}, err
			}
			noExit := ""
			if mode == model.RunModeExternal && item.KeepWindowOpen {
				noExit = "-NoExit "
			}
			cmdLine := fmt.Sprintf(`powershell.exe %s-NoLogo -NoProfile -ExecutionPolicy Bypass -File %s`, noExit, quoteWindowsPath(item.FilePath))
			if args != "" {
				cmdLine += " " + args
			}
			plan.spawn.CmdLine = cmdLine
			plan.stdinEncoding = "utf8"
			return plan, nil

		case "script_other":
			if err := ensureScriptFileExists(item); err != nil {
				return launchPlan{}, err
			}
			ext := strings.ToLower(filepath.Ext(item.FilePath))
			switch ext {
			case ".py", ".pyw":
				interp, err := m.resolvePython()
				if err != nil {
					return launchPlan{}, err
				}
				parts := []string{quoteWindowsPath(interp.Exe)}
				parts = append(parts, interp.PrefixArgs...)
				parts = append(parts, quoteWindowsPath(item.FilePath))
				if args != "" {
					parts = append(parts, args)
				}
				plan.spawn.CmdLine = strings.Join(parts, " ")
				plan.stdinEncoding = "utf8"
				return plan, nil
			case ".vbs", ".js":
				cmdLine := fmt.Sprintf(`wscript.exe //B //Nologo %s`, quoteWindowsPath(item.FilePath))
				if args != "" {
					cmdLine += " " + args
				}
				plan.spawn.CmdLine = cmdLine
				plan.stdinEncoding = "utf8"
				return plan, nil
			default:
				return launchPlan{}, errors.New("暂不支持直接运行该类型的脚本，请改为命令条目并填写解释器。")
			}
		default:
			return launchPlan{}, fmt.Errorf("「%s」不是可直接运行的脚本或命令。", item.Name)
		}
	}
	return launchPlan{}, fmt.Errorf("无法识别该条目的运行类型。")
}

// Launch 启动条目或使用系统默认程序打开普通文件。
func (m *Manager) Launch(item model.ItemDetail, opts LaunchOptions) (model.LaunchResult, error) {
	if item.DeletedAt != nil {
		return model.LaunchResult{}, errors.New("未找到该产物记录，可能已被移入回收站。")
	}
	terminal := item.Kind == model.KindCommand || isScriptSubtype(item.Subtype)
	mode := item.RunMode
	if opts.ModeOverride != "" {
		if !model.ContainsString(model.ValidRunModes, opts.ModeOverride) {
			return model.LaunchResult{}, errors.New("运行方式不合法，请选择工作台内运行或独立窗口运行。")
		}
		mode = opts.ModeOverride
	}
	if mode == "" {
		mode = model.RunModeInApp
	}

	if item.Kind == model.KindFile {
		info, err := os.Stat(item.FilePath)
		if err != nil || info.IsDir() {
			return model.LaunchResult{}, fmt.Errorf("「%s」的文件路径已失效，请先重新定位。", item.Name)
		}
	}

	if !terminal {
		args := combineCommandArgs(item, opts.ExtraArgs)
		workDir := item.WorkDir
		if strings.TrimSpace(opts.WorkDirOverride) != "" {
			workDir = model.NormalizeWindowsPath(opts.WorkDirOverride)
		}
		if err := syswin.OpenItemWithDefaultApp(item.FilePath, args, workDir); err != nil {
			return model.LaunchResult{}, err
		}
		now := m.nowMillis()
		if err := m.store.SetItemRunStats(item.ID, now, item.LaunchCount+1); err != nil {
			m.logger.Warn("更新启动次数失败：%v", err)
		}
		m.emitChanged()
		return model.LaunchResult{
			Kind:     "opened",
			ItemID:   item.ID,
			ItemName: item.Name,
			Status:   "opened",
			Message:  fmt.Sprintf("已使用系统默认程序打开「%s」", item.Name),
		}, nil
	}

	allowConcurrent := item.AllowConcurrent
	if opts.AllowConcurrentOverride != nil {
		allowConcurrent = *opts.AllowConcurrentOverride
	}
	if existing := m.runningSessionForItem(item.ID); existing != nil && !allowConcurrent {
		info := existing.snapshot()
		return model.LaunchResult{
			Kind:      "already_running",
			RunID:     info.ID,
			ItemID:    item.ID,
			ItemName:  item.Name,
			Mode:      info.Mode,
			Status:    "already_running",
			Message:   fmt.Sprintf("「%s」已在运行中，已为你定位到运行面板", item.Name),
			ErrorCode: "already_running",
			NextStep:  "可查看运行面板输出，或先停止现有运行；若需同时运行多个实例，请在编辑中开启允许并存。",
		}, nil
	}

	runID := m.newRunID()
	plan, err := m.buildPlan(item, mode, opts.WorkDirOverride, opts.ExtraArgs, runID)
	if err != nil {
		return model.LaunchResult{}, err
	}
	startedAt := m.nowMillis()
	info := model.RunSession{
		ID:           runID,
		ItemID:       item.ID,
		ItemName:     item.Name,
		Mode:         mode,
		Status:       model.StatusRunning,
		StartedAt:    startedAt,
		AcceptsInput: mode == model.RunModeInApp,
		FolderID:     item.FolderID,
		WorkDir:      plan.spawn.WorkDir,
	}
	sess := newSession(m, info, plan.tempDir, plan.stdinEncoding)

	spawned, err := startProcess(plan.spawn, mode == model.RunModeInApp)
	if err != nil {
		if plan.tempDir != "" {
			cleanupTempDir(plan.tempDir)
		}
		return model.LaunchResult{}, err
	}

	sess.mu.Lock()
	sess.info.PID = spawned.PID
	sess.process = spawned.Process
	sess.job = spawned.Job
	sess.stdin = spawned.Stdin
	sess.mu.Unlock()

	initiatedBy := opts.InitiatedBy
	if initiatedBy == "" {
		initiatedBy = "user"
	}
	m.registerSession(sess)
	if err := m.store.InsertRun(sess.snapshot(), initiatedBy); err != nil {
		m.logger.Error("写入运行历史失败：%v", err)
	}
	if err := m.store.SetItemRunStats(item.ID, startedAt, item.LaunchCount+1); err != nil {
		m.logger.Warn("更新启动次数失败：%v", err)
	}

	if spawned.Stdout != nil {
		sess.readers.Add(1)
		go pumpStream(sess, spawned.Stdout)
	}
	if spawned.Stderr != nil {
		sess.readers.Add(1)
		go pumpStream(sess, spawned.Stderr)
	}
	if mode == model.RunModeExternal {
		sess.pushLine("独立窗口方式运行时，输出由外部终端窗口承载，此处仅展示状态摘要。")
	}
	go m.waitForExit(sess)
	m.emitChanged()

	message := fmt.Sprintf("已启动「%s」，正在运行面板输出日志", item.Name)
	if mode == model.RunModeExternal {
		message = fmt.Sprintf("已在独立窗口启动「%s」", item.Name)
	}
	return model.LaunchResult{
		Kind:     "started",
		RunID:    runID,
		Mode:     mode,
		Message:  message,
		Status:   "running",
		ItemID:   item.ID,
		ItemName: item.Name,
	}, nil
}

func pumpStream(sess *session, file *os.File) {
	defer sess.readers.Done()
	defer file.Close()
	var decoder LineDecoder
	buf := make([]byte, 8192)
	for {
		n, err := file.Read(buf)
		if n > 0 {
			decoder.Feed(buf[:n], sess.pushLine)
		}
		if err != nil {
			decoder.Flush(sess.pushLine)
			return
		}
	}
}
