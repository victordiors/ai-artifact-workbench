<div align="center">

<img src="docs/assets/brand/logo.svg" width="76" alt="AI 产物工作台标识">

# AI 产物工作台

**集中管理、随时启动你的 AI 产物，并通过本机 MCP 交给智能体使用。**

面向 Windows 的本地优先桌面工作台，统一收纳 EXE、文档、脚本和一行启动命令。

[English](README.md) · [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-0F8A7E.svg)](LICENSE)
![Platform: Windows 10 | 11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-123B3A.svg)
![Go 1.26](https://img.shields.io/badge/Go-1.26-00ADD8.svg)
![Wails 3.2](https://img.shields.io/badge/Wails-3.2-0F8A7E.svg)
![MCP](https://img.shields.io/badge/MCP-local%20HTTP%20%2B%20stdio-5EEAD4.svg)

[下载最新版本](../../releases/latest) · [快速开始](#快速开始) · [MCP 接入说明](docs/MCP.zh-CN.md) · [架构说明](docs/ARCHITECTURE.zh-CN.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/zh/library-dark.webp">
  <img src="docs/assets/screenshots/zh/library-light.webp" alt="AI 产物工作台资料库界面，包含目录、产物卡片和正在运行的任务" width="100%">
</picture>

## 为什么需要它

AI 工具每天都在产出可执行程序、报表、表格、脚本和本地服务。这些产物散落在下载目录、桌面和各个项目文件夹里。AI 产物工作台给它们一个统一入口，但**不接管、不搬移你的文件**。

- **原文件留在原地。** 文件类产物只记录原始路径，工作台直接在原位置打开。
- **双击就能用。** 文档、EXE 交给系统默认程序打开；脚本和命令在应用内终端运行，支持输入、停止和运行历史。
- **智能体也能调用。** 本机 MCP 服务让 Trae、Codex 等客户端替你查找、登记、修改、启动、查看和停止产物。
- **真正本地优先。** MCP 仅监听本机回环地址，口令存 Windows 凭据管理器，数据落 SQLite，自带备份，不含遥测。

## 界面截图

| 资料库 | 运行终端 |
| --- | --- |
| <img src="docs/assets/screenshots/zh/library-light.webp" alt="资料库界面" width="100%"> | <img src="docs/assets/screenshots/zh/run-console.webp" alt="带任务输出和输入框的运行终端" width="100%"> |
| **产物详情** | **MCP 与客户端接入** |
| <img src="docs/assets/screenshots/zh/artifact-detail.webp" alt="产物详情抽屉" width="100%"> | <img src="docs/assets/screenshots/zh/mcp-clients.webp" alt="MCP 与客户端接入设置" width="100%"> |

## 功能

### 整理

- 多级虚拟目录，支持图标、颜色和关联项目目录。
- 两类产物：**文件**（EXE、文档、PDF、图片、压缩包、快捷方式、脚本）和**命令**。
- 卡片/列表视图、收藏、标签、类型与状态筛选、排序、包含子目录浏览。
- 按名称、标签、描述搜索，可选是否同时搜索命令原文。
- 从资源管理器拖入文件，或一次登记多个文件；只保存路径。
- 批量移动、打标签、收藏、移除；回收站恢复；最近 20 步撤销。
- 原文件被移动或删除后显示「路径失效」标记。

### 启动

- 用系统默认程序打开文件，或在资源管理器中定位、查看属性。
- 在应用内或独立窗口运行 `.cmd`、`.bat`、`.ps1`、`.py`、`.pyw`、`.vbs`、`.js` 与自定义命令。
- 应用内终端支持 ANSI 颜色、UTF-8/GB18030 解码、标准输入、停止进程树、重跑和运行历史。
- 每个产物可配置并发控制、工作目录、环境变量、附加参数和页面地址。
- 启动后可按产物延迟自动拉起指定项。
- 自动探测 Python 解释器，也可在设置中指定路径。

### 接入 AI

- 本机 **Streamable HTTP MCP** 服务：`http://127.0.0.1:17865/mcp`，端口可改。
- **12 个 MCP 工具**与一个指南提示词：`workbench_guide`、`list_directories`、`create_directory`、`list_items`、`get_item`、`push_item`、`update_item`、`move_to_trash`、`restore_from_trash`、`launch_item`、`get_run_status`、`stop_run`。
- 为 **Trae**（全局/当前项目）和 **Codex** 提供一键写入配置：写前备份、只合并目标段、保留其余配置与注释。
- 配置状态（未配置/需要同步/配置一致）、连接测试、访问口令重新生成。
- 其他客户端可手动使用 HTTP，或通过 `mcp-bridge.exe`、`AI产物工作台.exe --mcp-stdio` 走标准输入输出。

### 保护数据

- SQLite 数据库，默认位于 `%LOCALAPPDATA%\ai-artifact-workbench`。
- 每日自动备份、手动备份、从备份恢复（恢复前自动安全备份）、删除旧备份。
- 切换数据目录时保留旧目录作为备份副本。
- JSON 导出/导入，支持变更预览、合并/替换两种模式和敏感环境变量掩码。
- 操作动态、回收站恢复、20 步撤销。
- **工作台绝不移动、覆盖或删除电脑上的原文件。** 回收站与彻底清理只作用于工作台记录。

### 个性化

- 三套主题：青墨、雾蓝、夜木。
- 中英文界面，**默认英文**。
- 可减少浮层透明效果，支持键盘快捷键与无障碍焦点处理。

## 快速开始

1. 从 [Releases](../../releases/latest) 下载最新 ZIP 或安装包。
2. 在 **Windows 10 或 Windows 11（x64）** 上安装或解压。需要 Microsoft Edge WebView2 Runtime，当前 Windows 10/11 通常已自带。
3. 运行 `AI产物工作台.exe`。程序保留中文文件名，界面默认以英文打开。
4. 登记第一个产物：
   - 点击「新建」，登记文件或命令；
   - 或直接从资源管理器把文件拖进窗口。
5. 可选：打开「设置 → 客户端一键接入」，选择 Trae 或 Codex，点击「一键写入配置」，再点「测试连接」。

关闭主窗口后程序会隐藏到系统托盘，本机 MCP 服务继续运行。可从托盘菜单重新显示、打开数据目录或退出。

| 项目 | 默认值 |
| --- | --- |
| 数据目录 | `%LOCALAPPDATA%\ai-artifact-workbench` |
| MCP 地址 | `http://127.0.0.1:17865/mcp` |
| 访问口令 | Windows 凭据管理器，目标名 `AI产物工作台/MCP` |
| 后台启动 | `AI产物工作台.exe --background` |
| 退出运行中的实例 | `AI产物工作台.exe --quit` |
| 标准输入输出桥接 | `mcp-bridge.exe` |

## MCP 如何工作

```text
Trae / Codex / 任意 MCP 客户端
        │  Streamable HTTP（127.0.0.1）或 stdio 桥接
        ▼
本机 MCP 服务  ──►  目录、产物、运行任务、使用指南
        │
        ▼
SQLite + 磁盘上的原文件与命令
```

MCP 服务只绑定 `127.0.0.1`，校验 `Host` 与 `Origin`，每个请求都必须携带 `Authorization: Bearer <口令>`。口令在本机随机生成，存入 Windows 凭据管理器，界面与配置预览默认掩码，可随时重新生成。

智能体常见用法：

- 「把这个脚本推到工作台的『项目 / 本地服务』目录。」
- 「找到订单客户端并启动它。」
- 「启动本地预览服务，等三秒，把最后几行输出给我看。」
- 「停止我刚才启动的任务。」
- 「把旧报表记录移到回收站。」

完整工具说明、客户端配置路径、错误码与排障见 [docs/MCP.zh-CN.md](docs/MCP.zh-CN.md)。

## 隐私与安全

- **本地优先。** 应用不发送遥测或统计数据，不调用远程服务；网络通信只发生在回环地址上的 MCP 服务。
- **只登记路径。** 文件类产物引用现有文件，工作台不移动、复制、覆盖或删除它们。
- **回收站只删记录。** 移除产物或目录只改变工作台数据；彻底清理需要明确操作，且不可撤销。
- **凭据保护。** MCP 口令存 Windows 凭据管理器；列表接口不返回命令原文；详情与导出中的敏感环境变量会掩码；日志不写口令和敏感环境变量。
- **写入配置前先备份。** 客户端接入只更新工作台对应配置段，保留注释与无关配置，并采用原子写入。
- **执行边界。** 登记的脚本和命令以当前 Windows 用户权限运行。工作台是启动器，**不是沙箱**，只登记和启动你信任的产物。

## 架构

| 层级 | 技术 |
| --- | --- |
| 桌面壳 | Go 1.26、Wails v3.2.0 |
| 前端 | React 18、TypeScript、Vite、Zustand |
| 本地存储 | SQLite（`modernc.org/sqlite`） |
| MCP | 官方 Go MCP SDK、Streamable HTTP、stdio 桥接 |
| Windows 集成 | ShellExecute、Job Object、凭据管理器、注册表开机启动、系统托盘 |
| 打包 | Wails 构建、NSIS 安装包、PowerShell 发布脚本 |

Go 后端分为 `services/`（面向 Wails 的接口）与 `internal/`（存储、进程运行、MCP、客户端配置、配置、凭据、日志、Windows 集成）。React 前端通过网关接口调用后端，并保留内存 Mock 网关供纯浏览器界面开发使用。

更完整的分层、数据目录、进程生命周期与安全边界见 [docs/ARCHITECTURE.zh-CN.md](docs/ARCHITECTURE.zh-CN.md)。

## 从源码构建

**前置条件：** Windows 10/11 x64、Go 1.26+、Node.js 22+、npm、Wails v3.2.0（`wails3`）。可选：Task 与 NSIS（生成安装包）。

```powershell
git clone https://github.com/<your-account>/ai-artifact-workbench.git
cd ai-artifact-workbench

cd frontend
npm ci
cd ..

wails3 build
go test ./...
```

构建产物位于 `bin/AI产物工作台.exe` 与 `bin/mcp-bridge.exe`。运行前端检查：

```powershell
cd frontend
npm run typecheck
npm test -- --maxWorkers=2
npm run test:e2e
```

`npm run test:e2e` 默认使用本机 Microsoft Edge（`channel: msedge`），可通过 `PW_CHANNEL` 切换其他通道。生成发布 ZIP 与安装包：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-release.ps1
```

完整开发与测试流程见 [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)。

## 当前状态与限制

- **版本：** 1.0.0。
- **平台：** 仅支持 Windows 10/11 x64，不支持 macOS、Linux 与移动端。
- **语言：** 桌面界面支持中英文，默认英文；MCP 内置工具说明与使用指南目前为中文。
- **不包含：** 云同步、自动更新、遥测。
- **不是沙箱或包管理器。** 它负责整理和启动产物，不管理产物自身的依赖。

## 参与贡献

欢迎提交 Issue 和 Pull Request。提交前请阅读 [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)。测试数据、截图和示例中不要出现真实用户路径、口令或个人文件。安全问题请按 [SECURITY.zh-CN.md](SECURITY.zh-CN.md) 私密报告，不要公开开 Issue。

## 许可证

[MIT](LICENSE) © 2026 victordiors。

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md)

</div>
