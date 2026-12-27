# 架构说明

[English](ARCHITECTURE.md) · [简体中文](ARCHITECTURE.zh-CN.md)

AI 产物工作台是面向单个 Windows 用户的桌面应用，由 Go 后端、嵌入 Wails 壳的 React 界面、本地 SQLite 数据库、进程运行引擎和回环地址上的 MCP 服务组成。

<img src="assets/architecture.zh-CN.svg" alt="架构图：React 界面经 Wails 服务连接本地存储、运行引擎与 MCP" width="100%">

## 分层

```text
main.go
  ├─ Wails 应用、单实例、窗口、托盘、自动运行、命令行参数
  ├─ services/                 Wails 接口与事件发送
  │    ├─ workbench_service   快照、设置、MCP、客户端、备份、迁移
  │    ├─ folders_items       目录、产物、搜索、回收站、导入导出、撤销
  │    ├─ run_methods         启动、停止、输入、输出、历史
  │    └─ shell               打开/定位、属性、默认程序、对话框、图标提取
  └─ internal/                 不依赖 Wails 界面
       ├─ model               共享 JSON 契约、校验与清洗
       ├─ store               SQLite 表结构、迁移、CRUD、回收站、撤销、备份
       ├─ config              数据目录解析、config.json、迁移
       ├─ credential          Windows 凭据管理器口令读写
       ├─ logging             滚动日志与敏感信息脱敏
       ├─ runner              进程创建、Job Object、解码、输出缓冲
       ├─ mcpserver           Streamable HTTP、鉴权、工具、指南、提示词
       ├─ clients             Trae/Codex 路径探测、配置预览/合并/状态/测试
       ├─ bridge              stdio ↔ 本机 HTTP MCP 转发
       └─ syswin              ShellExecute、注册表开机启动、图标提取、清理
```

### 桌面壳

`main.go` 创建 Wails v3 应用，注册服务与事件，保证单实例，构建系统托盘，并处理命令行模式：

- `--background`：启动时隐藏主窗口，只驻留托盘。
- `--quit`：通知正在运行的实例退出。
- `--mcp-stdio`：不创建窗口，直接运行 stdio 桥接。
- `--self-check`：连接正在运行的 MCP 服务并校验工具与指南。
- `--version`、`--help`：输出版本或帮助后退出。

主窗口通过 `go:embed` 嵌入 `frontend/dist`。关闭窗口默认隐藏到托盘，只有用户明确退出时才真正关闭。退出时后端会停止应用内任务，关闭 MCP 监听与数据库。

### 前端

前端使用 React 18、TypeScript、Vite 与 Zustand，通过 `WorkbenchGateway` 接口访问后端：

- **原生模式：** `NativeGateway` 加载生成的 Wails 绑定，调用 `WorkbenchService`，订阅后端事件。
- **浏览器预览：** `MockGateway` 维护内存数据，仅供界面开发与测试，不读写磁盘、注册表或真实客户端配置。

界面支持中英文，默认英文；默认语言定义在 `state/preferences.ts`，文案翻译集中在 `i18n/`。

### 后端服务

`WorkbenchService` 是唯一暴露给 Wails 的业务服务，负责：

- 组装界面快照；
- 目录与产物增删改查、搜索、回收站、撤销、导入导出；
- 启动与跟踪进程；
- 设置、MCP 生命周期、口令轮换、客户端配置；
- 备份、恢复、数据目录迁移；
- Windows 外壳操作。

事件通过注入的 `Emitter` 发送，使 `internal/` 可在不启动 Wails 的情况下测试。主要事件：

| 事件 | 用途 |
| --- | --- |
| `workbench:changed` | 快照可见数据变化后的合并通知。 |
| `workbench:run-output` | 带序号的分批终端输出。 |
| `workbench:run-status` | 运行状态变化与退出码。 |
| `workbench:data-migrating` | 数据目录迁移进度。 |
| `workbench:files-dropped` | 原生文件拖放路径与目标元素信息。 |

## 数据目录

活动数据目录按以下优先级解析：

