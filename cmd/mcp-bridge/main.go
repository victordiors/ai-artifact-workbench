package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"ai-artifact-workbench/internal/bridge"
	"ai-artifact-workbench/internal/mcpserver"
)

var version = mcpserver.MCPVersion

func main() {
	os.Exit(run())
}

func run() int {
	fs := flag.NewFlagSet("mcp-bridge", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	fs.Usage = func() {
		fmt.Fprintln(os.Stderr, "AI 产物工作台 MCP 桥接（stdio ↔ 本机 Streamable HTTP）")
		fmt.Fprintln(os.Stderr, "")
		fmt.Fprintln(os.Stderr, "用法：mcp-bridge.exe [--url 地址] [--token 口令] [--self-check] [--version]")
		fmt.Fprintln(os.Stderr, "说明：未指定参数时读取环境变量 WORKBENCH_MCP_URL 与 WORKBENCH_MCP_TOKEN；口令不会写入日志或标准输出。")
	}
	urlFlag := fs.String("url", "", "工作台 MCP HTTP 地址，如 http://127.0.0.1:17865/mcp")
	tokenFlag := fs.String("token", "", "本机访问口令（可用环境变量 WORKBENCH_MCP_TOKEN）")
	selfCheck := fs.Bool("self-check", false, "连接工作台并校验 12 个工具与使用指南是否齐全")
	showVersion := fs.Bool("version", false, "显示版本号")
	if err := fs.Parse(os.Args[1:]); err != nil {
		if err == flag.ErrHelp {
			return 0
		}
		fmt.Fprintf(os.Stderr, "参数解析失败：%v\n", err)
		return 2
	}
	if *showVersion {
		fmt.Fprintf(os.Stdout, "mcp-bridge %s\n", version)
		return 0
	}
	rawURL := *urlFlag
	if rawURL == "" {
		rawURL = os.Getenv("WORKBENCH_MCP_URL")
	}
	token := *tokenFlag
	if token == "" {
		token = os.Getenv("WORKBENCH_MCP_TOKEN")
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	if *selfCheck {
		result, err := bridge.SelfCheck(ctx, rawURL, token)
		if err != nil {
			fmt.Fprintf(os.Stderr, "自检失败：%v\n", err)
			return 1
		}
		fmt.Fprint(os.Stdout, result.Describe())
		return 0
	}

	err := bridge.RunStdioBridge(ctx, bridge.Options{
		URL:    rawURL,
		Token:  token,
		Stdin:  os.Stdin,
		Stdout: os.Stdout,
	})
	if err != nil {
		fmt.Fprintf(os.Stderr, "%v\n", err)
		return 1
	}
	return 0
}
