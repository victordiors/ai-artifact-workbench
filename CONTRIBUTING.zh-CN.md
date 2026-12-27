# 参与贡献

感谢参与改进 AI 产物工作台。本项目是使用 Go、Wails v3 与 React 构建的 Windows 桌面应用。

[English](CONTRIBUTING.md) · [简体中文](CONTRIBUTING.zh-CN.md)

## 开始之前

- 使用 Windows 10 或 Windows 11（x64）。
- 安装 **Go 1.26+**。
- 安装 **Node.js 22+** 与 npm。
- 安装 **Wails v3.2.0 CLI**：

  ```powershell
  go install github.com/wailsapp/wails/v3/cmd/wails3@v3.2.0
  ```

- 可选：安装 [Task](https://taskfile.dev/) 使用任务快捷命令；生成 Windows 安装包需要 NSIS。
- 可选：运行 Playwright 端到端测试需要 Microsoft Edge。测试默认使用 `channel: msedge`，可通过 `PW_CHANNEL` 切换已安装的其他 Playwright 通道。

## 环境准备

```powershell
git clone https://github.com/<your-account>/ai-artifact-workbench.git
cd ai-artifact-workbench

cd frontend
npm ci
cd ..

wails3 build
```

`wails3 build` 会构建 React 前端、嵌入资源，并生成：

- `bin/AI产物工作台.exe`
- `bin/mcp-bridge.exe`

开发界面时可在仓库根目录运行 `wails3 dev`，或在 `frontend/` 中运行 `npm run dev` 启动纯浏览器预览（使用内存 Mock 网关）。

## 测试与检查

按改动范围运行相关检查：

```powershell
# Go
go test ./...

# 前端类型检查
cd frontend
npm run typecheck

# 前端单元与组件测试
npm test -- --maxWorkers=2

# 端到端与无障碍测试
npm run test:e2e
```

说明：

- 根 Go 包会嵌入 `frontend/dist`，因此 `go test ./...` 前需要先运行 `wails3 build` 或 `npm run build`。
- 部分 Windows 机器上 `npm test` 启动大量 Vitest worker 会超时，本地推荐加 `--maxWorkers=2`。
- 端到端测试会自动在 `127.0.0.1:9250` 启动 Vite，并使用系统临时目录下的沙箱，绝不读写真实用户配置。
- 如果本机没有 Edge，可安装 Playwright 浏览器并设置 `PW_CHANNEL`，例如 `$env:PW_CHANNEL = "chromium"`。

生成发布 ZIP 与安装包（需要 NSIS）：

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\build-release.ps1
```

产物输出到 `dist/`，已被 Git 忽略。

## 测试与示例数据规则

保持仓库可以安全公开：

- 不要提交真实用户名、用户目录、机器名、邮箱、访问口令、API Key 或私人文件路径。
- 使用虚构演示用户 `C:\Users\demo` 与占位路径（如 `C:\Tools\AIArtifactWorkbench\mcp-bridge.exe`）。
- 需要文件系统沙箱的测试使用 `os.tmpdir()` / `fs.mkdtempSync`。
- 测试真实后端行为时，通过环境变量覆盖数据目录与凭据位置（`WORKBENCH_DATA_DIR`、`WORKBENCH_CREDENTIAL_TARGET`、`WORKBENCH_TRAE_GLOBAL_CONFIG`、`CODEX_HOME`），不要触碰真实用户配置。
- 截图必须使用虚构演示数据，且只包含应用窗口；不要截入桌面、任务栏、个人文件或真实口令。
- 不要提交 `.backup/`、`.trae/`、本地数据库、日志、`bin/`、`dist/`、`frontend/dist/`、`node_modules/`。

## 代码约定

- 桌面界面的用户文案应同时支持英文与中文；默认英文，中文通过偏好设置切换。MCP 服务说明、工具描述与生成的使用指南也必须跟随同一语言设置。
- Go 业务错误保持用户可读，并与现有错误处理方式一致；技术细节写入日志。
- 不添加遥测、统计、远程调用或后台联网。MCP 服务必须只监听回环地址。
- 不添加移动、覆盖或删除用户原文件的代码。回收站与彻底清理只作用于工作台记录。
- 保持命令原文、环境变量、口令、客户端配置备份与日志脱敏的安全边界。
- 优先复用现有包与模式；新增依赖请在 Pull Request 中说明原因。
- 改动保持聚焦，除非必要，不要把重构和行为修改混在一起。

## 文档

- 文档默认英文，修改双语文档时同步更新中文镜像。
- README 的英文截图放在 `docs/assets/screenshots/en/`，中文截图放在 `docs/assets/screenshots/zh/`，两边保持对应。
- 提交前检查相对链接是否有效。

## Pull Request

一个清晰的 Pull Request 应包含：

- 改了什么、为什么改；
- 用户可见的行为变化；
- 运行过的测试或检查及结果；
- 界面改动的截图（使用虚构数据）；
- 需要时同步更新中英文文档；
- 确认未加入真实用户路径、口令或私人文件。

提交信息保持简洁明确，例如：

```text
fix: preserve comments when updating Codex config
docs: add MCP troubleshooting section
feat: show missing-path state in list view
```

## 报告问题

使用 GitHub Issue 模板。报告缺陷时请附上：

- Windows 版本与工作台版本；
- 使用的是原生程序还是浏览器预览；
- 复现步骤；
- 期望行为与实际行为；
- 相关日志片段（请先移除口令、用户名与私人路径）。

安全漏洞请按 [SECURITY.zh-CN.md](SECURITY.zh-CN.md) 私密报告，不要公开开 Issue。

## 许可证

参与贡献即表示你同意贡献内容按 [MIT 许可证](LICENSE) 发布。
