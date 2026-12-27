import type {
  ActivityEntry,
  BackupRecord,
  ClientStatus,
  Folder,
  ItemDetail,
  ItemKind,
  ItemSubtype,
  RunMode,
  RunProfile,
  RunSession,
  ShellType,
  SourceClientKey,
  SourceKey,
  WorkbenchSettings,
} from "../types/domain";
import { defaultColorForSubtype, defaultIconForSubtype } from "../utils/defaults";

export const DEFAULT_PROMPT_EXTRA =
  "默认优先放入与当前项目同名或相关的目录；新建启动命令时说明用途与默认端口；名称保持简短中文，不堆砌后缀；推送前先确认不是临时中间文件。";

interface SeedSpec {
  id: string;
  folderId: string | null;
  name: string;
  kind: ItemKind;
  subtype: ItemSubtype;
  filePath?: string;
  workDir?: string;
  command?: string;
  shell?: ShellType;
  description: string;
  pageUrl?: string;
  tags?: string[];
  favorite?: boolean;
  autoLaunch?: boolean;
  autoDelaySec?: number;
  runMode?: RunMode;
  exists?: boolean;
  source?: SourceKey;
  sourceClientKey?: SourceClientKey;
  icon?: string;
  iconColor?: string;
  launchCount?: number;
  lastLaunchedAgoMin?: number | null;
  allowConcurrent?: boolean;
  keepWindowOpen?: boolean;
  launchArguments?: string;
  env?: Record<string, string>;
  profile?: RunProfile;
  acceptsInput?: boolean;
}

const SEED_FOLDERS: Array<Pick<Folder, "id" | "parentId" | "name" | "icon" | "iconColor" | "linkedPath">> = [
  { id: "folder-trade", parentId: null, name: "电商业务", icon: "briefcase", iconColor: "#0B7268", linkedPath: "D:\\项目\\电商业务" },
  { id: "folder-local", parentId: "folder-trade", name: "本地服务", icon: "server", iconColor: "#0E7490", linkedPath: "D:\\项目\\电商业务\\服务" },
  { id: "folder-release", parentId: "folder-trade", name: "发布与运维", icon: "rocket", iconColor: "#D97706", linkedPath: "D:\\项目\\电商业务\\发布" },
  { id: "folder-data", parentId: null, name: "数据处理", icon: "database", iconColor: "#2563EB", linkedPath: "D:\\项目\\数据" },
  { id: "folder-report", parentId: "folder-data", name: "报表工具", icon: "chart", iconColor: "#15803D", linkedPath: "D:\\项目\\报表" },
  { id: "folder-office", parentId: null, name: "办公效率", icon: "folder", iconColor: "#4F46E5", linkedPath: "" },
  { id: "folder-empty", parentId: null, name: "空目录示例", icon: "folder", iconColor: "#64748B", linkedPath: "" },
];

