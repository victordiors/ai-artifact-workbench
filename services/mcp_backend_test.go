package services

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"ai-artifact-workbench/internal/clients"
	"ai-artifact-workbench/internal/config"
	"ai-artifact-workbench/internal/credential"
	"ai-artifact-workbench/internal/mcpserver"
	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/store"
)

func parseUpdateIn(t *testing.T, raw string) mcpserver.UpdateItemIn {
	t.Helper()
	var in mcpserver.UpdateItemIn
	if err := json.Unmarshal([]byte(raw), &in); err != nil {
		t.Fatalf("解析 update_item 入参失败：%v", err)
	}
	return in
}

func lastActivity(t *testing.T, env *testEnv) model.ActivityEntry {
	t.Helper()
	snap := env.snapshot(t)
	if len(snap.Activities) == 0 {
		t.Fatalf("没有任何动态记录")
	}
	return snap.Activities[0]
}

func TestMcpDirectoriesAndQueries(t *testing.T) {
	env := newTestEnv(t)
	linked := t.TempDir()
	clientKey := "trae"

	// 多级路径创建（leaf 带关联目录）与已存在复用
	out, err := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{
		Path: "电商项目/后端/部署脚本", LinkedDirectoryPath: linked,
	}, clientKey)
	if err != nil {
		t.Fatalf("创建多级目录返回错误：%v", err)
	}
	if out.ErrorCode != "" || out.IsError || len(out.CreatedIDs) != 3 || out.AlreadyExisted {
		t.Fatalf("创建多级目录结果异常：%+v", out)
	}
	if out.Path != "电商项目/后端/部署脚本" {
		t.Fatalf("目录路径异常：%q", out.Path)
	}
	again, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "/电商项目/后端/部署脚本/"}, clientKey)
	if again.ErrorCode != "" || !again.AlreadyExisted || len(again.CreatedIDs) != 0 || again.DirectoryID != out.DirectoryID {
		t.Fatalf("已存在目录应复用：%+v", again)
	}
	// 显式调用 create_directory 应以 AI 身份记录活动
	snap := env.snapshot(t)
	aiDirActs := 0
	for _, a := range snap.Activities {
		if a.Actor == model.ActorAI && a.SourceClientKey == clientKey && strings.Contains(a.Summary, "由 AI 执行：创建了目录") {
			aiDirActs++
		}
	}
	if aiDirActs == 0 {
		t.Fatalf("create_directory 应以 AI 身份记录活动：%+v", snap.Activities)
	}
	// 再次用 MCP 显式创建已有父路径下的新目录 → AI 活动
	aiCreate, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "电商项目/运维"}, clientKey)
	if aiCreate.ErrorCode != "" || len(aiCreate.CreatedIDs) != 1 {
		t.Fatalf("AI 创建目录异常：%+v", aiCreate)
	}
	act := lastActivity(t, env)
	if act.Actor != model.ActorAI || act.SourceClientKey != clientKey || !strings.Contains(act.Summary, "由 AI 执行：") {
		t.Fatalf("AI 创建目录活动记录异常：%+v", act)
	}
	// 非法段名称指出第几段
	bad, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "电商项目/bad:name/子"}, clientKey)
	if bad.ErrorCode != "invalid_argument" || !strings.Contains(bad.Message, "第 2 段") {
		t.Fatalf("非法目录段提示异常：%+v", bad)
	}
	// parentId + name 创建
	folders, _ := env.svc.store.Folders()
	var rootID string
	for _, f := range folders {
		if f.Name == "电商项目" && f.DeletedAt == nil {
			rootID = f.ID
		}
	}
	byParent, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{ParentID: rootID, Name: "前端"}, clientKey)
	if byParent.ErrorCode != "" || byParent.Path != "电商项目/前端" {
		t.Fatalf("parentId+name 创建异常：%+v", byParent)
	}
	// 相对关联路径报错
	relLinked, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "电商项目/相对", LinkedDirectoryPath: "relative\\dir"}, clientKey)
	if relLinked.ErrorCode != "invalid_argument" || !strings.Contains(relLinked.Message, "绝对路径") {
		t.Fatalf("相对关联路径应拒绝：%+v", relLinked)
	}
	// 关联路径磁盘不存在只给 warning
	missingLinked := filepath.Join(t.TempDir(), "不存在目录")
	warnOut, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "电商项目/待建", LinkedDirectoryPath: missingLinked}, clientKey)
	if warnOut.ErrorCode != "" || len(warnOut.Warnings) == 0 || !strings.Contains(warnOut.Warnings[0], "不存在") {
		t.Fatalf("关联路径不存在应仅提醒：%+v", warnOut)
	}
	// 缺少 path 与 name
	empty, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{}, clientKey)
	if empty.ErrorCode != "invalid_argument" {
		t.Fatalf("缺少目录参数应报错：%+v", empty)
	}
	if err := env.svc.UpdateSettings(model.SettingsPatch{PromptExtra: strPtr("推送前先确认目录归属")}); err != nil {
		t.Fatalf("保存附加说明失败：%v", err)
	}

	// 准备产物：文件、命令、回收站记录
	f1 := filepath.Join(t.TempDir(), "报表工具.exe")
	_ = os.WriteFile(f1, []byte("fake"), 0o644)
	fileItem, err := env.svc.CreateItem(model.ItemInput{
		Name: "订单报表工具", Kind: strPtr(model.KindFile), FilePath: strPtr(f1),
		FolderID: &out.DirectoryID, Description: strPtr("生成每日订单报表"), Tags: []string{"报表", "财务"},
		Favorite: boolPtr(true), RunMode: strPtr(model.RunModeInApp),
	}, false)
	if err != nil {
		t.Fatalf("创建文件条目失败：%v", err)
	}
	cmdItem, err := env.svc.CreateItem(model.ItemInput{
		Name: "本地开发服务", Kind: strPtr(model.KindCommand), Command: strPtr("cmd /c SECRET_COMMAND_MARKER_XYZ"),
		FolderID: &out.DirectoryID, Description: strPtr("启动前端开发服务"), Tags: []string{"常用"}, Shell: strPtr(model.ShellCMD),
	}, false)
	if err != nil {
		t.Fatalf("创建命令条目失败：%v", err)
	}
	trashItem, err := env.svc.CreateItem(model.ItemInput{
		Name: "旧版部署", Kind: strPtr(model.KindCommand), Command: strPtr("echo old"),
		FolderID: &out.DirectoryID,
	}, false)
	if err != nil {
		t.Fatalf("创建待回收条目失败：%v", err)
	}
	if _, err := env.svc.TrashItems([]string{trashItem.Item.ID}); err != nil {
		t.Fatalf("移入回收站失败：%v", err)
	}

	// list_directories
	dirs, _ := env.mcp.ListDirectoriesForMcp(mcpserver.ListDirectoriesIn{})
	if len(dirs.Directories) != 6 {
		t.Fatalf("目录数量异常：%d %+v", len(dirs.Directories), dirs.Directories)
	}
	foundLeaf := false
	for _, d := range dirs.Directories {
		if d.Path == "电商项目/后端/部署脚本" {
			foundLeaf = true
			if d.LinkedDirectoryPath == nil || *d.LinkedDirectoryPath != linked {
				t.Fatalf("关联目录未返回：%+v", d)
			}
			if d.ItemCount == nil || *d.ItemCount != 2 {
				t.Fatalf("目录产物数量应为 2（不含回收站）：%+v", d)
			}
		}
	}
	if !foundLeaf {
		t.Fatalf("未找到叶子目录路径：%+v", dirs.Directories)
	}
	noCount := false
	dirsLite, _ := env.mcp.ListDirectoriesForMcp(mcpserver.ListDirectoriesIn{IncludeItemCount: &noCount, IncludeLinkedPath: &noCount})
	for _, d := range dirsLite.Directories {
		if d.ItemCount != nil || d.LinkedDirectoryPath != nil {
			t.Fatalf("关闭统计/关联路径后不应返回：%+v", d)
		}
	}

	// list_items：默认不返回 command 字段或命令原文
	itemsOut, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{})
	if itemsOut.Total != 2 || len(itemsOut.Items) != 2 {
		t.Fatalf("列表数量异常：%+v", itemsOut)
	}
	raw, _ := json.Marshal(itemsOut)
	if strings.Contains(string(raw), "SECRET_COMMAND_MARKER_XYZ") {
		t.Fatalf("list_items 不应返回命令原文：%s", raw)
	}
	var decodedList struct {
		Items []map[string]any `json:"items"`
	}
	if err := json.Unmarshal(raw, &decodedList); err != nil {
		t.Fatalf("解析 list_items JSON 失败：%v", err)
	}
	for _, itemMap := range decodedList.Items {
		if _, exists := itemMap["command"]; exists {
			t.Fatalf("list_items 不应返回 command 字段：%v", itemMap)
		}
	}
	for _, it := range itemsOut.Items {
		if it.Tags == nil {
			t.Fatalf("标签应为空数组而非 null：%+v", it)
		}
		if it.FolderPath != "电商项目/后端/部署脚本" {
			t.Fatalf("folderPath 异常：%+v", it)
		}
	}
	// 目录不存在返回空列表 + hint
	missingFolder, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{FolderPath: "不存在目录"})
	if missingFolder.Total != 0 || len(missingFolder.Items) != 0 || missingFolder.Hint == "" || missingFolder.ErrorCode != "" {
		t.Fatalf("目录不存在应返回空列表与提示：%+v", missingFolder)
	}
	// kind / favorite / tag 过滤
	kindFile := model.KindFile
	fileOnly, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{Kind: kindFile})
	if fileOnly.Total != 1 || fileOnly.Items[0].ID != fileItem.Item.ID {
		t.Fatalf("kind 过滤异常：%+v", fileOnly)
	}
	badKind, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{Kind: "bogus"})
	if badKind.ErrorCode != "invalid_argument" {
		t.Fatalf("非法 kind 应报错：%+v", badKind)
	}
	favOnly, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{FavoriteOnly: true})
	if favOnly.Total != 1 || favOnly.Items[0].ID != fileItem.Item.ID {
		t.Fatalf("收藏过滤异常：%+v", favOnly)
	}
	tagOut, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{Tag: "财务"})
	if tagOut.Total != 1 || tagOut.Items[0].ID != fileItem.Item.ID {
		t.Fatalf("标签过滤异常：%+v", tagOut)
	}
	// 模糊搜索权重：名称 > 标签 > 说明
	searchOut, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{Query: "报表"})
	if searchOut.Total != 1 {
		t.Fatalf("名称搜索应命中 1 项：%+v", searchOut)
	}
	// 名称“订单报表工具”和说明含“报表”的同名 query：造两个条目前后比较
	nameHit, _ := env.svc.CreateItem(model.ItemInput{
		Name: "服务看板", Kind: strPtr(model.KindCommand), Command: strPtr("echo 1"), FolderID: &out.DirectoryID,
	}, false)
	tagHit, _ := env.svc.CreateItem(model.ItemInput{
		Name: "辅助工具甲", Kind: strPtr(model.KindCommand), Command: strPtr("echo 2"), FolderID: &out.DirectoryID, Tags: []string{"看板"},
	}, false)
	descHit, _ := env.svc.CreateItem(model.ItemInput{
		Name: "辅助工具乙", Kind: strPtr(model.KindCommand), Command: strPtr("echo 3"), FolderID: &out.DirectoryID, Description: strPtr("包含看板关键字"),
	}, false)
	ranked, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{Query: "看板"})
	if ranked.Total != 3 {
		t.Fatalf("模糊搜索数量异常：%+v", ranked)
	}
	if ranked.Items[0].ID != nameHit.Item.ID || ranked.Items[1].ID != tagHit.Item.ID || ranked.Items[2].ID != descHit.Item.ID {
		t.Fatalf("模糊搜索权重顺序异常：%+v", ranked.Items)
	}
	// limit 默认 50 最大 200 及 offset
	limit := 500
	tooMany, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{Limit: &limit})
	if len(tooMany.Items) != tooMany.Total {
		t.Fatalf("limit 截断异常")
	}
	limit1 := 1
	offset1 := 1
	paged, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{Limit: &limit1, Offset: &offset1})
	if len(paged.Items) != 1 || paged.Total != tooMany.Total {
		t.Fatalf("分页异常：%+v", paged)
	}
	// 非递归目录过滤
	parentList, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{FolderPath: "电商项目", Recursive: false})
	if parentList.Total != 0 {
		t.Fatalf("非递归目录过滤应只含直接归属：%+v", parentList)
	}
	recursiveList, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{FolderPath: "电商项目", Recursive: true})
	if recursiveList.Total != 5 {
		t.Fatalf("递归目录过滤数量异常：%d", recursiveList.Total)
	}

	// get_item：按 id 返回完整详情（命令原文与掩码环境变量）
	cmdRes, _ := env.svc.UpdateItem(cmdItem.Item.ID, model.ItemPatch{Env: map[string]string{"API_TOKEN": "secret", "PORT": "5173"}})
	_ = cmdRes
	got, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdItem.Item.ID})
	if got.ErrorCode != "" || got.Item == nil || got.Item.Command != "cmd /c SECRET_COMMAND_MARKER_XYZ" {
		t.Fatalf("规范详情异常：%+v", got)
	}
	if got.Item.Env["API_TOKEN"] != model.MaskedValue || got.Item.Env["PORT"] != "5173" {
		t.Fatalf("环境变量脱敏异常：%+v", got.Item.Env)
	}
	if got.Item.FolderPath != "电商项目/后端/部署脚本" || got.Item.SourceClient != "manual" {
		t.Fatalf("详情附加字段异常：%+v", got.Item)
	}
	// 同名歧义：再建一个同名条目到另一目录
	dup, err := env.svc.CreateItem(model.ItemInput{
		Name: "订单报表工具", Kind: strPtr(model.KindCommand), Command: strPtr("echo dup"), FolderID: &rootID,
	}, false)
	if err != nil {
		t.Fatalf("创建同名条目失败：%v", err)
	}
	amb, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{Name: "订单报表工具"})
	if amb.ErrorCode != "ambiguous" || len(amb.Candidates) != 2 || amb.IsError != true {
		t.Fatalf("同名歧义应返回候选：%+v", amb)
	}
	scoped, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{Name: "订单报表工具", FolderPath: "电商项目/后端/部署脚本"})
	if scoped.ErrorCode != "" || scoped.Item == nil || scoped.Item.ID != fileItem.Item.ID {
		t.Fatalf("folderPath 限定查找异常：%+v", scoped)
	}
	// 0 个：相似候选最多 5 个 + 回收站记录默认不返回并提示
	for i := 0; i < 7; i++ {
		if _, err := env.svc.CreateItem(model.ItemInput{
			Name: "旧版部署" + strings.Repeat("甲", i+1), Kind: strPtr(model.KindCommand), Command: strPtr("echo x"),
			FolderID: &rootID,
		}, false); err != nil {
			t.Fatalf("创建相似条目失败：%v", err)
		}
	}
	notFound, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{Name: "旧版部署-不存在"})
	if notFound.ErrorCode != "not_found" || !strings.Contains(notFound.Message, "未找到") || len(notFound.Candidates) > 5 {
		t.Fatalf("未找到候选异常：%+v", notFound)
	}
	// 精确命中已删除记录应带 inTrash 候选提示
	trashHit, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{Name: "旧版部署"})
	if trashHit.ErrorCode != "not_found" || len(trashHit.Candidates) == 0 || !trashHit.Candidates[0].InTrash || !strings.Contains(trashHit.Message, "回收站") {
		t.Fatalf("回收站记录默认不应返回：%+v", trashHit)
	}
	// 相似候选最多 5 个且 inTrash 项优先
	similar, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{Name: "旧版"})
	if similar.ErrorCode != "not_found" || len(similar.Candidates) > 5 || len(similar.Candidates) == 0 {
		t.Fatalf("相似候选数量异常：%+v", similar)
	}
	hasTrash := false
	for _, c := range similar.Candidates {
		if c.InTrash {
			hasTrash = true
		}
	}
	if !hasTrash {
		t.Fatalf("相似候选应包含回收站记录标记：%+v", similar.Candidates)
	}
	_ = dup
}

