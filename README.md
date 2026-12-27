<div align="center">

<img src="docs/assets/brand/logo.svg" width="76" alt="AI Artifact Workbench logo">

# AI Artifact Workbench

**One home for the small tools and artifacts your AI agents keep producing.**

A local-first Windows workbench for artifacts from coding agents like **Claude Code** and **Codex**, and general AI agents like **WorkBuddy**, **Qwen Office**, and **OpenClaw** — with a built-in MCP service so the agents themselves can push, find, and launch them.

[English](README.md) · [简体中文](README.zh-CN.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-0F8A7E.svg)](LICENSE)
![Platform: Windows 10 | 11](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-123B3A.svg)
![Go 1.26](https://img.shields.io/badge/Go-1.26-00ADD8.svg)
![Wails 3.2](https://img.shields.io/badge/Wails-3.2-0F8A7E.svg)
![MCP](https://img.shields.io/badge/MCP-local%20HTTP%20%2B%20stdio-5EEAD4.svg)

[Download latest release](../../releases/latest) · [Quick start](#quick-start) · [MCP guide](docs/MCP.md) · [Architecture](docs/ARCHITECTURE.md)

</div>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/assets/screenshots/en/library-dark.webp">
  <img src="docs/assets/screenshots/en/library-light.webp" alt="AI Artifact Workbench library view with folders, artifact cards, and a running task" width="100%">
</picture>

## Why it exists

AI agents are very good at producing small, useful things: a log parser, a report builder, a release helper, a local preview server, a spreadsheet, a one-off script. The problem is **where those things end up**. They land in different project folders, different chat sessions, and different temporary directories — and after a few days nobody remembers which conversation produced which tool.

AI Artifact Workbench was built for two workflows that create this exact kind of clutter.

| Coding agents | General AI agents |
| --- | --- |
| **Claude Code · Codex · similar coding terminals** | **WorkBuddy · Qwen Office · OpenClaw · similar agent terminals** |
| Work is organized by project, but every project grows ad-hoc helpers: build scripts, migration utilities, test data generators, small EXEs. Some of them do not really belong to the repository and get lost when the project ends. | Every conversation can produce several intermediate tools or files. Copying each one into a shared folder, renaming it, and remembering where it came from is slow and easy to get wrong. |
| **The workbench gives those helpers a permanent shelf.** Register once, keep the repository clean, launch them from one place whenever you need them again. | **The workbench collects the intermediate output.** Let the agent push finished pieces through MCP, then find, tag, and relaunch them later without digging through chat history. |

### Three benefits, one shared library

| For you | For your AI agents | For both |
| --- | --- | --- |
| A single searchable library instead of scattered files. Double-click to open or run. Tags, favorites, folders, and a built-in run console. | A local MCP service with 12 tools. Agents can push artifacts when asked, find the right one, launch it, inspect output, and stop tracked runs. | You can launch what an agent pushed. An agent can manage what you registered. Both work on the same records — and **original files never move**. |

The workbench is not a package manager, a cloud drive, or a sandbox. It is the shared front door for the small things you and your agents actually use.

## How it fits together

<img src="docs/assets/workbench-flow.svg" alt="Hand-drawn flow: coding agents and general AI agents produce artifacts, push or register them into AI Artifact Workbench, and both human and AI launch and manage them" width="100%">

1. **Produce.** Claude Code or Codex finishes a helper; WorkBuddy, Qwen Office, or OpenClaw finishes an intermediate tool, report, or file.
2. **Push or collect.** You drag files in, register a command, or ask the agent to call `push_item`. The workbench stores the path, command, folder, and launch details — never the file itself.
3. **Launch.** You double-click an artifact; scripts and commands run in the in-app console with input, output, and history.
4. **Manage together.** An agent can find the same artifact through MCP, launch it, read its tail output, and stop the run. Switch the UI to Chinese and the MCP prompts and tool descriptions switch with it.

## A week with it

- **Monday, coding session.** You ask Codex for a small log-filtering utility. It builds `logscan.exe` inside a project. Instead of leaving it in `dist/`, you ask the agent to push it to *Commerce / Local services*. It is now one searchable entry, and the repository stays clean.
- **Tuesday, general agent session.** WorkBuddy or Qwen Office produces a reconciliation script, a summary sheet, and a one-off converter in the same conversation. The agent pushes the pieces worth keeping to *Data / Reports*. Nothing is copied by hand.
- **Wednesday, real work.** You search “reconciliation”, open the sheet, and run the script from the workbench. The run console shows the exit code and output; the original files are still where they were created.
- **Next week, another agent.** A new MCP session calls `workbench_guide`, finds the same artifacts, and can launch or update them. Your library is the shared memory between you and every agent you use.

## Screenshots

| Library | Run console |
| --- | --- |
| <img src="docs/assets/screenshots/en/library-light.webp" alt="Library view with folders and artifact cards" width="100%"> | <img src="docs/assets/screenshots/en/run-console.webp" alt="Run console with task output and input" width="100%"> |
| **Artifact details** | **Search** |
| <img src="docs/assets/screenshots/en/artifact-detail.webp" alt="Artifact details drawer" width="100%"> | <img src="docs/assets/screenshots/en/search.webp" alt="Search results across the library" width="100%"> |
| **Edit artifact** | **Activity** |
| <img src="docs/assets/screenshots/en/item-edit.webp" alt="Edit artifact dialog" width="100%"> | <img src="docs/assets/screenshots/en/activity.webp" alt="Activity log with human and AI operations" width="100%"> |
| **Trash** | **MCP service** |
| <img src="docs/assets/screenshots/en/trash.webp" alt="Workbench trash with restore and permanent delete actions" width="100%"> | <img src="docs/assets/screenshots/en/settings-mcp.webp" alt="MCP service settings with port, token, and connection status" width="100%"> |
| **AI push guidelines** | **Client setup** |
| <img src="docs/assets/screenshots/en/settings-prompt.webp" alt="AI push guidelines and fixed safety rules" width="100%"> | <img src="docs/assets/screenshots/en/settings-clients.webp" alt="One-click client setup for Trae and Codex" width="100%"> |
| **Data and backup** | **General settings** |
| <img src="docs/assets/screenshots/en/settings-data.webp" alt="Backup, import/export, and data directory settings" width="100%"> | <img src="docs/assets/screenshots/en/settings-general.webp" alt="Theme, view, and language settings" width="100%"> |

<p align="center"><em>Dark theme</em><br>
<img src="docs/assets/screenshots/en/library-dark.webp" alt="Library in the Yemu dark theme" width="86%"></p>

All screenshots use fictional demo data. No real user files or tokens are shown.

## Features

### One library for everything your agents make

- Multi-level virtual folders with icons, colors, and optional linked project directories.
- **Files** (EXE, documents, PDFs, images, archives, shortcuts, scripts) and **commands** in one place.
- Grid and list views, favorites, tags, type/status filters, sorting, and recursive folder browsing.
- Search names, tags, and descriptions, with an optional switch to include command text.
- Drag files in from Explorer or register several at once. Only paths are stored.
- Batch move, tag, favorite, and remove. Restore from the trash or undo the last 20 changes.
- Missing-path badges when a registered file has moved or been deleted outside the workbench.

### Launch and watch

- Open files with their Windows default application, or reveal them in Explorer.
- Run `.cmd`, `.bat`, `.ps1`, `.py`, `.pyw`, `.vbs`, `.js` files and custom commands in the app or in a separate window.
- In-app console with ANSI colors, UTF-8/GB18030 decoding, standard input, process-tree stop, rerun, and run history.
- Concurrency control, working directory, environment variables, extra arguments, and an optional page URL per artifact.
- Auto-launch selected artifacts after startup, each with its own delay.
- Python interpreter auto-detection, with an optional custom interpreter path.

### MCP that speaks your language

- Local **Streamable HTTP MCP** server at `http://127.0.0.1:17865/mcp` (port configurable), plus a stdio bridge (`mcp-bridge.exe`).
- **12 MCP tools** and a generated guide prompt: `workbench_guide`, `list_directories`, `create_directory`, `list_items`, `get_item`, `push_item`, `update_item`, `move_to_trash`, `restore_from_trash`, `launch_item`, `get_run_status`, `stop_run`.
- **MCP prompts, tool descriptions, and the generated guide follow the desktop UI language.** English is the default; switch to 简体中文 in Settings and Chinese agents get Chinese prompts on their next session.
- One-click configuration for **Trae** (global and project) and **Codex**, with automatic backup, section-only merging, and preservation of unrelated settings and comments.
- Configuration status (`unconfigured`, `needs_sync`, `consistent`), connection tests, and token rotation.
- Manual HTTP or stdio setup for other clients using `mcp-bridge.exe`, or `AI产物工作台.exe --mcp-stdio`.

### Data you can recover

- SQLite database in `%LOCALAPPDATA%\ai-artifact-workbench`.
- Daily automatic backups, manual backups, restore with a pre-restore safety backup, and backup deletion.
- Move the data directory while keeping the old directory as a backup copy.
- JSON export and import with preview counts, merge/replace modes, and masked environment values.
- Activity log with human and AI operations, trash with restore, and a 20-step undo history.
- **The workbench never moves, overwrites, or deletes your original files.** Trash and purge only affect workbench records.

### Make it yours

- Three themes: Qingmo (light teal), Wulan (cool blue), and Yemu (dark).
- English and Simplified Chinese UI. **English is the default.**
- Reduced transparency for overlays, keyboard shortcuts, and accessible focus handling.
- Editable AI push conventions: fixed safety rules always apply; your extra conventions are appended to the MCP guide.

## Quick start

1. Download the latest ZIP or installer from [Releases](../../releases/latest).
2. Install or unpack it on **Windows 10 or Windows 11 (x64)**. The Microsoft Edge WebView2 Runtime is required; it is already present on current Windows 10/11 systems.
3. Run `AI产物工作台.exe`. The executable keeps its Chinese filename; the interface opens in English by default.
4. Add your first artifact:
   - **From a coding agent:** ask Claude Code or Codex to “push this tool to AI Artifact Workbench” after the MCP client is connected, or drag the finished file into the window.
   - **From a general AI agent:** connect WorkBuddy, Qwen Office, OpenClaw, or another MCP client, then ask it to push the intermediate tools or files worth keeping.
   - **By hand:** click **New** to register a file or command.
5. Open **Settings → Client setup**, choose Trae or Codex, click **Write config**, then **Test connection**.

Closing the main window hides the workbench to the system tray so the local MCP service stays available. Use the tray menu to reopen it, open the data directory, or quit.

| Item | Default |
| --- | --- |
| Data directory | `%LOCALAPPDATA%\ai-artifact-workbench` |
| MCP endpoint | `http://127.0.0.1:17865/mcp` |
| Access token | Windows Credential Manager, target `AI产物工作台/MCP` |
| MCP prompt language | Follows the desktop UI language (English by default, Chinese when selected) |
| Background start | `AI产物工作台.exe --background` |
| Quit a running instance | `AI产物工作台.exe --quit` |
| Stdio bridge | `mcp-bridge.exe` |

## How MCP works

```text
Claude Code / Codex / WorkBuddy / Qwen Office / OpenClaw
        │  Streamable HTTP (127.0.0.1) or stdio bridge
        ▼
Local MCP service  ──►  folders, artifacts, runs, guide
        │
        ▼
SQLite + original files and commands on your disk
```

The MCP service binds only to `127.0.0.1`, validates the `Host` and `Origin` headers, and requires `Authorization: Bearer <token>` on every request. The token is generated locally, stored in Windows Credential Manager, masked in the UI and config previews, and can be rotated at any time.

Typical agent flows:

- “Push this script to the workbench under *Commerce / Local services*.”
- “Find the order client and launch it.”
- “Start the local preview server, wait three seconds, and show me the last output.”
- “Stop the task I started earlier.”
- “Move the old report records to the trash.”

See [docs/MCP.md](docs/MCP.md) for the full tool reference, client configuration paths, error codes, and troubleshooting.

## Privacy and safety

- **Local-first.** The app does not send telemetry or analytics, and does not call remote services. Network traffic is limited to the loopback MCP service.
- **Path-only registry.** File artifacts reference existing files. The workbench never moves, copies, overwrites, or deletes them.
- **Record-level trash.** Removing an artifact or folder only changes workbench records. Permanent trash clearing is explicit and cannot be undone.
- **Secret handling.** MCP tokens are stored in Windows Credential Manager. List APIs never return command text. Sensitive environment values are masked in details and exports. Logs omit tokens and sensitive environment values.
- **Config writes are conservative.** Client setup backs up the existing file first, updates only the workbench section, preserves comments and unrelated settings, and writes atomically.
- **Execution boundary.** Registered scripts and commands run with your Windows account privileges. The workbench is a launcher, **not a sandbox**. Only register and launch artifacts you trust.

## Architecture

| Layer | Technology |
| --- | --- |
| Desktop shell | Go 1.26, Wails v3.2.0 |
| Frontend | React 18, TypeScript, Vite, Zustand |
| Local storage | SQLite (`modernc.org/sqlite`) |
| MCP | Official Go MCP SDK, Streamable HTTP, stdio bridge |
| Windows integration | ShellExecute, Job Objects, Credential Manager, Registry auto-start, tray |
| Packaging | Wails build, NSIS installer, PowerShell release script |

The Go backend is split into `services/` (Wails-facing API) and `internal/` packages for storage, process execution, MCP, client config, configuration, credentials, logging, and Windows integration. The React frontend talks to the backend through a gateway interface and keeps an in-memory mock gateway for browser-only UI development.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the technical architecture diagram, data layout, process lifecycle, and security boundaries.

## Build from source

**Prerequisites:** Windows 10/11 x64, Go 1.26+, Node.js 22+, npm, and Wails v3.2.0 (`wails3`). Optional: Task and NSIS for installer packaging.

```powershell
git clone https://github.com/victordiors/ai-artifact-workbench.git
cd ai-artifact-workbench

cd frontend
npm ci
cd ..

wails3 build
go test ./...
```

The build produces `bin/AI产物工作台.exe` and `bin/mcp-bridge.exe`. To run the frontend checks:

```powershell
cd frontend
npm run typecheck
npm test -- --maxWorkers=2
npm run test:e2e
```

`npm run test:e2e` uses the installed Microsoft Edge (`channel: msedge`). Set `PW_CHANNEL` to use another Playwright channel. To create a release ZIP and installer:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-release.ps1
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the full development and testing workflow.

## Status and limitations

- **Version:** 1.0.0.
- **Platform:** Windows 10/11 x64 only. macOS, Linux, and mobile are not supported.
- **Language:** the desktop UI and MCP prompts/tool descriptions support English and Simplified Chinese, with English as the default. The generated guide follows the same language setting.
- **No cloud sync, auto-update, or telemetry.**
- **Not a sandbox or package manager.** It organizes and launches artifacts; it does not manage their dependencies.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR. Please keep test fixtures, screenshots, and examples free of real user paths, tokens, and personal files. For security reports, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

[MIT](LICENSE) © 2026 victordiors.

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md)

</div>
