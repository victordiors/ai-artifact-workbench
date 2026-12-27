package services

import (
	"fmt"
	"os"
	"sort"
	"strings"

	"ai-artifact-workbench/internal/mcpserver"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/runner"
)

func statusText(status string) string {
	switch status {
	case model.StatusRunning:
		return "运行中"
	case model.StatusExited:
		return "已退出"
	case model.StatusStopped:
		return "已停止"
	case model.StatusFailed:
		return "失败"
	case "opened":
		return "已打开"
	case "already_running":
		return "已在运行"
	}
	if status == "" {
		return "未知"
	}
	return status
}

func normalizeIDs(ids []string) []string {
	seen := map[string]bool{}
	out := []string{}
	for _, id := range ids {
		id = strings.TrimSpace(id)
		if id == "" || seen[id] {
			continue
		}
		seen[id] = true
		out = append(out, id)
	}
	return out
}

// MoveToTrashForMcp 实现 move_to_trash 工具，将产物与目录（含子项）同批次移入回收站。
func (s *WorkbenchService) moveToTrashForMcp(in mcpserver.MoveToTrashIn, clientKey string) (mcpserver.MoveToTrashOut, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.MoveToTrashOut{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	fail := func(code, msg, next string) mcpserver.MoveToTrashOut {
		out := mcpserver.MoveToTrashOut{}
		out.ErrorFields = mcpErrorFields(code, msg, next, nil)
		out.ToolMeta = mcpserver.ToolMeta{Summary: msg, IsError: true}
		return out
	}
	itemIDs := normalizeIDs(in.ItemIDs)
	folderIDs := normalizeIDs(in.FolderIDs)
	if len(itemIDs) == 0 && len(folderIDs) == 0 {
		return fail("invalid_argument", "请至少提供一组要移入回收站的 ID（itemIds 或 folderIds）。",
			"请从 list_items 或 list_directories 取得 id 后重试。"), nil
	}
	details, _ := s.store.ItemsDetailed()
	folders, _ := s.store.Folders()
	existingAny := false
	alreadyBatch := ""
	itemByID := map[string]model.ItemDetail{}
	for _, d := range details {
		itemByID[d.ID] = d
	}
	folderByID := map[string]model.Folder{}
	for _, f := range folders {
		folderByID[f.ID] = f
	}
	for _, id := range itemIDs {
		if d, ok := itemByID[id]; ok {
			existingAny = true
			if d.DeletedAt != nil && d.DeletionBatchID != nil {
				alreadyBatch = *d.DeletionBatchID
			}
		}
	}
	for _, id := range folderIDs {
		if f, ok := folderByID[id]; ok {
			existingAny = true
			if f.DeletedAt != nil && f.DeletionBatchID != nil {
				alreadyBatch = *f.DeletionBatchID
			}
		}
	}
	if !existingAny {
		return fail("not_found", "未找到要移入回收站的产物或目录，请确认 ID 是否正确。",
			"请先调用 list_items 或 list_directories 查看有效 ID 后重试。"), nil
	}
	batchID, trashedItems, trashedFolders, err := s.store.TrashRecords(itemIDs, folderIDs)
	if err != nil {
		return fail("internal_error", fmt.Sprintf("移入回收站失败：%v", err),
			"请稍后重试；若持续失败请查看工作台日志。"), nil
	}
	if trashedItems == 0 && trashedFolders == 0 {
		out := mcpserver.MoveToTrashOut{DeletionBatchID: alreadyBatch, TrashedItemCount: 0, TrashedFolderCount: 0}
		out.ToolMeta = mcpserver.ToolMeta{Summary: "所选记录已在回收站中，无需重复操作。"}
		return out, nil
	}
	reason := strings.TrimSpace(in.Reason)
	summary := fmt.Sprintf("由 AI 执行：将产物 %d 项、目录 %d 个移入工作台回收站", trashedItems, trashedFolders)
	if reason != "" {
		summary += fmt.Sprintf("（原因：%s）", reason)
	}
	s.addActivityLocked(model.ActivityEntry{
		Actor: model.ActorAI, SourceClientKey: clientKey, Action: "remove",
		TargetKind: "system", TargetName: "批量移入回收站", Summary: summary,
	})
	s.scheduleChangedLocked()
	out := mcpserver.MoveToTrashOut{
		DeletionBatchID: batchID, TrashedItemCount: trashedItems, TrashedFolderCount: trashedFolders,
	}
	out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf(
		"已移入工作台回收站：产物 %d 项、目录 %d 个（批次 %s）；电脑上的原文件未受任何影响，可在界面「回收站」中恢复或彻底清理。",
		trashedItems, trashedFolders, batchID)}
	return out, nil
}

