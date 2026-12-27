import { memo } from "react";
import styles from "./Switch.module.css";

interface SwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  size?: "sm" | "md";
  className?: string;
}

export const Switch = memo(function Switch({ checked, onChange, label, disabled = false, size = "md", className }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`${styles.track} ${checked ? styles.checked : ""} ${size === "sm" ? styles.sm : ""} ${className ?? ""}`}
      title={label}
    >
      <span className={styles.thumb} />
    </button>
  );
});
