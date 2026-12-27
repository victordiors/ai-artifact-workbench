# MCP Guide

AI Artifact Workbench exposes a local **Model Context Protocol** service so MCP-capable agents can organize, inspect, and launch your registered artifacts.

[English](MCP.md) · [简体中文](MCP.zh-CN.md)

## Overview

- **Transport:** Streamable HTTP on `127.0.0.1`, or a stdio bridge (`mcp-bridge.exe`).
- **Default endpoint:** `http://127.0.0.1:17865/mcp` (the port is configurable in Settings).
- **Authentication:** `Authorization: Bearer <token>` on every HTTP request.
- **Tools:** 12 tools plus the `workbench_guide_prompt` prompt.
- **Language:** server instructions, tool titles/descriptions, the generated guide, and the guide prompt follow the desktop UI language (`English` by default, `简体中文` when selected). New MCP sessions pick up the current language; reconnect the client after switching.
- **Scope:** the service can read and modify **workbench records**, launch registered artifacts, and stop tasks it tracks. It never deletes, moves, or overwrites files on disk.

The service is enabled by default when the workbench starts. Closing the main window hides it to the system tray and keeps the MCP service running.

## Connect a client

### Trae and Codex (one-click)

1. Open **Settings → Client Access**.
2. Expand the target card: **Trae · Global**, **Trae · Project**, or **Codex · Global**.
3. Click **Write config**. The workbench backs up the existing file, updates only its own section, and writes atomically.
4. Click **Test connection** to verify the session and tool list.
5. If the card shows **Needs sync** after changing the port or rotating the token, write the config again or use **Sync all configured clients**.

The workbench detects these paths:

| Target | Config path |
| --- | --- |
| Trae global | `%APPDATA%\Trae\User\mcp.json` if it exists; otherwise `%APPDATA%\Trae CN\User\mcp.json` |
| Trae project | `<selected project>\.trae\mcp.json` |
| Codex global | `%CODEX_HOME%\config.toml` if set; otherwise `%USERPROFILE%\.codex\config.toml` |

Write behavior:

- A timestamped backup is created next to the original file before writing: `<name>.bak-YYYYMMDD-HHmmss`.
- JSON: only `mcpServers["ai-artifact-workbench"]` is replaced. Other servers, keys, and two-space indentation are preserved.
- TOML: only the `[mcp_servers.ai-artifact-workbench]` section is replaced. Comments, blank lines, other tables, and newline style are preserved. If the section is missing, it is appended.
- If parsing fails, the original file is left untouched.
- The file is written through a temporary file and an atomic replace.

### Manual HTTP configuration

Use this for any client that supports Streamable HTTP MCP.

```json
{
  "mcpServers": {
    "ai-artifact-workbench": {
      "type": "http",
      "url": "http://127.0.0.1:17865/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}
```

Codex TOML:

```toml
[mcp_servers.ai-artifact-workbench]
url = "http://127.0.0.1:17865/mcp"
http_headers = { Authorization = "Bearer <your-token>" }
startup_timeout_sec = 20
```

Copy the token from **Settings → MCP Service → Access token**. It is masked until you explicitly reveal or copy it.

### Manual stdio configuration

Use `mcp-bridge.exe` from the same folder as the main executable. The bridge reads `WORKBENCH_MCP_URL` and `WORKBENCH_MCP_TOKEN` from its environment and forwards MCP traffic to the local HTTP service.

```json
{
  "mcpServers": {
    "ai-artifact-workbench": {
      "type": "stdio",
      "command": "C:\\Tools\\AIArtifactWorkbench\\mcp-bridge.exe",
      "args": [],
      "env": {
        "WORKBENCH_MCP_URL": "http://127.0.0.1:17865/mcp",
        "WORKBENCH_MCP_TOKEN": "<your-token>"
      }
    }
  }
}
```

Codex TOML:

```toml
[mcp_servers.ai-artifact-workbench]
command = "C:\\Tools\\AIArtifactWorkbench\\mcp-bridge.exe"
args = []
env = { WORKBENCH_MCP_URL = "http://127.0.0.1:17865/mcp", WORKBENCH_MCP_TOKEN = "<your-token>" }
```

