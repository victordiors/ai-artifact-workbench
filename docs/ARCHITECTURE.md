# Architecture

[English](ARCHITECTURE.md) · [简体中文](ARCHITECTURE.zh-CN.md)

AI Artifact Workbench is a single-user Windows desktop application. It combines a Go backend, a React interface embedded into a Wails shell, a local SQLite database, a process runner, and a loopback MCP service.

<img src="assets/architecture.svg" alt="Architecture diagram: React UI to Wails service to local storage, runner, and MCP" width="100%">

## Layers

```text
main.go
  ├─ Wails application, single instance, window, tray, auto-launch, CLI flags
  ├─ services/                 Wails-facing API and event emission
  │    ├─ workbench_service   snapshot, settings, MCP, clients, backup, migration
  │    ├─ folders_items       folders, artifacts, search, trash, import/export, undo
  │    ├─ run_methods         launch, stop, input, output, history
  │    └─ shell               open/reveal, properties, default app, dialogs, icon extraction
  └─ internal/                 no Wails UI imports
       ├─ model               shared JSON contracts, validation, sanitization
       ├─ store               SQLite schema, migrations, CRUD, trash, undo, backup
       ├─ config              data directory resolution, config.json, migration
       ├─ credential          Windows Credential Manager token storage
       ├─ logging             rolling logs with secret redaction
       ├─ runner              process creation, Job Objects, decoding, output buffers
       ├─ mcpserver           Streamable HTTP server, auth, tools, guide, prompt
       ├─ clients             Trae/Codex path detection, config preview/merge/status/test
       ├─ bridge              stdio ↔ local HTTP MCP forwarding
       └─ syswin              ShellExecute, Registry auto-start, icon extraction, cleanup
```

### Desktop shell

`main.go` creates the Wails v3 application, registers services and events, enforces a single instance, builds the system tray, and handles CLI modes:

- `--background` starts with the main window hidden.
- `--quit` asks the running instance to exit.
- `--mcp-stdio` runs the stdio bridge without starting a window.
- `--self-check` verifies the running MCP service.
- `--version` and `--help` print information and exit.

The main window embeds `frontend/dist` through `go:embed`. Closing the window hides it to the tray unless the user explicitly quits. The backend shuts down cleanly on exit, stopping in-app tasks and closing the MCP listener and database.

### Frontend

The React 18 application is built with TypeScript and Vite. Zustand holds the UI state. The UI talks to a `WorkbenchGateway` interface:

- **Native mode:** `NativeGateway` loads the generated Wails bindings, calls `WorkbenchService`, and subscribes to backend events.
- **Browser preview:** `MockGateway` keeps an in-memory dataset for UI development and tests. It never touches disk, the Registry, or real client configuration.

The interface supports English and Simplified Chinese, with English as the default. Translations are applied through the `i18n` layer; the UI defaults to English in `state/preferences.ts`.

### Backend services

`WorkbenchService` is the single Wails-exposed service for business operations. It coordinates:

- snapshot assembly for the UI;
- folder and artifact mutations, search, trash, undo, import/export;
- launching and tracking processes;
- settings, MCP lifecycle, token rotation, client configuration;
- backup, restore, data-directory migration;
- Windows shell actions.

Events are emitted through an injected `Emitter` so `internal/` packages can be tested without Wails. The main events are:

| Event | Purpose |
| --- | --- |
| `workbench:changed` | A debounced signal that snapshot-visible data changed. |
| `workbench:run-output` | Batched terminal output with a sequence number. |
| `workbench:run-status` | Run state transitions and exit codes. |
| `workbench:data-migrating` | Progress while moving the data directory. |
| `workbench:files-dropped` | Native file drop payload with target element metadata. |

## Data layout

The active data directory is resolved in this order:

1. `WORKBENCH_DATA_DIR` environment variable, if set.
2. `dataDir` stored in `%LOCALAPPDATA%\ai-artifact-workbench\location.json`.
3. `%LOCALAPPDATA%\ai-artifact-workbench`.