func TestMcpPushItemContract(t *testing.T) {
	env := newTestEnv(t)
	clientKey := "trae"
	linked := t.TempDir()

	// 1) 命令类缺 name / name 是命令前缀 → name_required 精确提示
	noName, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{Kind: model.KindCommand, Command: "npm run dev"}, clientKey)
	if noName.ErrorCode != "name_required" || noName.NextStep != "请给这个命令起个简短中文名称（如「前端开发服务」）后重推" {
		t.Fatalf("缺名称提示异常：%+v", noName)
	}
	prefixName, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{Kind: model.KindCommand, Name: "npm", Command: "npm run dev"}, clientKey)
	if prefixName.ErrorCode != "name_required" || prefixName.NextStep != "请给这个命令起个简短中文名称（如「前端开发服务」）后重推" {
		t.Fatalf("命令前缀名称应拒绝：%+v", prefixName)
	}
	// 缺少 command / 非法 kind / 非法 shell / 非法 runMode
	noCmd, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{Kind: model.KindCommand, Name: "开发服务"}, clientKey)
	if noCmd.ErrorCode != "invalid_argument" {
		t.Fatalf("缺命令应报错：%+v", noCmd)
	}
	badKind, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{Kind: "bogus", Name: "x"}, clientKey)
	if badKind.ErrorCode != "invalid_argument" {
		t.Fatalf("非法 kind 应报错：%+v", badKind)
	}
	badShell, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{Kind: model.KindCommand, Name: "开发服务", Command: "echo 1", Shell: "bash"}, clientKey)
	if badShell.ErrorCode != "invalid_argument" {
		t.Fatalf("非法 shell 应报错：%+v", badShell)
	}
	badMode, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{Kind: model.KindCommand, Name: "开发服务", Command: "echo 1", RunMode: "detached"}, clientKey)
	if badMode.ErrorCode != "invalid_argument" {
		t.Fatalf("非法 runMode 应报错：%+v", badMode)
	}
	// 2) 文件相对路径无 workingDirectory → path_ambiguous
	relFile, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{Kind: model.KindFile, Name: "相对文件", FilePath: "sub\\app.exe"}, clientKey)
	if relFile.ErrorCode != "path_ambiguous" || !strings.Contains(relFile.Message, "相对路径") {
		t.Fatalf("相对路径应返回 path_ambiguous：%+v", relFile)
	}
	// 相对路径 + 绝对 workingDirectory → 拼接解析，文件不存在给出 warning
	relResolved, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindFile, Name: "相对文件", FilePath: `sub\app.exe`, WorkingDirectory: linked,
	}, clientKey)
	if relResolved.ErrorCode != "" || relResolved.ResolvedPath != filepath.Join(linked, "sub", "app.exe") {
		t.Fatalf("相对路径解析异常：%+v", relResolved)
	}
	hasMissingWarn := false
	for _, w := range relResolved.Warnings {
		if strings.Contains(w, "当前该文件路径尚不存在，请确认路径无误") {
			hasMissingWarn = true
		}
	}
	if !hasMissingWarn {
		t.Fatalf("文件不存在应给出提醒：%+v", relResolved.Warnings)
	}

	// 3) 显式 folderPath 不存在：autoCreateFolder 默认 true 逐级创建（用户身份活动）
	devCmd := "npm run dev"
	created, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "前端开发服务", Command: devCmd,
		FolderPath: "电商项目/前端开发", Description: "启动本地前端开发服务",
		Tags: []string{"开发", "前端"}, ExternalID: "ext-dev-1", ID: "should-ignore", Favorite: boolPtr(true),
		Source: "manual", SourceClientKey: "manual", LastLaunchedAt: func() *int64 { v := int64(1); return &v }(),
	}, clientKey)
	if created.ErrorCode != "" || created.Action != "created" || created.FolderPath != "电商项目/前端开发" || created.ItemID == "" {
		t.Fatalf("推送创建异常：%+v", created)
	}
	if created.Warnings == nil {
		t.Fatalf("warnings 应为空数组：%+v", created)
	}
	if created.ItemID == "should-ignore" {
		t.Fatalf("push_item 应忽略传入 id")
	}
	hasFallbackWarn := false
	for _, w := range created.Warnings {
		if strings.Contains(w, "未填写工作目录") {
			hasFallbackWarn = true
		}
	}
	if !hasFallbackWarn {
		t.Fatalf("未填工作目录应有兜底提醒：%+v", created.Warnings)
	}
	// 归属目录自动创建应以用户身份记活动；推送产物以 AI 身份记活动
	snap := env.snapshot(t)
	foundFolderAct, foundItemAct := false, false
	for _, a := range snap.Activities {
		if strings.Contains(a.Summary, "自动创建了目录「电商项目/前端开发」") && a.Actor == model.ActorMe {
			foundFolderAct = true
		}
		if a.Action == "push" && a.Actor == model.ActorAI && a.SourceClientKey == clientKey && strings.Contains(a.Summary, "前端开发服务") {
			foundItemAct = true
		}
	}
	if !foundFolderAct || !foundItemAct {
		t.Fatalf("推送活动身份记录异常：%+v", snap.Activities)
	}
	// 来源应为 mcp/trae，且忽略的 favorite 不应被设置
	pushed, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{Name: "前端开发服务"})
	if pushed.ErrorCode != "" || pushed.Item == nil || pushed.Item.SourceClient != clientKey || pushed.Item.Favorite {
		t.Fatalf("推送后来源或保留字段异常：%+v", pushed)
	}
	if pushed.Item.Command != devCmd || pushed.Item.AutoLaunch {
		t.Fatalf("推送字段异常：%+v", pushed.Item)
	}

	// 4) 同目录同命令更新；不同目录同命令允许新建
	updated, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "前端开发服务", Command: devCmd,
		FolderPath: "电商项目/前端开发", Description: "新的说明", Tags: []string{"已更新"},
		LaunchArguments: "--host", WorkingDirectory: linked,
	}, clientKey)
	if updated.ErrorCode != "" || updated.Action != "updated" || updated.ItemID != created.ItemID {
		t.Fatalf("同目录同命令应更新：%+v", updated)
	}
	otherFolder, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "前端开发服务副本", Command: devCmd, FolderPath: "电商项目",
	}, clientKey)
	if otherFolder.ErrorCode != "" || otherFolder.Action != "created" || otherFolder.ItemID == created.ItemID {
		t.Fatalf("不同目录同命令应允许新建：%+v", otherFolder)
	}
	// 同目录同名不同命令 → 按名称更新并提示
	sameName, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "前端开发服务副本", Command: "npm run build", FolderPath: "电商项目",
	}, clientKey)
	if sameName.ErrorCode != "" || sameName.Action != "updated" || sameName.ItemID != otherFolder.ItemID {
		t.Fatalf("同目录同名应更新：%+v", sameName)
	}
	foundNameHint := false
	for _, w := range sameName.Warnings {
		if strings.Contains(w, "按名称匹配更新了已有记录") {
			foundNameHint = true
		}
	}
	if !foundNameHint {
		t.Fatalf("按名称匹配更新应有提示：%+v", sameName.Warnings)
	}
	// 命令 + 工作目录不同的同命令推送应新建
	dir1, dir2 := t.TempDir(), t.TempDir()
	pathItem1, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "路径差异甲", Command: "echo path", FolderPath: "电商项目", WorkingDirectory: dir1,
	}, clientKey)
	if pathItem1.ErrorCode != "" || pathItem1.Action != "created" {
		t.Fatalf("准备路径差异条目失败：%+v", pathItem1)
	}
	pathItem2, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "路径差异乙", Command: "echo path", FolderPath: "电商项目", WorkingDirectory: dir2,
	}, clientKey)
	if pathItem2.ErrorCode != "" || pathItem2.Action != "created" || pathItem2.ItemID == pathItem1.ItemID {
		t.Fatalf("不同工作目录的同命令应新建：%+v", pathItem2)
	}
	// 同命令 + 同工作目录但不同名 → 按命令匹配更新既有（不新增）
	pathItemAgain, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "路径差异丙", Command: "  echo   path  ", FolderPath: "电商项目", WorkingDirectory: dir1,
	}, clientKey)
	if pathItemAgain.ErrorCode != "" || pathItemAgain.Action != "updated" || pathItemAgain.ItemID != pathItem1.ItemID {
		t.Fatalf("同命令同工作目录应更新既有：%+v", pathItemAgain)
	}
	// 同时命中既有命令与既有名称（指向不同条目）→ duplicate_conflict 并指向冲突项
	conflictA, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "冲突甲", Command: "echo conflict-one", FolderPath: "电商项目",
	}, clientKey)
	conflictB, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "冲突乙", Command: "echo conflict-two", FolderPath: "电商项目",
	}, clientKey)
	if conflictA.ErrorCode != "" || conflictB.ErrorCode != "" {
		t.Fatalf("准备冲突条目失败：%+v %+v", conflictA, conflictB)
	}
	conflictCmd, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "冲突甲", Command: "echo conflict-two", FolderPath: "电商项目",
	}, clientKey)
	if conflictCmd.ErrorCode != "duplicate_conflict" || len(conflictCmd.Candidates) != 1 || conflictCmd.Candidates[0].ID != conflictA.ItemID || !strings.Contains(conflictCmd.Message, conflictA.ItemID) {
		t.Fatalf("命令冲突应指向既有条目：%+v", conflictCmd)
	}

	// 5) externalId 同一来源客户端更新，忽略 source/favorite/lastLaunchedAt 等
	byExt, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "前端开发服务-外键更新", Command: devCmd,
		FolderPath: "电商项目/前端开发", ExternalID: "ext-dev-1",
	}, clientKey)
	if byExt.ErrorCode != "" || byExt.Action != "updated" || byExt.ItemID != created.ItemID {
		t.Fatalf("externalId 幂等更新失败：%+v", byExt)
	}
	// 其他客户端相同 externalId 不会命中旧记录（使用不同命令避免同目录同命令幂等命中）
	otherExt, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "其他客户端服务", Command: "echo codex-only",
		FolderPath: "电商项目/前端开发", ExternalID: "ext-dev-1",
	}, "codex")
	if otherExt.ErrorCode != "" || otherExt.ItemID == created.ItemID || otherExt.Action != "created" {
		t.Fatalf("不同客户端 externalId 不应更新旧记录：%+v", otherExt)
	}

	// 6) 文件推送：不存在允许并提醒；env 被忽略并提醒；同名同路径更新；同路径不同名拒绝
	filePath := filepath.Join(t.TempDir(), "deploy.bat")
	fileCreated, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindFile, Name: "部署脚本", FilePath: filePath, FolderPath: "电商项目/部署",
		Env: map[string]string{"A": "1"}, AutoCreateFolder: boolPtr(true),
	}, clientKey)
	if fileCreated.ErrorCode != "" || fileCreated.Action != "created" || fileCreated.FolderPath != "电商项目/部署" {
		t.Fatalf("文件推送失败：%+v", fileCreated)
	}
	missingWarn, envIgnoredWarn := false, false
	for _, w := range fileCreated.Warnings {
		if strings.Contains(w, "当前该文件路径尚不存在，请确认路径无误") {
			missingWarn = true
		}
		if strings.Contains(w, "文件类产物忽略传入的 env") {
			envIgnoredWarn = true
		}
	}
	if !missingWarn || !envIgnoredWarn {
		t.Fatalf("文件推送提醒缺失：%+v", fileCreated.Warnings)
	}
	// 创建文件后同名同路径更新
	if err := os.WriteFile(filePath, []byte("echo hi"), 0o644); err != nil {
		t.Fatalf("写文件失败：%v", err)
	}
	fileUpdated, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindFile, Name: "部署脚本", FilePath: filePath, FolderPath: "电商项目/部署",
		Description: "更新说明",
	}, clientKey)
	if fileUpdated.ErrorCode != "" || fileUpdated.Action != "updated" || fileUpdated.ItemID != fileCreated.ItemID {
		t.Fatalf("同路径同名文件应更新：%+v", fileUpdated)
	}
	// 已有其他目录时推送同文件：更新但不搬动并提醒
	otherDir, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "其他目录"}, clientKey)
	_ = otherDir
	fileOtherFolder, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindFile, Name: "部署脚本", FilePath: filePath, FolderPath: "其他目录",
	}, clientKey)
	if fileOtherFolder.ErrorCode != "" || fileOtherFolder.Action != "updated" || fileOtherFolder.FolderPath != "电商项目/部署" {
		t.Fatalf("已有目录时不应搬动：%+v", fileOtherFolder)
	}
	foundMismatchWarn := false
	for _, w := range fileOtherFolder.Warnings {
		if strings.Contains(w, "未搬动归属目录") {
			foundMismatchWarn = true
		}
	}
	if !foundMismatchWarn {
		t.Fatalf("目录不一致应提醒：%+v", fileOtherFolder.Warnings)
	}
	// 同路径不同名 → duplicate_conflict
	fileConflict, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindFile, Name: "另一个脚本", FilePath: filePath, FolderPath: "电商项目/部署",
	}, clientKey)
	if fileConflict.ErrorCode != "duplicate_conflict" || len(fileConflict.Candidates) != 1 || fileConflict.Candidates[0].ID != fileCreated.ItemID || !strings.Contains(fileConflict.Message, fileCreated.ItemID) {
		t.Fatalf("同路径不同名应拒绝覆盖并指向既有条目：%+v", fileConflict)
	}
	// 回收站同名同路径自动恢复并更新
	if _, err := env.svc.TrashItems([]string{fileCreated.ItemID}); err != nil {
		t.Fatalf("文件条目移入回收站失败：%v", err)
	}
	restoredPush, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindFile, Name: "部署脚本", FilePath: filePath, FolderPath: "电商项目/部署",
	}, clientKey)
	if restoredPush.ErrorCode != "" || restoredPush.Action != "updated" || restoredPush.ItemID != fileCreated.ItemID {
		t.Fatalf("回收站同路径同名应自动恢复更新：%+v", restoredPush)
	}
	foundRestoreWarn := false
	for _, w := range restoredPush.Warnings {
		if strings.Contains(w, "原记录在回收站中，已自动恢复并更新") {
			foundRestoreWarn = true
		}
	}
	if !foundRestoreWarn {
		t.Fatalf("自动恢复应有提醒：%+v", restoredPush.Warnings)
	}
	// 回收站同名同路径 + 传入不同名 → 拒绝
	if _, err := env.svc.TrashItems([]string{fileCreated.ItemID}); err != nil {
		t.Fatalf("再次移入回收站失败：%v", err)
	}
	trashConflict, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindFile, Name: "全新名称", FilePath: filePath, FolderPath: "电商项目/部署",
	}, clientKey)
	if trashConflict.ErrorCode != "duplicate_conflict" || len(trashConflict.Candidates) != 1 || !trashConflict.Candidates[0].InTrash {
		t.Fatalf("回收站同路径不同名应拒绝并标记 inTrash：%+v", trashConflict)
	}
	// autoCreateFolder=false 且目录不存在 → not_found
	noCreate, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "不自动建目录", Command: "echo z", FolderPath: "不存在/深层",
		AutoCreateFolder: boolPtr(false),
	}, clientKey)
	if noCreate.ErrorCode != "not_found" || noCreate.IsError != true {
		t.Fatalf("关闭自动建目录应报 not_found：%+v", noCreate)
	}
	// 不存在的 folderId → not_found
	unknownFolder, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "未知目录", Command: "echo z", FolderID: "missing-folder",
	}, clientKey)
	if unknownFolder.ErrorCode != "not_found" {
		t.Fatalf("未知目录应报 not_found：%+v", unknownFolder)
	}
	// 命令推送 env 保存并在 get_item 中脱敏
	envPush, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "带密钥服务", Command: "echo env", FolderPath: "电商项目",
		Env: map[string]string{"API_TOKEN": "secret-value", "PORT": "8080"}, WorkingDirectory: linked,
	}, clientKey)
	if envPush.ErrorCode != "" {
		t.Fatalf("带 env 推送失败：%+v", envPush)
	}
	envGot, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: envPush.ItemID})
	if envGot.Item.Env["API_TOKEN"] != model.MaskedValue || envGot.Item.Env["PORT"] != "8080" {
		t.Fatalf("推送 env 脱敏异常：%+v", envGot.Item.Env)
	}

	// 页面地址：推送时保存并规范化、不传保留原值、传新值更新、非法地址报错
	pagePush, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "带页面服务", Command: "echo web", FolderPath: "电商项目",
		PageURL: "127.0.0.1:5173",
	}, clientKey)
	if pagePush.ErrorCode != "" || pagePush.Action != "created" {
		t.Fatalf("带页面地址推送失败：%+v", pagePush)
	}
	pageGot, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: pagePush.ItemID})
	if pageGot.Item == nil || pageGot.Item.PageURL != "http://127.0.0.1:5173" {
		t.Fatalf("推送页面地址应规范化并返回：%+v", pageGot.Item)
	}
	listed, _ := env.mcp.ListItemsForMcp(mcpserver.ListItemsIn{Query: "带页面服务"})
	if listed.Total != 1 || listed.Items[0].PageURL != "http://127.0.0.1:5173" {
		t.Fatalf("list_items 应返回页面地址：%+v", listed)
	}
	pageKeep, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "带页面服务", Command: "echo web", FolderPath: "电商项目",
		Description: "更新说明但不传页面地址",
	}, clientKey)
	if pageKeep.ErrorCode != "" || pageKeep.Action != "updated" {
		t.Fatalf("不传 pageUrl 的推送更新失败：%+v", pageKeep)
	}
	pageGot, _ = env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: pagePush.ItemID})
	if pageGot.Item == nil || pageGot.Item.PageURL != "http://127.0.0.1:5173" {
		t.Fatalf("推送更新不传 pageUrl 应保留原值：%+v", pageGot.Item)
	}
	pageChange, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "带页面服务", Command: "echo web", FolderPath: "电商项目",
		PageURL: "https://example.com/app",
	}, clientKey)
	if pageChange.ErrorCode != "" || pageChange.Action != "updated" {
		t.Fatalf("推送更新页面地址失败：%+v", pageChange)
	}
	pageGot, _ = env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: pagePush.ItemID})
	if pageGot.Item == nil || pageGot.Item.PageURL != "https://example.com/app" {
		t.Fatalf("推送更新页面地址未生效：%+v", pageGot.Item)
	}
	pageBad, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindCommand, Name: "带页面服务", Command: "echo web", FolderPath: "电商项目",
		PageURL: "ftp://example.com/a",
	}, clientKey)
	if pageBad.ErrorCode != "invalid_argument" || !strings.Contains(pageBad.Message, "页面地址不合法") {
		t.Fatalf("非法页面地址推送应报 invalid_argument：%+v", pageBad)
	}
}