// RestoreFromTrashForMcp 实现 restore_from_trash 工具。
func (s *WorkbenchService) restoreFromTrashForMcp(in mcpserver.RestoreFromTrashIn, clientKey string) (mcpserver.RestoreFromTrashOut, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.store == nil {
		return mcpserver.RestoreFromTrashOut{}, fmt.Errorf("工作台后台尚未初始化。")
	}
	fail := func(code, msg, next string) mcpserver.RestoreFromTrashOut {
		out := mcpserver.RestoreFromTrashOut{Warnings: []string{}}
		out.ErrorFields = mcpErrorFields(code, msg, next, nil)
		out.ToolMeta = mcpserver.ToolMeta{Summary: msg, IsError: true}
		return out
	}
	ids := []string{}
	if batch := strings.TrimSpace(in.DeletionBatchID); batch != "" {
		ids = append(ids, batch)
	}
	ids = append(ids, normalizeIDs(in.ItemIDs)...)
	ids = append(ids, normalizeIDs(in.FolderIDs)...)
	ids = normalizeIDs(ids)
	if len(ids) == 0 {
		return fail("invalid_argument", "请至少提供一组要恢复的 ID（deletionBatchId、itemIds 或 folderIds）。",
			"请先在工作台界面「回收站」查看批次号或记录 ID 后重试。"), nil
	}
	expanded, err := s.store.ExpandTrashIDs(ids)
	if err != nil {
		return fail("internal_error", "解析回收站批次失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。"), nil
	}
	foldersBefore, _ := s.store.Folders()
	itemsBefore, _ := s.store.ItemsDetailed()
	selectedFolders := 0
	selectedItems := 0
	activeMatch := false
	folderMap := map[string]model.Folder{}
	for _, f := range foldersBefore {
		folderMap[f.ID] = f
	}
	itemMap := map[string]model.ItemDetail{}
	for _, d := range itemsBefore {
		itemMap[d.ID] = d
	}
	for id := range expanded {
		if f, ok := folderMap[id]; ok {
			if f.DeletedAt != nil {
				selectedFolders++
			} else {
				activeMatch = true
			}
		}
		if d, ok := itemMap[id]; ok {
			if d.DeletedAt != nil {
				selectedItems++
			} else {
				activeMatch = true
			}
		}
	}
	if selectedFolders == 0 && selectedItems == 0 {
		if activeMatch {
			out := mcpserver.RestoreFromTrashOut{Warnings: []string{}}
			out.ToolMeta = mcpserver.ToolMeta{Summary: "所选记录当前不在回收站中，无需恢复。"}
			return out, nil
		}
		return fail("not_found", "未找到对应的回收站记录或批次，可能已被彻底清理。",
			"请先在工作台界面「回收站」确认记录是否仍存在。"), nil
	}
	res, err := s.store.RestoreTrashEntries(ids)
	if err != nil {
		return fail("internal_error", fmt.Sprintf("从回收站恢复失败：%v", err),
			"请稍后重试；若持续失败请查看工作台日志。"), nil
	}
	warnings := append([]string{}, res.Messages...)
	if warnings == nil {
		warnings = []string{}
	}
	if selectedItems > 0 || selectedFolders > 0 {
		s.addActivityLocked(model.ActivityEntry{
			Actor: model.ActorAI, SourceClientKey: clientKey, Action: "restore",
			TargetKind: "system", TargetName: "回收站恢复",
			Summary: fmt.Sprintf("由 AI 执行：从回收站恢复了目录 %d 个、产物 %d 项", selectedFolders, selectedItems),
		})
		s.scheduleChangedLocked()
	}
	out := mcpserver.RestoreFromTrashOut{
		RestoredItemCount: selectedItems, RestoredFolderCount: selectedFolders, Warnings: warnings,
	}
	summary := fmt.Sprintf("已从回收站恢复产物 %d 项、目录 %d 个。", selectedItems, selectedFolders)
	if len(warnings) > 0 {
		summary += fmt.Sprintf("有 %d 条提醒（如父目录缺失已回根、同级重名已改名），请查看 warnings。", len(warnings))
	}
	out.ToolMeta = mcpserver.ToolMeta{Summary: summary}
	return out, nil
}

