package main

import (
	"context"
	"embed"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"ai-artifact-workbench/internal/bridge"
	"ai-artifact-workbench/internal/config"
	"ai-artifact-workbench/internal/credential"
	"ai-artifact-workbench/internal/mcpserver"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/syswin"
	"ai-artifact-workbench/services"
)

//go:embed all:frontend/dist
var assets embed.FS

//go:embed build/appicon.png
var appIcon []byte

const appName = "AI产物工作台"

func main() {
	os.Exit(run())
}

func hasFlag(args []string, names ...string) bool {
	for _, arg := range args {
		lower := strings.ToLower(strings.TrimSpace(arg))
		for _, name := range names {
			if lower == name {
				return true
			}
		}
	}
	return false
}

func removeFlag(args []string, name string) []string {
	out := make([]string, 0, len(args))
	for _, arg := range args {
		if strings.EqualFold(strings.TrimSpace(arg), name) {
			continue
		}
		out = append(out, arg)
	}
	return out
}

func printUsage() {
	fmt.Printf(`%s %s

用法：
  %s.exe [--background] [--quit]
  %s.exe --mcp-stdio [--url 地址] [--token 口令] [--self-check]
  %s.exe --version
  %s.exe --help

说明：
  --background   启动后隐藏主窗口，仅驻留系统托盘（供开机启动使用）
  --quit         通知正在运行的工作台实例优雅退出
  --mcp-stdio    以 stdio ↔ 本机 Streamable HTTP 桥接方式运行（供 MCP 客户端调用）
  --self-check   连接本机 MCP 服务并校验 12 个工具与指南是否齐全
  --version      显示版本号
`, appName, mcpserver.MCPVersion, appName, appName, appName, appName)
}

