<div align="center">

<img src="docs/assets/brand/logo.svg" width="76" alt="AI 产物工作台标识">

# AI 产物工作台

**把 AI 智能体产出的小工具和中间产物，收进一个共同的工作台。**

面向 **Claude Code、Codex** 这类编码智能体，以及 **WorkBuddy、千问办公、OpenClaw** 等通用 AI 代理的本地优先 Windows 工作台；内置 MCP 服务，让 AI 自己推送、查找和启动产物。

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

AI 智能体很擅长产出一些「小而有用」的东西：日志解析器、报表生成器、发布脚本、本地预览服务、表格、一次性小工具。问题在于，**这些东西最后都去了哪里**。它们散落在不同的项目目录、不同的对话会话、不同的临时目录里；过几天再想找，已经记不清是哪个会话产出的。

AI 产物工作台就是为下面两种会不断制造这类「散落产物」的工作方式准备的。

| 编码智能体 | 通用 AI 代理 |
| --- | --- |
| **Claude Code · Codex · 同类编码终端** | **WorkBuddy · 千问办公 · OpenClaw · 同类代理终端** |
| 开发按项目进行，但每个项目都会长出临时工具：构建脚本、迁移工具、测试数据生成器、小 EXE。有些东西并不真正属于仓库，项目一结束就散了。 | 每轮对话都可能产出几个工具或中间文件。手动复制到一个文件夹、重新命名、记住来源，非常费时间，也很容易漏掉。 |
| **工作台给这些小工具一个固定位置。** 登记一次，保持仓库干净，需要时从同一个入口启动。 | **工作台负责收集这些中间产物。** 让智能体通过 MCP 自动推送值得保留的部分，之后按目录、标签、名称找到并重新启动，不用翻聊天记录。 |

### 三个收益，共用一份资料库

| 方便自己用 | 方便 AI 管理 | 方便人和 AI 共用 |
| --- | --- | --- |
| 一个可搜索的资料库，取代散落各处的文件。双击即可打开或运行；有标签、收藏、目录和应用内运行终端。 | 本机 MCP 服务提供 12 个工具。智能体可以在用户要求时推送产物、查找目标、启动、查看输出、停止由工作台跟踪的任务。 | 你可以启动 AI 推送的产物，AI 也可以管理你登记的产物。双方操作同一份记录，而且**原文件始终留在原地**。 |

它不是包管理器，不是云盘，也不是沙箱。它只是你和 AI 日常小工具的一个共同入口。

## 整体怎么运作

<img src="docs/assets/workbench-flow.zh-CN.svg" alt="手绘流程图：编码智能体与通用 AI 代理产出产物，推送到 AI 产物工作台，由人和 AI 共同启动与管理" width="100%">

1. **产出。** Claude Code 或 Codex 做完一个小工具；WorkBuddy、千问办公或 OpenClaw 产出一个中间工具、报表或文件。
2. **推送或收集。** 你可以拖入文件、登记命令，或让智能体调用 `push_item`。工作台只保存路径、命令、目录和启动方式，不保存文件本体。
3. **启动。** 双击产物即可打开；脚本和命令在应用内终端运行，支持输入、输出和运行历史。
4. **一起管理。** 智能体通过 MCP 找到同一个产物、启动它、读取尾部输出并停止任务。把界面切到中文，MCP 提示词和工具说明也会跟着切换成中文。

## 一周使用场景

- **周一，编码会话。** 你让 Codex 写一个日志过滤小工具，它在项目里生成了 `logscan.exe`。你没有把它留在 `dist/`，而是让智能体把它推到「电商业务 / 本地服务」。仓库保持干净，工作台里多了一个可搜索的入口。
- **周二，通用代理会话。** WorkBuddy 或千问办公在同一轮对话里产出了一个对账脚本、一张汇总表和一次性转换器。智能体把值得保留的部分推到「数据处理 / 报表工具」，不需要手动复制。
- **周三，实际使用。** 搜索「对账」，打开表格，在工作台里运行脚本；终端直接给出退出码和输出，原文件仍在原来的位置。
- **下周，换一个智能体。** 新的 MCP 会话先调用 `workbench_guide`，找到同一批产物，再启动或更新。资料库成为你和不同智能体之间的共同记忆。

## 界面截图

