import { memo } from "react";
import { Package } from "lucide-react";
import { ICON_MAP } from "./icon-map";

interface AppIconProps {
  name: string;
  size?: number;
  color?: string;
  strokeWidth?: number;
  className?: string;
  style?: React.CSSProperties;
  ariaLabel?: string;
  filled?: boolean;
}

export const AppIcon = memo(function AppIcon({
  name,
  size = 18,
  color,
  strokeWidth = 1.75,
  className,
  style,
  ariaLabel,
  filled = false,
}: AppIconProps) {
  const Cmp = ICON_MAP[name] ?? Package;
  return (
    <Cmp
      size={size}
      color={color}
      strokeWidth={strokeWidth}
      className={className}
      style={style}
      fill={filled ? "currentColor" : "none"}
      aria-hidden={ariaLabel ? undefined : true}
      aria-label={ariaLabel}
      role={ariaLabel ? "img" : undefined}
    />
  );
});

export function getIconLabel(key: string): string {
  return ICON_LABELS[key] ?? "通用图标";
}

export const ICON_LABELS: Record<string, string> = {
  "app-window": "应用程序",
  archive: "归档盒",
  bell: "提醒",
  "book-open": "手册",
  bot: "智能助手",
  box: "工具箱",
  briefcase: "业务包",
  brush: "设计画笔",
  building: "楼宇",
  calendar: "日历",
  camera: "相机",
  chart: "柱状报表",
  cloud: "云端",
  code: "代码",
  coffee: "咖啡休息",
  command: "命令提示",
  compass: "指南针",
  cpu: "处理器",
  database: "数据库",
  file: "通用文件",
  "file-archive": "压缩文件",
  "file-code": "代码文件",
  "file-image": "图像文件",
  "file-sheet": "表格文件",
  "file-text": "文字文档",
  film: "影片",
  flag: "旗帜标记",
  flame: "热门任务",
  folder: "文件夹",
  "folder-open": "打开的文件夹",
  gauge: "仪表盘",
  gem: "宝石",
  "git-branch": "版本分支",
  globe: "网络服务",
  "hard-drive": "磁盘存储",
  headphones: "音频耳机",
  heart: "喜爱",
  home: "主页",
  image: "图片",
  key: "密钥",
  layers: "图层",
  leaf: "叶片",
  bulb: "灵感灯泡",
  link: "链接",
  lock: "安全锁",
  mail: "邮件",
  "map-pin": "位置",
  message: "消息",
  monitor: "显示器",
  music: "音乐",
  package: "软件包",
  palette: "调色板",
  paperclip: "附件",
  play: "运行播放",
  plug: "插件接口",
  power: "电源开关",
  rocket: "发布火箭",
  save: "保存磁盘",
  scissors: "裁剪工具",
  search: "搜索放大镜",
  send: "发送",
  server: "服务器",
  settings: "设置齿轮",
  shield: "安全盾牌",
  sliders: "参数滑块",
  sparkles: "星光",
  "square-terminal": "终端窗口",
  star: "星标",
  tag: "标签",
  target: "靶心目标",
  terminal: "终端",
  timer: "计时器",
  trend: "增长趋势",
  upload: "上传",
  video: "视频",
  wallet: "钱包账单",
  wand: "自动魔法棒",
  wifi: "无线网络",
  workflow: "工作流",
  wrench: "扳手工具",
  zap: "闪电快捷",
};

export const PRESET_ICON_GROUPS: Array<{ label: string; icons: string[] }> = [
  {
    label: "常用",
    icons: ["app-window", "folder", "star", "zap", "rocket", "package", "briefcase", "compass", "flag", "heart", "home", "box"],
  },
  {
    label: "文件夹",
    icons: ["folder", "folder-open", "archive", "layers", "database", "hard-drive", "cloud", "server", "box", "package", "paperclip", "book-open"],
  },
  {
    label: "开发",
    icons: ["terminal", "square-terminal", "command", "code", "file-code", "cpu", "git-branch", "globe", "plug", "link", "workflow", "wifi"],
  },
  {
    label: "文档",
    icons: ["file-text", "file-sheet", "file", "clipboard", "calendar", "book-open", "mail", "message", "tag", "key", "lock", "chart"],
  },
  {
    label: "工具",
    icons: ["wrench", "settings", "sliders", "gauge", "shield", "search", "filter", "scissors", "save", "timer", "power", "upload"],
  },
  {
    label: "媒体",
    icons: ["image", "file-image", "video", "film", "music", "headphones", "camera", "palette", "brush", "sparkles", "gem", "bulb"],
  },
];

export const PRESET_COLORS: string[] = [
  "#0F8A7E", "#0D9488", "#14B8A6", "#0E7490", "#0284C7", "#2563EB",
  "#3B5BDB", "#4F46E5", "#5B5F97", "#64748B", "#475569", "#334155",
  "#15803D", "#16A34A", "#4D7C0F", "#65A30D", "#B45309", "#D97706",
  "#EA580C", "#C2410C", "#DC2626", "#BE123C", "#9D174D", "#7E5B4B",
];