func launchErrorResult(detail *model.ItemDetail, err error, waitSeconds int) mcpserver.LaunchItemOut {
	text := err.Error()
	lower := strings.ToLower(text)
	code := "command_failed"
	next := "请查看工作台日志与运行记录，修正条目配置后重试。"
	switch {
	case strings.Contains(text, "Python") && (strings.Contains(text, "未找到") || strings.Contains(text, "不可用")):
		code = "python_not_found"
		next = "请在工作台「设置」中填写可用的 Python 解释器路径，或安装 Python 后重试。"
	case strings.Contains(text, "失效") || (strings.Contains(text, "不存在") && (strings.Contains(text, "文件") || strings.Contains(text, "路径"))):
		code = "path_missing"
		if strings.Contains(text, "文件") {
			next = "请确认文件是否被移动或删除；请用户在工作台中使用「重新定位」更新文件路径后再重试。"
		} else {
			next = "请检查工作目录是否存在；可在调用时使用 workingDirectoryOverride 临时指定有效目录，或请用户修改条目工作目录。"
		}
	case strings.Contains(text, "已在运行") || strings.Contains(text, "并发"):
		code = "command_failed"
		next = "请先停止现有运行实例，或在该产物的编辑中开启「允许同时运行」后重试。"
	case strings.Contains(text, "不支持") || strings.Contains(text, "无法识别") || strings.Contains(text, "不是可直接运行") || strings.Contains(text, "运行方式不合法"):
		code = "invalid_argument"
		next = "请在工作台检查该产物的类型与运行方式，或改为命令类条目后重试。"
	case strings.Contains(lower, "access is denied") || strings.Contains(text, "拒绝访问"):
		code = "command_failed"
		next = "系统拒绝启动该程序，请检查文件执行权限或安全软件拦截情况。"
	}
	out := mcpserver.LaunchItemOut{TailOutput: []string{}, Message: text}
	if detail != nil {
		out.ItemID = detail.ID
		out.Name = detail.Name
	}
	out.ErrorFields = mcpErrorFields(code, text, next, nil)
	out.ToolMeta = mcpserver.ToolMeta{Summary: "启动失败：" + text, IsError: true}
	_ = waitSeconds
	return out
}

