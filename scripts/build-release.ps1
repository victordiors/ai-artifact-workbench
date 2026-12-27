param(
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Set-Location $root

$configPath = Join-Path $root 'build\config.yml'
$configText = [System.IO.File]::ReadAllText($configPath, [System.Text.Encoding]::UTF8)
$versionMatch = [regex]::Match($configText, '(?m)^\s*version:\s*"([^"]+)"')
if ($versionMatch.Success) {
    $version = $versionMatch.Groups[1].Value
} else {
    $version = '1.0.0'
}
$appName = 'AI产物工作台'
$appExeName = "$appName.exe"
$releaseName = 'ai-artifact-workbench'
$binDir = Join-Path $root 'bin'
$appExe = Join-Path $binDir $appExeName
$bridgeExe = Join-Path $binDir 'mcp-bridge.exe'

function Invoke-Checked {
    param(
        [string]$File,
        [string[]]$Arguments = @(),
        [string]$What = $File
    )
    # 外部构建工具会把进度写到 stderr；临时放宽 ErrorActionPreference，避免 PowerShell 5 将其当作终止错误。
    $previous = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        & $File @Arguments
        $exitCode = $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
    if ($exitCode -ne 0) {
        throw "$What 失败，退出码 $exitCode"
    }
}

Write-Host "==> 发布版本：$version"

if (-not $SkipBuild) {
    Write-Host '==> 正在执行 wails3 build 构建桌面程序'
    Invoke-Checked -File 'wails3' -Arguments @('build') -What 'wails3 build'
}

Write-Host '==> 正在构建 MCP 桥接程序 mcp-bridge.exe'
Invoke-Checked -File 'go' -Arguments @('build', '-trimpath', '-ldflags=-s -w', '-o', 'bin\mcp-bridge.exe', './cmd/mcp-bridge') -What '构建 mcp-bridge.exe'

foreach ($required in @($appExe, $bridgeExe)) {
    if (-not (Test-Path -LiteralPath $required)) {
        throw "缺少构建产物：$required"
    }
    $item = Get-Item -LiteralPath $required
    if ($item.Length -le 0) {
        throw "构建产物为空：$required"
    }
}

$releaseRoot = Join-Path $root 'dist'
$releaseDir = Join-Path $releaseRoot "$releaseName-$version"
$zipPath = Join-Path $releaseRoot "$releaseName-$version-win-x64.zip"
$readmePath = Join-Path $releaseDir 'README.txt'
$licensePath = Join-Path $root 'LICENSE'

if (-not (Test-Path -LiteralPath $releaseRoot)) {
    New-Item -ItemType Directory -Path $releaseRoot | Out-Null
}
if (Test-Path -LiteralPath $releaseDir) {
    Remove-Item -LiteralPath $releaseDir -Recurse -Force
}
if (Test-Path -LiteralPath $zipPath) {
    Remove-Item -LiteralPath $zipPath -Force
}
New-Item -ItemType Directory -Path $releaseDir | Out-Null

if (-not (Test-Path -LiteralPath $licensePath)) {
    throw "缺少许可证文件：$licensePath"
}

Copy-Item -LiteralPath $appExe -Destination (Join-Path $releaseDir $appExeName)
Copy-Item -LiteralPath $bridgeExe -Destination (Join-Path $releaseDir 'mcp-bridge.exe')
Copy-Item -LiteralPath $licensePath -Destination (Join-Path $releaseDir 'LICENSE')

$readme = @"
AI Artifact Workbench $version - Quick Start

Requirements
- Windows 10 or Windows 11 (x64) with Microsoft Edge WebView2 Runtime.
- No administrator privileges are required.

Start and exit
1. Run $appExeName to open the workbench.
2. Closing the main window hides it to the system tray while the local MCP service keeps running. Use the tray menu to show the window, open the data directory, or quit.
3. Use --background for a silent tray-only start, and --quit to exit a running instance.

Data and backups
1. The default data directory is %LOCALAPPDATA%\ai-artifact-workbench. It stores the database, backups, icons, logs, and temporary run files.
2. Open Settings > Data & Backups to create a backup, restore a backup (a safety backup is created first), delete old backups, move the data directory, or export/import data.
3. The old directory is kept as a backup copy after moving data. A backup is created before importing.
4. Set WORKBENCH_DATA_DIR to use a different data directory for testing.

MCP service and clients
1. Open Settings > MCP Service to enable or disable the local service, view the access token, and test the connection.
2. For Trae and Codex, prefer the one-click client setup in Settings > Client Access. Existing config is backed up first and other settings are preserved.
3. The stdio bridge is mcp-bridge.exe in this folder. The workbench passes the endpoint and token through WORKBENCH_MCP_URL and WORKBENCH_MCP_TOKEN.
4. The main executable also accepts --mcp-stdio for manual or bridge-style setups.

Artifacts, runs, and trash
1. File artifacts only store their original paths; files are never moved or copied.
2. Scripts and commands can run in the app with interactive input, or in a separate window. External-window processes are not tracked after launch.
3. Removed folders and artifacts stay in the workbench trash and can be restored or permanently cleared. Clearing the trash cannot be undone.

Other
1. Auto-start writes only to the current user's startup entry and does not request administrator privileges.
2. If a client shows "needs sync", run "Sync all configured clients" or write its config again.
3. This build is licensed under the MIT License. See LICENSE in this folder.

---

$appName $version 使用说明

一、启动与退出
1. 双击「$appExeName」启动桌面工作台。
2. 关闭主窗口时程序会隐藏到系统托盘，本机 MCP 服务继续运行；在托盘菜单中可选择显示主窗口、打开数据目录或退出工作台。
3. 如需在后台静默启动，可使用参数 --background。
4. 如需完全退出正在运行的实例，可执行「$appExeName --quit」。

二、数据目录与备份
1. 默认数据目录位于 %LOCALAPPDATA%\ai-artifact-workbench，包含数据库、备份与图标等文件。
2. 可在设置页的「数据与备份」中立即备份、从备份恢复（恢复前自动保存安全备份）、删除旧备份、切换数据目录或导出导入数据。
3. 迁移数据目录时，原目录会保留为备份副本；导入前会自动创建备份。
4. 环境变量 WORKBENCH_DATA_DIR 可临时指定其他数据目录用于验证。

三、MCP 服务与客户端接入
1. 打开设置页的「MCP 服务」，可启停本机服务、查看访问口令并测试连接。
2. 接入编辑器或命令行助手时，优先使用页面上的一键写入配置；写入前会自动备份原配置文件并保留其余配置。
3. 使用标准输入输出桥接时，客户端命令为同目录下的 mcp-bridge.exe，工作台会把地址与访问口令通过环境变量传递。
4. 手动配置或桥接程序也可直接在主程序后附加 --mcp-stdio 使用。

四、产物运行与回收站
1. 文件类产物仅登记原始路径，不会移动或复制原文件。
2. 脚本与命令产物可在应用内运行、发送输入或停止；独立窗口模式由工作台拉起后不再跟踪其后续状态。
3. 删除的目录与产物可在回收站中恢复或彻底清理，清理操作不可撤销。

五、其他
1. 开机自动启动仅在工作台内记录并写入当前用户启动项，不会申请管理员权限。
2. 若客户端提示需要同步，可在设置页点击「同步全部已配置客户端」或重新一键写入。
3. 本程序采用 MIT 许可证，详见同目录下的 LICENSE 文件。
"@
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($readmePath, $readme, $utf8NoBom)

Write-Host '==> 正在生成压缩包'
Compress-Archive -Path $releaseDir -DestinationPath $zipPath -CompressionLevel Optimal

$artifacts = @()
$artifacts += $releaseDir
$artifacts += $zipPath

# 可选：检测到 NSIS 时使用 Wails 的脚本生成安装包。
$makensis = $null
$nsisCommand = Get-Command 'makensis.exe' -ErrorAction SilentlyContinue
if ($nsisCommand -ne $null) {
    $makensis = $nsisCommand.Source
}
if (-not $makensis) {
    $candidates = @(
        (Join-Path $env:LOCALAPPDATA 'Programs\NSIS\makensis.exe'),
        'C:\Program Files (x86)\NSIS\makensis.exe',
        'C:\Program Files\NSIS\makensis.exe'
    )
    foreach ($candidate in $candidates) {
        if ($candidate -and (Test-Path -LiteralPath $candidate)) {
            $makensis = $candidate
            break
        }
    }
}

if ($makensis) {
    $nsisDir = Join-Path $root 'build\windows\nsis'
    $projectNsi = Join-Path $nsisDir 'project.nsi'
    if (Test-Path -LiteralPath $projectNsi) {
        Write-Host "==> 检测到 NSIS：$makensis，正在生成安装包"
        $webviewSetup = Join-Path $nsisDir 'MicrosoftEdgeWebview2Setup.exe'
        if (-not (Test-Path -LiteralPath $webviewSetup)) {
            $generator = Get-Command 'wails3' -ErrorAction SilentlyContinue
            if ($generator -ne $null) {
                try {
                    Invoke-Checked -File 'wails3' -Arguments @('generate', 'webview2bootstrapper', '-dir', $nsisDir) -What '下载 WebView2 离线安装引导程序'
                } catch {
                    Write-Warning "未能准备 WebView2 离线安装引导程序：$($_.Exception.Message)"
                }
            }
        }
        $nsisArgs = @('/DARG_WAILS_AMD64_BINARY=..\..\..\bin\AI产物工作台.exe')
        if (-not (Test-Path -LiteralPath $webviewSetup)) {
            $nsisArgs += '/DWAILS_SKIP_WEBVIEW2=1'
            Write-Warning '未找到 WebView2 离线安装引导程序，安装包将跳过自动安装 WebView2 运行时；Windows 11 或已安装 Edge 的机器可直接运行。'
        }
        Push-Location $nsisDir
        try {
            & $makensis @nsisArgs 'project.nsi'
            if ($LASTEXITCODE -ne 0) {
                throw "NSIS 生成安装包失败，退出码 $LASTEXITCODE"
            }
        } finally {
            Pop-Location
        }
        $installerSource = Join-Path $binDir 'ai-artifact-workbench-amd64-installer.exe'
        if (Test-Path -LiteralPath $installerSource) {
            $installerTarget = Join-Path $releaseRoot "$releaseName-$version-x64-setup.exe"
            Copy-Item -LiteralPath $installerSource -Destination $installerTarget -Force
            $artifacts += $installerTarget
        } else {
            Write-Warning "NSIS 执行完成但未找到安装包：$installerSource"
        }
    } else {
        Write-Warning "未找到 NSIS 脚本：$projectNsi"
    }
} else {
    Write-Warning '未检测到 makensis.exe，已保留 build\windows\nsis\project.nsi；在安装 NSIS 的环境可执行本脚本生成安装包。'
}

Write-Host '==> 发布产物：'
foreach ($artifact in $artifacts) {
    Write-Host "    $artifact"
}
