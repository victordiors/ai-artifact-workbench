# MCP 接入说明

AI 产物工作台提供本机 **Model Context Protocol** 服务，让支持 MCP 的智能体可以整理、查看和启动你登记的产物。

[English](MCP.md) · [简体中文](MCP.zh-CN.md)

## 概览

- **传输方式：** `127.0.0.1` 上的 Streamable HTTP，或标准输入输出桥接程序 `mcp-bridge.exe`。
- **默认地址：** `http://127.0.0.1:17865/mcp`，端口可在设置中修改。
- **鉴权：** 每个 HTTP 请求都必须携带 `Authorization: Bearer <口令>`。
- **工具：** 12 个工具，以及 `workbench_guide_prompt` 提示词。
- **语言：** 服务说明、工具标题与描述、生成的使用指南和指南提示词跟随桌面界面语言（默认英文，切到「简体中文」后使用中文）。新的 MCP 会话会使用当前语言；切换语言后请重连客户端。
- **权限边界：** 服务可以读写**工作台记录**、启动已登记产物、停止由工作台跟踪的任务；绝不删除、移动或覆盖磁盘上的文件。

工作台启动后 MCP 服务默认开启。关闭主窗口只会隐藏到系统托盘，服务继续运行。

## 接入客户端

### Trae 与 Codex（一键接入）

1. 打开「设置 → 客户端一键接入」。
2. 展开目标卡片：「Trae 编辑器 · 全局配置」「Trae 编辑器 · 当前项目」或「Codex 命令行 · 全局配置」。
3. 点击「一键写入配置」。工作台会先备份原文件，只更新自己的工作台配置段，并原子写入。
4. 点击「测试连接」，验证会话与工具列表。
5. 如果修改端口或重新生成口令后卡片显示「需要同步」，重新写入配置，或在 MCP 服务页点击「同步全部已配置客户端」。

工作台按以下规则探测配置路径：

| 目标 | 配置路径 |
| --- | --- |
| Trae 全局 | 优先 `%APPDATA%\Trae\User\mcp.json`（存在时）；否则 `%APPDATA%\Trae CN\User\mcp.json` |
| Trae 当前项目 | `<所选项目>\.trae\mcp.json` |
| Codex 全局 | 设置了 `CODEX_HOME` 时用 `%CODEX_HOME%\config.toml`；否则 `%USERPROFILE%\.codex\config.toml` |

写入规则：

- 写入前在原文件旁创建带时间戳的备份：`<原文件名>.bak-YYYYMMDD-HHmmss`。
- JSON：只替换 `mcpServers["ai-artifact-workbench"]`，保留其他服务、其他键与两空格缩进。
- TOML：只替换 `[mcp_servers.ai-artifact-workbench]` 段，保留注释、空行、其他表和换行风格；没有该段时追加到末尾。
- 解析失败时中止，不修改原文件。
- 先写临时文件，再原子替换目标文件。

### 手动配置 HTTP

适用于任何支持 Streamable HTTP MCP 的客户端。

```json
{
  "mcpServers": {
    "ai-artifact-workbench": {
      "type": "http",
      "url": "http://127.0.0.1:17865/mcp",
      "headers": {
        "Authorization": "Bearer <你的口令>"
      }
    }
  }
}
```

Codex 的 TOML 写法：

```toml
[mcp_servers.ai-artifact-workbench]
url = "http://127.0.0.1:17865/mcp"
http_headers = { Authorization = "Bearer <你的口令>" }
startup_timeout_sec = 20
```

访问口令可在「设置 → MCP 服务 → 访问口令」中查看或复制，默认以掩码显示。

### 手动配置标准输入输出

使用与主程序同目录的 `mcp-bridge.exe`。桥接程序从环境变量读取 `WORKBENCH_MCP_URL` 与 `WORKBENCH_MCP_TOKEN`，再把 MCP 流量转发给本机 HTTP 服务。

```json
{
  "mcpServers": {
    "ai-artifact-workbench": {
      "type": "stdio",
      "command": "C:\\Tools\\AIArtifactWorkbench\\mcp-bridge.exe",
      "args": [],
      "env": {
        "WORKBENCH_MCP_URL": "http://127.0.0.1:17865/mcp",
        "WORKBENCH_MCP_TOKEN": "<你的口令>"
      }
    }
  }
}
```

Codex 的 TOML 写法：

```toml
[mcp_servers.ai-artifact-workbench]
command = "C:\\Tools\\AIArtifactWorkbench\\mcp-bridge.exe"
args = []
env = { WORKBENCH_MCP_URL = "http://127.0.0.1:17865/mcp", WORKBENCH_MCP_TOKEN = "<你的口令>" }
```

