package mcpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"reflect"
	"strings"

	"github.com/google/jsonschema-go/jsonschema"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

func pickText(lang, zh, en string) string {
	if normalizeLanguage(lang) == "zh" {
		return zh
	}
	return en
}

// BuildServer 创建一个已注册 12 个工具与使用指南 Prompt 的 MCP Server。
// 提示词、工具标题与说明、指南会跟随 backend 声明的语言（en / zh）。
func BuildServer(backend Backend) *mcp.Server {
	lang := BackendLanguage(backend)
	server := mcp.NewServer(
		&mcp.Implementation{
			Name:    "ai-artifact-workbench",
			Title:   pickText(lang, "AI 产物工作台", "AI Artifact Workbench"),
			Version: MCPVersion,
		},
		&mcp.ServerOptions{
			Instructions: BuildInstructionsFor(lang, backend.PromptExtra()),
		},
	)
	registerTools(server, backend, lang)
	registerPrompt(server, backend, lang)
	return server
}

func invalidArgumentResult(lang, message string) *mcp.CallToolResult {
	return &mcp.CallToolResult{
		IsError: true,
		Content: []mcp.Content{&mcp.TextContent{Text: message}},
		StructuredContent: map[string]any{
			"errorCode": "invalid_argument",
			"message":   message,
			"nextStep":  pickText(lang, "请按工具参数说明修正后重试。", "Fix the arguments according to the tool schema and try again."),
		},
	}
}

func toolErrorResult(code, message, nextStep string) *mcp.CallToolResult {
	return &mcp.CallToolResult{
		IsError: true,
		Content: []mcp.Content{&mcp.TextContent{Text: message}},
		StructuredContent: map[string]any{
			"errorCode": code,
			"message":   message,
			"nextStep":  nextStep,
		},
	}
}

func friendlySchemaError(lang string, err error) string {
	msg := err.Error()
	if idx := strings.Index(msg, "missing propert"); idx >= 0 {
		rest := msg[idx:]
		var names []string
		for {
			start := strings.Index(rest, `"`)
			if start < 0 {
				break
			}
			rest = rest[start+1:]
			end := strings.Index(rest, `"`)
			if end < 0 {
				break
			}
			names = append(names, rest[:end])
			rest = rest[end+1:]
		}
		if len(names) > 0 {
			if normalizeLanguage(lang) == "zh" {
				return fmt.Sprintf("缺少必填参数「%s」，请补充后重试。", strings.Join(names, "」「"))
			}
			return fmt.Sprintf("Missing required argument(s): %s. Add them and try again.", strings.Join(names, ", "))
		}
		return pickText(lang, "缺少必填参数，请参考工具参数说明补充后重试。", "Missing required arguments. Check the tool schema and try again.")
	}
	low := strings.ToLower(msg)
	if strings.HasPrefix(low, "type:") || strings.Contains(low, "want ") || strings.Contains(low, "invalid type") {
		return pickText(lang, "参数类型不符合要求，请参考工具参数说明检查后重试。", "An argument has the wrong type. Check the tool schema and try again.")
	}
	return pickText(lang, "参数校验未通过，请检查参数名称与取值后重试。", "Argument validation failed. Check argument names and values and try again.")
}

