<div align="center">

<img src="docs/assets/brand/logo.svg" width="76" alt="AI Artifact Workbench logo">

# AI Artifact Workbench

**Organize, launch, and share your AI-generated artifacts with local MCP agents.**

A local-first Windows desktop workbench for EXEs, documents, scripts, and one-line commands.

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

## Why another launcher?

AI tools now produce a steady stream of executables, reports, spreadsheets, scripts, and dev servers. Those artifacts end up scattered across Downloads, desktops, and project folders. AI Artifact Workbench gives them one home **without taking ownership of your files**.

- **Nothing is moved or copied.** A file artifact stores its original path. The workbench opens it in place.
- **One click to run anything.** Double-click a document or EXE to open it with the default app. Run scripts and commands in a built-in console with input, stop, and history.
- **Your AI agent can use it too.** A local MCP service lets Trae, Codex, and other MCP clients search, register, update, launch, inspect, and stop artifacts on your behalf.
- **Built for a local machine.** Loopback-only MCP, Windows Credential Manager for the access token, SQLite storage, backups, and no telemetry.

## Screenshots

| Library | Run console |
| --- | --- |
| <img src="docs/assets/screenshots/en/library-light.webp" alt="Library view" width="100%"> | <img src="docs/assets/screenshots/en/run-console.webp" alt="Run console with task output and input" width="100%"> |
| **Artifact details** | **MCP and client setup** |
| <img src="docs/assets/screenshots/en/artifact-detail.webp" alt="Artifact details drawer" width="100%"> | <img src="docs/assets/screenshots/en/mcp-clients.webp" alt="MCP and client setup" width="100%"> |

## Features

### Organize

- Multi-level virtual folders with icons, colors, and optional linked project directories.
- Two artifact kinds: **files** (EXE, documents, PDFs, images, archives, shortcuts, scripts) and **commands**.
- Grid and list views, favorites, tags, type/status filters, sorting, and recursive folder browsing.
- Search across names, tags, and descriptions, with an optional switch to include command text.
- Drag files in from Explorer or register several files at once. Only paths are stored.
- Batch move, tag, favorite, and remove. Restore from the trash or undo the last changes.
- Missing-path indicators when a registered file has moved or been deleted outside the workbench.

### Launch

- Open files with their Windows default application, or reveal them in Explorer.
- Run `.cmd`, `.bat`, `.ps1`, `.py`, `.pyw`, `.vbs`, and `.js` files and custom commands in the app or in a separate window.
- In-app console with ANSI colors, UTF-8/GB18030 decoding, standard input, process-tree stop, rerun, and run history.
- Concurrency control, working directory, environment variables, extra arguments, and optional page URL per artifact.
- Auto-launch selected artifacts after startup, each with its own delay.
- Python interpreter auto-detection, with an optional custom interpreter path in Settings.

### Connect AI

- Local **Streamable HTTP MCP** server at `http://127.0.0.1:17865/mcp` (port configurable).
- **12 MCP tools** plus a generated guide prompt: `workbench_guide`, `list_directories`, `create_directory`, `list_items`, `get_item`, `push_item`, `update_item`, `move_to_trash`, `restore_from_trash`, `launch_item`, `get_run_status`, `stop_run`.
- One-click configuration for **Trae** (global and project) and **Codex**, with automatic backup, section-only merging, and preservation of unrelated settings and comments.
- Configuration status (`unconfigured`, `needs_sync`, `consistent`), connection tests, and token rotation.
- Manual HTTP or stdio setup for other clients using `mcp-bridge.exe`, or `AI产物工作台.exe --mcp-stdio`.

### Protect data

- SQLite database in `%LOCALAPPDATA%\ai-artifact-workbench`.
- Daily automatic backups, manual backups, restore with a pre-restore safety backup, and backup deletion.
- Move the data directory while keeping the old directory as a backup copy.
- JSON export and import with preview counts, merge/replace modes, and masked environment values.
- Activity log, trash with restore, and a 20-step undo history.
- **The workbench never moves, overwrites, or deletes your original files.** Trash and purge only affect workbench records.

### Personalize

- Three themes: Qingmo (light teal), Wulan (cool blue), and Yemu (dark).
- English and Simplified Chinese UI. **English is the default.**
- Reduced transparency for overlays, keyboard shortcuts, and accessible focus handling.

## Quick start

1. Download the latest ZIP or installer from [Releases](../../releases/latest).
2. Install or unpack it on **Windows 10 or Windows 11 (x64)**. The Microsoft Edge WebView2 Runtime is required; it is already present on current Windows 10/11 systems.
3. Run `AI产物工作台.exe`. The executable keeps its Chinese filename; the interface opens in English by default.
4. Add your first artifact:
   - click **New** to register a file or command, or
   - drag files from Explorer onto the window.
5. Optional: open **Settings → Client Access**, choose Trae or Codex, click **Write config**, then **Test connection**.

Closing the main window hides the workbench to the system tray so the local MCP service stays available. Use the tray menu to reopen it, open the data directory, or quit.

| Item | Default |
| --- | --- |
| Data directory | `%LOCALAPPDATA%\ai-artifact-workbench` |
| MCP endpoint | `http://127.0.0.1:17865/mcp` |
| Access token | Windows Credential Manager, target `AI产物工作台/MCP` |
| Background start | `AI产物工作台.exe --background` |
| Quit a running instance | `AI产物工作台.exe --quit` |
| Stdio bridge | `mcp-bridge.exe` |

## How MCP works

```text
Trae / Codex / any MCP client
        │  Streamable HTTP (127.0.0.1) or stdio bridge
        ▼
Local MCP service  ──►  directories, artifacts, runs, guide
        │
        ▼
SQLite + original files and commands on your disk
```

The MCP service binds only to `127.0.0.1`, validates the `Host` and `Origin` headers, and requires `Authorization: Bearer <token>` on every request. The token is generated locally, stored in Windows Credential Manager, masked in the UI and config previews, and can be rotated at any time.

Typical agent flows:

- “Push this script to the workbench under *Project / Local services*.”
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

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for diagrams, data layout, process lifecycle, and security boundaries.

## Build from source

**Prerequisites:** Windows 10/11 x64, Go 1.26+, Node.js 22+, npm, and Wails v3.2.0 (`wails3`). Optional: Task and NSIS for installer packaging.

```powershell
git clone https://github.com/<your-account>/ai-artifact-workbench.git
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
- **Language:** the desktop UI supports English and Simplified Chinese, with English as the default. Built-in MCP tool descriptions and guidance are currently written in Chinese.
- **No cloud sync, auto-update, or telemetry.**
- **Not a sandbox or package manager.** It organizes and launches artifacts; it does not manage their dependencies.

## Contributing

Issues and pull requests are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR. Please keep test fixtures, screenshots, and examples free of real user paths, tokens, and personal files. For security reports, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

[MIT](LICENSE) © 2026 victordiors.

<div align="center">

[English](README.md) · [简体中文](README.zh-CN.md)

</div>
