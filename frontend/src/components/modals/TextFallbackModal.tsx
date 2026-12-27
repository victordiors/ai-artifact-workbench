import { useRef } from "react";
import { Modal } from "./Modal";

interface TextFallbackModalProps {
  title: string;
  text: string;
  onClose: () => void;
}

export function TextFallbackModal({ title, text, onClose }: TextFallbackModalProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  return (
    <Modal
      title={title}
      onClose={onClose}
      width={620}
      initialFocusSelector="textarea"
      footer={
        <>
          <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>全选文本后按复制快捷键即可手动复制</span>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            关闭
          </button>
        </>
      }
    >
      <p className="field-hint" style={{ marginTop: 0 }}>
        浏览器或系统剪贴板拒绝了自动写入，以下内容已为您保留，可直接选中复制。
      </p>
      <textarea
        ref={ref}
        className="field-textarea raw-text"
        data-raw-text="true"
        rows={8}
        readOnly
        value={text}
        aria-label="待复制的原文内容"
        onFocus={() => ref.current?.select()}
        onClick={() => ref.current?.select()}
        style={{ marginTop: 10 }}
      />
    </Modal>
  );
}