// LaunchItemForMcp 实现 launch_item 工具。
func (s *WorkbenchService) launchItemForMcp(in mcpserver.LaunchItemIn, clientKey string) (mcpserver.LaunchItemOut, error) {
	s.mu.Lock()
	if s.store == nil {
		s.mu.Unlock()
		return mcpserver.LaunchItemOut{TailOutput: []string{}}, fmt.Errorf("工作台后台尚未初始化。")
	}
	detail, ef := s.selectItemLocked(in.ID, in.Name, "", in.FolderPath)
	if ef != nil {
		s.mu.Unlock()
		out := mcpserver.LaunchItemOut{TailOutput: []string{}, Message: ef.Message, ErrorFields: *ef}
		out.ToolMeta = mcpserver.ToolMeta{Summary: ef.Message, IsError: true}
		return out, nil
	}
	if detail.Kind == model.KindFile {
		info, statErr := os.Stat(detail.FilePath)
		if strings.TrimSpace(detail.FilePath) == "" || statErr != nil || info.IsDir() {
			s.mu.Unlock()
			missingMsg := fmt.Sprintf("文件路径不存在：%s", detail.FilePath)
			out := mcpserver.LaunchItemOut{
				ItemID: detail.ID, Name: detail.Name, TailOutput: []string{}, Message: missingMsg,
				ErrorFields: mcpErrorFields("path_missing", missingMsg,
					"请确认文件是否被移动或删除；请用户在工作台中使用「重新定位」更新文件路径后再重试。", nil),
			}
			out.ToolMeta = mcpserver.ToolMeta{Summary: "启动失败：文件路径不存在。", IsError: true}
			return out, nil
		}
	}
	waitSec := 3
	if in.WaitSeconds != nil {
		waitSec = *in.WaitSeconds
		if waitSec < 0 {
			waitSec = 0
		}
		if waitSec > 30 {
			waitSec = 30
		}
	}
	tailLines := 30
	if in.TailLines != nil {
		tailLines = *in.TailLines
		if tailLines < 1 {
			tailLines = 1
		}
		if tailLines > 500 {
			tailLines = 500
		}
	}
	opts := runner.LaunchOptions{
		ExtraArgs:               in.ExtraArgs,
		WorkDirOverride:         strings.TrimSpace(in.WorkingDirectoryOverride),
		AllowConcurrentOverride: in.AllowConcurrent,
		InitiatedBy:             "mcp:" + clientKey,
	}
	s.mu.Unlock()

	res, launchErr := s.launchCore(detail.ID, opts, model.ActorAI, clientKey)
	if launchErr != nil {
		return launchErrorResult(detail, launchErr, waitSec), nil
	}
	out := mcpserver.LaunchItemOut{TailOutput: []string{}, ItemID: detail.ID, Name: detail.Name, Message: res.Message}
	mode := res.Mode
	switch res.Kind {
	case "opened":
		out.Status = "opened"
		out.Mode = "opened"
		out.Message = res.Message
		out.ToolMeta = mcpserver.ToolMeta{Summary: res.Message}
		return out, nil
	case "already_running":
		out.Status = "already_running"
		out.RunID = res.RunID
		out.Mode = mode
		out.Message = res.Message
		if run := s.currentRunner(); run != nil {
			out.TailOutput = run.TailOutput(res.RunID, tailLines)
			if st, _ := run.StatusOf(res.RunID); st != nil {
				out.ExitCode = st.ExitCode
			}
		}
		if out.TailOutput == nil {
			out.TailOutput = []string{}
		}
		out.ToolMeta = mcpserver.ToolMeta{Summary: res.Message}
		return out, nil
	default:
		run := s.currentRunner()
		if run == nil {
			return launchErrorResult(detail, fmt.Errorf("运行引擎尚未就绪。"), waitSec), nil
		}
		out.RunID = res.RunID
		out.Mode = mode
		var st *runner.RunStatus
		if waitSec > 0 {
			st, _ = run.WaitRun(res.RunID, waitSec)
		}
		if st == nil {
			st, _ = run.StatusOf(res.RunID)
		}
		if st == nil {
			out.Status = model.StatusRunning
			out.Message = res.Message
			out.ToolMeta = mcpserver.ToolMeta{Summary: res.Message}
			return out, nil
		}
		out.Status = st.Status
		out.ExitCode = st.ExitCode
		if lines := run.TailOutput(res.RunID, tailLines); lines != nil {
			out.TailOutput = lines
		}
		switch st.Status {
		case model.StatusRunning:
			out.Message = fmt.Sprintf("「%s」正在运行中（运行 ID：%s），已等待 %d 秒仍未结束，可稍后用 get_run_status 查看输出与状态。", detail.Name, res.RunID, waitSec)
			out.ToolMeta = mcpserver.ToolMeta{Summary: out.Message}
			return out, nil
		case model.StatusExited:
			if st.ExitCode == nil || *st.ExitCode == 0 {
				out.Message = fmt.Sprintf("「%s」已运行结束，退出码 0。", detail.Name)
				out.ToolMeta = mcpserver.ToolMeta{Summary: out.Message}
				return out, nil
			}
			codeMsg := fmt.Sprintf("「%s」运行结束但退出码非零（%d），请查看 tailOutput 排查原因。", detail.Name, *st.ExitCode)
			out.Message = codeMsg
			out.ErrorFields = mcpErrorFields("command_failed", codeMsg,
				"请查看 tailOutput 中的错误输出，修正命令或配置后重试。", nil)
			out.ToolMeta = mcpserver.ToolMeta{Summary: codeMsg, IsError: true}
			return out, nil
		case model.StatusStopped:
			out.Message = fmt.Sprintf("「%s」的运行已被停止。", detail.Name)
			out.ToolMeta = mcpserver.ToolMeta{Summary: out.Message}
			return out, nil
		default:
			msg := fmt.Sprintf("「%s」运行失败（状态：%s），请查看 tailOutput 排查原因。", detail.Name, statusText(st.Status))
			out.Message = msg
			out.ErrorFields = mcpErrorFields("command_failed", msg,
				"请查看 tailOutput 中的错误输出，修正命令或配置后重试。", nil)
			out.ToolMeta = mcpserver.ToolMeta{Summary: msg, IsError: true}
			return out, nil
		}
	}
}

