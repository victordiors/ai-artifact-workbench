type Translate = (text: string) => string;
type Replacement = string | ((tr: Translate, ...args: string[]) => string);

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

/** 动态文案的英文翻译规则：匹配完整中文文案并返回英文。 */
export const EN_PATTERNS: Array<[RegExp, Replacement]> = [
  // 通用失败提示与动作前缀
  [/^(.+)失败，请稍后重试。$/, (tr, label) => `${tr(label)} failed. Please try again later.`],

  // 目录树与布局
  [/^(展开|收起)「(.+)」$/, (_tr, action, name) => `${action === "展开" ? "Expand" : "Collapse"} "${name}"`],
  [/^展开目录 (.+)$/, (_tr, name) => `Expand folder ${name}`],
  [/^收起目录 (.+)$/, (_tr, name) => `Collapse folder ${name}`],
  [/^打开目录 (.+)$/, (_tr, name) => `Open folder ${name}`],
  [/^在 (.+) 下新建子目录$/, (_tr, name) => `Create subfolder in ${name}`],
  [/^当前目录直接包含 (\d+) 个产物$/, (_tr, n) => `${plural(Number(n), "artifact")} directly in this folder`],
  [/^(.+) 更多操作$/, (_tr, name) => `More actions for ${name}`],
  [/^目录 (.+)$/, (_tr, name) => `Folder ${name}`],
  [/^标签 (\d+)$/, (_tr, n) => `Tags (${n})`],
  [/^筛选 (\d+)$/, (_tr, n) => `Filter (${n})`],
  [/^排序：(.+)$/, (tr, label) => `Sort: ${tr(label)}`],
  [/^排序方式：(.+)$/, (tr, label) => `Sort by: ${tr(label)}`],
  [/^搜索结果（(\d+) 项）$/, (_tr, n) => `Search results (${n})`],
  [/^核对后运行(?: · (.+))?$/, (tr, sub) => `Review before running${sub ? ` · ${tr(sub)}` : ""}`],
  [/^已将目录移动到「(.+)」$/, (_tr, name) => `Moved folder to "${name}"`],
  [/^已进入目录「(.+)」$/, (_tr, name) => `Opened folder "${name}"`],
  [/^已定位到「(.+)」$/, (_tr, name) => `Located "${name}"`],

  // 详情抽屉
  [/^已设置 (\d+) 个（敏感值已隐藏）$/, (_tr, n) => `${n} set (sensitive values hidden)`],
  [/^移除标签 (.+)$/, (_tr, tag) => `Remove tag ${tag}`],
  [/^同级目录下已存在名为(.+)的产物，请换一个名称。$/, (_tr, label) => `An item named ${label} already exists in this folder. Please choose another name.`],

  // 编辑、拖入与目录弹窗
  [/^已保存「(.+)」的修改$/, (_tr, name) => `Saved changes to "${name}"`],
  [/^已保存目录「(.+)」的修改$/, (_tr, name) => `Saved changes to folder "${name}"`],
  [/^已新建目录「(.+)」$/, (_tr, name) => `Created folder "${name}"`],
  [/^选择颜色 (\d+)$/, (_tr, n) => `Choose color ${n}`],
  [/^删除第 (\d+) 行环境变量$/, (_tr, n) => `Delete environment variable row ${n}`],
  [/^请填写第 (\d+) 个文件的中文名称$/, (_tr, n) => `Please enter a name for file ${n}`],
  [/^请填写第 (\d+) 个文件的路径$/, (_tr, n) => `Please enter the path for file ${n}`],
  [/^已加入 (\d+) 项，更新 (\d+) 项已有记录（未移动原文件）$/, (_tr, added, updated) => `Added ${added}, updated ${updated} existing record(s) (original files not moved)`],
  [/^加入工作台（(\d+) 项）$/, (_tr, n) => `Add to Workbench (${n})`],
  [/^共识别 (\d+) 个文件，默认加入「(.+)」$/, (tr, n, folder) => `Detected ${plural(Number(n), "file")}, default folder: "${tr(folder)}"`],
  [/^选择第 (\d+) 个文件$/, (_tr, n) => `Select file ${n}`],
  [/^第 (\d+) 个文件名称$/, (_tr, n) => `Name of file ${n}`],
  [/^第 (\d+) 个文件路径$/, (_tr, n) => `Path of file ${n}`],
  [/^第 (\d+) 个文件运行方式$/, (_tr, n) => `Run mode of file ${n}`],
  [/^(.+)的运行历史$/, (_tr, name) => `Run history for ${name}`],

  // 运行面板
  [/^正在运行 (\d+) 个任务：(.+?)(等)?$/, (_tr, n, names, etc) => `Running ${n} task(s): ${names}${etc ? " etc." : ""}`],
  [/^进程号 (\d+) · (已运行|时长) ?(.+)$/, (tr, pid, label, duration) => `PID ${pid} · ${label === "已运行" ? "Running for" : "Duration"} ${tr(duration)}`],
  [/^进程号 (\d+) · (已运行|时长)\s*$/, (_tr, pid, label) => `PID ${pid} · ${label === "已运行" ? "Running for" : "Duration"}`],
  [/^已退出（代码 (\d+)）$/, (_tr, code) => `Exited (code ${code})`],
  [/^进行中 · (.+)$/, (tr, duration) => `Running · ${tr(duration)}`],

  // 回收站与批量操作
  [/^(\d+) 项记录$/, (_tr, n) => `${n} record(s)`],
  [/^已恢复 (\d+) 项记录$/, (_tr, n) => `Restored ${n} record(s)`],
  [/^彻底移除 (\d+) 条记录$/, (_tr, n) => `Permanently removed ${n} record(s)`],
  [/^已彻底移除 (\d+) 条工作台记录$/, (_tr, n) => `Permanently removed ${n} workbench record(s)`],
  [/^恢复所选（(\d+)）$/, (_tr, n) => `Restore selected (${n})`],
  [/^选择批次 (.+)$/, (_tr, name) => `Select batch ${name}`],
  [/^含下级共 (\d+) 项$/, (_tr, n) => `${n} item(s) including descendants`],
  [/^删除时间：(.+)$/, (tr, text) => `Deleted at: ${tr(text)}`],
  [/^原位置：(.+)$/, (tr, text) => `Original location: ${tr(text)}`],
  [/^来源：(.+)$/, (tr, text) => `Source: ${tr(text)}`],
  [/^选择 (.+)$/, (_tr, name) => `Select ${name}`],
  [/^将把该目录及其中的 (\d+) 个产物记录一起移入回收站，不会删除电脑上的文件。$/, (_tr, n) => `This folder and its ${n} item record(s) will be moved to trash together. Files on disk will not be deleted.`],
  [/^已将 (\d+) 项记录移入回收站$/, (_tr, n) => `Moved ${n} record(s) to trash`],
  [/^已将目录移入回收站（共 (\d+) 项记录，原文件未删除）$/, (_tr, n) => `Moved folder to trash (${n} record(s); original files not deleted)`],
  [/^将从工作台彻底移除选中的 (\d+) 条记录，电脑上的原文件不会被删除。移除后无法撤销，是否继续？$/, (_tr, n) => `This will permanently remove ${n} selected record(s) from the workbench. Original files on disk will not be deleted. This cannot be undone. Continue?`],
  [/^将把整批 (\d+) 条记录从工作台彻底移除，电脑上的原文件不会被删除。移除后无法撤销，是否继续？$/, (_tr, n) => `This will permanently remove the entire batch of ${n} record(s) from the workbench. Original files on disk will not be deleted. This cannot be undone. Continue?`],
  [/^已为 (\d+) 项产物更新标签$/, (_tr, n) => `Updated tags for ${n} item(s)`],
  [/^已选择 (\d+) 项产物$/, (_tr, n) => `${n} item(s) selected`],

  // 设置与数据
  [/^工作台数据-(.+)\.json$/, (_tr, stamp) => `workbench-data-${stamp}.json`],
  [/^将新增目录 (\d+) 个、新增产物 (\d+) 个、更新已有 (\d+) 个、跳过无效记录 (\d+) 条$/, (_tr, folders, items, updates, skipped) => `Will add ${folders} folder(s), add ${items} item(s), update ${updates} existing item(s), skip ${skipped} invalid record(s)`],
  [/^文件结构不符合要求：(.+)$/, (_tr, msg) => `Invalid file structure: ${msg}`],
  [/^已创建备份：(.+)$/, (_tr, name) => `Backup created: ${name}`],
  [/^端口 (\d+) 已被其他程序占用$/, (_tr, port) => `Port ${port} is already in use by another program`],
  [/^已改用空闲端口 (\d+)。$/, (_tr, port) => `Switched to free port ${port}.`],
  [/^已改用空闲端口 (\d+)（模拟）$/, (_tr, port) => `Switched to free port ${port} (simulated)`],
  [/^(\d+) 个客户端配置一致，(\d+) 个未配置$/, (_tr, ok, unconfigured) => `${ok} client(s) configured consistently, ${unconfigured} not configured`],
  [/^，另有 (\d+) 个需要同步$/, (_tr, n) => `, ${n} more need syncing`],

  // 时间与相对时间
  [/^今天 (\d{2}:\d{2})$/, (_tr, time) => `Today ${time}`],
  [/^(\d{1,2})月(\d{1,2})日 (\d{2}:\d{2})$/, (_tr, month, day, time) => `${MONTHS[Number(month) - 1]} ${Number(day)}, ${time}`],
  [/^(\d+) 分钟前$/, (_tr, n) => `${n} min ago`],
  [/^(\d+) 小时前$/, (_tr, n) => `${n} hr ago`],
  [/^(\d+) 天前$/, (_tr, n) => `${n} d ago`],
  [/^(\d+) 分 (\d+) 秒$/, (_tr, min, sec) => `${min} min ${sec} sec`],
  [/^(\d+) 分钟$/, (_tr, min) => `${min} min`],
  [/^(\d+) 小时 (\d+) 分$/, (_tr, hour, min) => `${hour} hr ${min} min`],
  [/^(\d+) 秒$/, (_tr, sec) => `${sec} sec`],

  // 异常退出提示
  [/^「(.+)」异常退出（代码 1），可查看输出或立即重跑$/, (_tr, name) => `"${name}" exited unexpectedly (code 1). View the output or rerun now.`],

  // 其他通用
  [/^关闭(.+)$/, (_tr, what) => `Close ${what}`],
  [/^约 (\d+) 兆$/, (_tr, n) => `~${n} MB`],
  [/^约 ([\d.]+) (KB|MB|GB)$/, (_tr, n, unit) => `~${n} ${unit}`],

  // 后台动态摘要
  [/^添加了「(.+)」到「(.+)」$/, (_tr, name, folder) => `Added "${name}" to "${folder}"`],
  [/^修改了「(.+)」的资料$/, (_tr, name) => `Edited "${name}"`],
  [/^更新了「(.+)」的资料$/, (_tr, name) => `Updated "${name}"`],
  [/^更新了目录「(.+)」的资料$/, (_tr, name) => `Updated folder "${name}"`],
  [/^重新定位了「(.+)」的文件路径$/, (_tr, name) => `Relocated the file path of "${name}"`],
  [/^启动了「(.+)」（(.+)）$/, (_tr, name, mode) => `Launched "${name}" (${mode})`],
  [/^停止了「(.+)」的运行$/, (_tr, name) => `Stopped "${name}"`],
  [/^已停止产物「(.+)」的 (\d+) 个运行实例。$/, (_tr, name, n) => `Stopped ${n} running instance(s) of "${name}".`],
  [/^使用系统默认程序打开了「(.+)」$/, (_tr, name) => `Opened "${name}" with the default app`],
  [/^将「(.+)」移入回收站（未删除原文件）$/, (_tr, name) => `Moved "${name}" to trash (original files not deleted)`],
  [/^将 (\d+) 项产物移入回收站（未删除原文件）$/, (_tr, n) => `Moved ${n} item(s) to trash (original files not deleted)`],
  [/^将目录「(.+)」及其下级内容移入回收站（未删除原文件）$/, (_tr, name) => `Moved folder "${name}" and its contents to trash (original files not deleted)`],
  [/^将 (\d+) 项产物移动到「(.+)」$/, (_tr, n, folder) => `Moved ${n} item(s) to "${folder}"`],
  [/^将目录「(.+)」移动到「(.+)」$/, (_tr, from, to) => `Moved folder "${from}" to "${to}"`],
  [/^将「(.+)」的运行方式改为「(.+)」$/, (_tr, name, mode) => `Changed the run mode of "${name}" to "${mode}"`],
  [/^开启了「(.+)」的自动运行（延迟 (\d+) 秒）$/, (_tr, name, sec) => `Enabled auto-launch for "${name}" (delay ${sec}s)`],
  [/^关闭了「(.+)」的自动运行$/, (_tr, name) => `Disabled auto-launch for "${name}"`],
  [/^批量(添加|移除)了标签：(.+)$/, (_tr, action, tags) => `${action === "添加" ? "Added" : "Removed"} tags in bulk: ${tags}`],
  [/^清空了回收站中的 (\d+) 条记录（电脑原文件未受影响）$/, (_tr, n) => `Emptied ${n} trash record(s) (original files on disk were not affected)`],
  [/^彻底移除了回收站中的 (\d+) 条记录（电脑原文件未受影响）$/, (_tr, n) => `Permanently removed ${n} trash record(s) (original files on disk were not affected)`],
  [/^从回收站恢复了 (\d+) 项记录$/, (_tr, n) => `Restored ${n} record(s) from trash`],
  [/^新建了目录「(.+)」$/, (_tr, name) => `Created folder "${name}"`],
  [/^自动创建了目录「(.+)」$/, (_tr, name) => `Created folder "${name}" automatically`],
  [/^由 AI 执行：(.+)$/, (tr, rest) => `By AI: ${tr(rest)}`],
  [/^自动运行「(.+)」失败：(.+)$/, (_tr, name, reason) => `Auto-launch "${name}" failed: ${reason}`],
  [/^已创建产物「(.+)」并归入「(.+)」（id：(.+)）。$/, (_tr, name, folder, id) => `Created artifact "${name}" in "${folder}" (id: ${id}).`],
  [/^已更新产物「(.+)」（目录：(.+)，id：(.+)）。$/, (_tr, name, folder, id) => `Updated artifact "${name}" (folder: ${folder}, id: ${id}).`],
  [/^已更新产物「(.+)」，共修改 (\d+) 个字段：(.+)。$/, (_tr, name, n, fields) => `Updated artifact "${name}", changed ${n} field(s): ${fields}.`],
  [/^已创建目录「(.+)」（本次新建 (\d+) 级，目录 ID：(.+)）。$/, (_tr, name, n, id) => `Created folder "${name}" (${n} new level(s), folder ID: ${id}).`],
  [/^目录「(.+)」已存在（目录 ID：(.+)），无需重复创建。$/, (_tr, name, id) => `Folder "${name}" already exists (folder ID: ${id}); no need to create it again.`],
  [/^已从回收站恢复产物 (\d+) 项、目录 (\d+) 个。$/, (_tr, items, folders) => `Restored ${items} item(s) and ${folders} folder(s) from trash.`],

  // 备份与恢复
  [/^共 (\d+) 份$/, (_tr, n) => `${n} file(s)`],
  [/^显示全部 (\d+) 份备份$/, (_tr, n) => `Show all ${n} backups`],
  [/^确认将工作台数据恢复到「(.+) · (.+)」？恢复前会自动保存当前数据为安全备份，电脑上的原文件不受影响。$/, (tr, kind, time) => `Restore workbench data from "${tr(kind)} · ${tr(time)}"? Current data is saved as a safety backup first. Original files on disk are not affected.`],
  [/^确认删除备份「(.+) · (.+)」？删除后无法恢复，但不会影响当前工作台数据和电脑上的原文件。$/, (tr, kind, time) => `Delete backup "${tr(kind)} · ${tr(time)}"? This cannot be undone, but current workbench data and original files are not affected.`],
  [/^从备份「(.+)」恢复了工作台数据（模拟）$/, (_tr, name) => `Restored workbench data from backup "${name}" (simulated)`],
  [/^删除了备份文件「(.+)」（模拟）$/, (_tr, name) => `Deleted backup file "${name}" (simulated)`],

  // 命名建议
  [/^(.+) · 单击重命名$/, (_tr, name) => `${name} · Click to rename`],
  [/^所属目录：(.+)$/, (tr, value) => `Folder: ${tr(value)}`],
  [/^使用建议名称「(.+)」$/, (_tr, name) => `Use suggested name "${name}"`],
  [/^(\d{1,2})月(\d{1,2})日$/, (_tr, month, day) => `${MONTHS[Number(month) - 1]} ${Number(day)}`],

  // 预览环境（模拟网关）动态提示
  [/^同级目录下已存在名为「(.+)」的目录，请换一个名称。$/, (_tr, name) => `A folder named "${name}" already exists here. Please choose another name.`],
  [/^该文件已在目录「(.+)」中，已更新原记录$/, (_tr, folder) => `This file is already in folder "${folder}"; the existing record was updated`],
  [/^已添加「(.+)」，未移动原文件$/, (_tr, name) => `Added "${name}"; original files were not moved`],
  [/^模拟打开了「(.+)」（预览未调用系统程序）$/, (_tr, name) => `Simulated opening "${name}" (preview does not launch system apps)`],
  [/^已模拟打开「(.+)」（预览未调用系统程序）$/, (_tr, name) => `Simulated opening "${name}" (preview does not launch system apps)`],
  [/^「(.+)」已在运行中，已为你定位到运行面板$/, (_tr, name) => `"${name}" is already running; the run panel was opened`],
  [/^已模拟在独立窗口启动「(.+)」（预览不会打开真实窗口）$/, (_tr, name) => `Simulated launching "${name}" in a separate window (preview does not open real windows)`],
  [/^已启动「(.+)」，正在运行面板输出日志$/, (_tr, name) => `Started "${name}"; output is shown in the run panel`],
  [/^以「(.+)」方式启动了「(.+)」$/, (tr, mode, name) => `Launched "${name}" (${tr(mode)})`],
  [/^停止了运行中的「(.+)」$/, (_tr, name) => `Stopped running "${name}"`],
  [/^将 (\d+) 项记录移入回收站（未删除原文件）$/, (_tr, n) => `Moved ${n} record(s) to trash (original files not deleted)`],
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
