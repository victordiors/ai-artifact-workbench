import { AppIcon } from "../icons/AppIcon";
import styles from "./settings-shared.module.css";

export function PreviewNotice() {
  return (
    <div className={styles.notice}>
      <AppIcon name="info" size={16} className={styles.noticeIcon} />
      <span>界面预览模式：本页连接、口令、写入配置与备份操作仅演示交互流程，不会改动本机服务、口令或文件。</span>
    </div>
  );
}