func (s *WorkbenchService) currentRunner() *runner.Manager {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.runner
}

// GetRunStatusForMcp 实现 get_run_status 工具。
func (s *WorkbenchService) getRunStatusForMcp(in mcpserver.GetRunStatusIn) (mcpserver.GetRunStatusOut, error) {
	s.mu.Lock()
	if err := s.isReadyLocked(); err != nil {
		s.mu.Unlock()
		return mcpserver.GetRunStatusOut{TailOutput: []string{}}, err
	}
	run := s.runner
	runID := strings.TrimSpace(in.RunID)
	itemID := strings.TrimSpace(in.ItemID)
	storeRef := s.store
	s.mu.Unlock()

	fail := func(code, msg, next string) mcpserver.GetRunStatusOut {
		out := mcpserver.GetRunStatusOut{TailOutput: []string{}}
		out.ErrorFields = mcpErrorFields(code, msg, next, nil)
		out.ToolMeta = mcpserver.ToolMeta{Summary: msg, IsError: true}
		return out
	}
	if runID == "" && itemID == "" {
		return fail("invalid_argument", "请提供 runId 或 itemId 来查询运行状态。",
			"runId 可从 launch_item 的返回中获得；itemId 可从 list_items 获得。"), nil
	}
	if runID == "" {
		records, err := storeRef.RunRecordsForItem(itemID)
		if err != nil {
			return fail("internal_error", "读取运行历史失败，请稍后重试。", "请稍后重试；若持续失败请查看工作台日志。"), nil
		}
		if len(records) == 0 {
			return fail("not_found", fmt.Sprintf("未找到产物（itemId：%s）的任何运行记录。", itemID),
				"请先调用 launch_item 启动该产物，再查询运行状态。"), nil
		}
		runID = records[0].ID
	}
	tailLines := 80
	if in.TailLines != nil {
		tailLines = *in.TailLines
		if tailLines < 1 {
			tailLines = 1
		}
		if tailLines > 500 {
			tailLines = 500
		}
	}
	st, err := run.StatusOf(runID)
	if err != nil {
		return fail("internal_error", fmt.Sprintf("查询运行状态失败：%v", err), "请稍后重试；若持续失败请查看工作台日志。"), nil
	}
	if st == nil {
		return fail("not_found", fmt.Sprintf("未找到运行会话（runId：%s）。", runID),
			"请检查 runId 是否正确；可调用 launch_item 重新启动并获得新的 runId。"), nil
	}
	out := mcpserver.GetRunStatusOut{
		RunID: st.RunID, ItemID: st.ItemID, Status: st.Status, PID: st.PID,
		StartedAt: st.StartedAt, EndedAt: st.EndedAt, ExitCode: st.ExitCode,
		TailOutput: []string{}, OutputAvailable: st.Tracked,
	}
	if st.Tracked {
		if lines := run.TailOutput(runID, tailLines); lines != nil {
			out.TailOutput = lines
		}
		summary := fmt.Sprintf("运行任务 %s（「%s」）当前状态：%s。", st.RunID, st.ItemName, statusText(st.Status))
		if st.Status == model.StatusRunning && st.Mode == model.RunModeExternal {
			summary += "独立窗口任务的输出由外部终端承载，此处仅展示状态摘要。"
		}
		out.ToolMeta = mcpserver.ToolMeta{Summary: summary}
		return out, nil
	}
	// 重启后历史记录：输出不可用，明确给出中文提示。
	hint := "该运行记录来自重启前的历史会话，当前进程已无法读取当时的输出（outputAvailable=false）。如需最新输出，请重新调用 launch_item 启动。"
	displayStatus := st.Status
	if displayStatus == model.StatusRunning {
		displayStatus = model.StatusFailed
		out.Status = model.StatusFailed
	}
	summary := fmt.Sprintf("运行任务 %s 当前状态：%s（历史记录，输出已不可用）。", st.RunID, statusText(displayStatus))
	if st.Error != "" {
		summary += "备注：" + st.Error + "。"
	}
	if st.Status == model.StatusRunning {
		summary += " 上次运行因工作台退出而中断，已不再显示为运行中。"
	}
	out.ToolMeta = mcpserver.ToolMeta{Summary: summary + " " + hint}
	return out, nil
}