| 资料库 | 运行终端 |
| --- | --- |
| <img src="docs/assets/screenshots/zh/library-light.webp" alt="带目录和产物卡片的资料库界面" width="100%"> | <img src="docs/assets/screenshots/zh/run-console.webp" alt="带任务输出和输入框的运行终端" width="100%"> |
| **产物详情** | **搜索** |
| <img src="docs/assets/screenshots/zh/artifact-detail.webp" alt="产物详情抽屉" width="100%"> | <img src="docs/assets/screenshots/zh/search.webp" alt="跨资料库搜索结果" width="100%"> |
| **编辑产物** | **动态记录** |
| <img src="docs/assets/screenshots/zh/item-edit.webp" alt="编辑产物弹窗" width="100%"> | <img src="docs/assets/screenshots/zh/activity.webp" alt="包含人和 AI 操作的动态记录" width="100%"> |
| **回收站** | **MCP 服务** |
| <img src="docs/assets/screenshots/zh/trash.webp" alt="工作台回收站，支持恢复与彻底清理" width="100%"> | <img src="docs/assets/screenshots/zh/settings-mcp.webp" alt="MCP 服务设置：端口、口令与连接状态" width="100%"> |
| **AI 推送约定** | **客户端一键接入** |
| <img src="docs/assets/screenshots/zh/settings-prompt.webp" alt="AI 推送约定与固定安全规则" width="100%"> | <img src="docs/assets/screenshots/zh/settings-clients.webp" alt="Trae 与 Codex 一键接入" width="100%"> |
| **数据与备份** | **常规设置** |
| <img src="docs/assets/screenshots/zh/settings-data.webp" alt="备份、导入导出与数据目录设置" width="100%"> | <img src="docs/assets/screenshots/zh/settings-general.webp" alt="主题、视图与语言设置" width="100%"> |

<p align="center"><em>夜木主题</em><br>
<img src="docs/assets/screenshots/zh/library-dark.webp" alt="夜木主题下的资料库" width="86%"></p>

所有截图均使用虚构演示数据，不包含真实用户文件或访问口令。

## 功能

### 收拢 AI 产出的所有东西

- 多级虚拟目录，支持图标、颜色和关联项目目录。
- **文件**（EXE、文档、PDF、图片、压缩包、快捷方式、脚本）和**命令**统一管理。
- 卡片/列表视图、收藏、标签、类型与状态筛选、排序、包含子目录浏览。
- 按名称、标签、描述搜索，可选是否同时搜索命令原文。
- 从资源管理器拖入文件，或一次登记多个文件；只保存路径。
- 批量移动、打标签、收藏、移除；回收站恢复；最近 20 步撤销。
- 原文件被移动或删除后显示「路径失效」标记。

### 启动并观察运行

- 用系统默认程序打开文件，或在资源管理器中定位、查看属性。
- 在应用内或独立窗口运行 `.cmd`、`.bat`、`.ps1`、`.py`、`.pyw`、`.vbs`、`.js` 与自定义命令。
- 应用内终端支持 ANSI 颜色、UTF-8/GB18030 解码、标准输入、停止进程树、重跑和运行历史。
- 每个产物可配置并发控制、工作目录、环境变量、附加参数和页面地址。
- 启动后可按产物延迟自动拉起指定项。
- 自动探测 Python 解释器，也可在设置中指定路径。

### 会跟随界面语言的 MCP

- 本机 **Streamable HTTP MCP** 服务：`http://127.0.0.1:17865/mcp`，端口可改；另提供标准输入输出桥接 `mcp-bridge.exe`。
- **12 个 MCP 工具**与指南提示词：`workbench_guide`、`list_directories`、`create_directory`、`list_items`、`get_item`、`push_item`、`update_item`、`move_to_trash`、`restore_from_trash`、`launch_item`、`get_run_status`、`stop_run`。
- **MCP 提示词、工具说明与生成的使用指南跟随桌面界面语言。** 默认英文；在设置中切到简体中文后，新的智能体会话会拿到中文提示词。
- 为 **Trae**（全局/当前项目）和 **Codex** 提供一键写入配置：写前备份、只合并目标段、保留其余配置与注释。
- 配置状态（未配置/需要同步/配置一致）、连接测试、访问口令重新生成。
- 其他客户端可手动使用 HTTP，或通过 `mcp-bridge.exe`、`AI产物工作台.exe --mcp-stdio` 走标准输入输出。

### 数据可恢复

