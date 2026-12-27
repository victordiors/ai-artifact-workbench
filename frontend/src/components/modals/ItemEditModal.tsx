import { useCallback, useEffect, useRef, useState } from "react";
import { useGateway } from "../../api/gateway";
import { useWorkbenchStore } from "../../state/store";
import type { ItemEditModalProps } from "../../types/component-props";
import type { ItemDetail, ItemKind, ItemSubtype } from "../../types/domain";
import type { ItemInput } from "../../types/gateway";
import { defaultColorForSubtype, defaultIconForSubtype } from "../../utils/defaults";
import { SUBTYPE_LABELS } from "../../utils/labels";
import { getParentPath, inferSubtypeFromPath } from "../../utils/path";
import { defaultItemNameForPath } from "../../utils/naming";
import { getTypeCapabilities } from "../../utils/type-capabilities";
import { normalizePageUrl } from "../../utils/page-url";
import { AppIcon } from "../icons/AppIcon";
import { TypeVisual } from "../library/TypeVisual";
import { Modal } from "./Modal";
import { ItemEditBasicSection, type ItemFormErrors, type ItemFormState } from "./ItemEditBasicSection";
import { ItemEditRunSection } from "./ItemEditRunSection";
import styles from "./ItemEditModal.module.css";

function buildInitialForm(detail: ItemDetail | null, props: ItemEditModalProps): ItemFormState {
  const kind: ItemKind = detail?.kind ?? props.initialKind ?? "file";
  const filePath = detail?.filePath ?? props.initialPath ?? "";
  const subtype: ItemSubtype = detail
    ? detail.subtype
    : kind === "command"
      ? "command"
      : props.initialSubtype ?? (filePath ? inferSubtypeFromPath(filePath) : "other");
  const route = useWorkbenchStore.getState().route;
  const routeFolderId = route.page === "library" && route.mode === "folder" ? route.folderId : null;
  const caps = getTypeCapabilities(kind, subtype, filePath);
  return {
    name: detail?.name ?? (filePath ? defaultItemNameForPath(filePath, subtype) : ""),
    kind,
    subtype,
    filePath,
    command: detail?.command ?? "",
    shell: detail?.shell ?? (subtype === "script_ps" ? "powershell" : "cmd"),
    folderId: detail ? detail.folderId : props.initialFolderId !== undefined ? props.initialFolderId : routeFolderId,
    workDir: detail?.workDir ?? (filePath && caps.workDir ? getParentPath(filePath) : ""),
    description: detail?.description ?? "",
    pageUrl: detail?.pageUrl ?? "",
    tags: detail?.tags ? [...detail.tags] : [],
    icon: detail?.icon ?? defaultIconForSubtype(subtype),
    iconColor: detail?.iconColor ?? defaultColorForSubtype(subtype),
    runMode: detail?.runMode ?? "in_app",
    launchArguments: detail?.launchArguments ?? "",
    keepWindowOpen: detail?.keepWindowOpen ?? false,
    allowConcurrent: detail?.allowConcurrent ?? false,
    autoLaunch: detail?.autoLaunch ?? false,
    delayText: String(detail?.autoDelaySec ?? 0),
    envRows: detail ? Object.entries(detail.env).map(([key, value]) => ({ key, value })) : [],
  };
}

function toChineseSaveError(err: unknown): string {
  const raw = err instanceof Error ? err.message : "";
  const stripped = raw.replace(/PowerShell|CMD|MCP|AI/g, "");
  if (raw && !/[A-Za-z]/.test(stripped)) return raw;
  return "保存未能完成，请检查名称、路径、延迟秒数与归属目录后重试。";
}