1. 环境变量 `WORKBENCH_DATA_DIR`。
2. `%LOCALAPPDATA%\ai-artifact-workbench\location.json` 中记录的 `dataDir`。
3. 默认目录 `%LOCALAPPDATA%\ai-artifact-workbench`。

```text
%LOCALAPPDATA%\ai-artifact-workbench\
├─ config.json          # 非敏感运行设置
├─ workbench.db         # SQLite 数据库（WAL 模式）
├─ backups\             # 自动、手动、导入前、恢复前备份
├─ icons\               # 缓存与上传图标
├─ temp-run\            # 每次运行的临时脚本，结束后清理
├─ logs\                # 滚动 workbench.log（5 份 × 5 MB）
└─ location.json        # 默认目录中的引导指针
```

### 数据库

通过 `modernc.org/sqlite` 打开，单写连接，启用 WAL、外键、忙等待超时与 `synchronous=NORMAL`。表结构迁移脚本嵌入在 `internal/store/migrations/`，版本记录在 `schema_migrations`。

核心表：

- `folders`：虚拟层级、图标/颜色、关联磁盘路径、排序、软删除信息。
- `items`：文件或命令产物、路径、命令、Shell、环境变量 JSON、标签 JSON、运行方式、自动运行字段、来源信息、软删除信息。
- `run_history`：已完成或中断的运行记录。
- `activity_log`：用户与 AI 操作动态。
- `settings_kv`：附加约定文本与小键值设置。

列表接口返回的产物摘要不包含命令原文与环境变量；完整详情只在详情/编辑路径加载。

### 备份与迁移

备份通过 `VACUUM INTO` 生成：

- `workbench-YYYYMMDD-HHmmss.db`：自动或手动备份；
- `workbench-pre-import-YYYYMMDD-HHmmss.db`：替换导入前备份；
- 恢复前安全备份。

最多保留最近 20 份备份。每天首次启动执行一次自动备份。恢复备份前会先为当前数据创建安全备份。

迁移数据目录时会校验目标、备份当前库、复制配置/备份/图标/日志、用 `VACUUM INTO` 复制数据库、更新 `location.json`；新库打开失败则回滚。旧目录保留作为副本。

## 产物模型

产物分两类：

- **文件：** `filePath` 指向磁盘上的文件，打开时交给 Windows；如果文件是脚本，也可由运行引擎执行。
- **命令：** `command` 与 `shell`（`cmd` 或 `powershell`）描述一条可执行命令。

通用字段包括目录、名称、说明、标签、收藏、图标/颜色、运行方式（`in_app` 或 `external_window`）、工作目录、附加参数、环境变量、页面地址、自动运行开关/延迟、并发策略、来源与客户端标识。

文件路径比较时会忽略大小写并统一斜杠，但界面按录入内容展示。工作台不会重命名或移动引用的文件；「重定位」只在校验新路径后更新记录。

## 进程运行引擎

`internal/runner/` 负责脚本与命令；普通文件交给 Windows ShellExecute。

### 应用内模式

- 以挂起方式调用 `CreateProcessW`，不显示控制台窗口。
- 加入带 `KILL_ON_JOB_CLOSE` 的 Job Object 后恢复执行。
- 合并捕获 stdout/stderr，增量解码 UTF-8 与 GB18030，保留 ANSI 序列，维护环形缓冲（2000 行或 4 MB，先到为准）。
- 每 50 ms 按序号批量发送输出；界面发现缺口时可重新拉取完整缓冲。
- 支持交互输入：`cmd` 输入按 GB18030 编码，PowerShell 输入按 UTF-8 编码。
- 通过 Job Object 停止整个进程树。
- 写入运行历史并清理临时运行目录。

### 独立窗口模式

- 在新控制台窗口中启动进程，并在工作台运行期间跟踪。
- 不捕获输出，不接受交互输入。
- 退出后记录状态 `exited` 与空退出码；工作台退出时不会终止该进程。

### 自动运行

主窗口就绪后等待约 1.5 秒，再按各产物设置的延迟依次启动开启自动运行的项。失败只写日志与动态记录，不阻塞启动。

### 脚本处理

