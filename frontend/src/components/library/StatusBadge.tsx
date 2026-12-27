import { memo } from "react";
import { AppIcon } from "../icons/AppIcon";
import { useLanguage } from "../../i18n";

interface StatusBadgeProps {
  exists?: boolean;
  isRunning?: boolean;
  showReady?: boolean;
}

export const StatusBadge = memo(function StatusBadge({ exists = true, isRunning = false, showReady = false }: StatusBadgeProps) {
  useLanguage();
  if (!exists) {
    return (
      <span className="badge badge-warning" title="文件路径已失效，请重新定位">
        <AppIcon name="circle-alert" size={12} />
        <span>路径失效</span>
      </span>
    );
  }
  if (isRunning) {
    return (
      <span className="badge badge-accent" title="正在工作台内运行">
        <AppIcon name="play" size={11} />
        <span>运行中</span>
      </span>
    );
  }
  if (showReady) {
    return (
      <span className="badge" title="路径正常，当前未在运行">
        <span>就绪</span>
      </span>
    );
  }
  return null;
});