export function ItemEditModal(props: ItemEditModalProps) {
  const { itemId, onClose } = props;
  const gateway = useGateway();
  const [detail, setDetail] = useState<ItemDetail | null>(null);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    let active = true;
    if (!itemId) return;
    gateway.getItemDetail(itemId)
      .then((d) => { if (active) setDetail(d); })
      .catch(() => { if (active) setLoadError("未能读取该记录详情，可能已被移入回收站。"); });
    return () => { active = false; };
  }, [itemId, gateway]);

  if (itemId && !detail) {
    return (
      <Modal title="编辑产物" onClose={onClose} width={680} maxHeight="calc(100vh - 80px)" footer={<><span /><button type="button" className="btn" onClick={onClose}>关闭</button></>}>
        {loadError ? <p className="field-error" role="alert">{loadError}</p> : <p className={styles.loadingText}>正在读取记录详情…</p>}
      </Modal>
    );
  }

  return <ItemEditForm detail={detail} {...props} />;
}

function ItemEditForm(detailProp: ItemEditModalProps & { detail: ItemDetail | null }) {
  const props = detailProp;
  const detail = props.detail;
  const itemId = props.itemId;
  const onClose = props.onClose;
  const gateway = useGateway();
  const folders = useWorkbenchStore((s) => s.folders);
  const [initial] = useState<ItemFormState>(() => buildInitialForm(detail, props));
  const [form, setForm] = useState<ItemFormState>(initial);
  const [errors, setErrors] = useState<ItemFormErrors>({});
  const [busy, setBusy] = useState(false);
  const nameDirtyRef = useRef(Boolean(detail));
  const iconDirtyRef = useRef(Boolean(detail));
  const nameInputRef = useRef<HTMLInputElement>(null);
  const filePathInputRef = useRef<HTMLInputElement>(null);
  const commandInputRef = useRef<HTMLTextAreaElement>(null);
  const delayInputRef = useRef<HTMLInputElement>(null);
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);

  const guardedClose = () => {
    if (busy) return;
    if (!dirty) {
      onClose();
      return;
    }
    useWorkbenchStore.getState().openConfirm({
      title: "放弃未保存的修改？",
      message: "当前表单中有尚未保存的内容，关闭后将丢失这些修改。",
      confirmLabel: "放弃修改",
      tone: "danger",
      onConfirm: () => onClose(),
    });
  };

  const handleChange = useCallback((patch: Partial<ItemFormState>) => {
    if (patch.icon !== undefined || patch.iconColor !== undefined) iconDirtyRef.current = true;
    setForm((prev) => ({ ...prev, ...patch }));
    setErrors((prev) => {
      const next = { ...prev };
      if (patch.name !== undefined) delete next.name;
      if (patch.filePath !== undefined) delete next.filePath;
      if (patch.command !== undefined) delete next.command;
      if (patch.pageUrl !== undefined) delete next.pageUrl;
      if (patch.delayText !== undefined) delete next.delay;
      return next;
    });
  }, []);

  const setPathAndInfer = useCallback((path: string) => {
    const trimmed = path.trim();
    const subtype = inferSubtypeFromPath(path);
    setForm((prev) => {
      const next: ItemFormState = { ...prev, filePath: path, subtype };
      if (!nameDirtyRef.current) {
        next.name = trimmed ? defaultItemNameForPath(trimmed, subtype) : "";
        next.icon = defaultIconForSubtype(subtype);
        next.iconColor = defaultColorForSubtype(subtype);
      }
      return next;
    });
    setErrors((prev) => ({ ...prev, filePath: undefined }));
  }, []);

  const handleKindChange = (kind: ItemKind) => {
    if (kind === form.kind) return;
    const subtype: ItemSubtype = kind === "command"
      ? "command"
      : form.filePath.trim() ? inferSubtypeFromPath(form.filePath) : (props.initialSubtype && props.initialSubtype !== "command" ? props.initialSubtype : "other");
    const patch: Partial<ItemFormState> = { kind, subtype };
    if (kind === "command") patch.workDir = "";
    if (!iconDirtyRef.current) {
      patch.icon = defaultIconForSubtype(subtype);
      patch.iconColor = defaultColorForSubtype(subtype);
    }
    setForm((prev) => ({ ...prev, ...patch }));
  };

  const handleSubmit = async () => {
    if (busy) return;
    const caps = getTypeCapabilities(form.kind, form.subtype, form.filePath);
    const kindChanged = Boolean(itemId) && form.kind !== initial.kind;
    const nextErrors: ItemFormErrors = {};
    if (!form.name.trim()) nextErrors.name = "请填写名称";
    if (caps.filePath && !form.filePath.trim()) nextErrors.filePath = "请填写或选择文件路径";
    if (caps.command && !form.command.trim()) nextErrors.command = "请填写完整命令内容";
    const pageUrlText = form.pageUrl.trim();
    if (caps.pageUrl && pageUrlText) {
      try {
        normalizePageUrl(pageUrlText);
      } catch (err) {
        nextErrors.pageUrl = err instanceof Error && err.message ? err.message : "页面地址格式不正确，请填写完整的网页地址。";
      }
    }
    const delayText = caps.runSettings ? form.delayText.trim() : "0";
    if (caps.runSettings && (!/^\d+$/.test(delayText) || Number(delayText) > 300)) {
      nextErrors.delay = "延迟秒数需为 0 到 300 之间的整数。";
    }
    setErrors(nextErrors);

    const firstErrorRef = nextErrors.name
      ? nameInputRef.current
      : nextErrors.filePath
        ? filePathInputRef.current
        : nextErrors.command
          ? commandInputRef.current
          : null;
    if (firstErrorRef) {
      firstErrorRef.focus();
      return;
    }
    if (nextErrors.pageUrl) {
      window.setTimeout(() => document.getElementById("item-page-url")?.focus(), 0);
      return;
    }
    if (nextErrors.delay) {
      if (delayInputRef.current) delayInputRef.current.focus();
      else window.setTimeout(() => delayInputRef.current?.focus(), 0);
      return;
    }

    const env: Record<string, string> = {};
    for (const row of form.envRows) {
      const key = row.key.trim();
      if (key) env[key] = row.value;
    }
    const payload: Partial<ItemInput> = {
      name: form.name.trim(),
      kind: form.kind,
      subtype: form.kind === "command" ? "command" : form.subtype,
      folderId: form.folderId,
      description: form.description.slice(0, 120),
      tags: form.tags,
      icon: form.icon,
      iconColor: form.iconColor,
    };
    if (caps.filePath) payload.filePath = form.filePath.trim();
    else if (kindChanged) payload.filePath = "";
    if (caps.command) {
      payload.command = form.command;
      payload.shell = form.shell;
    } else if (kindChanged) {
      payload.command = "";
      payload.shell = "cmd";
    }
    if (caps.workDir) payload.workDir = form.workDir.trim();
    else if (kindChanged) payload.workDir = "";
    if (caps.runSettings) {
      payload.runMode = form.runMode;
      if (caps.launchArgs || form.launchArguments.trim() !== "") payload.launchArguments = form.launchArguments;
      if (caps.pageUrl || form.pageUrl.trim() !== "") payload.pageUrl = pageUrlText;
      payload.env = env;
      payload.autoLaunch = form.autoLaunch;
      payload.autoDelaySec = Number(delayText);
      payload.allowConcurrent = form.allowConcurrent;
      payload.keepWindowOpen = form.keepWindowOpen;
    } else if (kindChanged) {
      payload.runMode = "in_app";
      payload.launchArguments = "";
      payload.pageUrl = "";
      payload.env = {};
      payload.autoLaunch = false;
      payload.autoDelaySec = 0;
      payload.allowConcurrent = false;
      payload.keepWindowOpen = false;
    }

    setBusy(true);
    try {
      const store = useWorkbenchStore.getState();
      if (itemId) {
        const updated = await gateway.updateItem(itemId, payload);
        await store.refreshDrawer();
        store.pushToast({ message: `已保存「${updated.name}」的修改`, tone: "success" });
      } else {
        const createPayload = { ...payload, name: payload.name!, kind: form.kind, subtype: payload.subtype! };
        // 新建文件类产物未手动选图标时交给后端自动读取系统原始图标。
        if (form.kind === "file" && !iconDirtyRef.current) {
          delete createPayload.icon;
        }
        const res = await gateway.createItem(createPayload, { moveToFolder: false });
        store.pushToast({ message: res.message, tone: 'success' });
      }
      onClose();
    } catch (err) {
      setErrors((prev) => ({ ...prev, submit: toChineseSaveError(err) }));
      setBusy(false);
    }
  };

  const typeLabel = form.kind === "command" ? SUBTYPE_LABELS.command : SUBTYPE_LABELS[form.subtype];
  const caps = getTypeCapabilities(form.kind, form.subtype, form.filePath);
  return (
    <Modal
      title={itemId ? "编辑产物" : "添加产物"}
      onClose={guardedClose}
      width={680}
      maxHeight="calc(100vh - 80px)"
      initialFocusSelector="#item-edit-name"
      footer={
        <>
          <span className={styles.footerHint}>
            {caps.command ? "仅保存命令记录，不会自动执行" : "仅登记到工作台，不会移动或修改原文件"}
          </span>
          <div className={styles.footerActions}>
            <button type="button" className="btn" onClick={guardedClose} disabled={busy}>取消</button>
            <button type="button" className="btn btn-primary" onClick={() => void handleSubmit()} disabled={busy}>
              {busy ? "正在保存…" : itemId ? "保存" : "添加"}
            </button>
          </div>
        </>
      }
    >
      <div className={styles.formStack}>
        <div className={styles.previewBar}>
          <TypeVisual icon={form.icon} color={form.iconColor} subtype={form.kind === "command" ? "command" : form.subtype} boxSize={56} iconSize={28} />
          <div className={styles.previewMeta}>
            <span className={styles.previewName}>
              <span translate={form.name.trim() ? "no" : undefined}>{form.name.trim() || "未命名产物"}</span>
            </span>
            <span className="badge badge-accent">{typeLabel}</span>
          </div>
        </div>
        <div className={styles.kindGroup} role="group" aria-label="产物类型">
          <button type="button" className={`${styles.kindCard} ${form.kind === "file" ? styles.kindCardActive : ""}`} aria-pressed={form.kind === "file"} onClick={() => handleKindChange("file")}>
            <AppIcon name="file" size={22} />
            <span><span className={styles.kindTitle}>文件 / 脚本</span>{" "}<span className={styles.kindDesc}>登记本机文件、文档或脚本路径</span></span>
          </button>
          <button type="button" className={`${styles.kindCard} ${form.kind === "command" ? styles.kindCardActive : ""}`} aria-pressed={form.kind === "command"} onClick={() => handleKindChange("command")}>
            <AppIcon name="terminal" size={22} />
            <span><span className={styles.kindTitle}>启动命令</span>{" "}<span className={styles.kindDesc}>保存一条命令，按需在工作台内执行</span></span>
          </button>
        </div>
        {itemId && form.kind !== initial.kind && (
          <div className={styles.noticeBox} role="status">
            已切换产物类型：保存后将清除原类型专用的文件路径、命令内容与运行设置，并按新类型生效。
          </div>
        )}
        <ItemEditBasicSection
          form={form}
          errors={errors}
          folders={folders}
          nameInputRef={nameInputRef}
          filePathInputRef={filePathInputRef}
          commandInputRef={commandInputRef}
          onChange={handleChange}
          onPathChange={setPathAndInfer}
          onNameManualChange={(name) => { nameDirtyRef.current = true; handleChange({ name }); }}
        />
        <ItemEditRunSection form={form} errors={errors} delayInputRef={delayInputRef} onChange={handleChange} />
        {errors.submit && <p className="field-error" role="alert">{errors.submit}</p>}
      </div>
    </Modal>
  );
}