func runBridgeMode(args []string) int {
	fs := flag.NewFlagSet("ai-artifact-workbench-mcp-stdio", flag.ContinueOnError)
	fs.SetOutput(os.Stderr)
	fs.Usage = func() {
		fmt.Fprintln(os.Stderr, "用法：AI产物工作台.exe --mcp-stdio [--url 地址] [--token 口令] [--self-check]")
		fmt.Fprintln(os.Stderr, "未指定地址或口令时读取环境变量 WORKBENCH_MCP_URL 与 WORKBENCH_MCP_TOKEN；口令不会写入日志或标准输出。")
	}
	urlFlag := fs.String("url", "", "工作台 MCP HTTP 地址，如 http://127.0.0.1:17865/mcp")
	tokenFlag := fs.String("token", "", "本机访问口令（可用环境变量 WORKBENCH_MCP_TOKEN）")
	selfCheck := fs.Bool("self-check", false, "连接工作台并校验工具与指南")
	if err := fs.Parse(args); err != nil {
		if err == flag.ErrHelp {
			return 0
		}
		fmt.Fprintf(os.Stderr, "参数解析失败：%v\n", err)
		return 2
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
	if err := bridge.RunStdioBridge(ctx, bridge.Options{
		URL:    rawURL,
		Token:  token,
		Stdin:  os.Stdin,
		Stdout: os.Stdout,
	}); err != nil {
		fmt.Fprintf(os.Stderr, "%v\n", err)
		return 1
	}
	return 0
}

func run() int {
	args := os.Args[1:]

	// 在任何 Wails 初始化之前处理命令行桥接与纯 CLI 开关。
	if hasFlag(args, "--mcp-stdio") {
		return runBridgeMode(removeFlag(args, "--mcp-stdio"))
	}
	if hasFlag(args, "--self-check") {
		return runBridgeMode(args)
	}
	if hasFlag(args, "--version", "-v") {
		fmt.Printf("%s %s\n", appName, mcpserver.MCPVersion)
		return 0
	}
	if hasFlag(args, "--help", "-h") {
		printUsage()
		return 0
	}
	backgroundMode := hasFlag(args, "--background")

	// 注册所有面向界面的 Wails 事件类型。
	application.RegisterEvent[services.ChangedPayload](services.EventChanged)
	application.RegisterEvent[model.RunOutputPayload](services.EventRunOutput)
	application.RegisterEvent[model.RunStatusPayload](services.EventRunStatus)
	application.RegisterEvent[model.DataMigratingPayload](services.EventDataMigrating)
	application.RegisterEvent[services.FilesDroppedPayload](services.EventFilesDropped)

	var app *application.App
	var mainWindow *application.WebviewWindow
	var quitting atomic.Bool
	var shutdownOnce sync.Once

	svc := services.NewWorkbenchService(services.Deps{
		DataDir:       config.ResolveDataDir(),
		Credential:    credential.NewWindowsStore(""),
		SetAutoStart:  syswin.SetAutoStart,
		AutoLaunchBase: 1500 * time.Millisecond,
		Emitter: services.FnEmitter(func(name string, payload any) {
			if app == nil {
				return
			}
			app.Event.Emit(name, payload)
		}),
	})

	shutdownBackend := func() {
		shutdownOnce.Do(func() {
			svc.Shutdown()
		})
	}

	showMainWindow := func() {
		w := mainWindow
		if w == nil {
			return
		}
		w.Show()
		w.Restore()
		w.Focus()
	}

	requestQuit := func() {
		if quitting.Swap(true) {
			return
		}
		shutdownBackend()
		if app != nil {
			app.Quit()
		}
	}

	if err := svc.Initialize(); err != nil {
		fmt.Fprintf(os.Stderr, "初始化工作台后台失败：%v\n", err)
		return 1
	}

	app = application.New(application.Options{
		Name:        appName,
		Description: "AI 产物集中管理与启动工作台",
		Icon:        appIcon,
		Services: []application.Service{
			application.NewService(services.NewPreviewShellService()),
			application.NewService(svc),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: "ai-artifact-workbench",
			ExitCode: 0,
			OnSecondInstanceLaunch: func(data application.SecondInstanceData) {
				if hasFlag(data.Args, "--quit", "-quit") {
					requestQuit()
					return
				}
				showMainWindow()
			},
		},
		OnShutdown: func() {
			shutdownBackend()
		},
	})

	win := app.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:               "main",
		Title:              "AI 产物工作台",
		Width:              1360,
		Height:             840,
		MinWidth:           1080,
		MinHeight:          680,
		Zoom:               1,
		ZoomControlEnabled: false,
		EnableFileDrop:     true,
		Hidden:             backgroundMode,
		BackgroundColour:   application.NewRGB(245, 246, 244),
		URL:                "/",
	})
	mainWindow = win
	win.Center()

	// 关闭按钮隐藏到托盘；只有显式退出流程（托盘退出或 --quit）才真正关闭窗口。
	win.RegisterHook(events.Common.WindowClosing, func(event *application.WindowEvent) {
		if quitting.Load() {
			return
		}
		event.Cancel()
		win.Hide()
	})

	win.OnWindowEvent(events.Common.WindowFilesDropped, func(event *application.WindowEvent) {
		paths := event.Context().DroppedFiles()
		payload := services.FilesDroppedPayload{
			Paths:    paths,
			TargetID: "",
			FolderID: "",
		}
		if details := event.Context().DropTargetDetails(); details != nil {
			payload.TargetID = details.ElementID
			if details.Attributes != nil {
				payload.FolderID = details.Attributes["data-folder-id"]
			}
		}
		if payload.Paths == nil {
			payload.Paths = []string{}
		}
		app.Event.Emit(services.EventFilesDropped, payload)
	})

	// 系统托盘：左键/双击显示并聚焦主窗口，右键菜单提供显示、打开数据目录与退出。
	tray := app.SystemTray.New()
	tray.SetIcon(appIcon)
	tray.SetTooltip(appName)
	trayMenu := application.NewMenu()
	showItem := trayMenu.Add("显示主窗口")
	showItem.OnClick(func(_ *application.Context) {
		showMainWindow()
	})
	openDataItem := trayMenu.Add("打开数据目录")
	openDataItem.OnClick(func(_ *application.Context) {
		if err := svc.OpenDataDirectory(); err != nil {
			log.Printf("打开数据目录失败：%v", err)
		}
	})
	trayMenu.AddSeparator()
	quitItem := trayMenu.Add("退出工作台")
	quitItem.OnClick(func(_ *application.Context) {
		requestQuit()
	})
	tray.SetMenu(trayMenu)
	tray.OnClick(showMainWindow)
	tray.OnDoubleClick(showMainWindow)

	// 自动运行调度在窗口创建后启动，等待界面就绪后按配置延迟触发。
	svc.StartAutoLaunch()

	runErr := app.Run()
	shutdownBackend()
	if runErr != nil {
		fmt.Fprintf(os.Stderr, "工作台运行失败：%v\n", runErr)
		return 1
	}
	return 0
}