func TestMcpPushFileAutoIcon(t *testing.T) {
	env := newTestEnv(t)
	filePath := filepath.Join(t.TempDir(), "汇报材料.docx")
	if err := os.WriteFile(filePath, []byte("doc"), 0o644); err != nil {
		t.Fatalf("写测试文件失败：%v", err)
	}
	var extracted []string
	env.svc.deps.ExtractIcon = func(path string) (string, error) {
		extracted = append(extracted, path)
		return tinyPNGDataURL(), nil
	}
	out, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{Kind: model.KindFile, Name: "汇报材料", FilePath: filePath}, "trae")
	if out.ErrorCode != "" || out.Action != "created" || out.ItemID == "" {
		t.Fatalf("推送文件失败：%+v", out)
	}
	got, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: out.ItemID})
	if got.Item == nil || !strings.HasPrefix(got.Item.Icon, "data:image/png;base64,") {
		t.Fatalf("MCP 新推文件应返回系统原图标：%+v", got.Item)
	}
	if len(extracted) != 1 || extracted[0] != filePath {
		t.Fatalf("MCP 新推文件应提取图标：%+v", extracted)
	}
	again, _ := env.mcp.PushItemForMcp(mcpserver.PushItemIn{
		Kind: model.KindFile, Name: "汇报材料", FilePath: filePath, Description: "更新说明",
	}, "trae")
	if again.ErrorCode != "" || again.Action != "updated" || len(extracted) != 1 {
		t.Fatalf("重复推送不应重新提取图标：%+v extracted=%+v", again, extracted)
	}
	gotAgain, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: out.ItemID})
	if gotAgain.Item == nil || gotAgain.Item.Icon != got.Item.Icon {
		t.Fatalf("重复推送不应覆盖已有图标：%+v", gotAgain.Item)
	}
}