// registerTyped 使用生成的输入 Schema 校验参数，并保证业务失败时 structuredContent 与 isError 同时存在。
func registerTyped[In, Out any](s *mcp.Server, tool *mcp.Tool, h mcp.ToolHandlerFor[In, Out], lang string) {
	schema, err := jsonschema.ForType(reflect.TypeFor[In](), &jsonschema.ForOptions{})
	if err != nil {
		panic(fmt.Sprintf("工具 %s 生成输入 Schema 失败：%v", tool.Name, err))
	}
	if tool.Name == "update_item" {
		if prop, ok := schema.Properties["env"]; ok && prop != nil {
			prop.Type = ""
			prop.Types = []string{"null", "object"}
		}
	}
	resolved, err := schema.Resolve(&jsonschema.ResolveOptions{})
	if err != nil {
		panic(fmt.Sprintf("工具 %s 解析输入 Schema 失败：%v", tool.Name, err))
	}
	tool.InputSchema = schema
	s.AddTool(tool, func(ctx context.Context, req *mcp.CallToolRequest) (*mcp.CallToolResult, error) {
		var raw json.RawMessage
		if req != nil && req.Params != nil {
			raw = bytes.TrimSpace(req.Params.Arguments)
		}
		if len(raw) == 0 || bytes.Equal(raw, []byte("null")) {
			raw = []byte("{}")
		}
		var rawVal any
		if err := json.Unmarshal(raw, &rawVal); err != nil {
			return invalidArgumentResult(lang, pickText(lang, "参数不是合法的 JSON 对象，请检查调用参数格式。", "Arguments are not a valid JSON object. Check the request payload.")), nil
		}
		if err := resolved.Validate(rawVal); err != nil {
			return invalidArgumentResult(lang, friendlySchemaError(lang, err)), nil
		}
		var in In
		if err := json.Unmarshal(raw, &in); err != nil {
			return invalidArgumentResult(lang, pickText(lang, "参数格式不正确，请检查参数类型后重试。", "Arguments have an invalid format. Check their types and try again.")), nil
		}
		res, out, callErr := h(ctx, req, in)
		if callErr != nil {
			msg := pickText(lang, "工作台内部处理失败，请稍后重试或查看工作台日志。", "The workbench hit an internal error. Try again later or check the workbench log.")
			if detail := strings.TrimSpace(callErr.Error()); detail != "" {
				if normalizeLanguage(lang) == "zh" && containsChinese(detail) {
					msg = detail
				} else if normalizeLanguage(lang) == "en" && !containsChinese(detail) {
					msg = detail
				}
			}
			return toolErrorResult("internal_error", msg, pickText(lang, "请稍后重试；若持续失败请查看工作台日志。", "Try again later; if it keeps failing, check the workbench log.")), nil
		}
		if res == nil {
			res = &mcp.CallToolResult{}
		}
		if res.StructuredContent == nil {
			data, mErr := json.Marshal(out)
			if mErr != nil {
				return toolErrorResult("internal_error", pickText(lang, "工作台返回结果序列化失败。", "Failed to serialize the workbench result."), pickText(lang, "请查看工作台日志。", "Check the workbench log.")), nil
			}
			res.StructuredContent = json.RawMessage(data)
		}
		if len(res.Content) == 0 {
			res.Content = []mcp.Content{&mcp.TextContent{Text: pickText(lang, "操作完成。", "Done.")}}
		}
		return res, nil
	})
}

func clientKeyFromRequest(req *mcp.CallToolRequest) string {
	if req == nil || req.Session == nil {
		return "other_ai"
	}
	params := req.Session.InitializeParams()
	if params == nil || params.ClientInfo == nil {
		return "other_ai"
	}
	name := strings.ToLower(params.ClientInfo.Name)
	switch {
	case strings.Contains(name, "trae"):
		return "trae"
	case strings.Contains(name, "codex"):
		return "codex"
	case name != "":
		return "other_ai"
	default:
		return "other_ai"
	}
}

func toolFinish[Out any](lang string, out Out, err error, summary string, isError bool) (*mcp.CallToolResult, Out, error) {
	if err != nil {
		msg := pickText(lang, "工作台内部处理失败，请稍后重试或查看工作台日志。", "The workbench hit an internal error. Try again later or check the workbench log.")
		if detail := strings.TrimSpace(err.Error()); detail != "" && containsChinese(detail) {
			if normalizeLanguage(lang) == "zh" {
				msg = detail
			}
		} else if detail != "" && normalizeLanguage(lang) == "en" {
			msg = detail
		}
		var zero Out
		return &mcp.CallToolResult{IsError: true, Content: []mcp.Content{&mcp.TextContent{Text: msg}}}, zero, nil
	}
	if strings.TrimSpace(summary) == "" {
		if isError {
			summary = pickText(lang, "操作失败，请查看返回的结构化错误信息。", "The operation failed. See the structured error details.")
		} else {
			summary = pickText(lang, "操作完成。", "Done.")
		}
	}
	res := &mcp.CallToolResult{
		IsError: isError,
		Content: []mcp.Content{&mcp.TextContent{Text: summary}},
	}
	return res, out, nil
}

func containsChinese(text string) bool {
	for _, r := range text {
		if r >= 0x4E00 && r <= 0x9FFF {
			return true
		}
	}
	return false
}

