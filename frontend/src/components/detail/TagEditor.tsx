import { useId, useState } from "react";
import { AppIcon } from "../icons/AppIcon";
import styles from "./TagEditor.module.css";

interface TagEditorProps {
  tags: string[];
  onChange: (tags: string[]) => void;
  label?: string;
  compact?: boolean;
  placeholder?: string;
}

export function TagEditor({ tags, onChange, label = "标签", compact = false, placeholder = "输入标签后按回车添加" }: TagEditorProps) {
  const [draft, setDraft] = useState("");
  const inputId = useId();

  const addTag = (raw: string) => {
    const clean = raw.trim().replace(/^[,，]+|[,，]+$/g, "").slice(0, 20);
    if (!clean) return;
    if (!tags.includes(clean)) onChange([...tags, clean].slice(0, 20));
    setDraft("");
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    const composing = e.nativeEvent.isComposing || e.keyCode === 229;
    if ((e.key === "Enter" || e.key === "," || e.key === "，") && !composing) {
      e.preventDefault();
      if (draft.trim()) addTag(draft);
    } else if (e.key === "Backspace" && !draft && tags.length > 0) {
      e.preventDefault();
      onChange(tags.slice(0, -1));
    }
  };

  return (
    <div className={`${styles.wrap} ${compact ? styles.compact : ""}`}>
      {!compact && (
        <label htmlFor={inputId} className="field-label">
          {label}
        </label>
      )}
      <div className={styles.box}>
        {tags.map((tag) => (
          <span key={tag} className={styles.chip}>
            <span translate="no">{tag}</span>
            <button
              type="button"
              className={styles.remove}
              aria-label={`移除标签 ${tag}`}
              onClick={() => onChange(tags.filter((t) => t !== tag))}
            >
              <AppIcon name="x" size={12} />
            </button>
          </span>
        ))}
        <input
          id={inputId}
          className={styles.input}
          value={draft}
          placeholder={tags.length === 0 ? placeholder : "添加标签"}
          aria-label={compact ? label : undefined}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={() => {
            if (draft.trim()) addTag(draft);
          }}
        />
      </div>
    </div>
  );
}