// StopRunForMcp 实现 stop_run 工具。
func (s *WorkbenchService) stopRunForMcp(in mcpserver.StopRunIn, clientKey string) (mcpserver.StopRunOut, error) {
	s.mu.Lock()
	if err := s.isReadyLocked(); err != nil {
		s.mu.Unlock()
		return mcpserver.StopRunOut{Results: []mcpserver.StopRunResult{}}, err
	}
	run := s.runner
	runID := strings.TrimSpace(in.RunID)
	itemID := strings.TrimSpace(in.ItemID)
	storeRef := s.store
	s.mu.Unlock()

	fail := func(code, msg, next string) mcpserver.StopRunOut {
		out := mcpserver.StopRunOut{Results: []mcpserver.StopRunResult{}}
		out.ErrorFields = mcpErrorFields(code, msg, next, nil)
		out.ToolMeta = mcpserver.ToolMeta{Summary: msg, IsError: true}
		return out
	}
	if runID == "" && itemID == "" {
		return fail("invalid_argument", "请提供 runId 或 itemId 来停止运行任务。",
			"runId 可从 launch_item 或 get_run_status 获取；itemId 可从 list_items 获取。"), nil
	}
	stopOne := func(rid string) (mcpserver.StopRunResult, bool, string, string, string) {
		// 返回结果、是否仍在运行、条目 ID、条目名称。
		st, err := run.StatusOf(rid)
		if err != nil || st == nil {
			msg := fmt.Sprintf("未找到对应的运行任务（runId：%s）。", rid)
			return mcpserver.StopRunResult{RunID: rid, Stopped: false, Message: msg}, false, "", "", msg
		}
		if st.Status != model.StatusRunning {
			msg := fmt.Sprintf("该任务已结束（状态：%s），无需停止。", statusText(st.Status))
			return mcpserver.StopRunResult{RunID: rid, Stopped: false, Message: msg}, false, st.ItemID, st.ItemName, msg
		}
		if !st.Tracked {
			msg := "该任务已不再受本次会话跟踪，无法停止。"
			if st.Mode == model.RunModeExternal {
				msg = "该独立窗口任务已不再受本次会话跟踪，请在窗口里手动关闭。"
			}
			return mcpserver.StopRunResult{RunID: rid, Stopped: false, Message: msg}, false, st.ItemID, st.ItemName, msg
		}
		stopped, message, err := run.StopRunForMcp(rid)
		if err != nil {
			msg := fmt.Sprintf("停止任务失败：%v", err)
			return mcpserver.StopRunResult{RunID: rid, Stopped: false, Message: msg}, false, st.ItemID, st.ItemName, msg
		}
		return mcpserver.StopRunResult{RunID: rid, Stopped: stopped, Message: message}, stopped, st.ItemID, st.ItemName, ""
	}

	recordStop := func(entry model.ActivityEntry) {
		s.mu.Lock()
		if s.store != nil && !s.closed {
			s.addActivityLocked(entry)
			s.scheduleChangedLocked()
		}
		s.mu.Unlock()
	}
	if runID != "" {
		result, _, targetItemID, targetName, errMsg := stopOne(runID)
		if errMsg != "" && strings.HasPrefix(errMsg, "未找到对应的运行任务") {
			return fail("not_found", errMsg, "请先调用 get_run_status 或 launch_item 获取有效的 runId。"), nil
		}
		out := mcpserver.StopRunOut{Results: []mcpserver.StopRunResult{result}}
		if result.Stopped {
			out.StoppedCount = 1
			tid := targetItemID
			if tid == "" {
				tid = runID
			}
			recordStop(model.ActivityEntry{
				Actor: model.ActorAI, SourceClientKey: clientKey, Action: "stop",
				TargetID: &tid, TargetKind: "item", TargetName: targetName,
				Summary: fmt.Sprintf("由 AI 执行：停止了「%s」的运行", targetName),
			})
		}
		out.ToolMeta = mcpserver.ToolMeta{Summary: result.Message}
		return out, nil
	}
	// 按 itemId 停止该产物的所有运行实例。
	s.mu.Lock()
	detail, _ := storeRef.GetItemRaw(itemID)
	s.mu.Unlock()
	if detail == nil {
		return fail("not_found", fmt.Sprintf("未找到 ID 为「%s」的产物。", itemID),
			"请先调用 list_items 查看有效的产物 id。"), nil
	}
	sessions := run.SessionsSnapshot()
	targets := []model.RunSession{}
	for _, sess := range sessions {
		if sess.ItemID == itemID && sess.Status == model.StatusRunning {
			targets = append(targets, sess)
		}
	}
	sort.Slice(targets, func(i, j int) bool { return targets[i].StartedAt < targets[j].StartedAt })
	out := mcpserver.StopRunOut{Results: []mcpserver.StopRunResult{}}
	if len(targets) == 0 {
		out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("产物「%s」当前没有正在运行的任务，无需停止。", detail.Name)}
		return out, nil
	}
	for _, sess := range targets {
		result, stopped, _, _, _ := stopOne(sess.ID)
		out.Results = append(out.Results, result)
		if stopped {
			out.StoppedCount++
		}
	}
	if out.StoppedCount > 0 {
		tid := detail.ID
		recordStop(model.ActivityEntry{
			Actor: model.ActorAI, SourceClientKey: clientKey, Action: "stop",
			TargetID: &tid, TargetKind: "item", TargetName: detail.Name, FolderID: detail.FolderID,
			Summary: fmt.Sprintf("由 AI 执行：停止了「%s」的 %d 个运行实例", detail.Name, out.StoppedCount),
		})
	}
	out.ToolMeta = mcpserver.ToolMeta{Summary: fmt.Sprintf("已停止产物「%s」的 %d 个运行实例。", detail.Name, out.StoppedCount)}
	return out, nil
}