```text
%LOCALAPPDATA%\ai-artifact-workbench\
├─ config.json          # non-sensitive runtime settings
├─ workbench.db         # SQLite database (WAL mode)
├─ backups\             # automatic, manual, pre-import, and pre-restore backups
├─ icons\               # cached and uploaded icons
├─ temp-run\            # per-run temporary scripts, cleaned after exit
├─ logs\                # rolling workbench.log (5 files × 5 MB)
└─ location.json        # bootstrap pointer in the default directory
```

### Database

SQLite is opened through `modernc.org/sqlite` with a single writer connection, WAL journaling, foreign keys, a busy timeout, and `synchronous=NORMAL`. Schema migrations are embedded SQL files under `internal/store/migrations/` and tracked in `schema_migrations`.

Core tables:

- `folders` — virtual hierarchy, icon/color, linked disk path, sort order, soft-delete metadata.
- `items` — file or command artifacts, paths, command, shell, environment JSON, tags JSON, run mode, auto-launch fields, source/actor metadata, soft-delete metadata.
- `run_history` — completed and interrupted run records.
- `activity_log` — user and AI operations shown in the activity view.
- `settings_kv` — prompt extra text and small key-value settings.

Artifact summaries returned to lists exclude command text and environment variables. Full details are loaded only by the detail/edit path.

### Backups and migration

Backups are SQLite databases created with `VACUUM INTO`:

- `workbench-YYYYMMDD-HHmmss.db` — automatic or manual;
- `workbench-pre-import-YYYYMMDD-HHmmss.db` — before replacing data on import;
- pre-restore safety backups.

The workbench keeps the latest 20 backups. Automatic backup runs once on the first start of a day. Restoring a backup first creates a safety backup of the current database.

Moving the data directory validates the target, backs up the current database, copies config/backups/icons/logs, uses `VACUUM INTO` for a consistent database copy, updates `location.json`, and rolls back if opening the new database fails. The old directory is left in place as a copy.

## Artifact model

Artifacts have two kinds:

- **File:** `filePath` points to an existing file. Opening it delegates to Windows. A file can also be a script, in which case the runner may execute it.
- **Command:** `command` plus `shell` (`cmd` or `powershell`) describes an executable command line.

Common fields include folder, name, description, tags, favorite, icon/color, run mode (`in_app` or `external_window`), working directory, launch arguments, environment map, page URL, auto-launch flag/delay, concurrency policy, source, and client key.

File paths are normalized for comparison (case-insensitive, slash-normalized) but displayed as entered. The workbench never renames or moves the referenced file. “Relocate” only updates the stored path after verifying the new path.

## Process runner

The runner in `internal/runner/` handles scripts and commands; ordinary files go through Windows ShellExecute.

### In-app mode

- Creates the process suspended with `CreateProcessW` and no console window.
- Assigns it to a Job Object with `KILL_ON_JOB_CLOSE`, then resumes it.
- Captures merged stdout/stderr, decodes UTF-8 and GB18030 incrementally, preserves ANSI sequences, and keeps a ring buffer (2,000 lines or 4 MB, whichever comes first).
- Batches output to the UI every 50 ms with sequence numbers; the UI can re-request the full buffer after a gap.
- Accepts input for interactive tasks. `cmd` input is encoded as GB18030; PowerShell input as UTF-8.
- Stops the whole process tree through the Job Object.
- Writes run history and cleans temporary run directories.

### External-window mode

- Starts the process in a new console window and tracks it while the workbench is running.
- Output capture and interactive input are not available in this mode.
- On exit, the run is recorded with status `exited` and a null exit code. The process is not killed when the workbench exits.

### Auto-launch

After the window is ready, the service waits about 1.5 seconds and starts artifacts marked for auto-launch according to their individual delays. Failures are logged and recorded without blocking startup.

### Script handling

