package mcpserver

import (
	"fmt"
	"strings"
	"time"

	"ai-artifact-workbench/internal/model"
)

// MCPVersion 是当前服务版本号。
const MCPVersion = "1.0.0"

// CoreInstructions 是需求 8.4 固定的核心说明全文。
const CoreInstructions = `你连接的是 Windows 桌面软件「AI 产物工作台」的本机服务。

【工作台是什么】
它是用户个人常用产物（可执行程序、Word/Excel/PPT/PDF 等文档、脚本文件、一行启动命令）的集中入口。
它只记录文件路径或命令文本与目录归属，文件本体仍在原来的位置，不会被搬移或复制。用户在工作台里双击即可打开文件或运行脚本/命令，也可以让你通过工具帮他查找和启动。

【什么时候推送 push_item —— 最重要】
1. 只有当用户明确要求「推送到工作台」「加到 AI 工作台」「登记这个产物/脚本/命令」等意思时才调用 push_item。绝不在用户没要求时主动把每次生成的文件都推过去。
2. 编译中间文件、临时缓存、一次性日志、只起过渡作用的草稿不要推；通常值得推的是：最终交付的工具软件 EXE、用户以后还会反复打开的文档、可重复运行的启动脚本或常用启动命令。
3. 推送时名称 name 尽量用简洁清晰的中文（例如「订单服务-本地启动」，不要直接用 run_final_v2 这种原始文件名；若用户指定了名称优先用用户的）。图标 icon 和颜色 color 可顺便推荐一个贴切的（图标用图标标识名，颜色用十六进制色值）。
4. 脚本或命令必须说明工作目录 workingDirectory（它运行起来后相对路径所在的目录）。不知道时可以不填，工作台会按「归属目录关联的项目路径 → 系统用户目录」顺序兜底并在返回中给出提醒。
5. 文件请给绝对路径 filePath；如果只知道相对路径，必须同时给出该相对路径对应的 workingDirectory，由你换算成绝对路径后再传，禁止猜测。
6. 命令类 command 直接传完整命令原文（例如 npm run dev 或 python main.py），不要把 cd 和命令混成一行再漏掉工作目录——优先把目录放进 workingDirectory；用户明确要求带 cd 的原命令也可以保留。

【查找、详情与启动】
1. 用户说「启动工作台里的某某」「打开我之前推的某某」时：先用 list_directories 或 list_items 查找，再用 get_item 确认唯一目标，最后 launch_item。
2. 如果查到有多个同名或相近候选，必须先把候选（名称、所在目录、说明）列给用户让他选，绝对不要自己猜一个直接启动。
3. 工作台列表接口默认不返回命令原文（保护隐私与简洁），只有用户明确要求查看命令或你需要核对启动参数时才用 get_item 获取。回答用户时也不要无缘无故把命令原文刷屏。
4. launch_item 默认最多等 3 秒：3 秒内结束的短命令会直接返回退出码和尾部输出；没结束的长驻服务（如开发服务器）会返回 status="running" 和 runId。判断服务是否启动成功可用 get_run_status 查看尾部输出。
5. stop_run 只能停止由工作台跟踪运行的任务（传 runId 或 itemId），它不能结束电脑上任意指定的外部进程。

【目录与回收边界】
1. create_directory 支持按层级路径创建（如「电商项目/部署脚本」会自动补齐中间目录）。你可以用 list_directories 查看现有目录树，把产物放进语义合适的目录。
2. move_to_trash 只是把记录或目录放进工作台的「回收站」并支持 restore_from_trash 恢复。只有在用户明确说删除/移除/清理某条工作台记录时才调用。
3. 工作台绝不删除电脑上的原文件，也不会永久清空回收站（只有用户本人在界面里手动彻底清理）。永远不要用任何方式删除用户的原始文件。
4. 所有修改类操作前，确认这是用户的意图；完成推送或修改后，简短用中文告诉用户推到了哪个目录、叫什么名字。`

// DefaultPromptExtra 是需求 8.5 默认附加约定文本。
const DefaultPromptExtra = `默认附加约定：
- 推送前如果当前已存在同名或同路径记录，push_item 会自动更新而不是重复新建，放心幂等重推。
- 推命令时顺手给一个贴切的图标与颜色，name 用中文；description 用一两句话说明「这个脚本/工具是干什么的、跑起来之后访问哪个地址或注意什么」。
- 如果推的是本地 Web 服务，description 里写上默认端口（例如「启动后访问 http://localhost:5173」），方便以后一眼找到。`

// EffectivePromptExtra 返回去掉首尾空白后的附加约定，空则使用默认文本。
func EffectivePromptExtra(promptExtra string) string {
	trimmed := strings.TrimSpace(promptExtra)
	if trimmed == "" {
		return DefaultPromptExtra
	}
	return trimmed
}

// BuildInstructions 将核心说明与用户附加约定拼成初始化说明。
func BuildInstructions(promptExtra string) string {
	return CoreInstructions + "\n\n【用户附加约定】\n" + EffectivePromptExtra(promptExtra)
}

// DirectorySummaryItem 是目录摘要列表中的一项。
type DirectorySummaryItem struct {
	Path        string `json:"path"`
	DirectoryID string `json:"directoryId"`
	ItemCount   int    `json:"itemCount"`
}