- SQLite 数据库，默认位于 `%LOCALAPPDATA%\ai-artifact-workbench`。
- 每日自动备份、手动备份、从备份恢复（恢复前自动安全备份）、删除旧备份。
- 切换数据目录时保留旧目录作为备份副本。
- JSON 导出/导入，支持变更预览、合并/替换两种模式和敏感环境变量掩码。
- 操作动态同时记录人与 AI 的操作；回收站可恢复；最近 20 步可撤销。
- **工作台绝不移动、覆盖或删除电脑上的原文件。** 回收站与彻底清理只作用于工作台记录。

### 个性化

- 三套主题：青墨、雾蓝、夜木。
- 中英文界面，**默认英文**。
- 可减少浮层透明效果，支持键盘快捷键与无障碍焦点处理。
- 可编辑 AI 推送约定：固定安全规则始终生效，你补充的约定会追加到 MCP 使用指南中。

## 快速开始

1. 从 [Releases](../../releases/latest) 下载最新 ZIP 或安装包。
2. 在 **Windows 10 或 Windows 11（x64）** 上安装或解压。需要 Microsoft Edge WebView2 Runtime，当前 Windows 10/11 通常已自带。
3. 运行 `AI产物工作台.exe`。程序保留中文文件名，界面默认以英文打开。
4. 登记第一个产物：
   - **编码智能体场景：** 接入 MCP 后，让 Claude Code 或 Codex「把这个小工具推到 AI 产物工作台」；也可以直接把成品文件拖进窗口。
   - **通用 AI 代理场景：** 接入 WorkBuddy、千问办公、OpenClaw 等 MCP 客户端，让智能体把值得保留的中间工具或文件推送进来。
   - **手动登记：** 点击「新建」，登记文件或命令。
5. 打开「设置 → 客户端一键接入」，选择 Trae 或 Codex，点击「一键写入配置」，再点「测试连接」。

关闭主窗口后程序会隐藏到系统托盘，本机 MCP 服务继续运行。可从托盘菜单重新显示、打开数据目录或退出。

| 项目 | 默认值 |
| --- | --- |
| 数据目录 | `%LOCALAPPDATA%\ai-artifact-workbench` |
| MCP 地址 | `http://127.0.0.1:17865/mcp` |
| 访问口令 | Windows 凭据管理器，目标名 `AI产物工作台/MCP` |
| MCP 提示词语言 | 跟随桌面界面语言（默认英文，切到中文后使用中文） |
| 后台启动 | `AI产物工作台.exe --background` |
| 退出运行中的实例 | `AI产物工作台.exe --quit` |
| 标准输入输出桥接 | `mcp-bridge.exe` |

## MCP 如何工作

```text
Claude Code / Codex / WorkBuddy / 千问办公 / OpenClaw
        │  Streamable HTTP（127.0.0.1）或 stdio 桥接
        ▼
本机 MCP 服务  ──►  目录、产物、运行任务、使用指南
        │
        ▼
SQLite + 磁盘上的原文件与命令
```

MCP 服务只绑定 `127.0.0.1`，校验 `Host` 与 `Origin`，每个请求都必须携带 `Authorization: Bearer <口令>`。口令在本机随机生成，存入 Windows 凭据管理器，界面与配置预览默认掩码，可随时重新生成。

智能体常见用法：

- 「把这个脚本推到工作台的『电商业务 / 本地服务』目录。」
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

更完整的技术架构图、数据目录、进程生命周期与安全边界见 [docs/ARCHITECTURE.zh-CN.md](docs/ARCHITECTURE.zh-CN.md)。

## 从源码构建

**前置条件：** Windows 10/11 x64、Go 1.26+、Node.js 22+、npm、Wails v3.2.0（`wails3`）。可选：Task 与 NSIS（生成安装包）。

```powershell
git clone https://github.com/victordiors/ai-artifact-workbench.git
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
- **语言：** 桌面界面与 MCP 提示词、工具说明均支持中英文，默认英文；生成的使用指南跟随同一语言设置。
- **不包含：** 云同步、自动更新、遥测。
- **不是沙箱或包管理器。** 它负责整理和启动产物，不管理产物自身的依赖。

## 参与贡献

欢迎提交 Issue 和 Pull Request。提交前请阅读 [CONTRIBUTING.zh-CN.md](CONTRIBUTING.zh-CN.md)。测试数据、截图和示例中不要出现真实用户路径、口令或个人文件。安全问题请按 [SECURITY.zh-CN.md](SECURITY.zh-CN.md) 私密报告，不要公开开 Issue。

## 许可证

[MIT](LICENSE) © 2026 victordiors。

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md)

</div>