func TestMcpUpdateItemContract(t *testing.T) {
	env := newTestEnv(t)
	clientKey := "codex"
	folderA, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "目录A"}, clientKey)
	folderB, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "目录B"}, clientKey)

	// 准备命令产物（含环境变量）、同目录同名产物
	cmdRes, err := env.svc.CreateItem(model.ItemInput{
		Name: "服务甲", Kind: strPtr(model.KindCommand), Command: strPtr("echo A"), FolderID: &folderA.DirectoryID,
		Description: strPtr("说明"), Tags: []string{"标签1", "标签2"}, Env: map[string]string{"API_TOKEN": "secret-keep", "MODE": "dev"},
		Shell: strPtr(model.ShellCMD), RunMode: strPtr(model.RunModeInApp), LaunchArguments: strPtr("--port 8080"),
	}, false)
	if err != nil {
		t.Fatalf("准备产物失败：%v", err)
	}
	dupRes, _ := env.svc.CreateItem(model.ItemInput{
		Name: "服务乙", Kind: strPtr(model.KindCommand), Command: strPtr("echo B"), FolderID: &folderA.DirectoryID,
	}, false)
	filePath := filepath.Join(t.TempDir(), "note.txt")
	_ = os.WriteFile(filePath, []byte("x"), 0o644)
	fileRes, _ := env.svc.CreateItem(model.ItemInput{
		Name: "笔记文件", Kind: strPtr(model.KindFile), FilePath: strPtr(filePath), FolderID: &folderA.DirectoryID,
		Icon: strPtr("file-text"), IconColor: strPtr("blue"),
	}, false)
	trashRes, _ := env.svc.CreateItem(model.ItemInput{
		Name: "已删除项", Kind: strPtr(model.KindCommand), Command: strPtr("echo T"), FolderID: &folderA.DirectoryID,
	}, false)
	if _, err := env.svc.TrashItems([]string{trashRes.Item.ID}); err != nil {
		t.Fatalf("移入回收站失败：%v", err)
	}

	// 缺少 id
	noID, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"description":"x"}`), clientKey)
	if noID.ErrorCode != "invalid_argument" || !noID.IsError {
		t.Fatalf("缺 id 应报 invalid_argument 工具错误：%+v", noID)
	}
	// 不存在的 id
	unknown, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"no-such-id","description":"x"}`), clientKey)
	if unknown.ErrorCode != "not_found" {
		t.Fatalf("未知 id 应报 not_found：%+v", unknown)
	}
	// 回收站记录不可改，返回 inTrash 候选
	trashed, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+trashRes.Item.ID+`","description":"x"}`), clientKey)
	if trashed.ErrorCode != "not_found" || len(trashed.Candidates) != 1 || !trashed.Candidates[0].InTrash {
		t.Fatalf("回收站记录更新应报 not_found 并标记 inTrash：%+v", trashed)
	}
	// 显式清空说明、标签、图标与颜色复位
	cleared, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","description":"","tags":[],"icon":"","color":""}`), clientKey)
	if cleared.ErrorCode != "" {
		t.Fatalf("显式置空失败：%+v", cleared)
	}
	gotAfterClear, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if gotAfterClear.Item.Description != "" || len(gotAfterClear.Item.Tags) != 0 || gotAfterClear.Item.Tags == nil {
		t.Fatalf("显式置空未生效：%+v", gotAfterClear.Item)
	}
	// 未传字段保持原值
	keep, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","launchArguments":"--port 9090"}`), clientKey)
	if keep.ErrorCode != "" || len(keep.UpdatedFields) != 1 || keep.UpdatedFields[0] != "launchArguments" {
		t.Fatalf("增量字段更新异常：%+v", keep)
	}
	gotKeep, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if gotKeep.Item.Command != "echo A" || gotKeep.Item.LaunchArguments != "--port 9090" || gotKeep.Item.Env["MODE"] != "dev" {
		t.Fatalf("未传字段被意外修改：cmd=%q args=%q mode=%q item=%+v", gotKeep.Item.Command, gotKeep.Item.LaunchArguments, gotKeep.Item.Env["MODE"], gotKeep.Item)
	}
	// name 显式置空报错
	emptyName, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","name":"  "}`), clientKey)
	if emptyName.ErrorCode != "invalid_argument" {
		t.Fatalf("空名称应报错：%+v", emptyName)
	}
	// env 整体替换：掩码值保留原值；空对象/ null 清空
	envUpdate, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","env":{"API_TOKEN":"••••••","NEW_KEY":"v2"}}`), clientKey)
	if envUpdate.ErrorCode != "" {
		t.Fatalf("env 整体替换失败：%+v", envUpdate)
	}
	rawDetail, _ := env.svc.GetItemDetail(cmdRes.Item.ID)
	if rawDetail.Env["API_TOKEN"] != "secret-keep" || rawDetail.Env["NEW_KEY"] != "v2" || rawDetail.Env["MODE"] != "" {
		t.Fatalf("env 整体替换或掩码保留异常：%+v", rawDetail.Env)
	}
	envClear, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","env":{}}`), clientKey)
	if envClear.ErrorCode != "" {
		t.Fatalf("空对象清空 env 失败：%+v", envClear)
	}
	rawDetail, _ = env.svc.GetItemDetail(cmdRes.Item.ID)
	if len(rawDetail.Env) != 0 {
		t.Fatalf("env 空对象未清空：%+v", rawDetail.Env)
	}
	_, _ = env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","env":{"API_TOKEN":"again"}}`), clientKey)
	envNull, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","env":null}`), clientKey)
	if envNull.ErrorCode != "" {
		t.Fatalf("null 清空 env 失败：%+v", envNull)
	}
	rawDetail, _ = env.svc.GetItemDetail(cmdRes.Item.ID)
	if len(rawDetail.Env) != 0 {
		t.Fatalf("env null 未清空：%+v", rawDetail.Env)
	}
	// 同名冲突：改名为服务乙 → duplicate_conflict 带既有 id
	renameConflict, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","name":"服务乙"}`), clientKey)
	if renameConflict.ErrorCode != "duplicate_conflict" || len(renameConflict.Candidates) != 1 || renameConflict.Candidates[0].ID != dupRes.Item.ID || !strings.Contains(renameConflict.Message, dupRes.Item.ID) {
		t.Fatalf("改名冲突处理异常：%+v", renameConflict)
	}
	// 同名冲突：移动到目录 B 前先建同名条目在 B
	sameNameB, _ := env.svc.CreateItem(model.ItemInput{
		Name: "服务甲", Kind: strPtr(model.KindCommand), Command: strPtr("echo B2"), FolderID: &folderB.DirectoryID,
	}, false)
	moveConflict, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","folderId":"`+folderB.DirectoryID+`"}`), clientKey)
	if moveConflict.ErrorCode != "duplicate_conflict" || moveConflict.Candidates[0].ID != sameNameB.Item.ID {
		t.Fatalf("移动同名冲突处理异常：%+v", moveConflict)
	}
	// 改掉目录 B 中冲突条目的名称，便于后续验证 folderPath 正常移动
	if _, err := env.svc.UpdateItem(sameNameB.Item.ID, model.ItemPatch{Name: strPtr("服务B-独占")}); err != nil {
		t.Fatalf("修改冲突条目名称失败：%v", err)
	}
	// 移动到不存在的目录 / folderPath 不存在
	missingFolder, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","folderId":"missing"}`), clientKey)
	if missingFolder.ErrorCode != "not_found" {
		t.Fatalf("移动到不存在目录应 not_found：%+v", missingFolder)
	}
	missingPath, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","folderPath":"不存在/目录"}`), clientKey)
	if missingPath.ErrorCode != "not_found" {
		t.Fatalf("folderPath 不存在应 not_found：%+v", missingPath)
	}
	// folderId 为 null / 空字符串 → 回根目录；不传保持
	rooted, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","folderId":null}`), clientKey)
	if rooted.ErrorCode != "" {
		t.Fatalf("folderId:null 回根失败：%+v", rooted)
	}
	gotRoot, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if gotRoot.Item.FolderID != nil || gotRoot.Item.FolderPath != "" {
		t.Fatalf("回根后详情异常：%+v", gotRoot.Item)
	}
	_, _ = env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","folderId":"`+folderA.DirectoryID+`"}`), clientKey)
	rootedPath, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","folderPath":""}`), clientKey)
	if rootedPath.ErrorCode != "" {
		t.Fatalf("folderPath 空字符串回根失败：%+v", rootedPath)
	}
	// folderPath 移动
	movedPath, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","folderPath":"目录B"}`), clientKey)
	if movedPath.ErrorCode != "" {
		t.Fatalf("folderPath 移动失败：%+v", movedPath)
	}
	gotMoved, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if gotMoved.Item.FolderPath != "目录B" {
		t.Fatalf("folderPath 移动未生效：%+v", gotMoved.Item)
	}
	// 文件类不能改 command；命令类不能改 filePath
	filePatchCmd, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+fileRes.Item.ID+`","command":"echo x"}`), clientKey)
	if filePatchCmd.ErrorCode != "invalid_argument" {
		t.Fatalf("文件类修改 command 应报错：%+v", filePatchCmd)
	}
	cmdPatchFile, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","filePath":"C:\\x\\y.txt"}`), clientKey)
	if cmdPatchFile.ErrorCode != "invalid_argument" {
		t.Fatalf("命令类修改 filePath 应报错：%+v", cmdPatchFile)
	}
	// 文件改名、改路径冲突（与自身同路径不冲突）
	renameOk, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+fileRes.Item.ID+`","name":"笔记文件-新"}`), clientKey)
	if renameOk.ErrorCode != "" {
		t.Fatalf("文件改名失败：%+v", renameOk)
	}
	selfPath, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+fileRes.Item.ID+`","filePath":"`+strings.ReplaceAll(filePath, `\`, `\\`)+`"}`), clientKey)
	if selfPath.ErrorCode != "" {
		t.Fatalf("自身同路径更新不应冲突：%+v", selfPath)
	}
	// favorite / autoLaunch / delay 校验
	flags, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","favorite":true,"autoLaunch":true,"autoLaunchDelaySeconds":25,"allowConcurrent":true,"shell":"powershell","runMode":"external_window"}`), clientKey)
	if flags.ErrorCode != "" {
		t.Fatalf("布尔与枚举字段更新失败：%+v", flags)
	}
	gotFlags, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if !gotFlags.Item.Favorite || !gotFlags.Item.AutoLaunch || gotFlags.Item.AutoLaunchDelaySeconds != 25 || !gotFlags.Item.AllowConcurrent || gotFlags.Item.RunMode != model.RunModeExternal || gotFlags.Item.Shell != model.ShellPowerShell {
		t.Fatalf("布尔与枚举字段未生效：%+v", gotFlags.Item)
	}
	badDelay, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","autoLaunchDelaySeconds":999}`), clientKey)
	if badDelay.ErrorCode != "invalid_argument" {
		t.Fatalf("非法延迟应报错：%+v", badDelay)
	}
	badMode, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","runMode":"bad"}`), clientKey)
	if badMode.ErrorCode != "invalid_argument" {
		t.Fatalf("非法运行方式应报错：%+v", badMode)
	}
	// 页面地址：设置并规范化、非法值拒绝、未传保持、空字符串清空
	pageSet, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","pageUrl":"127.0.0.1:5173"}`), clientKey)
	if pageSet.ErrorCode != "" || len(pageSet.UpdatedFields) != 1 || pageSet.UpdatedFields[0] != "pageUrl" {
		t.Fatalf("页面地址更新异常：%+v", pageSet)
	}
	gotPage, _ := env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if gotPage.Item == nil || gotPage.Item.PageURL != "http://127.0.0.1:5173" {
		t.Fatalf("页面地址未规范化保存：%+v", gotPage.Item)
	}
	pageBad, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","pageUrl":"javascript:alert(1)"}`), clientKey)
	if pageBad.ErrorCode != "invalid_argument" || !strings.Contains(pageBad.Message, "页面地址不合法") {
		t.Fatalf("非法页面地址更新应报错：%+v", pageBad)
	}
	gotPage, _ = env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if gotPage.Item == nil || gotPage.Item.PageURL != "http://127.0.0.1:5173" {
		t.Fatalf("非法更新后页面地址应保持：%+v", gotPage.Item)
	}
	keepPage, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","description":"仅改说明"}`), clientKey)
	if keepPage.ErrorCode != "" {
		t.Fatalf("未传 pageUrl 更新失败：%+v", keepPage)
	}
	gotPage, _ = env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if gotPage.Item == nil || gotPage.Item.PageURL != "http://127.0.0.1:5173" {
		t.Fatalf("未传 pageUrl 应保持原值：%+v", gotPage.Item)
	}
	pageClear, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`","pageUrl":""}`), clientKey)
	if pageClear.ErrorCode != "" || len(pageClear.UpdatedFields) != 1 || pageClear.UpdatedFields[0] != "pageUrl" {
		t.Fatalf("清空页面地址失败：%+v", pageClear)
	}
	gotPage, _ = env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdRes.Item.ID})
	if gotPage.Item == nil || gotPage.Item.PageURL != "" {
		t.Fatalf("空字符串应清空页面地址：%+v", gotPage.Item)
	}
	// 无字段修改：不报错，updatedFields 为空数组
	noop, _ := env.mcp.UpdateItemForMcp(parseUpdateIn(t, `{"id":"`+cmdRes.Item.ID+`"}`), clientKey)
	if noop.ErrorCode != "" || len(noop.UpdatedFields) != 0 || noop.UpdatedFields == nil {
		t.Fatalf("无字段更新应返回空数组：%+v", noop)
	}
	// 更新活动应记录为 AI
	hasAIEdit := false
	for _, a := range env.snapshot(t).Activities {
		if a.Action == "edit" && a.Actor == model.ActorAI && a.SourceClientKey == clientKey && a.TargetID != nil && *a.TargetID == cmdRes.Item.ID {
			hasAIEdit = true
		}
	}
	if !hasAIEdit {
		t.Fatalf("update_item 应以 AI 身份记录活动")
	}
	_ = clients.TargetCodex
}