The main executable also supports `--mcp-stdio` as an alias for the bridge:

```powershell
AI产物工作台.exe --mcp-stdio --url http://127.0.0.1:17865/mcp --token <your-token>
```

`--self-check` connects to the running service and verifies that the expected tools and guide are available.

## Transport and security

- The HTTP server listens only on `127.0.0.1` (IPv4 loopback). It is not exposed to the LAN or the internet.
- Requests must use a loopback `Host` header. If an `Origin` header is present, only loopback origins are accepted.
- Every request requires the current bearer token. A regenerated token invalidates the old one on the next request.
- Tokens are 64-character random hexadecimal values stored in Windows Credential Manager under the target `AI产物工作台/MCP` (username `mcp-token`). Tests can override the target with `WORKBENCH_CREDENTIAL_TARGET`.
- Tokens are never written to logs, stdout, or structured tool output. Config previews and exports mask them.
- HTTP sessions use a 30-minute timeout. Restarting the workbench closes active sessions.

## Tools

All tools return a human-readable summary in `content` and structured data in `structuredContent`. Business errors set `isError: true` and include an `errorCode` and message.

| Tool | Read-only | What it does |
| --- | --- | --- |
| `workbench_guide` | Yes | Returns the built-in instructions, directory summary, and optionally the current artifact tree. Call this first when unsure how to use the other tools. |
| `list_directories` | Yes | Lists active folders with IDs, hierarchy paths, linked project directories, item counts, and sort order. |
| `create_directory` | No | Creates a folder from a hierarchy path such as `Projects/Local services`, or from `parentId` + `name`. Existing segments are reused. Optional `linkedDirectoryPath` associates a disk directory. |
| `list_items` | Yes | Searches artifact summaries. Supports `folderId` or `folderPath`, `recursive`, `query`, `kind`, `tag`, `favoriteOnly`, and `limit`/`offset`. **Never returns command text.** |
| `get_item` | Yes | Finds one artifact by `id`, or by `name` (optionally scoped by folder). Returns full details including command text and masked environment values. Ambiguous names return candidates instead of guessing. |
| `push_item` | No | Registers or updates an artifact. Files are matched by normalized path; commands by working directory and command text, or by name in the same folder. Missing folders can be created automatically. |
| `update_item` | No | Partially updates an artifact by `id`: name, description, path, command, arguments, working directory, run mode, tags, folder, auto-launch fields, page URL, or environment variables. |
| `move_to_trash` | No | Soft-deletes selected items or folders into the workbench trash. Folders move with their descendants in one deletion batch. |
| `restore_from_trash` | No | Restores a deletion batch or selected items/folders. Missing parents fall back to the root; name conflicts receive a suffix. |
| `launch_item` | No | Opens a file with its default app, or runs a script/command. Can wait briefly for completion and return exit status and tail output. |
| `get_run_status` | Yes | Returns status, PID, timestamps, exit code, and recent output for a run or the latest run of an item. |
| `stop_run` | No | Stops a task tracked by the workbench, terminating its process tree. It does not stop arbitrary PIDs. |

### `workbench_guide_prompt`

The server also exposes a prompt named `workbench_guide_prompt`. It returns the full usage guide plus the current directory tree, recent run summaries, and copy-ready examples. Use it when your client supports MCP prompts and you want to give the agent complete context in one turn.

### Launch behavior

`launch_item` accepts an `id` or a `name` (optionally with `folderPath`). If several artifacts share the name, the tool returns candidates and does not launch anything.

- Files (EXE, documents, images, shortcuts) open through Windows and return `status: "opened"`.
- Scripts and commands start through the run engine. The call can wait `waitSeconds` (0–30, default 3) before returning:
  - a short command may finish with `status: "exited"` and an exit code;
  - a long-running service returns `status: "running"` and a `runId`;
  - a task that asks for input returns `status: "waiting_input"`.