主程序也支持用 `--mcp-stdio` 作为桥接别名：

```powershell
AI产物工作台.exe --mcp-stdio --url http://127.0.0.1:17865/mcp --token <你的口令>
```

`--self-check` 会连接正在运行的服务，校验工具与指南是否齐全。

## 传输与安全

- HTTP 服务只监听 `127.0.0.1`（IPv4 回环地址），不暴露到局域网或公网。
- 请求的 `Host` 必须是回环地址；如果带 `Origin`，也只接受回环来源。
- 每个请求都必须使用当前口令。重新生成口令后，旧口令在下一次请求时立即失效。
- 口令是 64 位随机十六进制字符串，保存在 Windows 凭据管理器的 `AI产物工作台/MCP` 目标下（用户名 `mcp-token`）。测试可用 `WORKBENCH_CREDENTIAL_TARGET` 覆盖目标名。
- 口令不会写入日志、标准输出或结构化工具结果；配置预览和导出默认掩码。
- HTTP 会话超时时间为 30 分钟，重启工作台会关闭现有会话。

## 工具

所有工具都会在 `content` 返回人类可读摘要，在 `structuredContent` 返回结构化数据。业务错误会设置 `isError: true`，并给出 `errorCode` 与说明。

| 工具 | 只读 | 作用 |
| --- | --- | --- |
| `workbench_guide` | 是 | 返回内置使用说明、目录摘要，以及可选的当前条目树。不确定如何调用其他工具时先调用它。 |
| `list_directories` | 是 | 列出正常目录的 ID、层级路径、关联项目目录、产物数量与排序值。 |
| `create_directory` | 否 | 按层级路径（如 `项目/本地服务`）或 `parentId` + `name` 创建目录；已存在的层级会复用。可选 `linkedDirectoryPath` 关联磁盘目录。 |
| `list_items` | 是 | 查询产物摘要。支持 `folderId` 或 `folderPath`、`recursive`、`query`、`kind`、`tag`、`favoriteOnly`、`limit`/`offset`。**绝不返回命令原文。** |
| `get_item` | 是 | 按 `id` 精确查找，或按 `name`（可用目录限定）查找单个产物，返回完整详情，包括命令原文与掩码后的环境变量。同名多个会返回候选，不自行猜测。 |
| `push_item` | 否 | 登记或更新产物。文件按归一化路径匹配；命令按工作目录与命令文本匹配，或在同目录按名称匹配。目录不存在时可自动逐级创建。 |
| `update_item` | 否 | 按 `id` 局部修改产物：名称、说明、路径、命令、参数、工作目录、运行方式、标签、目录、自动运行字段、页面地址或环境变量。 |
| `move_to_trash` | 否 | 把选中的产物或目录软删到工作台回收站；目录会连同子目录与其中产物进入同一删除批次。 |
| `restore_from_trash` | 否 | 按删除批次或选中的产物/目录恢复。原父目录不存在时回到根目录；同级重名自动加后缀。 |
| `launch_item` | 否 | 用默认程序打开文件，或启动脚本/命令；可短暂等待并返回退出状态与尾部输出。 |
| `get_run_status` | 是 | 查询某次运行或某产物最近一次运行的状态、PID、时间、退出码与最近输出。 |
| `stop_run` | 否 | 停止由工作台跟踪的任务并终止其进程树，不能停止任意 PID。 |

### `workbench_guide_prompt`

服务还提供名为 `workbench_guide_prompt` 的提示词，返回完整使用指南、当前目录树、最近运行摘要和可直接粘贴的示例。客户端支持 MCP 提示词时，可用它一次补齐上下文。

### 启动行为

`launch_item` 接受 `id` 或 `name`（可配 `folderPath`）。同名多个时返回候选，不会直接启动。

- 普通文件（EXE、文档、图片、快捷方式）交给 Windows 默认程序打开，返回 `status: "opened"`。
- 脚本与命令由运行引擎启动，可等待 `waitSeconds` 秒（0–30，默认 3）后返回：
  - 短命令可能已结束，返回 `status: "exited"` 与退出码；
  - 长驻服务返回 `status: "running"` 与 `runId`；
  - 等待输入的交互任务返回 `status: "waiting_input"`。
- 未允许并发且任务已在运行时，返回 `status: "already_running"` 与现有 `runId`。
- `tailLines` 控制返回的最近输出行数（默认 50，最大 500）。

