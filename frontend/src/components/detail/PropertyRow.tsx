import type { PropertyRowProps } from "../../types/component-props";
import styles from "./PropertyRow.module.css";

export function PropertyRow({ label, children, action, className }: PropertyRowProps) {
  return (
    <div
      className={`${styles.row} ${className ?? ""}`}
      style={{
        display: "grid",
        gridTemplateColumns: "88px minmax(0, 1fr)",
        columnGap: 12,
        alignItems: "start",
        minHeight: 32,
        backgroundColor: "transparent",
      }}
    >
      <div className={styles.label} data-property-label="true" style={{ backgroundColor: "transparent" }}>
        {label}
      </div>
      <div className={styles.value} data-property-value="true" style={{ backgroundColor: "transparent" }}>
        {action ? (
          <div className={styles.valueRow}>
            <div className={styles.valueMain}>{children}</div>
            <div className={styles.action}>{action}</div>
          </div>
        ) : (
          children
        )}
      </div>
    </div>
  );
}