- If concurrency is disabled and the artifact is already running, the tool returns `status: "already_running"` with the existing `runId`.
- `tailLines` controls how much recent output is returned (default 50, maximum 500).

### Privacy rules in tools

- `list_items` and directory listings never include command text.
- `get_item` returns command text because inspecting launch parameters is its purpose. It should only be called when the user asks for details or the agent needs to verify parameters.
- Environment values whose keys look sensitive (`token`, `password`, `secret`, `key`, and similar) are masked as `••••••` in details and guides. `list_items` does not return environment values at all.
- `workbench_guide` includes artifact names, folder paths, descriptions, tags, and run summaries, but not raw commands or environment values.
- `push_item` ignores protected fields supplied by an agent (such as `id`, `favorite`, `source`, and `lastLaunchedAt`) and generates its own identifiers.

## Common error codes

| Code | Meaning |
| --- | --- |
| `not_found` | No artifact, folder, run, or backup matches the request. |
| `ambiguous` | Several artifacts match a name. The response lists candidates; ask the user to choose. |
| `name_required` | `push_item` needs a human-readable name (a command prefix is not accepted as a name). |
| `path_ambiguous` | A relative file path was supplied without a `workingDirectory`. |
| `path_missing` | The resolved file path does not exist on disk. |
| `python_not_found` | A Python artifact was launched but no usable interpreter was found. Set one in Settings. |
| `duplicate_conflict` | A rename or move would create two artifacts with the same name in one folder. The existing artifact ID is returned. |
| `internal_error` | Unexpected backend failure. Check the workbench log. |

## Example conversations

**Register a finished tool**

> User: “Push the invoice exporter I just built into the workbench under Finance.”
>
> Agent: calls `list_directories`, `create_directory` if needed, then `push_item` with `kind: "file"`, an absolute `filePath`, and a clear name.

**Find and launch**

> User: “Open the order client.”
>
> Agent: calls `list_items` with `query: "order client"`, verifies a single match with `get_item`, then calls `launch_item`.

**Run a service and inspect output**

> User: “Start the local preview server and tell me when it is ready.”
>
> Agent: calls `launch_item` with `waitSeconds: 3`, gets `status: "running"` and a `runId`, then calls `get_run_status` with `tailLines: 80`.

**Clean up records**

> User: “Remove the old report entries from the workbench.”
>
> Agent: finds the exact items, confirms with the user, calls `move_to_trash`, and reports the result. The original files remain on disk.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Client cannot connect | Confirm the workbench is running and **Settings → MCP Service** is enabled. Verify the port and that the client uses `127.0.0.1`, not a LAN address. |
| HTTP 401 | The token is stale. Reveal or copy the current token, rewrite the client config, or sync all configured clients. |
| Port already in use | Change the port in Settings, or use **Use free port**. The workbench tries `17865`, then `17881`, then a system-assigned free port. |
| Client shows no tools | Complete a handshake test in **Client Access**, restart the client session, and confirm the client loads the config file shown on the card. |
| Stdio bridge exits immediately | Check that `mcp-bridge.exe` exists next to the main executable, that `WORKBENCH_MCP_URL` and `WORKBENCH_MCP_TOKEN` are set, and that the workbench is running. |
| Python artifact fails to start | Set the Python interpreter path in **Settings → General**, or use `py -3`/`python` available on `PATH`. |
| File path reported missing | The file was moved or deleted outside the workbench. Use `update_item` or relocate it in the UI. |
| Run output is empty after restart | Only live sessions keep output buffers. History records still return status and exit code with `outputAvailable: false`. |
| Guide or tool descriptions are in the wrong language | MCP prompts, tool descriptions, and the guide follow the desktop UI language when a session initializes. Switch the language in **Settings → General**, then reconnect or restart the MCP client session. Existing sessions keep the language they started with. |

## Limits

- The service is for a single local Windows user. It has no multi-user or remote-access mode.
- It cannot stop processes it did not start and cannot inspect arbitrary system processes.
- It never deletes files on disk and never empties the workbench trash on its own. Permanent trash clearing is a UI action.
- Commands run with your Windows account privileges. Treat every registered command as trusted code.