func TestMcpTrashRestoreAndGuide(t *testing.T) {
	env := newTestEnv(t)
	clientKey := "trae"
	// 目录结构：项目/子目录 + 两个条目
	dirOut, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "项目/子目录"}, clientKey)
	rootOut, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "项目"}, clientKey)
	cmdA, _ := env.svc.CreateItem(model.ItemInput{
		Name: "条目一", Kind: strPtr(model.KindCommand), Command: strPtr("echo 1"), FolderID: &dirOut.DirectoryID,
	}, false)
	cmdB, _ := env.svc.CreateItem(model.ItemInput{
		Name: "条目二", Kind: strPtr(model.KindCommand), Command: strPtr("echo 2"), FolderID: &dirOut.DirectoryID,
	}, false)
	fileC := filepath.Join(t.TempDir(), "existing.txt")
	_ = os.WriteFile(fileC, []byte("ok"), 0o644)
	fileItem, _ := env.svc.CreateItem(model.ItemInput{
		Name: "文件条目", Kind: strPtr(model.KindFile), FilePath: strPtr(fileC), FolderID: &dirOut.DirectoryID,
	}, false)
	// 缺少 ID
	invalid, _ := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{}, clientKey)
	if invalid.ErrorCode != "invalid_argument" {
		t.Fatalf("缺少 ID 应报错：%+v", invalid)
	}
	// 未知 ID
	unknown, _ := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{ItemIDs: []string{"nope"}}, clientKey)
	if unknown.ErrorCode != "not_found" {
		t.Fatalf("未知 ID 应报错：%+v", unknown)
	}
	// 目录 + 条目同批次软删
	trashed, _ := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{
		ItemIDs: []string{fileItem.Item.ID}, FolderIDs: []string{dirOut.DirectoryID}, Reason: "整理归档",
	}, clientKey)
	if trashed.ErrorCode != "" || trashed.TrashedItemCount != 3 || trashed.TrashedFolderCount != 1 || trashed.DeletionBatchID == "" {
		t.Fatalf("软删批次结果异常：%+v", trashed)
	}
	act := lastActivity(t, env)
	if act.Actor != model.ActorAI || !strings.Contains(act.Summary, "由 AI 执行：") || !strings.Contains(act.Summary, "整理归档") {
		t.Fatalf("软删活动记录异常：%+v", act)
	}
	// 幂等：再次移入返回 0 且保留批次号
	idem, _ := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{ItemIDs: []string{cmdB.Item.ID}}, clientKey)
	if idem.ErrorCode != "" || idem.TrashedItemCount != 0 || idem.TrashedFolderCount != 0 || idem.DeletionBatchID != trashed.DeletionBatchID {
		t.Fatalf("重复移入应幂等成功：%+v", idem)
	}
	// 恢复前制造冲突：根目录已有同名目录“子目录”与同名条目“条目一”，使恢复时自动改名/回根
	otherRoot, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "子目录"}, clientKey)
	_ = otherRoot
	// 根目录下同名目录存在，但被删除目录原父级是“项目”（活动），且恢复后同级无冲突；要触发重名，先在“项目”下创建同名子目录
	// 由于“项目”活动，其下原“子目录”被删除；先建一个新的“子目录”于“项目”下
	conflictDir, err := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "项目/子目录"}, clientKey)
	if err != nil {
		t.Fatalf("创建冲突目录失败：%v", err)
	}
	if conflictDir.AlreadyExisted {
		t.Fatalf("应创建新的冲突目录")
	}
	// 恢复需至少一组 ID
	rsInvalid, _ := env.mcp.RestoreFromTrashForMcp(mcpserver.RestoreFromTrashIn{}, clientKey)
	if rsInvalid.ErrorCode != "invalid_argument" {
		t.Fatalf("恢复缺少 ID 应报错：%+v", rsInvalid)
	}
	rsUnknown, _ := env.mcp.RestoreFromTrashForMcp(mcpserver.RestoreFromTrashIn{DeletionBatchID: "batch-none"}, clientKey)
	if rsUnknown.ErrorCode != "not_found" {
		t.Fatalf("恢复未知批次应报错：%+v", rsUnknown)
	}
	// 按批次恢复：目录同级重名自动改名并给警告，条目恢复 3 个
	restored, _ := env.mcp.RestoreFromTrashForMcp(mcpserver.RestoreFromTrashIn{DeletionBatchID: trashed.DeletionBatchID}, clientKey)
	if restored.ErrorCode != "" || restored.RestoredItemCount != 3 || restored.RestoredFolderCount != 1 {
		t.Fatalf("恢复批次结果异常：%+v", restored)
	}
	if len(restored.Warnings) == 0 {
		t.Fatalf("同级重名恢复应给出 warnings：%+v", restored)
	}
	hasRename := false
	for _, w := range restored.Warnings {
		if strings.Contains(w, "改名为") {
			hasRename = true
		}
	}
	if !hasRename {
		t.Fatalf("恢复警告应包含自动改名：%+v", restored.Warnings)
	}
	// 恢复后详情正常，且文件未受影响
	if _, err := os.Stat(fileC); err != nil {
		t.Fatalf("回收站操作不应影响磁盘文件：%v", err)
	}
	_, _ = env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdA.Item.ID})
	_, _ = env.mcp.GetItemForMcp(mcpserver.GetItemIn{ID: cmdB.Item.ID})
	// 再次恢复活动记录 → 幂等成功 0
	againRestore, _ := env.mcp.RestoreFromTrashForMcp(mcpserver.RestoreFromTrashIn{ItemIDs: []string{cmdA.Item.ID}}, clientKey)
	if againRestore.ErrorCode != "" || againRestore.RestoredItemCount != 0 || againRestore.RestoredFolderCount != 0 {
		t.Fatalf("恢复活动记录应幂等：%+v", againRestore)
	}
	// 父目录缺失回根：先删根目录“项目”子树得到批次，再把“项目”彻底移除？实际上删除目录就会恢复原父级；构造：删除子目录 old → 删除父目录并彻底移除父目录 → 恢复子目录会回根
	// 新建独立场景
	pDir, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "父目录"}, clientKey)
	cDir, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "父目录/子目录"}, clientKey)
	trashedParent, _ := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{FolderIDs: []string{pDir.DirectoryID}}, clientKey)
	if trashedParent.TrashedFolderCount != 2 {
		t.Fatalf("父目录删除数量异常：%+v", trashedParent)
	}
	// 先只恢复子目录（不恢复父目录）？同批次 expand 会自动展开恢复父目录，无法孤立；改为删除父目录后恢复父目录再改名父目录，无法保持子目录独立。
	// 用单独删除子目录的方式：恢复子目录前把父目录彻底移除（子目录已在回收站，不在父目录批次里）
	subOnly, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "独立父/子"}, clientKey)
	// 找到独立父 ID，然后删除子
	folders, _ := env.svc.store.Folders()
	var independentParentID, independentChildID string
	_ = cDir
	for _, f := range folders {
		if f.DeletedAt != nil {
			continue
		}
		if f.Name == "独立父" {
			independentParentID = f.ID
			// 找子
			for _, sub := range folders {
				if sub.ParentID != nil && *sub.ParentID == f.ID && sub.DeletedAt == nil {
					independentChildID = sub.ID
				}
			}
		}
	}
	_ = subOnly
	trashChild, _ := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{FolderIDs: []string{independentChildID}}, clientKey)
	if trashChild.TrashedFolderCount != 1 {
		t.Fatalf("子目录删除失败：%+v", trashChild)
	}
	// 彻底清理父目录批次（连同父目录）
	if err := env.svc.PurgeTrashEntries([]string{trashedParent.DeletionBatchID}); err != nil {
		t.Fatalf("彻底清理父目录失败：%v", err)
	}
	// 彻底移除独立父目录：单独删除再清理
	if _, err := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{FolderIDs: []string{independentParentID}}, clientKey); err != nil {
		t.Fatalf("删除独立父失败：%v", err)
	}
	if err := env.svc.ClearTrash(); err != nil {
		// ClearTrash 会把待恢复的子目录一并清掉，所以此场景改为用 Purge 精确清理父目录批次
		t.Fatalf("清空回收站失败：%v", err)
	}
	// 上面 ClearTrash 已清掉所有回收站记录；重新构造父目录缺失回根场景：
	// 1) 建 父2/子2，仅删除子2；2) 删除父2；3) 仅彻底清理父2所在批次（不包含子2）；4) 恢复子2 → 父缺失回根
	_, _ = env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "父2/子2"}, clientKey)
	folders, _ = env.svc.store.Folders()
	var parent2ID, child2ID string
	for _, f := range folders {
		if f.DeletedAt == nil && f.Name == "父2" {
			parent2ID = f.ID
			for _, sub := range folders {
				if sub.DeletedAt == nil && sub.ParentID != nil && *sub.ParentID == f.ID {
					child2ID = sub.ID
				}
			}
		}
	}
	trashChild2, _ := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{FolderIDs: []string{child2ID}}, clientKey)
	trashParent2, _ := env.mcp.MoveToTrashForMcp(mcpserver.MoveToTrashIn{FolderIDs: []string{parent2ID}}, clientKey)
	if trashChild2.TrashedFolderCount != 1 || trashParent2.TrashedFolderCount != 1 {
		t.Fatalf("构造父缺失场景失败：%+v %+v", trashChild2, trashParent2)
	}
	if err := env.svc.PurgeTrashEntries([]string{trashParent2.DeletionBatchID}); err != nil {
		t.Fatalf("彻底清理父2失败：%v", err)
	}
	restoreOrphan, _ := env.mcp.RestoreFromTrashForMcp(mcpserver.RestoreFromTrashIn{DeletionBatchID: trashChild2.DeletionBatchID}, clientKey)
	if restoreOrphan.ErrorCode != "" || restoreOrphan.RestoredFolderCount != 1 || len(restoreOrphan.Warnings) == 0 {
		t.Fatalf("父目录缺失恢复异常：%+v", restoreOrphan)
	}
	movedRootWarn := false
	for _, w := range restoreOrphan.Warnings {
		if strings.Contains(w, "父目录") && strings.Contains(w, "根级") {
			movedRootWarn = true
		}
	}
	if !movedRootWarn {
		t.Fatalf("父缺失回根应有警告：%+v", restoreOrphan.Warnings)
	}

	// guide snapshot 结构：目录计数、条目存在性、最近运行、PromptExtra
	if err := env.svc.UpdateSettings(model.SettingsPatch{PromptExtra: strPtr("请保持名称简短")}); err != nil {
		t.Fatalf("保存附加说明失败：%v", err)
	}
	// 让文件条目不存在
	_ = os.Remove(fileC)
	launchCmd, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: cmdA.Item.ID, WaitSeconds: intPtr(5)}, clientKey)
	if launchCmd.ErrorCode != "" || launchCmd.Status != model.StatusExited {
		t.Fatalf("准备运行历史失败：%+v", launchCmd)
	}
	guide, err := env.mcp.GuideSnapshot()
	if err != nil {
		t.Fatalf("生成指南快照失败：%v", err)
	}
	if guide.PromptExtra != "请保持名称简短" || len(guide.Directories) == 0 || len(guide.Items) == 0 {
		t.Fatalf("指南快照内容异常：%+v", guide)
	}
	foundFile, foundCmd := false, false
	for _, it := range guide.Items {
		if it.ID == fileItem.Item.ID {
			foundFile = true
			if it.Exists {
				t.Fatalf("已删除磁盘文件的条目 exists 应为 false：%+v", it)
			}
		}
		if it.ID == cmdA.Item.ID {
			foundCmd = true
			if len(it.LastRuns) == 0 || it.LastRuns[0].Status == "" {
				t.Fatalf("条目最近运行快照缺失：%+v", it)
			}
			if it.Tags == nil {
				t.Fatalf("指南条目标签应为数组：%+v", it)
			}
		}
	}
	if !foundFile || !foundCmd {
		t.Fatalf("指南快照缺少条目")
	}
	// PromptExtra 缓存随设置更新
	if env.mcp.PromptExtra() != "请保持名称简短" {
		t.Fatalf("PromptExtra 未同步")
	}
	_ = rootOut
}