const SPECS: SeedSpec[] = [
  { id: "item-101", folderId: "folder-local", name: "前端预览服务", kind: "command", subtype: "command", command: "npm run dev -- --port 5173", workDir: "D:\\项目\\电商业务\\前端", description: "本地开发热更新预览入口", pageUrl: "http://127.0.0.1:5173", tags: ["常用", "本地服务"], favorite: true, autoLaunch: true, autoDelaySec: 5, env: { PORT: "5173", API_TOKEN: "demo-only-token" }, profile: "long-service", launchCount: 18, lastLaunchedAgoMin: 3 },
  { id: "item-102", folderId: "folder-local", name: "后端接口服务", kind: "command", subtype: "command", command: "dotnet run --project src/Api --urls http://127.0.0.1:5080", workDir: "D:\\项目\\电商业务\\服务", description: "订单与库存本地接口服务", tags: ["本地服务", "常用"], runMode: "in_app", env: { PORT: "5080", DB_PASSWORD: "demo-only-password" }, profile: "long-service", allowConcurrent: false, launchCount: 9, lastLaunchedAgoMin: 85 },
  { id: "item-103", folderId: "folder-local", name: "消息队列消费端", kind: "command", subtype: "command", command: "node worker/consume.js --queue orders", workDir: "D:\\项目\\电商业务\\服务", description: "消费订单队列消息的后台进程", tags: ["本地服务"], profile: "long-service", acceptsInput: false, launchCount: 4, lastLaunchedAgoMin: 200 },
  { id: "item-104", folderId: "folder-local", name: "每日数据备份脚本", kind: "file", subtype: "script_ps", filePath: "D:\\项目\\电商业务\\服务\\每日备份.ps1", workDir: "D:\\项目\\电商业务\\服务", command: "powershell -File \"D:\\项目\\电商业务\\服务\\每日备份.ps1\"", description: "备份当日业务数据到归档目录", tags: ["自动化"], autoLaunch: true, autoDelaySec: 15, profile: "quick-success", launchCount: 26, lastLaunchedAgoMin: 30, source: "mcp", sourceClientKey: "trae" },
  { id: "item-105", folderId: "folder-local", name: "订单客户端", kind: "file", subtype: "exe", filePath: "D:\\工具\\订单客户端\\订单客户端.exe", description: "订单查询与处理桌面客户端", tags: ["常用"], favorite: true, icon: "app-window", launchCount: 31, lastLaunchedAgoMin: 12 },
  { id: "item-106", folderId: "folder-local", name: "日志查看工具", kind: "file", subtype: "exe", filePath: "D:\\工具\\日志查看器\\日志查看.exe", description: "快速检索本地运行日志", tags: ["工具"], icon: "search", launchCount: 7, lastLaunchedAgoMin: 300 },
  { id: "item-107", folderId: "folder-release", name: "清理临时目录", kind: "file", subtype: "script_cmd", filePath: "D:\\运维脚本\\清理临时目录.cmd", workDir: "D:\\运维脚本", command: "D:\\运维脚本\\清理临时目录.cmd", runMode: "external_window", keepWindowOpen: true, description: "清理发布缓存与临时打包目录", tags: ["自动化", "运维"], launchCount: 12, lastLaunchedAgoMin: 420, profile: "quick-success", source: "mcp", sourceClientKey: "codex" },
  { id: "item-108", folderId: "folder-release", name: "配置文件校验任务", kind: "command", subtype: "command", command: "& \"D:\\运维脚本\\校验配置.ps1\" -Strict", shell: "powershell", workDir: "D:\\项目\\电商业务\\发布", description: "上线前严格校验配置完整性", tags: ["部署", "自动化"], profile: "quick-fail", launchCount: 5, lastLaunchedAgoMin: 2 },
  { id: "item-109", folderId: "folder-release", name: "部署包归档", kind: "file", subtype: "archive", filePath: "D:\\发布归档\\部署包-20261220.zip", description: "最近一版发布产物压缩归档", tags: ["部署"], source: "import", sourceClientKey: "import" },
  { id: "item-110", folderId: "folder-release", name: "测试环境快捷方式", kind: "file", subtype: "shortcut", filePath: "D:\\快捷方式\\测试环境.lnk", description: "打开测试环境入口链接", tags: ["部署"] },
  { id: "item-111", folderId: "folder-release", name: "旧版开票工具", kind: "file", subtype: "exe", filePath: "D:\\旧工具\\旧版开票.exe", description: "已迁移旧版本的开票程序", exists: false, tags: ["工具"] },
  { id: "item-112", folderId: "folder-release", name: "发布审批说明", kind: "file", subtype: "doc", filePath: "D:\\项目\\电商业务\\发布审批说明.docx", description: "版本发布前审批流程与注意事项" },
  { id: "item-113", folderId: "folder-report", name: "报表汇总脚本", kind: "file", subtype: "script_other", filePath: "D:\\项目\\报表\\汇总.py", workDir: "D:\\项目\\报表", command: "python \"D:\\项目\\报表\\汇总.py\"", description: "汇总各渠道日报生成周报表", tags: ["报表", "自动化"], runMode: "in_app", profile: "quick-success", launchCount: 14, lastLaunchedAgoMin: 8, source: "mcp", sourceClientKey: "trae" },
  { id: "item-114", folderId: "folder-report", name: "季度对账汇总", kind: "file", subtype: "sheet", filePath: "D:\\项目\\报表\\季度对账汇总.xlsx", description: "季度收入与渠道对账明细表", tags: ["报表"], favorite: true, launchCount: 11, lastLaunchedAgoMin: 65 },
  { id: "item-115", folderId: "folder-report", name: "上线检查清单", kind: "file", subtype: "doc", filePath: "D:\\项目\\报表\\上线检查清单.docx", description: "每次上线逐项核对的检查单", tags: ["报表", "部署"] },
  { id: "item-116", folderId: "folder-report", name: "历史归档脚本", kind: "file", subtype: "script_cmd", filePath: "D:\\旧脚本\\历史归档.cmd", description: "旧归档目录迁移脚本，原位置已变更", exists: false, tags: ["自动化"] },
  { id: "item-117", folderId: "folder-report", name: "图片批量压缩", kind: "file", subtype: "exe", filePath: "D:\\工具\\图片压缩\\图片压缩.exe", description: "批量压缩商品详情页图片", tags: ["工具"], icon: "image" },
  { id: "item-118", folderId: "folder-data", name: "一次性数据同步", kind: "command", subtype: "command", command: "node scripts/sync.js --once", workDir: "D:\\项目\\数据同步", description: "将本地缓存数据同步到测试库", tags: ["自动化"], profile: "quick-success", launchCount: 6, lastLaunchedAgoMin: 240, source: "mcp", sourceClientKey: "other_ai" },
  { id: "item-119", folderId: "folder-office", name: "项目汇报稿", kind: "file", subtype: "presentation", filePath: "D:\\办公资料\\项目汇报稿.pptx", description: "季度项目复盘汇报演示稿", tags: ["汇报"], source: "dragdrop", sourceClientKey: "dragdrop" },
  { id: "item-120", folderId: "folder-office", name: "接口说明手册", kind: "file", subtype: "pdf", filePath: "D:\\办公资料\\接口说明手册.pdf", description: "内部接口字段与错误码参考手册" },
  { id: "item-121", folderId: "folder-office", name: "首页视觉稿", kind: "file", subtype: "image", filePath: "D:\\办公资料\\首页视觉稿.png", description: "新版首页高保真视觉定稿", favorite: true, source: "dragdrop", sourceClientKey: "dragdrop" },
  { id: "item-122", folderId: "folder-office", name: "定时备份工具", kind: "file", subtype: "exe", filePath: "D:\\工具\\定时备份\\定时备份.exe", description: "本机资料定时备份小工具", autoLaunch: true, autoDelaySec: 30, tags: ["自动化"] },
  { id: "item-123", folderId: "folder-office", name: "数据库管理工具", kind: "file", subtype: "exe", filePath: "D:\\工具\\数据库管理\\数据库管理.exe", description: "查看与维护本地数据库连接", favorite: true, icon: "database", iconColor: "#2563EB", tags: ["常用"], launchCount: 20, lastLaunchedAgoMin: 50 },
  { id: "item-124", folderId: null, name: "一键健康检查", kind: "command", subtype: "command", command: "Get-Service | Where-Object {$_.Status -ne 'Running'}", shell: "powershell", description: "检查本机关键服务运行状态", tags: ["常用", "运维"], profile: "quick-success" },
  { id: "item-125", folderId: null, name: "网络连通巡检", kind: "command", subtype: "command", command: "ping 127.0.0.1 -n 4", runMode: "external_window", description: "在新窗口检查本机网络连通情况", tags: ["运维"], profile: "quick-success" },
  { id: "item-126", folderId: null, name: "周报模板", kind: "file", subtype: "doc", filePath: "D:\\办公资料\\周报模板.docx", description: "个人周报标准排版模板" },
  { id: "item-127", folderId: null, name: "批量重命名工具", kind: "file", subtype: "script_cmd", filePath: "D:\\工具\\批量重命名.cmd", runMode: "external_window", description: "按规则批量整理下载文件名", tags: ["工具"], profile: "quick-success" },
  { id: "item-128", folderId: "folder-data", name: "接口压测脚本", kind: "file", subtype: "script_other", filePath: "D:\\测试\\压测脚本.py", workDir: "D:\\测试", command: "python D:\\测试\\压测脚本.py", description: "模拟并发请求验证接口承载能力", tags: ["测试", "自动化"], profile: "quick-success" },
  { id: "item-129", folderId: "folder-local", name: "服务状态面板", kind: "command", subtype: "command", command: "npm run preview -- --port 4173", workDir: "D:\\项目\\电商业务\\监控页", description: "本机服务状态概览页面", pageUrl: "http://127.0.0.1:4173", tags: ["本地服务"], profile: "long-service" },
  { id: "item-130", folderId: "folder-data", name: "备份完整性核验", kind: "command", subtype: "command", command: "powershell -File D:\\脚本\\核验备份.ps1", description: "检查最近备份文件是否完整可读", tags: ["自动化"], profile: "quick-fail" },
  { id: "item-131", folderId: "folder-report", name: "发票批量导出工具", kind: "file", subtype: "exe", filePath: "D:\\工具\\发票导出\\发票导出.exe", description: "按月批量导出电子发票清单", tags: ["报表"] },
  { id: "item-132", folderId: "folder-office", name: "团队值班表", kind: "file", subtype: "sheet", filePath: "D:\\办公资料\\团队值班表.xlsx", description: "本月团队值班与交接安排" },
];