- `.cmd`/`.bat` — temporary script executed with `cmd.exe /d /s /c`.
- `.ps1` — `powershell.exe -NoProfile -ExecutionPolicy Bypass -File`.
- `.py`/`.pyw` — configured Python path, then `py -3`, `py`, `python`, and common install locations.
- `.vbs`/`.js` — `wscript.exe //B //Nologo`.
- Other script types return a clear error.

Original user scripts are never modified; temporary wrappers live under `temp-run/<runId>/` and are removed after the run.

## MCP service

`internal/mcpserver/` builds an MCP server with the official Go SDK and exposes it through a Streamable HTTP handler.

- Listener: `127.0.0.1:<port>`, default `17865`, path `/mcp`.
- Auth: constant-time bearer token comparison on every request.
- Host/Origin checks: loopback only.
- Session timeout: 30 minutes.
- Token: generated with `crypto/rand`, stored in Windows Credential Manager, updated atomically in memory on rotation.
- Server instructions, tool descriptions, the `workbench_guide` tool, and `workbench_guide_prompt` are rebuilt when the user changes prompt extra text or the UI language. The language is persisted in `config.json` and defaults to English.
- MCP sessions receive the language active at initialization; reconnecting the client picks up a later change.

`internal/bridge/` implements a stdio MCP server that forwards `tools/list`, `tools/call`, `prompts/list`, `prompts/get`, and `ping` to the local HTTP service. `cmd/mcp-bridge/main.go` and `main.go --mcp-stdio` share this implementation.

### MCP safety boundaries

- Read-only list APIs never expose command text.
- `get_item` exposes command text by design and masks sensitive environment values.
- Push/update operations ignore protected fields supplied by agents.
- Trash operations only change database records.
- The service cannot stop processes it did not start.
- Permanent trash clearing is a UI-only action.

## Client configuration

`internal/clients/` resolves paths, generates HTTP/stdio templates, detects status, merges configuration, and tests connections.

- JSON config (Trae) is parsed and rewritten with the target server entry replaced; other keys remain.
- TOML config (Codex) is edited line-by-line around the target table so comments and unrelated tables survive.
- A backup is written before any modification.
- Writes go to a temporary file and are atomically moved into place.
- Status is `unconfigured`, `consistent`, or `needs_sync`, based on whether the stored endpoint and token match the current runtime.

## Windows integration

`internal/syswin/` wraps:

- `ShellExecuteW` for opening paths, files, URLs, and the properties dialog;
- Explorer for revealing files and opening directories;
- the current-user `Run` registry key for auto-start (`--background`);
- `SHGetFileInfoW` and image decoding for icon extraction and upload normalization;
- strict path validation for cleanup of `icons/` and `temp-run/`.

No operation in this package deletes user files.

## Security and privacy

- **No telemetry or remote calls.** The app does not include analytics, update checks, or remote API clients. MCP listens on loopback only.
- **Local credentials.** Tokens live in Windows Credential Manager. Logs omit tokens, authorization headers, and sensitive environment values.
- **Least exposure.** Summary APIs omit commands and environment maps. Exports mask sensitive environment values by default.
- **Path-only registry.** Disk files are external references. Trash, purge, and import/export affect only the workbench database and its own cached assets.
- **Execution is not sandboxed.** Registered scripts and commands run with the current user's privileges. Users must only register trusted artifacts.

## Build and release

- `wails3 build` builds the frontend, embeds it, and compiles `bin/AI产物工作台.exe` and `bin/mcp-bridge.exe` with `-trimpath` and stripped symbols in production.
- `scripts/build-release.ps1` verifies the binaries, copies `README.txt` and `LICENSE`, creates `dist/ai-artifact-workbench-<version>-win-x64.zip`, and, when NSIS is available, `dist/ai-artifact-workbench-<version>-x64-setup.exe`.
- Tests are split into Go tests (`go test ./...`), Vitest unit/component tests, and Playwright end-to-end tests. Tests use temporary directories and environment overrides instead of real user configuration.