func intPtr(v int) *int { return &v }

func TestMcpLaunchStatusStopContract(t *testing.T) {
	env := newTestEnv(t)
	clientKey := "codex"
	workDir := t.TempDir()
	// 同名歧义：不同目录下允许同名条目
	ambDirA, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "歧义甲"}, clientKey)
	ambDirB, _ := env.mcp.CreateDirectoryForMcp(mcpserver.CreateDirectoryIn{Path: "歧义乙"}, clientKey)
	if _, err := env.svc.CreateItem(model.ItemInput{Name: "歧义任务", Kind: strPtr(model.KindCommand), Command: strPtr("echo 1"), WorkDir: &workDir, FolderID: &ambDirA.DirectoryID}, false); err != nil {
		t.Fatalf("创建歧义条目甲失败：%v", err)
	}
	if _, err := env.svc.CreateItem(model.ItemInput{Name: "歧义任务", Kind: strPtr(model.KindCommand), Command: strPtr("echo 2"), WorkDir: &workDir, FolderID: &ambDirB.DirectoryID}, false); err != nil {
		t.Fatalf("创建歧义条目乙失败：%v", err)
	}
	amb, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{Name: "歧义任务"}, clientKey)
	if amb.ErrorCode != "ambiguous" || len(amb.Candidates) != 2 || amb.TailOutput == nil {
		t.Fatalf("启动同名歧义异常：%+v", amb)
	}
	// 文件失效
	missingFile := filepath.Join(t.TempDir(), "missing.exe")
	missingItem, _ := env.svc.CreateItem(model.ItemInput{
		Name: "失效文件", Kind: strPtr(model.KindFile), FilePath: strPtr(missingFile), WorkDir: &workDir,
	}, false)
	missingOut, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: missingItem.Item.ID}, clientKey)
	if missingOut.ErrorCode != "path_missing" || !missingOut.IsError || missingOut.TailOutput == nil || missingOut.ItemID != missingItem.Item.ID {
		t.Fatalf("文件失效启动异常：%+v", missingOut)
	}
	// 短命令成功（waitSeconds 范围与 tailLines）
	okCmd, _ := env.svc.CreateItem(model.ItemInput{
		Name: "回声任务", Kind: strPtr(model.KindCommand), Command: strPtr("echo hello-mcp"), WorkDir: &workDir,
		RunMode: strPtr(model.RunModeInApp),
	}, false)
	okOut, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: okCmd.Item.ID, WaitSeconds: intPtr(30), TailLines: intPtr(10)}, clientKey)
	if okOut.ErrorCode != "" || okOut.Status != model.StatusExited || okOut.ExitCode == nil || *okOut.ExitCode != 0 || okOut.RunID == "" {
		t.Fatalf("短命令启动异常：%+v", okOut)
	}
	hasHello := false
	for _, line := range okOut.TailOutput {
		if strings.Contains(line, "hello-mcp") {
			hasHello = true
		}
	}
	if !hasHello {
		t.Fatalf("未返回尾部输出：%+v", okOut.TailOutput)
	}
	// 活动记录为 AI 启动
	foundAILaunch := false
	for _, a := range env.snapshot(t).Activities {
		if a.Action == "launch" && a.Actor == model.ActorAI && a.SourceClientKey == clientKey && strings.HasPrefix(a.Summary, "由 AI 执行：") {
			foundAILaunch = true
		}
	}
	if !foundAILaunch {
		t.Fatalf("AI 启动未记录活动")
	}
	// 非零退出码
	failCmd, _ := env.svc.CreateItem(model.ItemInput{
		Name: "失败任务", Kind: strPtr(model.KindCommand), Command: strPtr("exit 3"), WorkDir: &workDir,
	}, false)
	failOut, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: failCmd.Item.ID, WaitSeconds: intPtr(5)}, clientKey)
	if failOut.ErrorCode != "command_failed" || !failOut.IsError || failOut.Status != model.StatusExited || failOut.ExitCode == nil || *failOut.ExitCode != 3 {
		t.Fatalf("非零退出码处理异常：%+v", failOut)
	}
	// Python 解释器缺失
	pyFile := filepath.Join(t.TempDir(), "script.py")
	_ = os.WriteFile(pyFile, []byte("print('x')"), 0o644)
	pyItem, _ := env.svc.CreateItem(model.ItemInput{
		Name: "Python 脚本", Kind: strPtr(model.KindFile), FilePath: strPtr(pyFile), WorkDir: &workDir,
	}, false)
	if err := env.svc.UpdateSettings(model.SettingsPatch{PythonPath: strPtr(filepath.Join(t.TempDir(), "no-python.exe"))}); err != nil {
		t.Fatalf("设置错误 Python 路径失败：%v", err)
	}
	pyOut, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: pyItem.Item.ID, WaitSeconds: intPtr(2)}, clientKey)
	if pyOut.ErrorCode != "python_not_found" || !pyOut.IsError || !strings.Contains(pyOut.Message, "Python") {
		t.Fatalf("Python 缺失应返回 python_not_found：%+v", pyOut)
	}
	// 长驻命令：waitSeconds=0 → running；get_run_status 按 runId/itemId；重复启动 already_running；停止
	longCmd, _ := env.svc.CreateItem(model.ItemInput{
		Name: "长驻服务", Kind: strPtr(model.KindCommand), Command: strPtr("echo 长驻开始 & ping -n 20 127.0.0.1 > nul"), WorkDir: &workDir,
		RunMode: strPtr(model.RunModeInApp),
	}, false)
	longOut, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: longCmd.Item.ID, WaitSeconds: intPtr(0), TailLines: intPtr(5)}, clientKey)
	if longOut.ErrorCode != "" || longOut.Status != model.StatusRunning || longOut.RunID == "" {
		t.Fatalf("长驻任务应返回运行中：%+v", longOut)
	}
	statusOut, _ := env.mcp.GetRunStatusForMcp(mcpserver.GetRunStatusIn{RunID: longOut.RunID, TailLines: intPtr(1)})
	if statusOut.ErrorCode != "" || statusOut.Status != model.StatusRunning || !statusOut.OutputAvailable || len(statusOut.TailOutput) > 1 {
		t.Fatalf("运行状态查询异常：%+v", statusOut)
	}
	byItem, _ := env.mcp.GetRunStatusForMcp(mcpserver.GetRunStatusIn{ItemID: longCmd.Item.ID})
	if byItem.ErrorCode != "" || byItem.RunID != longOut.RunID {
		t.Fatalf("按 itemId 查询最近运行异常：%+v", byItem)
	}
	// 重复启动默认不允许并存
	again, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: longCmd.Item.ID, WaitSeconds: intPtr(1)}, clientKey)
	if again.ErrorCode != "" || again.Status != "already_running" || again.RunID != longOut.RunID || again.TailOutput == nil {
		t.Fatalf("重复启动应返回 already_running：%+v", again)
	}
	// 允许并存覆盖 → 新建第二个实例
	twoOut, _ := env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: longCmd.Item.ID, WaitSeconds: intPtr(0), AllowConcurrent: boolPtr(true)}, clientKey)
	if twoOut.ErrorCode != "" || twoOut.Status != model.StatusRunning || twoOut.RunID == longOut.RunID {
		t.Fatalf("allowConcurrent 应允许并存：%+v", twoOut)
	}
	// stop_run：参数校验、未知 runId、单 runId 停止、已结束幂等、按 itemId 停止剩余所有
	stopInvalid, _ := env.mcp.StopRunForMcp(mcpserver.StopRunIn{}, clientKey)
	if stopInvalid.ErrorCode != "invalid_argument" {
		t.Fatalf("stop_run 缺参数应报错：%+v", stopInvalid)
	}
	stopUnknown, _ := env.mcp.StopRunForMcp(mcpserver.StopRunIn{RunID: "no-run"}, clientKey)
	if stopUnknown.ErrorCode != "not_found" {
		t.Fatalf("stop_run 未知 runId 应报错：%+v", stopUnknown)
	}
	stopOne, _ := env.mcp.StopRunForMcp(mcpserver.StopRunIn{RunID: longOut.RunID}, clientKey)
	if stopOne.ErrorCode != "" || stopOne.StoppedCount != 1 || len(stopOne.Results) != 1 || !stopOne.Results[0].Stopped {
		t.Fatalf("停止单个任务异常：%+v", stopOne)
	}
	stopAgain, _ := env.mcp.StopRunForMcp(mcpserver.StopRunIn{RunID: longOut.RunID}, clientKey)
	if stopAgain.ErrorCode != "" || stopAgain.StoppedCount != 0 || len(stopAgain.Results) != 1 || stopAgain.Results[0].Stopped {
		t.Fatalf("重复停止应幂等：%+v", stopAgain)
	}
	stoppedStatus, _ := env.mcp.GetRunStatusForMcp(mcpserver.GetRunStatusIn{RunID: longOut.RunID})
	if stoppedStatus.ErrorCode != "" || stoppedStatus.Status != model.StatusStopped || !stoppedStatus.OutputAvailable {
		t.Fatalf("停止后状态异常：%+v", stoppedStatus)
	}
	// 按 itemId 停止剩余并存实例
	_, _ = env.mcp.LaunchItemForMcp(mcpserver.LaunchItemIn{ID: longCmd.Item.ID, WaitSeconds: intPtr(0)}, clientKey)
	stopByItem, _ := env.mcp.StopRunForMcp(mcpserver.StopRunIn{ItemID: longCmd.Item.ID}, clientKey)
	if stopByItem.ErrorCode != "" || stopByItem.StoppedCount == 0 {
		t.Fatalf("按 itemId 停止异常：%+v", stopByItem)
	}
	stopNoRunning, _ := env.mcp.StopRunForMcp(mcpserver.StopRunIn{ItemID: longCmd.Item.ID}, clientKey)
	if stopNoRunning.ErrorCode != "" || stopNoRunning.StoppedCount != 0 {
		t.Fatalf("无运行实例应正常返回 0：%+v", stopNoRunning)
	}
	stopMissingItem, _ := env.mcp.StopRunForMcp(mcpserver.StopRunIn{ItemID: "missing-item"}, clientKey)
	if stopMissingItem.ErrorCode != "not_found" {
		t.Fatalf("未知 itemId 停止应报错：%+v", stopMissingItem)
	}
	// get_run_status 参数错误与未知
	stInvalid, _ := env.mcp.GetRunStatusForMcp(mcpserver.GetRunStatusIn{})
	if stInvalid.ErrorCode != "invalid_argument" {
		t.Fatalf("get_run_status 缺参数应报错：%+v", stInvalid)
	}
	stUnknown, _ := env.mcp.GetRunStatusForMcp(mcpserver.GetRunStatusIn{RunID: "missing-run"})
	if stUnknown.ErrorCode != "not_found" {
		t.Fatalf("get_run_status 未知 runId 应报错：%+v", stUnknown)
	}
	stNoItemRuns, _ := env.mcp.GetRunStatusForMcp(mcpserver.GetRunStatusIn{ItemID: "no-history-item"})
	if stNoItemRuns.ErrorCode != "not_found" {
		t.Fatalf("无运行历史应报 not_found：%+v", stNoItemRuns)
	}
	// 外部窗口未跟踪记录：精确提示
	// 通过 store 插入一条外部窗口运行中的历史记录，模拟上次会话遗留（Runner 未跟踪）。
	insertLegacyRun(t, env, "run-ext-legacy", longCmd.Item.ID, "长驻服务", model.RunModeExternal, model.StatusRunning)
	extStatus, _ := env.mcp.GetRunStatusForMcp(mcpserver.GetRunStatusIn{RunID: "run-ext-legacy"})
	if extStatus.ErrorCode != "" || extStatus.OutputAvailable || len(extStatus.TailOutput) != 0 {
		t.Fatalf("未跟踪历史记录应 outputAvailable=false：%+v", extStatus)
	}
	if !strings.Contains(extStatus.Summary, "历史") && !strings.Contains(extStatus.Summary, "输出") {
		t.Fatalf("未跟踪历史记录应给出中文提示：%q", extStatus.Summary)
	}
	extStop, _ := env.mcp.StopRunForMcp(mcpserver.StopRunIn{RunID: "run-ext-legacy"}, clientKey)
	if extStop.ErrorCode != "" || extStop.StoppedCount != 0 || len(extStop.Results) != 1 {
		t.Fatalf("未跟踪外部任务停止应返回未停止：%+v", extStop)
	}
	wantMsg := "该独立窗口任务已不再受本次会话跟踪，请在窗口里手动关闭。"
	if extStop.Results[0].Message != wantMsg {
		t.Fatalf("外部未跟踪提示不精确：%q", extStop.Results[0].Message)
	}
}