- `.cmd`/`.bat`：写入临时脚本，通过 `cmd.exe /d /s /c` 执行。
- `.ps1`：`powershell.exe -NoProfile -ExecutionPolicy Bypass -File`。
- `.py`/`.pyw`：优先使用设置的解释器，其次 `py -3`、`py`、`python` 与常见安装位置。
- `.vbs`/`.js`：`wscript.exe //B //Nologo`。
- 其他脚本类型返回明确错误。

原始用户脚本不会被修改；临时包装脚本位于 `temp-run/<runId>/`，运行结束后清理。

## MCP 服务

`internal/mcpserver/` 使用官方 Go SDK 构建 MCP 服务，并通过 Streamable HTTP 暴露：

- 监听 `127.0.0.1:<端口>`，默认 `17865`，路径 `/mcp`。
- 每个请求都用常量时间比较校验 Bearer 口令。
- 仅接受回环 `Host`/`Origin`。
- 会话超时 30 分钟。
- 口令用 `crypto/rand` 生成，存 Windows 凭据管理器；重新生成时在内存中原子更新。
- 用户修改附加约定或界面语言后，服务说明、工具说明、`workbench_guide` 与 `workbench_guide_prompt` 会重建。语言保存在 `config.json`，默认英文。
- MCP 会话使用初始化时的语言；切换语言后重连客户端即可拿到新语言。

`internal/bridge/` 实现 stdio MCP 服务，把 `tools/list`、`tools/call`、`prompts/list`、`prompts/get`、`ping` 转发到本机 HTTP 服务。`cmd/mcp-bridge/main.go` 与 `main.go --mcp-stdio` 共用这套实现。

### MCP 安全边界

- 只读列表不暴露命令原文。
- `get_item` 按设计返回命令原文，但对敏感环境变量掩码。
- 推送/修改会忽略智能体传入的保护字段。
- 回收站操作只改数据库记录。
- 不能停止不是由工作台启动的进程。
- 彻底清空回收站只能由用户在界面执行。

## 客户端配置

`internal/clients/` 负责路径探测、HTTP/stdio 模板生成、状态检测、配置合并与连接测试。

- Trae 的 JSON 配置会解析后替换目标服务条目，保留其他键。
- Codex 的 TOML 配置按目标表逐行替换，保留注释与无关表。
- 修改前创建备份。
- 先写临时文件，再原子替换。
- 状态分为 `unconfigured`、`consistent`、`needs_sync`，依据存储的地址与口令是否匹配当前运行时。

## Windows 集成

`internal/syswin/` 封装：

- `ShellExecuteW`：打开路径、文件、URL 与属性对话框；
- 资源管理器：定位文件、打开目录；
- 当前用户 `Run` 注册表项：开机启动（`--background`）；
- `SHGetFileInfoW` 与图像解码：图标提取与上传图标规范化；
- 严格路径校验：清理 `icons/` 与 `temp-run/` 时防止路径穿越。

该包不会删除用户文件。

## 安全与隐私

- **无遥测、无远程调用。** 应用不包含统计、更新检查或远程 API 客户端；MCP 只监听回环地址。
- **本地凭据。** 口令存 Windows 凭据管理器；日志不写口令、Authorization 头与敏感环境变量。
- **最小暴露。** 摘要接口不返回命令与环境变量；导出默认掩码敏感环境变量。
- **只登记路径。** 磁盘文件是外部引用；回收站、彻底清理、导入导出只影响工作台数据库与自有缓存资源。
- **执行不是沙箱。** 已登记脚本与命令以当前用户权限运行，用户只应登记可信产物。

## 构建与发布

- `wails3 build` 构建前端、嵌入资源，并以 `-trimpath` 和裁剪符号的生产参数编译 `bin/AI产物工作台.exe` 与 `bin/mcp-bridge.exe`。
- `scripts/build-release.ps1` 校验产物，复制 `README.txt` 与 `LICENSE`，生成 `dist/ai-artifact-workbench-<version>-win-x64.zip`；检测到 NSIS 时再生成 `dist/ai-artifact-workbench-<version>-x64-setup.exe`。
- 测试分为 Go 测试（`go test ./...`）、Vitest 单元/组件测试与 Playwright 端到端测试。测试使用临时目录与环境变量覆盖，不读写真实用户配置。
