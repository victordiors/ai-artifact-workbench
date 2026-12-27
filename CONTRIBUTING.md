# Contributing

Thanks for helping improve AI Artifact Workbench. This project is a Windows desktop application built with Go, Wails v3, and React.

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md)

## Before you start

- Use Windows 10 or Windows 11 (x64).
- Install **Go 1.26+**.
- Install **Node.js 22+** and npm.
- Install the **Wails v3.2.0 CLI**:

  ```powershell
  go install github.com/wailsapp/wails/v3/cmd/wails3@v3.2.0
  ```

- Optional: [Task](https://taskfile.dev/) for the task shortcuts, and NSIS for building the Windows installer.
- Optional: Microsoft Edge for Playwright end-to-end tests. The test configuration uses `channel: msedge` by default; set `PW_CHANNEL` to use another installed Playwright channel.

## Set up

```powershell
git clone https://github.com/<your-account>/ai-artifact-workbench.git
cd ai-artifact-workbench

cd frontend
npm ci
cd ..

wails3 build
```

`wails3 build` installs nothing globally, builds the React frontend, embeds it, and produces:

- `bin/AI产物工作台.exe`
- `bin/mcp-bridge.exe`

For iterative UI work, run `wails3 dev` from the repository root, or `npm run dev` inside `frontend/` for the browser-only preview with the in-memory mock gateway.

## Tests and checks

Run the checks relevant to your change:

```powershell
# Go
go test ./...

# Frontend type check
cd frontend
npm run typecheck

# Frontend unit and component tests
npm test -- --maxWorkers=2

# End-to-end and accessibility tests
npm run test:e2e
```

Notes:

- `go test ./...` needs `frontend/dist` to exist because the root package embeds it. Run `wails3 build` or `npm run build` first.
- `npm test` can start many Vitest workers on some Windows machines. `--maxWorkers=2` is the recommended setting for local runs.
- End-to-end tests start Vite on `127.0.0.1:9250` automatically. The tests use temporary directories under the OS temp folder and must never read or write your real user configuration.
- If Edge is unavailable, install a Playwright browser and set `PW_CHANNEL`, for example `$env:PW_CHANNEL = "chromium"`.

To build a release ZIP and, when NSIS is installed, an installer:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-release.ps1
```

Outputs go to `dist/` and are ignored by Git.

## Test and fixture rules

Keep the repository safe to publish:

- Never commit real user names, home directories, machine names, email addresses, access tokens, API keys, or private file paths.
- Use the fictional demo user `C:\Users\demo` and placeholder paths such as `C:\Tools\AIArtifactWorkbench\mcp-bridge.exe`.
- Use `os.tmpdir()` / `fs.mkdtempSync` for tests that need filesystem sandboxes.
- When testing real backend behavior, override data and credential locations with environment variables (`WORKBENCH_DATA_DIR`, `WORKBENCH_CREDENTIAL_TARGET`, `WORKBENCH_TRAE_GLOBAL_CONFIG`, `CODEX_HOME`) so real user configuration is never touched.
- Screenshots must use fictional demo data and show only the application window. Do not capture the desktop, taskbar, personal files, or real tokens.
- Do not commit `.backup/`, `.trae/`, local databases, logs, `bin/`, `dist/`, `frontend/dist/`, or `node_modules/`.

## Code guidelines

- Keep user-facing text in the desktop UI available in both English and Chinese. English is the default language; Chinese is selected through preferences. MCP instructions, tool descriptions, and the generated guide must follow the same language setting.
- Keep Go business errors user-readable and consistent with existing error handling. Internal details belong in logs.
- Do not add telemetry, analytics, remote calls, or background network access. The MCP service must stay loopback-only.
- Never add code that moves, overwrites, or deletes a user's original files. Trash and purge operate on workbench records only.
- Preserve the security boundaries around command text, environment variables, tokens, client config backups, and log redaction.
- Prefer existing packages and patterns over new dependencies. Explain any new dependency in the pull request.
- Keep changes focused. Do not mix refactoring with behavior changes unless necessary.

## Documentation

- English is the default documentation language. Update the Chinese mirror when you change a bilingual document.
- Keep README screenshots in `docs/assets/screenshots/en/` and `docs/assets/screenshots/zh/` in sync.
- Verify relative links before opening a pull request.

## Pull requests

A good pull request includes:

- what changed and why;
- user-visible behavior changes;
- tests or checks you ran and their results;
- screenshots for UI changes, using fictional data;
- updates to both English and Chinese docs when applicable;
- confirmation that no real user paths, tokens, or private files were added.

Use clear commit messages, for example:

```text
fix: preserve comments when updating Codex config
docs: add MCP troubleshooting section
feat: show missing-path state in list view
```

## Reporting issues

Use the GitHub issue templates. For bugs, include:

- Windows version and workbench version;
- whether you run the native app or browser preview;
- steps to reproduce;
- expected and actual behavior;
- relevant log lines with tokens, user names, and private paths removed.

For security vulnerabilities, follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