func insertLegacyRun(t *testing.T, env *testEnv, runID, itemID, itemName, mode, status string) {
	t.Helper()
	now := int64(1700000000000)
	sess := model.RunSession{
		ID: runID, ItemID: itemID, ItemName: itemName, Mode: mode, Status: status,
		PID: 99999, StartedAt: now, AcceptsInput: false,
	}
	env.svc.mu.Lock()
	defer env.svc.mu.Unlock()
	if err := env.svc.store.InsertRun(sess, "mcp:trae"); err != nil {
		t.Fatalf("插入历史运行记录失败：%v", err)
	}
}

func TestMcpRunStatusAfterRestart(t *testing.T) {
	dataDir := t.TempDir()
	traeDir := t.TempDir()
	t.Setenv("WORKBENCH_TRAE_GLOBAL_CONFIG", filepath.Join(traeDir, "mcp.json"))
	t.Setenv("CODEX_HOME", t.TempDir())
	// 预先创建数据库并写入一条上次程序退出遗留的 running 记录
	dbPath := config.DBPath(dataDir)
	st, err := store.Open(dbPath)
	if err != nil {
		t.Fatalf("打开数据库失败：%v", err)
	}
	if _, err := st.CreateItem(model.ItemInput{Name: "遗留任务", Kind: strPtr(model.KindCommand), Command: strPtr("ping -n 10 127.0.0.1")}, false); err != nil {
		t.Fatalf("创建条目失败：%v", err)
	}
	items, _ := st.ItemsDetailed()
	if len(items) != 1 {
		t.Fatalf("条目数量异常：%d", len(items))
	}
	sess := model.RunSession{
		ID: "run-legacy-restart", ItemID: items[0].ID, ItemName: items[0].Name, Mode: model.RunModeInApp,
		Status: model.StatusRunning, PID: 12345, StartedAt: 1700000000000, AcceptsInput: true,
	}
	if err := st.InsertRun(sess, "user"); err != nil {
		t.Fatalf("插入遗留运行失败：%v", err)
	}
	if err := st.Close(); err != nil {
		t.Fatalf("关闭数据库失败：%v", err)
	}
	port := freeLocalPort(t)
	cfg := config.DefaultConfig()
	cfg.MCPEnabled = true
	cfg.MCPPort = port
	cfg.AutoBackup = false
	if err := config.SaveConfig(dataDir, cfg); err != nil {
		t.Fatalf("写配置失败：%v", err)
	}
	svc := NewWorkbenchService(Deps{DataDir: dataDir, Credential: credential.NewMemoryStore(strings.Repeat("c", 64))})
	defer svc.Shutdown()
	if err := svc.Initialize(); err != nil {
		t.Fatalf("重启服务失败：%v", err)
	}
	out, _ := newMcpBackend(svc).GetRunStatusForMcp(mcpserver.GetRunStatusIn{RunID: "run-legacy-restart"})
	if out.ErrorCode != "" || out.OutputAvailable || len(out.TailOutput) != 0 {
		t.Fatalf("重启后历史记录应 outputAvailable=false：%+v", out)
	}
	if out.Status == model.StatusRunning {
		t.Fatalf("重启后遗留任务不应再显示为运行中：%+v", out)
	}
	if out.Summary == "" || (!strings.Contains(out.Summary, "历史") && !strings.Contains(out.Summary, "中断")) {
		t.Fatalf("重启后应给中文提示：%q", out.Summary)
	}
	// 清理遗留临时目录等；Shutdown 在 defer
}
