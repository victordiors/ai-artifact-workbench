import { useRef, useState, type ChangeEvent } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import type { BackupRecord } from "../../types/domain";
import type { ImportPreviewSummary } from "../../types/gateway";
import { formatTime } from "../../utils/format";
import { Switch } from "../common/Switch";
import { DataExportModal } from "./DataExportModal";
import { DataImportModal } from "./DataImportModal";
import { DataMigrationModal } from "./DataMigrationModal";
import { PreviewNotice } from "./PreviewNotice";
import shared from "./settings-shared.module.css";
import styles from "./DataSettings.module.css";

const DEFAULT_VISIBLE_BACKUPS = 2;

const BACKUP_KIND_LABELS: Record<string, string> = {
  backup: "数据库备份",
  manual: "手动备份",
  "pre-import": "导入前自动备份",
  "pre-restore": "恢复前安全备份",
};

function backupKindLabel(kind?: string): string {
  return (kind && BACKUP_KIND_LABELS[kind]) || "数据库备份";
}

function backupDisplayTitle(record: BackupRecord): string {
  return `${backupKindLabel(record.kind)} · ${formatTime(record.time)}`;
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") return file.text();
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
    reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"));
    reader.readAsText(file);
  });
}

export function DataSettings() {
  const gateway = useGateway();
  const settings = useWorkbenchStore((s) => s.settings);
  const backups = useWorkbenchStore((s) => s.backups);
  const real = useWorkbenchStore((s) => s.capabilities.businessBackend);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importSeqRef = useRef(0);
  const [migrateOpen, setMigrateOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [showAllBackups, setShowAllBackups] = useState(false);

  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importParsed, setImportParsed] = useState<unknown>(null);
  const [importSummary, setImportSummary] = useState<ImportPreviewSummary | null>(null);
  const [importError, setImportError] = useState("");
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");

  const visibleBackups = showAllBackups ? backups : backups.slice(0, DEFAULT_VISIBLE_BACKUPS);

  const handleImportFile = async (file: File) => {
    const seq = ++importSeqRef.current;
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readFileText(file));
    } catch {
      if (seq !== importSeqRef.current) return;
      setImportError("文件内容无法识别：不是有效的数据文本，请确认文件未损坏。");
      setImportSummary(null);
      setImportParsed(null);
      setImportModalOpen(true);
      return;
    }
    try {
      const summary = await gateway.previewImport(parsed);
      if (seq !== importSeqRef.current) return;
      setImportParsed(parsed);
      setImportSummary(summary);
      setImportError("");
      setImportMode("merge");
      setImportModalOpen(true);
    } catch (err) {
      if (seq !== importSeqRef.current) return;
      const rawMessage = err instanceof Error ? err.message : "";
      setImportError(
        rawMessage && !/[A-Za-z]/.test(rawMessage)
          ? `文件结构不符合要求：${rawMessage}`
          : "文件结构不符合要求，请确认选择的是本工作台导出的完整数据文件（需包含版本号、目录与产物列表）",
      );
      setImportSummary(null);
      setImportParsed(null);
      setImportModalOpen(true);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    void handleImportFile(file);
  };

  const handleConfirmImport = async (mode: "merge" | "replace") => {
    try {
      const res = await gateway.importData(importParsed, mode);
      setImportModalOpen(false);
      useWorkbenchStore.getState().pushToast({
        message: res.message,
        tone: "success",
        durationMs: 6000,
        action: { label: "撤销本次导入", kind: "undo" },
      });
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "导入数据失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  const runBackup = async () => {
    setBackingUp(true);
    try {
      await gateway.backupNow();
      useWorkbenchStore.getState().pushToast({
        message: real ? "已创建备份" : "已创建一份模拟备份",
        tone: "success",
      });
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "创建备份失败，请稍后重试。",
        tone: "danger",
      });
    } finally {
      setBackingUp(false);
    }
  };

  const askRestoreBackup = (record: BackupRecord) => {
    const title = backupDisplayTitle(record);
    useWorkbenchStore.getState().openConfirm({
      title: "从备份恢复",
      message: `确认将工作台数据恢复到「${title}」？恢复前会自动保存当前数据为安全备份，电脑上的原文件不受影响。`,
      confirmLabel: "恢复到此备份",
      tone: "normal",
      onConfirm: async () => {
        const result = await gateway.restoreBackup(record.name);
        useWorkbenchStore.getState().pushToast({
          message: result.message || "已恢复到所选备份，恢复前的数据已自动保存为安全备份。",
          tone: "success",
          durationMs: 6000,
        });
      },
    });
  };

  const askDeleteBackup = (record: BackupRecord) => {
    const title = backupDisplayTitle(record);
    useWorkbenchStore.getState().openConfirm({
      title: "删除备份文件",
      message: `确认删除备份「${title}」？删除后无法恢复，但不会影响当前工作台数据和电脑上的原文件。`,
      confirmLabel: "删除备份",
      tone: "danger",
      onConfirm: async () => {
        await gateway.deleteBackup(record.name);
        useWorkbenchStore.getState().pushToast({ message: "已删除备份文件", tone: "info" });
      },
    });
  };

  const openDataDir = async () => {
    if (!real) {
      useWorkbenchStore.getState().pushToast({
        message: "预览阶段未打开真实文件夹，正式版将在资源管理器中打开数据目录",
        tone: "info",
      });
      return;
    }
    try {
      await gateway.openDataDirectory();
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "打开数据目录失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  const openBackupsDir = async () => {
    if (!real) {
      useWorkbenchStore.getState().pushToast({
        message: "预览阶段未打开真实文件夹，正式版将在资源管理器中打开备份目录",
        tone: "info",
      });
      return;
    }
    try {
      await gateway.openBackupsDirectory();
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "打开备份目录失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  const toggleAutoBackup = async (next: boolean) => {
    try {
      await gateway.updateSettings({ autoBackup: next });
    } catch (err) {
      useWorkbenchStore.getState().pushToast({
        message: err instanceof Error ? err.message : "更新自动备份设置失败，请稍后重试。",
        tone: "danger",
      });
    }
  };

  return (
    <div className={shared.stack}>
      {!real && <PreviewNotice />}
      <div className={shared.pageHeader}>
        <h3 className={shared.pageTitle}>数据与备份</h3>
      </div>

      <section className={shared.card} aria-label="备份与恢复">
        <div className={shared.cardHeader}>
          <h4 className={shared.cardTitle}>备份与恢复</h4>
          <div className={styles.backupControls}>
            <span className={styles.switchLabel}>自动备份</span>
            <Switch
              checked={settings.autoBackup}
              onChange={(next) => void toggleAutoBackup(next)}
              label="自动备份"
            />
            <button type="button" className="btn btn-sm" disabled={backingUp} onClick={() => void runBackup()}>
              {backingUp ? "正在备份…" : "立即备份"}
            </button>
          </div>
        </div>
        <p className={shared.cardDesc}>
          备份保存工作台数据库中的目录、产物记录、运行历史与设置，不包含电脑上的原文件、自定义图标和数据目录外的配置。开启自动备份后，每天首次启动会自动备份一次，最多保留最近 20 份。
        </p>
        <div className={styles.backupHeader}>
          <span className={styles.backupTitle}>备份文件</span>
          <span className={styles.backupCount}>{`共 ${backups.length} 份`}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void openBackupsDir()}>
            打开备份目录
          </button>
        </div>
        {backups.length === 0 ? (
          <p className={shared.hint}>还没有备份文件。点击右上角「立即备份」可创建一份。</p>
        ) : (
          <ul className={styles.backupList}>
            {visibleBackups.map((b) => (
              <li key={b.id} className={styles.backupItem} title={b.name} data-raw-text="true">
                <div className={styles.backupMain}>
                  <span className={`badge ${b.kind === "pre-restore" ? "badge-accent" : ""}`}>
                    {backupKindLabel(b.kind)}
                  </span>
                  <span className={styles.backupTime}>{formatTime(b.time)}</span>
                  <span className={styles.backupSize}>{b.sizeLabel}</span>
                </div>
                <div className={styles.backupActions}>
                  <button type="button" className="btn btn-sm" onClick={() => askRestoreBackup(b)}>
                    恢复
                  </button>
                  <button
                    type="button"
                    className={`btn btn-sm btn-ghost ${styles.dangerGhost}`}
                    onClick={() => askDeleteBackup(b)}
                  >
                    删除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        {backups.length > DEFAULT_VISIBLE_BACKUPS && (
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${styles.moreBtn}`}
            onClick={() => setShowAllBackups((prev) => !prev)}
          >
            {showAllBackups ? "收起备份列表" : `显示全部 ${backups.length} 份备份`}
          </button>
        )}
      </section>

      <section className={shared.card} aria-label="导入与导出">
        <h4 className={shared.cardTitle}>导入与导出</h4>
        <p className={shared.cardDesc}>
          可将目录与产物记录导出为数据文件备份，或从之前导出的文件恢复记录；导入前会先显示变更统计。
        </p>
        <div className={shared.btnRow}>
          <button type="button" className="btn btn-primary" onClick={() => setExportOpen(true)}>
            导出数据
          </button>
          <button type="button" className="btn" onClick={() => fileInputRef.current?.click()}>
            导入数据
          </button>
        </div>
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,application/json"
          aria-label="选择导入数据文件"
          data-import-file-input
          className="sr-only"
          onChange={handleFileChange}
        />
      </section>

      <section className={shared.card} aria-label="数据目录">
        <h4 className={shared.cardTitle}>数据目录</h4>
        <div className={shared.rows}>
          <div className={shared.propRow}>
            <span className={shared.propLabel}>数据目录</span>
            <div className={shared.propValue}>
              <span className="raw-text" data-raw-text="true">
                {settings.dataDir}
              </span>
              <div className={shared.btnRow}>
                <button type="button" className="btn btn-sm" onClick={() => void openDataDir()}>
                  打开数据目录
                </button>
                <button type="button" className="btn btn-sm" onClick={() => setMigrateOpen(true)}>
                  更改并迁移…
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {migrateOpen && <DataMigrationModal onClose={() => setMigrateOpen(false)} />}
      {exportOpen && <DataExportModal onClose={() => setExportOpen(false)} />}
      {importModalOpen && (
        <DataImportModal
          summary={importSummary}
          error={importError}
          mode={importMode}
          onModeChange={setImportMode}
          onClose={() => setImportModalOpen(false)}
          onRechoose={() => fileInputRef.current?.click()}
          onConfirm={handleConfirmImport}
        />
      )}
    </div>
  );
}
