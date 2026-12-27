import type { ReactNode } from "react";
import styles from "./settings-shared.module.css";

interface SettingRowProps {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}

export function SettingRow({ label, htmlFor, children }: SettingRowProps) {
  return (
    <div className={styles.propRow}>
      {htmlFor ? (
        <label className={styles.propLabel} htmlFor={htmlFor}>
          {label}
        </label>
      ) : (
        <div className={styles.propLabel}>{label}</div>
      )}
      <div className={styles.propValue}>{children}</div>
    </div>
  );
}
