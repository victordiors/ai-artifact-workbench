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

// BuildServer 创建一个已注册 12 个工具与使用指南 Prompt 的 MCP Server。
func BuildServer(backend Backend) *mcp.Server {
	server := mcp.NewServer(
		&mcp.Implementation{Name: "ai-artifact-workbench", Title: "AI 产物工作台", Version: MCPVersion},
		&mcp.ServerOptions{
			Instructions: BuildInstructions(backend.PromptExtra()),
		},
	)
	registerTools(server, backend)
	registerPrompt(server, backend)
	return server
}

func invalidArgumentResult(message string) *mcp.CallToolResult {
	return &mcp.CallToolResult{
		IsError: true,
		Content: []mcp.Content{&mcp.TextContent{Text: message}},
		StructuredContent: map[string]any{
			"errorCode": "invalid_argument",
			"message":   message,
			"nextStep":  "请按工具参数说明修正后重试。",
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

func friendlySchemaError(err error) string {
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
			return fmt.Sprintf("缺少必填参数「%s」，请补充后重试。", strings.Join(names, "」「"))
		}
		return "缺少必填参数，请参考工具参数说明补充后重试。"
	}
	low := strings.ToLower(msg)
	if strings.HasPrefix(low, "type:") || strings.Contains(low, "want ") || strings.Contains(low, "invalid type") {
		return "参数类型不符合要求，请参考工具参数说明检查后重试。"
	}
	return "参数校验未通过，请检查参数名称与取值后重试。"
}

// registerTyped 使用生成的输入 Schema 校验参数，并保证业务失败时 structuredContent 与 isError 同时存在。
func registerTyped[In, Out any](s *mcp.Server, tool *mcp.Tool, h mcp.ToolHandlerFor[In, Out]) {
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
			return invalidArgumentResult("参数不是合法的 JSON 对象，请检查调用参数格式。"), nil
		}
		if err := resolved.Validate(rawVal); err != nil {
			return invalidArgumentResult(friendlySchemaError(err)), nil
		}
		var in In
		if err := json.Unmarshal(raw, &in); err != nil {
			return invalidArgumentResult("参数格式不正确，请检查参数类型后重试。"), nil
		}
		res, out, callErr := h(ctx, req, in)
		if callErr != nil {
			msg := "工作台内部处理失败，请稍后重试或查看工作台日志。"
			if detail := strings.TrimSpace(callErr.Error()); detail != "" && containsChinese(detail) {
				msg = detail
			}
			return toolErrorResult("internal_error", msg, "请稍后重试；若持续失败请查看工作台日志。"), nil
		}
		if res == nil {
			res = &mcp.CallToolResult{}
		}
		if res.StructuredContent == nil {
			data, mErr := json.Marshal(out)
			if mErr != nil {
				return toolErrorResult("internal_error", "工作台返回结果序列化失败。", "请查看工作台日志。"), nil
			}
			res.StructuredContent = json.RawMessage(data)
		}
		if len(res.Content) == 0 {
			res.Content = []mcp.Content{&mcp.TextContent{Text: "操作完成。"}}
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

func toolFinish[Out any](out Out, err error, summary string, isError bool) (*mcp.CallToolResult, Out, error) {
	if err != nil {
		msg := "工作台内部处理失败，请稍后重试或查看工作台日志。"
		if detail := strings.TrimSpace(err.Error()); detail != "" && containsChinese(detail) {
			msg = detail
		}
		var zero Out
		return &mcp.CallToolResult{IsError: true, Content: []mcp.Content{&mcp.TextContent{Text: msg}}}, zero, nil
	}
	if strings.TrimSpace(summary) == "" {
		if isError {
			summary = "操作失败，请查看返回的结构化错误信息。"
		} else {
			summary = "操作完成。"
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

func registerTools(s *mcp.Server, backend Backend) {
	registerTyped(s, &mcp.Tool{
		Name:        "workbench_guide",
		Title:       "工作台使用指南",
		Description: "获取「AI 产物工作台」的完整使用说明（何时推送产物、如何查找并启动、目录与回收边界），并返回当前目录路径、目录 ID、产物数摘要与条目树。第一次连接或不确定怎么调用其他工具时，先调用本工具。只读，不会修改任何数据。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in WorkbenchGuideIn) (*mcp.CallToolResult, WorkbenchGuideOut, error) {
		includeTree := true
		if in.IncludeTree != nil {
			includeTree = *in.IncludeTree
		}
		snapshot, err := backend.GuideSnapshot()
		if err != nil {
			return toolFinish(WorkbenchGuideOut{}, err, "", true)
		}
		guide := RenderGuide(snapshot, includeTree, includeTree)
		out := WorkbenchGuideOut{
			Guide:            guide,
			DirectorySummary: RenderDirectorySummary(snapshot),
			MCPVersion:       MCPVersion,
		}
		summary := fmt.Sprintf("已生成工作台使用指南，当前共 %d 个目录、%d 个条目。", len(snapshot.Directories), len(snapshot.Items))
		return toolFinish(out, nil, summary, false)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "list_directories",
		Title:       "查看目录树",
		Description: "列出工作台中所有正常目录（不含回收站），返回目录 ID、层级路径（父/子）、名称、关联项目路径、产物数量与排序值。只读；当需要知道把产物推到哪个目录时，可先调用本工具或 workbench_guide。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in ListDirectoriesIn) (*mcp.CallToolResult, ListDirectoriesOut, error) {
		out, err := backend.ListDirectoriesForMcp(in)
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "create_directory",
		Title:       "创建或补全目录",
		Description: "按层级路径创建目录（如 path=\"电商项目/部署脚本\" 会自动补齐中间目录；任一级已存在则复用）。也支持 parentId+name 的单级写法。每段名称不能包含 / \\ : * ? \" < > | 等字符。linkedDirectoryPath 是目录关联的磁盘项目路径，若磁盘不存在只提醒不拦截。会写入工作台动态记录。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in CreateDirectoryIn) (*mcp.CallToolResult, CreateDirectoryOut, error) {
		out, err := backend.CreateDirectoryForMcp(in, clientKeyFromRequest(req))
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "list_items",
		Title:       "查询产物列表",
		Description: "查询工作台中的产物摘要列表（绝不返回命令原文与敏感环境变量）。可按 folderId 或 folderPath 限定目录、recursive 递归查下级、query 按名称/标签/说明模糊搜索、kind 过滤 file/command、tag 过滤标签、favoriteOnly 只看收藏，并用 limit/offset 分页（limit 默认 50，最大 200）。只读。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in ListItemsIn) (*mcp.CallToolResult, ListItemsOut, error) {
		out, err := backend.ListItemsForMcp(in)
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "get_item",
		Title:       "查看产物完整详情",
		Description: "按 id 精确查找，或按 name（可用 folderId/folderPath 限定范围）查找单个产物并返回完整详情（含命令原文与脱敏后的环境变量，敏感键值一律显示为 ••••••）。同名多个会返回候选列表且不猜；找不到会返回相似候选。只有用户明确要看命令或核对启动参数时才调用。只读。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in GetItemIn) (*mcp.CallToolResult, GetItemOut, error) {
		out, err := backend.GetItemForMcp(in)
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "push_item",
		Title:       "推送或更新产物",
		Description: "把用户明确要求登记的产物（文件、脚本、一行启动命令）推送到工作台，幂等：文件按同名同路径更新（回收站中会自动恢复），命令按同目录同命令或同目录同名更新，不会重复刷条目。请优先填写简洁中文 name；kind 必填 file 或 command；文件请给绝对路径 filePath（给相对路径必须同时给 workingDirectory）；命令请传完整 command。命令类产物如果启动后会提供网页或界面，可传可选 pageUrl（http/https）；不传则保持原值。folderPath 不存在且 autoCreateFolder=true（默认）时会逐级创建。不会移动或复制磁盘上的原文件。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in PushItemIn) (*mcp.CallToolResult, PushItemOut, error) {
		out, err := backend.PushItemForMcp(in, clientKeyFromRequest(req))
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "update_item",
		Title:       "修改产物资料或归属目录",
		Description: "按精确 id 修改产物资料，未传字段保持原值；folderId/folderPath 传空字符串或 null 移回根目录；pageUrl 传 http/https 网址更新页面地址，传空字符串清空；env 传入则整体替换、传 null 或空对象清空、不传保持原值。改名或移动后与同目录已有记录重名冲突时返回 duplicate_conflict 与既有条目 ID，不会静默合并。修改前可先用 get_item 获取精确 id。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in UpdateItemIn) (*mcp.CallToolResult, UpdateItemOut, error) {
		out, err := backend.UpdateItemForMcp(in, clientKeyFromRequest(req))
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "move_to_trash",
		Title:       "移入工作台回收站",
		Description: "把选中的产物或目录移入工作台回收站（可恢复），至少传 itemIds 或 folderIds 一组；目录会连同子目录与其中产物进入同一 deletionBatchId。只软删工作台数据库记录，绝不删除磁盘上的原文件。只在用户明确要移除工作台记录时调用。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in MoveToTrashIn) (*mcp.CallToolResult, MoveToTrashOut, error) {
		out, err := backend.MoveToTrashForMcp(in, clientKeyFromRequest(req))
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "restore_from_trash",
		Title:       "从回收站恢复",
		Description: "按 deletionBatchId 整批恢复，或按 itemIds/folderIds 恢复回收站记录。原父目录不存在时自动回根并给出提醒；同级重名会自动追加「（恢复）」或数字后缀并给出提醒。不触碰磁盘原文件。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in RestoreFromTrashIn) (*mcp.CallToolResult, RestoreFromTrashOut, error) {
		out, err := backend.RestoreFromTrashForMcp(in, clientKeyFromRequest(req))
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "launch_item",
		Title:       "启动工作台产物",
		Description: "启动工作台里的产物：按 id 或 name（可配 folderPath）定位；同名多个会返回候选，绝对不要自行猜测。普通文件（exe/文档/图片等）会调用系统默认程序打开并返回 status=opened；脚本与命令由运行引擎启动，最多等待 waitSeconds 秒（默认 3，范围 0~30），短命令返回 exited 状态、退出码与尾部输出（非零退出码返回 isError=true），长驻服务返回 status=running 与 runId；未允许并存且已在运行时返回 already_running 与现有 runId。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in LaunchItemIn) (*mcp.CallToolResult, LaunchItemOut, error) {
		out, err := backend.LaunchItemForMcp(in, clientKeyFromRequest(req))
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "get_run_status",
		Title:       "查询运行状态与最近输出",
		Description: "按 runId（优先）或 itemId（查该产物最近一次运行）查询运行状态、PID、开始/结束时间、退出码与最近 tailLines 行输出（默认 80，最大 500）。工作台重启后历史记录仍可查询状态与退出码，但 outputAvailable=false 并附带中文提示。只读。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in GetRunStatusIn) (*mcp.CallToolResult, GetRunStatusOut, error) {
		out, err := backend.GetRunStatusForMcp(in)
		return toolFinish(out, err, out.Summary, out.IsError)
	})

	registerTyped(s, &mcp.Tool{
		Name:        "stop_run",
		Title:       "停止运行任务",
		Description: "按 runId 或 itemId（停止该产物当前所有运行实例）停止由工作台跟踪运行的任务；应用内任务会终止整个进程树，独立窗口任务按进程树终止。不接受任意 PID；已结束或不受跟踪的任务会返回中文错误。",
	}, func(ctx context.Context, req *mcp.CallToolRequest, in StopRunIn) (*mcp.CallToolResult, StopRunOut, error) {
		out, err := backend.StopRunForMcp(in, clientKeyFromRequest(req))
		return toolFinish(out, err, out.Summary, out.IsError)
	})
}

func registerPrompt(s *mcp.Server, backend Backend) {
	s.AddPrompt(&mcp.Prompt{
		Name:        "workbench_guide_prompt",
		Title:       "工作台使用指南",
		Description: "向用户推送产物、查找并启动产物的标准流程与注意事项",
	}, func(ctx context.Context, req *mcp.GetPromptRequest) (*mcp.GetPromptResult, error) {
		snapshot, err := backend.GuideSnapshot()
		if err != nil {
			return nil, err
		}
		text := RenderGuide(snapshot, true, true)
		return &mcp.GetPromptResult{
			Description: "AI 产物工作台使用指南",
			Messages: []*mcp.PromptMessage{
				{
					Role:    mcp.Role("user"),
					Content: &mcp.TextContent{Text: text},
				},
			},
		}, nil
	})
}