// GuideDirectory 是构建指南所需的目录信息。
type GuideDirectory struct {
	ID        string
	Path      string
	Name      string
	ItemCount int
}

// GuideRunInfo 是条目最近运行记录摘要。
type GuideRunInfo struct {
	Status    string
	StartedAt int64
	ExitCode  *int
}

// GuideItem 是指南中展示的条目信息，不包含命令原文与环境变量。
type GuideItem struct {
	ID          string
	NumericID   int64
	Name        string
	Kind        string
	Subtype     string
	FolderPath  string
	Description string
	Tags        []string
	Exists      bool
	LastRuns    []GuideRunInfo
}

// GuideSnapshot 是生成指南所需的数据快照。
type GuideSnapshot struct {
	Directories []GuideDirectory
	Items       []GuideItem
	PromptExtra string
}

func formatRunTime(ms int64) string {
	if ms <= 0 {
		return "未知时间"
	}
	return time.UnixMilli(ms).Format("2006-01-02 15:04")
}

func statusLabelZh(status string) string {
	switch status {
	case model.StatusRunning:
		return "运行中"
	case model.StatusExited:
		return "已退出"
	case model.StatusStopped:
		return "已停止"
	case model.StatusFailed:
		return "失败"
	default:
		return status
	}
}

// RenderDirectorySummary 返回供目录摘要字段使用的列表。
func RenderDirectorySummary(snapshot GuideSnapshot) []DirectorySummaryItem {
	result := make([]DirectorySummaryItem, 0, len(snapshot.Directories))
	for _, d := range snapshot.Directories {
		result = append(result, DirectorySummaryItem{Path: d.Path, DirectoryID: d.ID, ItemCount: d.ItemCount})
	}
	return result
}

// RenderGuide 渲染完整 Markdown 使用指南（core + promptExtra + 目录/条目/示例/最近运行）。
func RenderGuide(snapshot GuideSnapshot, includeTree bool, includeItems bool) string {
	var b strings.Builder
	b.WriteString(BuildInstructions(snapshot.PromptExtra))
	b.WriteString("\n\n【当前工作台目录摘要】\n")
	if len(snapshot.Directories) == 0 {
		b.WriteString("- 暂无目录，可用 create_directory 创建（例如「电商项目/部署脚本」）。\n")
	} else {
		for _, d := range snapshot.Directories {
			b.WriteString(fmt.Sprintf("- %s（目录ID：%s，产物数：%d）\n", d.Path, d.ID, d.ItemCount))
		}
	}
	if includeTree && includeItems {
		byFolder := map[string][]GuideItem{}
		for _, item := range snapshot.Items {
			byFolder[item.FolderPath] = append(byFolder[item.FolderPath], item)
		}
		b.WriteString("\n【当前条目树】\n")
		if len(snapshot.Items) == 0 {
			b.WriteString("- 暂无条目。\n")
		} else {
			folderPaths := []string{}
			seen := map[string]bool{}
			for _, d := range snapshot.Directories {
				if !seen[d.Path] {
					seen[d.Path] = true
					folderPaths = append(folderPaths, d.Path)
				}
			}
			if !seen["未分类（根级）"] {
				folderPaths = append(folderPaths, "未分类（根级）")
			}
			for _, fp := range folderPaths {
				items := byFolder[fp]
				if len(items) == 0 {
					continue
				}
				b.WriteString(fmt.Sprintf("目录「%s」：\n", fp))
				for _, it := range items {
					kindLabel := "文件"
					if it.Kind == model.KindCommand {
						kindLabel = "命令"
					}
					line := fmt.Sprintf("- 「%s」（编号：%d，ID：%s，类型：%s", it.Name, it.NumericID, it.ID, kindLabel)
					if len(it.Tags) > 0 {
						line += "，标签：" + strings.Join(it.Tags, "、")
					}
					line += "）"
					if strings.TrimSpace(it.Description) != "" {
						line += "说明：" + it.Description
					}
					if !it.Exists {
						line += " ⚠ 文件路径已失效"
					}
					b.WriteString(line + "\n")
					if len(it.LastRuns) > 0 {
						runParts := make([]string, 0, len(it.LastRuns))
						for _, r := range it.LastRuns {
							part := fmt.Sprintf("%s %s", formatRunTime(r.StartedAt), statusLabelZh(r.Status))
							if r.ExitCode != nil {
								part += fmt.Sprintf("（退出码 %d）", *r.ExitCode)
							}
							runParts = append(runParts, part)
						}
						b.WriteString("  最近运行：" + strings.Join(runParts, "；") + "\n")
					}
					b.WriteString(fmt.Sprintf("  可直接粘贴示例：请启动工作台里的「%s」（ID：%s）；查看详情：调用 get_item，参数 {\"id\":\"%s\"}\n", it.Name, it.ID, it.ID))
				}
			}
		}
	}
	b.WriteString("\n使用提示：不确定目录或条目时，先调用 workbench_guide 或 list_directories；启动前如出现多个同名候选，请先询问用户选择，不要自行猜测。\n")
	return b.String()
}