export interface InternalDetail extends ItemDetail {
  simulationProfile?: RunProfile;
  acceptsInput?: boolean;
}

export interface SeedBundle {
  folders: Folder[];
  details: InternalDetail[];
  runs: RunSession[];
  runOutputs: Record<string, string[]>;
  activities: ActivityEntry[];
  settings: WorkbenchSettings;
  clients: Record<string, ClientStatus>;
  backups: BackupRecord[];
}

export function createSeedData(now = Date.now()): SeedBundle {
  const folders: Folder[] = SEED_FOLDERS.map((f, index) => ({
    ...f,
    sortOrder: index + 1,
    createdAt: now - (40 - index) * 86_400_000,
    updatedAt: now - index * 3_600_000,
    deletedAt: null,
    deletionBatchId: null,
  }));

  const details: InternalDetail[] = SPECS.map((s, index) => {
    const subtype = s.subtype;
    const linked = folders.find((f) => f.id === s.folderId)?.linkedPath ?? "";
    const filePath = s.filePath ?? "";
    const workDir = s.workDir ?? (filePath ? filePath.slice(0, filePath.lastIndexOf("\\")) : linked || `C:\\Users\\demo`);
    return {
      id: s.id,
      numericId: 1024 + index,
      folderId: s.folderId,
      name: s.name,
      kind: s.kind,
      subtype,
      filePath,
      workDir,
      description: s.description,
      pageUrl: s.pageUrl ?? "",
      tags: s.tags ?? [],
      favorite: s.favorite ?? false,
      autoLaunch: s.autoLaunch ?? false,
      autoDelaySec: s.autoDelaySec ?? 0,
      runMode: s.runMode ?? "in_app",
      icon: s.icon ?? defaultIconForSubtype(subtype),
      iconColor: s.iconColor ?? defaultColorForSubtype(subtype),
      exists: s.exists ?? true,
      isRunning: false,
      source: s.source ?? "manual",
      sourceClientKey: s.sourceClientKey ?? "manual",
      lastLaunchedAt: s.lastLaunchedAgoMin != null ? now - s.lastLaunchedAgoMin * 60_000 : null,
      launchCount: s.launchCount ?? 0,
      createdAt: now - (35 - (index % 20)) * 86_400_000,
      updatedAt: now - (index % 12) * 3_600_000,
      deletedAt: null,
      deletionBatchId: null,
      sortOrder: index + 1,
      command: s.command ?? "",
      shell: s.shell ?? (subtype === "script_ps" ? "powershell" : "cmd"),
      env: s.env ?? {},
      launchArguments: s.launchArguments ?? "",
      allowConcurrent: s.allowConcurrent ?? false,
      keepWindowOpen: s.keepWindowOpen ?? false,
      simulationProfile: s.profile ?? "quick-success",
      acceptsInput: s.acceptsInput ?? true,
    };
  });

  const runs: RunSession[] = [
    {
      id: "run-seed-live",
      itemId: "item-101",
      itemName: "前端预览服务",
      mode: "in_app",
      status: "running",
      pid: 48210,
      startedAt: now - 65_000,
      endedAt: null,
      exitCode: null,
      acceptsInput: true,
      folderId: "folder-local",
      workDir: "D:\\项目\\电商业务\\前端",
    },
    {
      id: "run-seed-ok",
      itemId: "item-113",
      itemName: "报表汇总脚本",
      mode: "in_app",
      status: "exited",
      pid: 39106,
      startedAt: now - 480_000,
      endedAt: now - 478_500,
      exitCode: 0,
      acceptsInput: false,
      folderId: "folder-report",
      workDir: "D:\\项目\\报表",
    },
    {
      id: "run-seed-fail",
      itemId: "item-108",
      itemName: "配置文件校验任务",
      mode: "in_app",
      status: "failed",
      pid: 52731,
      startedAt: now - 125_000,
      endedAt: now - 123_200,
      exitCode: 1,
      acceptsInput: false,
      folderId: "folder-release",
      workDir: "D:\\项目\\电商业务\\发布",
    },
  ];

  const item101 = details.find((d) => d.id === "item-101")!;
  item101.isRunning = true;

  const runOutputs: Record<string, string[]> = {
    "run-seed-live": [
      "正在准备工作环境",
      "工作目录已确认，正在启动预览服务",
      "\u001b[32m本地服务已就绪，监听端口 5173\u001b[0m",
      "热更新通道已连接，等待文件变更",
      "运行状态正常",
    ],
    "run-seed-ok": [
      "正在读取报表源数据",
      "已完成 12 个工作表的汇总计算",
      "\u001b[32m汇总完成，结果已保存（退出代码 0）\u001b[0m",
    ],
    "run-seed-fail": [
      "正在读取发布配置并执行严格校验",
      "基础字段检查完成，继续检查依赖段落",
      "\u001b[31m校验失败：第 18 行缺少必填的发布说明项（退出代码 1）\u001b[0m",
    ],
  };

  const activities: ActivityEntry[] = [
    { id: "act-1", time: now - 60_000, actor: "ai", sourceClientKey: "trae", action: "push", targetId: "item-113", targetKind: "item", targetName: "报表汇总脚本", folderId: "folder-report", summary: "智能编辑器推送了报表汇总脚本到「报表工具」" },
    { id: "act-2", time: now - 120_000, actor: "me", sourceClientKey: "manual", action: "launch", targetId: "item-108", targetKind: "item", targetName: "配置文件校验任务", folderId: "folder-release", summary: "启动了配置文件校验任务，退出结果为代码 1" },
    { id: "act-3", time: now - 180_000, actor: "me", sourceClientKey: "manual", action: "launch", targetId: "item-101", targetKind: "item", targetName: "前端预览服务", folderId: "folder-local", summary: "在工作台内启动了前端预览服务，当前正在运行" },
    { id: "act-4", time: now - 900_000, actor: "ai", sourceClientKey: "codex", action: "edit", targetId: "item-107", targetKind: "item", targetName: "清理临时目录", folderId: "folder-release", summary: "代码助手更新了清理临时目录的运行方式说明" },
    { id: "act-5", time: now - 1_800_000, actor: "me", sourceClientKey: "manual", action: "move", targetId: "item-114", targetKind: "item", targetName: "季度对账汇总", folderId: "folder-report", summary: "将季度对账汇总移动到了「报表工具」" },
    { id: "act-6", time: now - 3_600_000, actor: "me", sourceClientKey: "import", action: "import", targetId: null, targetKind: "system", targetName: "工作台数据", folderId: null, summary: "合并导入了 3 项历史收藏记录" },
    { id: "act-7", time: now - 5_400_000, actor: "ai", sourceClientKey: "other_ai", action: "push", targetId: "item-118", targetKind: "item", targetName: "一次性数据同步", folderId: "folder-data", summary: "智能助手推送了一次性数据同步命令" },
    { id: "act-8", time: now - 7_200_000, actor: "me", sourceClientKey: "dragdrop", action: "push", targetId: "item-121", targetKind: "item", targetName: "首页视觉稿", folderId: "folder-office", summary: "通过拖入登记了首页视觉稿，未移动原文件" },
    { id: "act-9", time: now - 10_800_000, actor: "me", sourceClientKey: "manual", action: "backup", targetId: null, targetKind: "system", targetName: "自动备份", folderId: null, summary: "完成了一次自动备份（模拟记录）" },
    { id: "act-10", time: now - 14_400_000, actor: "me", sourceClientKey: "manual", action: "restore", targetId: "item-115", targetKind: "item", targetName: "上线检查清单", folderId: "folder-report", summary: "从回收站恢复了上线检查清单" },
  ];

  return {
    folders,
    details,
    runs,
    runOutputs,
    activities,
    settings: {
      mcpEnabled: true,
      mcpHost: "127.0.0.1",
      mcpPort: 17865,
      autoBackup: true,
      openAtLogin: false,
      promptExtra: DEFAULT_PROMPT_EXTRA,
      promptSaved: DEFAULT_PROMPT_EXTRA,
      dataDir: "C:\\Users\\demo\\AppData\\Local\\ai-artifact-workbench",
      clientProjectDir: "D:\\演示项目",
      pythonPath: "",
      traeGlobalPath: "",
      codexConfigPath: "",
      appExePath: "",
      language: "en",
    },
    clients: {
      "trae-global": "consistent",
      "trae-project": "consistent",
      codex: "unconfigured",
    },
    backups: [
      { id: "bak-seed-1", name: "workbench-20261224-090000.db", time: now - 10_800_000, sizeLabel: "约 2 兆", kind: "backup" },
    ],
  };
}
