package bridge

import (
	"context"
	"fmt"
	"sort"
	"strings"
	"time"
)

// ExpectedToolNames 是工作台必须暴露的 12 个工具名。
var ExpectedToolNames = []string{
	"workbench_guide",
	"list_directories",
	"create_directory",
	"list_items",
	"get_item",
	"push_item",
	"update_item",
	"move_to_trash",
	"restore_from_trash",
	"launch_item",
	"get_run_status",
	"stop_run",
}

// SelfCheckResult 是 --self-check 的检测结果。
type SelfCheckResult struct {
	Endpoint     string
	ToolNames    []string
	PromptNames  []string
	MissingTools []string
	GuideFound   bool
	Version      string
}

// SelfCheck 连接上游工作台并验证工具清单与指南 Prompt 是否齐全。
func SelfCheck(ctx context.Context, rawURL, token string) (*SelfCheckResult, error) {
	if _, ok := ctx.Deadline(); !ok {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, 20*time.Second)
		defer cancel()
	}
	session, err := ConnectUpstream(ctx, rawURL, token, "ai-artifact-workbench-bridge-selfcheck")
	if err != nil {
		return nil, err
	}
	defer session.Close()

	tools, err := listAllTools(ctx, session)
	if err != nil {
		return nil, fmt.Errorf("读取工具列表失败：%v", err)
	}
	toolSet := make(map[string]bool, len(tools))
	result := &SelfCheckResult{Endpoint: NormalizeURL(rawURL)}
	for _, t := range tools {
		toolSet[t.Name] = true
		result.ToolNames = append(result.ToolNames, t.Name)
	}
	sort.Strings(result.ToolNames)
	for _, expected := range ExpectedToolNames {
		if !toolSet[expected] {
			result.MissingTools = append(result.MissingTools, expected)
		}
	}

	prompts, err := listAllPrompts(ctx, session)
	if err == nil {
		for _, p := range prompts {
			result.PromptNames = append(result.PromptNames, p.Name)
			if p.Name == "workbench_guide_prompt" {
				result.GuideFound = true
			}
		}
		sort.Strings(result.PromptNames)
	}

	if init := session.InitializeResult(); init != nil {
		if init.ServerInfo != nil {
			result.Version = init.ServerInfo.Version
		}
		if !result.GuideFound && strings.Contains(init.Instructions, "AI 产物工作台") {
			result.GuideFound = true
		}
	}

	if len(result.MissingTools) > 0 {
		return result, fmt.Errorf("工作台 MCP 工具不完整，缺少：%s", strings.Join(result.MissingTools, "、"))
	}
	if result.ToolNames == nil {
		result.ToolNames = []string{}
	}
	return result, nil
}

// Describe 返回自检结果的中文说明。
func (r *SelfCheckResult) Describe() string {
	if r == nil {
		return "未执行自检。"
	}
	var b strings.Builder
	fmt.Fprintf(&b, "MCP 服务自检通过：%s\n", r.Endpoint)
	fmt.Fprintf(&b, "版本：%s\n", r.Version)
	fmt.Fprintf(&b, "工具：%d 个（%s）\n", len(r.ToolNames), strings.Join(r.ToolNames, "、"))
	if len(r.PromptNames) > 0 {
		fmt.Fprintf(&b, "提示词：%s\n", strings.Join(r.PromptNames, "、"))
	}
	if r.GuideFound {
		b.WriteString("使用指南：已就绪\n")
	} else {
		b.WriteString("使用指南：未检测到\n")
	}
	return b.String()
}
