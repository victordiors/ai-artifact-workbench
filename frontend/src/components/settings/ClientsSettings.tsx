import { useState } from "react";
import { useGateway } from "../../api/gateway";
import { chooseDirectory } from "../../api/shell-bridge";
import { useWorkbenchStore } from "../../state/store";
import { ClientAccessCard } from "./ClientAccessCard";
import { ManualClientConfigCard } from "./ManualClientConfigCard";
import { PreviewNotice } from "./PreviewNotice";
import shared from "./settings-shared.module.css";

export function ClientsSettings() {
  const gateway = useGateway();
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);
  const settings = useWorkbenchStore((s) => s.settings);
  const [projectDir, setProjectDir] = useState(() => settings.clientProjectDir);

  const pickProjectDir = async () => {
    const dir = await chooseDirectory("选择项目目录");
    if (dir) {
      setProjectDir(dir);
      try {
        await gateway.updateSettings({ clientProjectDir: dir });
      } catch (err) {
        useWorkbenchStore.getState().pushToast({
          message: err instanceof Error ? err.message : "更新项目目录失败，请稍后重试。",
          tone: "danger",
        });
      }
    } else if (!real) {
      useWorkbenchStore.getState().pushToast({
        message: "当前预览环境无法弹出系统目录框，可继续查看当前演示路径",
        tone: "info",
      });
    }
  };

  const traeGlobalPath = real
    ? settings.traeGlobalPath || "未检测到配置文件路径"
    : "C:\\Users\\demo\\AppData\\Roaming\\Trae CN\\User\\mcp.json";
  const codexConfigPath = real
    ? settings.codexConfigPath || "未检测到配置文件路径"
    : "C:\\Users\\demo\\.codex\\config.toml";

  return (
    <div className={shared.stack}>
      {!real && <PreviewNotice />}
      <div className={shared.pageHeader}>
        <h3 className={shared.pageTitle}>客户端一键接入</h3>
        <p className={shared.pageDesc}>选择要接入的客户端，展开后写入或复制配置。写入前会自动备份原文件，并保留其余配置。</p>
      </div>

      <ClientAccessCard
        title="Trae 编辑器 · 全局配置"
        targetId="trae-global"
        method="http"
        description="写入本机全局配置，对该编辑器内所有项目生效"
        pathText={traeGlobalPath}
        pathHints={
          real
            ? ["实际路径以本机客户端探测结果为准"]
            : ["预期配置路径，当前预览未写入", "正式接入时以本机客户端探测到的实际路径为准"]
        }
        defaultOpen
      />

      <ClientAccessCard
        title="Trae 编辑器 · 当前项目"
        targetId="trae-project"
        method="http"
        description="只写入所选项目的配置目录"
        pathText={projectDir ? `${projectDir}\\.trae\\mcp.json` : "请先选择项目目录"}
        pathHints={
          real
            ? ["若未自动加载，请在编辑器设置中打开「启用项目级 MCP」并刷新会话"]
            : ["预期配置路径，当前预览未写入"]
        }
        extraAction={
          <div className={shared.btnRow}>
            <button type="button" className="btn btn-sm" onClick={() => void pickProjectDir()}>
              选择项目目录…
            </button>
          </div>
        }
      />

      <ClientAccessCard
        title="Codex 命令行 · 全局配置"
        targetId="codex"
        method="http"
        description={
          real
            ? "只替换工作台对应的配置段，保留其余注释与配置"
            : "只替换工作台对应的配置段，保留其余注释与配置（当前仅模拟）"
        }
        pathText={codexConfigPath}
        pathHints={real ? [] : ["预期配置路径，当前预览未写入"]}
      />

      <ManualClientConfigCard />
    </div>
  );
}