func localizedTool(lang, name, zhTitle, zhDescription, enTitle, enDescription string) *mcp.Tool {
	return &mcp.Tool{
		Name:        name,
		Title:       pickText(lang, zhTitle, enTitle),
		Description: pickText(lang, zhDescription, enDescription),
	}
}

func registerTools(s *mcp.Server, backend Backend, lang string) {
	registerTyped(s, localizedTool(lang,
		"workbench_guide",
		"工作台使用指南",
		"获取「AI 产物工作台」的完整使用说明（何时推送产物、如何查找并启动、目录与回收边界），并返回当前目录路径、目录 ID、产物数摘要与条目树。第一次连接或不确定怎么调用其他工具时，先调用本工具。只读，不会修改任何数据。",
		"Workbench guide",
		"Get the complete usage guide for AI Artifact Workbench (when to push artifacts, how to find and launch them, folder and trash boundaries), plus the current folder summary and optional artifact tree. Call this first on a new connection or when unsure which tool to use. Read-only; changes nothing.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in WorkbenchGuideIn) (*mcp.CallToolResult, WorkbenchGuideOut, error) {
		includeTree := true
		if in.IncludeTree != nil {
			includeTree = *in.IncludeTree
		}
		snapshot, err := backend.GuideSnapshot()
		if err != nil {
			return toolFinish(lang, WorkbenchGuideOut{}, err, "", true)
		}
		guide := RenderGuideFor(snapshot, includeTree, includeTree, lang)
		out := WorkbenchGuideOut{
			Guide:            guide,
			DirectorySummary: RenderDirectorySummary(snapshot),
			MCPVersion:       MCPVersion,
		}
		summary := pickText(lang,
			fmt.Sprintf("已生成工作台使用指南，当前共 %d 个目录、%d 个条目。", len(snapshot.Directories), len(snapshot.Items)),
			fmt.Sprintf("Generated the workbench guide for %d folders and %d artifacts.", len(snapshot.Directories), len(snapshot.Items)),
		)
		return toolFinish(lang, out, nil, summary, false)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"list_directories",
		"查看目录树",
		"列出工作台中所有正常目录（不含回收站），返回目录 ID、层级路径（父/子）、名称、关联项目路径、产物数量与排序值。只读；当需要知道把产物推到哪个目录时，可先调用本工具或 workbench_guide。",
		"List folders",
		"List all active folders (excluding trash) with folder IDs, hierarchy paths, names, linked project directories, artifact counts, and sort order. Read-only. Use it or workbench_guide when deciding where to push an artifact.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in ListDirectoriesIn) (*mcp.CallToolResult, ListDirectoriesOut, error) {
		out, err := backend.ListDirectoriesForMcp(in)
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"create_directory",
		"创建或补全目录",
		"按层级路径创建目录（如 path=\"电商项目/部署脚本\" 会自动补齐中间目录；任一级已存在则复用）。也支持 parentId+name 的单级写法。每段名称不能包含 / \\ : * ? \" < > | 等字符。linkedDirectoryPath 是目录关联的磁盘项目路径，若磁盘不存在只提醒不拦截。会写入工作台动态记录。",
		"Create folder",
		"Create a folder from a hierarchy path (for example path=\"Commerce/Deploy scripts\" creates missing parents; existing segments are reused). Also supports parentId + name. Each segment cannot contain / \\ : * ? \" < > |. linkedDirectoryPath is an optional disk project directory; it is kept even if missing, with a warning. Writes an activity entry.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in CreateDirectoryIn) (*mcp.CallToolResult, CreateDirectoryOut, error) {
		out, err := backend.CreateDirectoryForMcp(in, clientKeyFromRequest(req))
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"list_items",
		"查询产物列表",
		"查询工作台中的产物摘要列表（绝不返回命令原文与敏感环境变量）。可按 folderId 或 folderPath 限定目录、recursive 递归查下级、query 按名称/标签/说明模糊搜索、kind 过滤 file/command、tag 过滤标签、favoriteOnly 只看收藏，并用 limit/offset 分页（limit 默认 50，最大 200）。只读。",
		"List artifacts",
		"Search artifact summaries. Never returns command text or sensitive environment values. Filter by folderId or folderPath, recursive, query (name/tags/description), kind (file/command), tag, favoriteOnly, and paginate with limit/offset (default 50, max 200). Read-only.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in ListItemsIn) (*mcp.CallToolResult, ListItemsOut, error) {
		out, err := backend.ListItemsForMcp(in)
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"get_item",
		"查看产物完整详情",
		"按 id 精确查找，或按 name（可用 folderId/folderPath 限定范围）查找单个产物并返回完整详情（含命令原文与脱敏后的环境变量，敏感键值一律显示为 ••••••）。同名多个会返回候选列表且不猜；找不到会返回相似候选。只有用户明确要看命令或核对启动参数时才调用。只读。",
		"Get artifact details",
		"Find one artifact by exact id, or by name (optionally scoped by folderId/folderPath), and return full details including command text and masked environment values (sensitive keys are shown as ••••••). Multiple matches return candidates instead of guessing; missing matches return similar candidates. Call only when the user wants to see the command or you need to verify launch parameters. Read-only.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in GetItemIn) (*mcp.CallToolResult, GetItemOut, error) {
		out, err := backend.GetItemForMcp(in)
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"push_item",
		"推送或更新产物",
		"把用户明确要求登记的产物（文件、脚本、一行启动命令）推送到工作台，幂等：文件按同名同路径更新（回收站中会自动恢复），命令按同目录同命令或同目录同名更新，不会重复刷条目。请优先填写简洁中文 name；kind 必填 file 或 command；文件请给绝对路径 filePath（给相对路径必须同时给 workingDirectory）；命令请传完整 command。命令类产物如果启动后会提供网页或界面，可传可选 pageUrl（http/https）；不传则保持原值。folderPath 不存在且 autoCreateFolder=true（默认）时会逐级创建。不会移动或复制磁盘上的原文件。",
		"Push or update artifact",
		"Register or update an artifact the user explicitly asked to add. Idempotent: files match by normalized path (a trashed match is restored); commands match by folder + working directory + command, or by name in the same folder. Prefer a short, clear name; kind is required (file or command); files need an absolute filePath (relative paths require workingDirectory); commands need full command text. Optional pageUrl for web services; omit to keep the current value. Missing folderPath can be auto-created (autoCreateFolder=true by default). Never moves or copies files on disk.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in PushItemIn) (*mcp.CallToolResult, PushItemOut, error) {
		out, err := backend.PushItemForMcp(in, clientKeyFromRequest(req))
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"update_item",
		"修改产物资料或归属目录",
		"按精确 id 修改产物资料，未传字段保持原值；folderId/folderPath 传空字符串或 null 移回根目录；pageUrl 传 http/https 网址更新页面地址，传空字符串清空；env 传入则整体替换、传 null 或空对象清空、不传保持原值。改名或移动后与同目录已有记录重名冲突时返回 duplicate_conflict 与既有条目 ID，不会静默合并。修改前可先用 get_item 获取精确 id。",
		"Update artifact",
		"Update an artifact by exact id; omitted fields stay unchanged. folderId/folderPath with null or an empty string moves it to the root. pageUrl accepts an http/https URL or an empty string to clear. env replaces the whole map; null or an empty object clears it; omit it to keep the current map. Rename/move conflicts return duplicate_conflict with the existing artifact ID instead of merging. Call get_item first to confirm the id.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in UpdateItemIn) (*mcp.CallToolResult, UpdateItemOut, error) {
		out, err := backend.UpdateItemForMcp(in, clientKeyFromRequest(req))
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"move_to_trash",
		"移入工作台回收站",
		"把选中的产物或目录移入工作台回收站（可恢复），至少传 itemIds 或 folderIds 一组；目录会连同子目录与其中产物进入同一 deletionBatchId。只软删工作台数据库记录，绝不删除磁盘上的原文件。只在用户明确要移除工作台记录时调用。",
		"Move to trash",
		"Move selected artifacts or folders to the workbench trash (recoverable). Provide at least itemIds or folderIds. A folder moves with its descendants in one deletionBatchId. Only soft-deletes workbench records; never deletes files on disk. Call only when the user explicitly asks to remove a workbench record.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in MoveToTrashIn) (*mcp.CallToolResult, MoveToTrashOut, error) {
		out, err := backend.MoveToTrashForMcp(in, clientKeyFromRequest(req))
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"restore_from_trash",
		"从回收站恢复",
		"按 deletionBatchId 整批恢复，或按 itemIds/folderIds 恢复回收站记录。原父目录不存在时自动回根并给出提醒；同级重名会自动追加「（恢复）」或数字后缀并给出提醒。不触碰磁盘原文件。",
		"Restore from trash",
		"Restore a deletion batch by deletionBatchId, or selected itemIds/folderIds. If the original parent folder is missing, restore to the root with a warning; name conflicts get a suffix and a warning. Never touches files on disk.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in RestoreFromTrashIn) (*mcp.CallToolResult, RestoreFromTrashOut, error) {
		out, err := backend.RestoreFromTrashForMcp(in, clientKeyFromRequest(req))
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"launch_item",
		"启动工作台产物",
		"启动工作台里的产物：按 id 或 name（可配 folderPath）定位；同名多个会返回候选，绝对不要自行猜测。普通文件（exe/文档/图片等）会调用系统默认程序打开并返回 status=opened；脚本与命令由运行引擎启动，最多等待 waitSeconds 秒（默认 3，范围 0~30），短命令返回 exited 状态、退出码与尾部输出（非零退出码返回 isError=true），长驻服务返回 status=running 与 runId；未允许并存且已在运行时返回 already_running 与现有 runId。",
		"Launch artifact",
		"Launch an artifact by id or name (optionally with folderPath). Multiple matches return candidates; never guess. Files (exe, documents, images) open with the system default app and return status=opened. Scripts and commands use the run engine and wait up to waitSeconds (default 3, range 0-30): short commands return exited with an exit code and tail output (non-zero sets isError=true); long-running services return status=running and a runId; non-concurrent tasks already running return already_running with the existing runId.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in LaunchItemIn) (*mcp.CallToolResult, LaunchItemOut, error) {
		out, err := backend.LaunchItemForMcp(in, clientKeyFromRequest(req))
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"get_run_status",
		"查询运行状态与最近输出",
		"按 runId（优先）或 itemId（查该产物最近一次运行）查询运行状态、PID、开始/结束时间、退出码与最近 tailLines 行输出（默认 80，最大 500）。工作台重启后历史记录仍可查询状态与退出码，但 outputAvailable=false 并附带提示。只读。",
		"Get run status",
		"Query status, PID, start/end time, exit code, and recent output for a run by runId (preferred) or by itemId (latest run of that artifact). tailLines defaults to 80, max 500. After a workbench restart, history still returns status and exit code with outputAvailable=false and a hint. Read-only.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in GetRunStatusIn) (*mcp.CallToolResult, GetRunStatusOut, error) {
		out, err := backend.GetRunStatusForMcp(in)
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)

	registerTyped(s, localizedTool(lang,
		"stop_run",
		"停止运行任务",
		"按 runId 或 itemId（停止该产物当前所有运行实例）停止由工作台跟踪运行的任务；应用内任务会终止整个进程树，独立窗口任务按进程树终止。不接受任意 PID；已结束或不受跟踪的任务会返回错误。",
		"Stop run",
		"Stop workbench-tracked tasks by runId or by itemId (stops all current runs of that artifact). In-app tasks terminate the whole process tree; external-window tasks are stopped by process tree. Does not accept arbitrary PIDs; finished or untracked tasks return an error.",
	), func(ctx context.Context, req *mcp.CallToolRequest, in StopRunIn) (*mcp.CallToolResult, StopRunOut, error) {
		out, err := backend.StopRunForMcp(in, clientKeyFromRequest(req))
		return toolFinish(lang, out, err, out.Summary, out.IsError)
	}, lang)
}

func registerPrompt(s *mcp.Server, backend Backend, lang string) {
	s.AddPrompt(&mcp.Prompt{
		Name:        "workbench_guide_prompt",
		Title:       pickText(lang, "工作台使用指南", "Workbench guide"),
		Description: pickText(lang, "向用户推送产物、查找并启动产物的标准流程与注意事项", "Standard workflow and safety rules for pushing, finding, and launching artifacts"),
	}, func(ctx context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		snapshot, err := backend.GuideSnapshot()
		if err != nil {
			return nil, err
		}
		text := RenderGuideFor(snapshot, true, true, lang)
		return &mcp.GetPromptResult{
			Description: pickText(lang, "AI 产物工作台使用指南", "AI Artifact Workbench usage guide"),
			Messages: []*mcp.PromptMessage{
				{
					Role:    mcp.Role("user"),
					Content: &mcp.TextContent{Text: text},
				},
			},
		}, nil
	})
}