### 工具中的隐私规则

- `list_items` 与目录列表绝不包含命令原文。
- `get_item` 会返回命令原文，因为它用于核对启动参数；只有用户明确要求查看详情或智能体需要核对参数时才应调用。
- 环境变量中键名类似 `token`、`password`、`secret`、`key` 的敏感值，在详情与指南中统一显示为 `••••••`；`list_items` 不返回任何环境变量。
- `workbench_guide` 只包含产物名称、目录路径、说明、标签与运行摘要，不包含原始命令与环境变量。
- `push_item` 会忽略智能体传入的保护字段（如 `id`、`favorite`、`source`、`lastLaunchedAt`），由工作台生成标识。

## 常见错误码

| 错误码 | 含义 |
| --- | --- |
| `not_found` | 找不到对应的产物、目录、运行记录或备份。 |
| `ambiguous` | 有多个同名产物。响应会列出候选，请让用户选择。 |
| `name_required` | `push_item` 需要可读名称，不接受用命令前缀充当名称。 |
| `path_ambiguous` | 传入相对文件路径，但没有提供 `workingDirectory`。 |
| `path_missing` | 解析后的文件路径在磁盘上不存在。 |
| `python_not_found` | 启动 Python 产物时找不到可用解释器，请在设置中指定路径。 |
| `duplicate_conflict` | 改名或移动后，同一目录出现重名；响应会给出既有产物 ID。 |
| `internal_error` | 后端意外失败，请查看工作台日志。 |

## 示例对话

**登记刚完成的工具**

> 用户：「把我刚做好的发票导出工具推到工作台的财务目录。」
>
> 智能体：先调用 `list_directories`，必要时 `create_directory`，再用 `push_item` 传入 `kind: "file"`、绝对 `filePath` 和清晰名称。

**查找并启动**

> 用户：「打开订单客户端。」
>
> 智能体：用 `list_items` 搜索「订单客户端」，用 `get_item` 确认唯一目标，再调用 `launch_item`。

**运行服务并查看输出**

> 用户：「启动本地预览服务，就绪后告诉我。」
>
> 智能体：调用 `launch_item`（`waitSeconds: 3`）拿到 `status: "running"` 与 `runId`，再用 `get_run_status`（`tailLines: 80`）查看尾部输出。

**清理记录**

> 用户：「把旧的报表记录从工作台移除。」
>
> 智能体：先找到精确条目并与用户确认，调用 `move_to_trash` 后汇报结果；磁盘上的原文件保持不变。

## 排障

| 现象 | 检查项 |
| --- | --- |
| 客户端连不上 | 确认工作台正在运行，且「设置 → MCP 服务」已开启；确认端口正确，客户端使用的是 `127.0.0.1` 而不是局域网地址。 |
| HTTP 401 | 口令已过期。查看或复制当前口令，重新写入客户端配置，或执行「同步全部已配置客户端」。 |
| 端口被占用 | 在设置中更换端口，或点击「改用空闲端口」。工作台会依次尝试 `17865`、`17881`，再取系统分配的空闲端口。 |
| 客户端看不到工具 | 在「客户端一键接入」中执行握手测试，重启客户端会话，并确认客户端加载的是卡片上显示的配置文件。 |
| stdio 桥接程序立即退出 | 检查主程序旁是否存在 `mcp-bridge.exe`，`WORKBENCH_MCP_URL` 与 `WORKBENCH_MCP_TOKEN` 是否已设置，以及工作台是否正在运行。 |
| Python 产物启动失败 | 在「设置 → 常规」中指定 Python 解释器路径，或确保 `PATH` 中有 `py -3`/`python`。 |
| 提示文件路径失效 | 文件在工作台之外被移动或删除。用 `update_item` 或界面中的重定位功能更新路径。 |
| 重启后运行输出为空 | 只有本次进程内的会话保留输出缓冲；历史记录仍返回状态与退出码，但 `outputAvailable: false`。 |
| 指南或工具说明语言不对 | MCP 提示词、工具说明与指南在会话初始化时跟随桌面界面语言。在「设置 → 常规」切换语言后，重连或重启 MCP 客户端会话；已建立的会话会保持启动时的语言。 |

## 边界

- 服务面向本机单个 Windows 用户，不支持多用户或远程访问。
- 不能停止不是由工作台启动的进程，也不能查看任意系统进程。
- 绝不删除磁盘文件，也不会自行清空工作台回收站；彻底清理只能由用户在界面中执行。
- 命令以当前 Windows 账号权限运行，请把每条已登记命令都视为可信代码。
