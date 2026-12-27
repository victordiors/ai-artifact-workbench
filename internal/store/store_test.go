package store

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"ai-artifact-workbench/internal/model"
)

func testStore(t *testing.T) *Store {
	t.Helper()
	dir := t.TempDir()
	st, err := Open(filepath.Join(dir, "workbench.db"))
	if err != nil {
		t.Fatalf("打开测试数据库失败：%v", err)
	}
	t.Cleanup(func() { _ = st.Close() })
	return st
}

func strPtr(v string) *string { return &v }
func intPtr(v int) *int       { return &v }

func TestMigrationIdempotentAndReopen(t *testing.T) {
	dir := t.TempDir()
	dbPath := filepath.Join(dir, "workbench.db")
	st, err := Open(dbPath)
	if err != nil {
		t.Fatalf("首次打开失败：%v", err)
	}
	_, err = st.CreateFolder(model.FolderInput{Name: "项目甲", ParentID: nil})
	if err != nil {
		t.Fatalf("创建目录失败：%v", err)
	}
	_ = st.Close()

	st2, err := Open(dbPath)
	if err != nil {
		t.Fatalf("二次打开失败：%v", err)
	}
	defer st2.Close()
	if err := st2.migrate(); err != nil {
		t.Fatalf("重复迁移应幂等：%v", err)
	}
	folders, err := st2.Folders()
	if err != nil || len(folders) != 1 || folders[0].Name != "项目甲" {
		t.Fatalf("重启后数据未保留：%v %+v", err, folders)
	}
}

func TestFolderRules(t *testing.T) {
	st := testStore(t)
	linked := t.TempDir()
	f1, err := st.CreateFolder(model.FolderInput{Name: "项目A", ParentID: nil, LinkedPath: &linked})
	if err != nil {
		t.Fatalf("创建目录失败：%v", err)
	}
	if f1.LinkedPath != model.NormalizeWindowsPath(linked) {
		t.Fatalf("关联路径未规范化：%q", f1.LinkedPath)
	}
	if _, err := st.CreateFolder(model.FolderInput{Name: "项目a", ParentID: nil}); err == nil || !strings.Contains(err.Error(), "同级目录下已存在") {
		t.Fatalf("大小写不同重名应被拒绝，得到 %v", err)
	}
	if _, err := st.CreateFolder(model.FolderInput{Name: "非法/名称", ParentID: nil}); err == nil {
		t.Fatalf("含斜杠名称应被拒绝")
	}
	missing := filepath.Join(t.TempDir(), "不存在")
	if _, err := st.CreateFolder(model.FolderInput{Name: "关联缺失", ParentID: nil, LinkedPath: &missing}); err == nil {
		t.Fatalf("关联不存在目录应被拒绝")
	}
	child, err := st.CreateFolder(model.FolderInput{Name: "子目录", ParentID: &f1.ID})
	if err != nil {
		t.Fatalf("创建子目录失败：%v", err)
	}
	if err := st.MoveFolder(f1.ID, &child.ID, nil); err == nil || !strings.Contains(err.Error(), "自身或下级") {
		t.Fatalf("移入自身后代应被拒绝，得到 %v", err)
	}
	f2, err := st.CreateFolder(model.FolderInput{Name: "项目B", ParentID: nil})
	if err != nil {
		t.Fatalf("创建第二个目录失败：%v", err)
	}
	if err := st.ReorderFolder(f2.ID, "up"); err != nil {
		t.Fatalf("排序失败：%v", err)
	}
	folders, _ := st.Folders()
	rootOrder := []string{}
	for _, f := range folders {
		if f.ParentID == nil {
			rootOrder = append(rootOrder, f.ID)
		}
	}
	if len(rootOrder) != 2 || rootOrder[0] != f2.ID {
		t.Fatalf("上移后根级顺序不正确：%+v", rootOrder)
	}
	if _, err := st.UpdateFolder(f1.ID, model.FolderPatch{Name: strPtr("项目A改")}); err != nil {
		t.Fatalf("更新目录失败：%v", err)
	}
}

func TestItemIdempotentAndSearchPrivacy(t *testing.T) {
	st := testStore(t)
	dir := t.TempDir()
	file := filepath.Join(dir, "工具.exe")
	if err := os.WriteFile(file, []byte("demo"), 0o644); err != nil {
		t.Fatal(err)
	}
	folder, err := st.CreateFolder(model.FolderInput{Name: "项目", ParentID: nil})
	if err != nil {
		t.Fatal(err)
	}
	first, err := st.CreateItem(model.ItemInput{Name: "演示工具", FilePath: strPtr(file), FolderID: &folder.ID}, false)
	if err != nil {
		t.Fatalf("创建条目失败：%v", err)
	}
	if first.Outcome != "created" || !first.Item.Exists {
		t.Fatalf("新建结果异常：%+v", first)
	}
	upper := strings.ToUpper(strings.ReplaceAll(file, `\`, "/"))
	second, err := st.CreateItem(model.ItemInput{Name: "演示工具改", FilePath: strPtr(upper)}, false)
	if err != nil {
		t.Fatalf("幂等创建失败：%v", err)
	}
	if second.Outcome != "updated" || second.Item.ID != first.Item.ID {
		t.Fatalf("路径键归一化应命中更新：%+v", second)
	}
	if second.Item.FolderID == nil || *second.Item.FolderID != folder.ID {
		t.Fatalf("未传 moveToFolder 应保留原目录：%+v", second.Item.FolderID)
	}

	cmd, err := st.CreateItem(model.ItemInput{Name: "启动服务", Kind: strPtr(model.KindCommand), Command: strPtr("npm run dev --secret-keyword"), FolderID: &folder.ID}, false)
	if err != nil {
		t.Fatalf("创建命令失败：%v", err)
	}
	dup, err := st.CreateItem(model.ItemInput{Name: "启动服务", Kind: strPtr(model.KindCommand), Command: strPtr("  NPM   run dev --secret-keyword "), FolderID: &folder.ID}, false)
	if err != nil {
		t.Fatalf("命令幂等创建失败：%v", err)
	}
	if dup.Outcome != "updated" || dup.Item.ID != cmd.Item.ID {
		t.Fatalf("同目录同命令应更新：%+v", dup)
	}

	without, err := st.SearchItems("secret-keyword", model.SearchOptions{Scope: "all", IncludeCommand: false})
	if err != nil || len(without.Items) != 0 {
		t.Fatalf("默认搜索不应命中命令：%v %+v", err, without)
	}
	with, err := st.SearchItems("secret-keyword", model.SearchOptions{Scope: "all", IncludeCommand: true})
	if err != nil || len(with.Items) != 1 || len(with.CommandMatchIDs) != 1 {
		t.Fatalf("显式包含命令时应命中且标记 commandMatchIds：%v %+v", err, with)
	}
}

func TestTrashRestorePurgeNeverTouchesDisk(t *testing.T) {
	st := testStore(t)
	userDir := t.TempDir()
	userFile := filepath.Join(userDir, "重要文档.txt")
	content := []byte("不要删除我")
	if err := os.WriteFile(userFile, content, 0o644); err != nil {
		t.Fatal(err)
	}
	folder, _ := st.CreateFolder(model.FolderInput{Name: "父目录", ParentID: nil})
	child, _ := st.CreateFolder(model.FolderInput{Name: "子目录", ParentID: &folder.ID})
	item, err := st.CreateItem(model.ItemInput{Name: "文档", FilePath: strPtr(userFile), FolderID: &child.ID}, false)
	if err != nil {
		t.Fatal(err)
	}
	trashed, err := st.TrashFolder(folder.ID)
	if err != nil || trashed.Count != 3 || trashed.BatchID == "" {
		t.Fatalf("软删目录应包含子目录与条目：%v %+v", err, trashed)
	}
	// 同名重建后恢复应改名
	replacement, err := st.CreateFolder(model.FolderInput{Name: "父目录", ParentID: nil})
	if err != nil {
		t.Fatal(err)
	}
	if replacement.ID == folder.ID {
		t.Fatal("重建目录应有新 ID")
	}
	restored, err := st.RestoreTrashEntries([]string{trashed.BatchID})
	if err != nil || restored.RestoredCount != 3 || len(restored.Renamed) != 1 {
		t.Fatalf("按批次恢复应改名并恢复全部：%v %+v", err, restored)
	}
	if restored.Renamed[0].To != "父目录（恢复）" {
		t.Fatalf("改名规则不正确：%+v", restored.Renamed)
	}
	if _, err := os.Stat(userFile); err != nil {
		t.Fatalf("恢复后原文件应仍在：%v", err)
	}

	// 再次软删并彻底移除条目记录：数据库行被删除，但磁盘原文件保持原样
	trashedItems, err := st.TrashItems([]string{item.Item.ID})
	if err != nil || trashedItems.Count != 1 {
		t.Fatalf("软删条目失败：%v %+v", err, trashedItems)
	}
	if _, err := st.PurgeTrashEntries([]string{trashedItems.BatchID}); err != nil {
		t.Fatalf("彻底移除条目记录失败：%v", err)
	}
	if got, _ := st.GetItemRaw(item.Item.ID); got != nil {
		t.Fatalf("彻底移除后数据库不应再有该记录")
	}
	if data, err := os.ReadFile(userFile); err != nil || string(data) != string(content) {
		t.Fatalf("彻底移除记录后磁盘原文件必须保持原样：%v %q", err, string(data))
	}

	// 恢复父目录缺失的子条目应回到根并提示
	item2, err := st.CreateItem(model.ItemInput{Name: "孤儿条目", Kind: strPtr(model.KindCommand), Command: strPtr("echo hi"), FolderID: &child.ID}, false)
	if err != nil {
		t.Fatalf("创建孤儿条目失败：%v", err)
	}
	tr3, err := st.TrashItems([]string{item2.Item.ID})
	if err != nil || tr3.Count != 1 {
		t.Fatalf("软删孤儿条目失败：%v %+v", err, tr3)
	}
	parentTrash, err := st.TrashFolder(folder.ID)
	if err != nil {
		t.Fatal(err)
	}
	// 彻底移除父目录批次（其中不含已经单独软删的 item2），保留 item2 在回收站中
	if _, err := st.PurgeTrashEntries([]string{parentTrash.BatchID}); err != nil {
		t.Fatalf("彻底移除父目录批次失败：%v", err)
	}
	res3, err := st.RestoreTrashEntries([]string{tr3.BatchID})
	if err != nil || res3.RestoredCount != 1 || len(res3.MovedToRoot) != 1 {
		t.Fatalf("父目录缺失应回根并提示：%v %+v", err, res3)
	}
	got3, _ := st.GetItemRaw(item2.Item.ID)
	if got3 == nil || got3.FolderID != nil {
		t.Fatalf("父目录缺失恢复后 folderId 应为空：%+v", got3)
	}
	if _, err := st.ClearTrash(); err != nil {
		t.Fatalf("清空回收站失败：%v", err)
	}
	if data, _ := os.ReadFile(userFile); string(data) != string(content) {
		t.Fatalf("清空回收站后磁盘原文件必须保持原样")
	}
}

func TestSearchWeightsAndFavorite(t *testing.T) {
	st := testStore(t)
	id, _ := st.CreateItem(model.ItemInput{Name: "报告", Description: strPtr("不含关键词"), Kind: strPtr(model.KindCommand), Command: strPtr("echo x")}, false)
	id2, _ := st.CreateItem(model.ItemInput{Name: "其他", Description: strPtr("包含 报告 关键词"), Tags: []string{"报告"}, Kind: strPtr(model.KindCommand), Command: strPtr("echo y")}, false)
	_ = id
	res, err := st.SearchItems("报告", model.SearchOptions{Scope: "all"})
	if err != nil || len(res.Items) != 2 {
		t.Fatalf("搜索失败：%v %+v", err, res)
	}
	if res.Items[0].ID != id.Item.ID {
		t.Fatalf("名称命中应排在标签/说明之前：%+v", res.Items)
	}
	if err := st.SetFavorite([]string{id2.Item.ID}, true); err != nil {
		t.Fatal(err)
	}
	res2, _ := st.SearchItems("包含", model.SearchOptions{Scope: "all"})
	if len(res2.Items) != 1 || !res2.Items[0].Favorite {
		t.Fatalf("说明命中应返回且收藏标记正确：%+v", res2.Items)
	}
}

func TestImportExportMergeReplaceAndUndo(t *testing.T) {
	st := testStore(t)
	folder, _ := st.CreateFolder(model.FolderInput{Name: "已有目录", ParentID: nil})
	existing, _ := st.CreateItem(model.ItemInput{
		Name: "已有命令", Kind: strPtr(model.KindCommand), Command: strPtr("echo old"),
		Env: map[string]string{"API_TOKEN": "secret-old", "MODE": "old"}, FolderID: &folder.ID,
	}, false)

	payload := map[string]any{
		"app": "ai-artifact-workbench", "version": 1, "exportedAt": 123,
		"folders": []any{
			map[string]any{"id": "imp-f1", "name": "导入目录", "parentId": nil},
			map[string]any{"id": "imp-f2", "name": "子目录", "parentId": "imp-f1"},
		},
		"items": []any{
			map[string]any{"id": existing.Item.ID, "name": "已有命令改", "kind": "command", "command": "echo new", "folderId": "imp-f2", "env": map[string]any{"API_TOKEN": "••••••", "NEW_KEY": "v"}, "tags": []any{"导入"}},
			map[string]any{"id": "imp-i2", "name": "新命令", "kind": "command", "command": "echo new2", "folderId": "imp-f1", "commandToken": "x", "env": map[string]any{"token": "should-skip", "KEEP": "yes"}},
			map[string]any{"name": ""},
		},
	}
	incoming, err := model.NormalizeImportPayload(payload)
	if err != nil {
		t.Fatalf("清洗导入失败：%v", err)
	}
	if incoming.Skipped != 1 || len(incoming.Folders) != 2 || len(incoming.Details) != 2 {
		t.Fatalf("清洗结果异常：%+v", incoming)
	}
	if _, ok := incoming.Details[1].Env["token"]; ok {
		t.Fatalf("敏感键不应导入：%+v", incoming.Details[1].Env)
	}
	preview := model.ComputeImportPreview([]model.Folder{folder}, []model.ItemDetail{{ID: existing.Item.ID}}, incoming)
	if preview.AddFolders != 2 || preview.UpdateItems != 1 || preview.AddItems != 1 || preview.Skipped != 1 {
		t.Fatalf("预览统计不正确：%+v", preview)
	}

	snap, _ := st.ExportState()
	if err := st.ImportMerge(incoming); err != nil {
		t.Fatalf("合并导入失败：%v", err)
	}
	items, _ := st.ItemsDetailed()
	if len(items) != 2 {
		t.Fatalf("合并后应有 2 条记录：%d", len(items))
	}
	updated, _ := st.GetItemRaw(existing.Item.ID)
	if updated.Name != "已有命令改" || updated.Env["API_TOKEN"] != "secret-old" || updated.Env["NEW_KEY"] != "v" || updated.FolderID == nil || *updated.FolderID != "imp-f2" {
		t.Fatalf("合并更新结果不正确：%+v env=%+v", updated, updated.Env)
	}
	folders, _ := st.Folders()
	if len(folders) != 3 {
		t.Fatalf("合并后应有 3 个目录：%d", len(folders))
	}
	// 撤销
	if err := st.RestoreState(snap); err != nil {
		t.Fatalf("撤销恢复失败：%v", err)
	}
	itemsAfter, _ := st.ItemsDetailed()
	if len(itemsAfter) != 1 || itemsAfter[0].Name != "已有命令" {
		t.Fatalf("撤销后应回到导入前状态：%+v", itemsAfter)
	}
	// 替换导入
	exported := model.ExportDataFile{App: "ai-artifact-workbench", Version: 1, Folders: []model.Folder{}, Items: []model.ExportItem{}}
	_ = exported
	if err := st.ImportReplace(incoming); err != nil {
		t.Fatalf("替换导入失败：%v", err)
	}
	itemsReplaced, _ := st.ItemsDetailed()
	foldersReplaced, _ := st.Folders()
	if len(itemsReplaced) != 2 || len(foldersReplaced) != 2 {
		t.Fatalf("替换导入后数量不正确：items=%d folders=%d", len(itemsReplaced), len(foldersReplaced))
	}
}

func TestBackupVacuumAndPrune(t *testing.T) {
	st := testStore(t)
	dataDir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dataDir, "backups"), 0o755); err != nil {
		t.Fatal(err)
	}
	base := time.Date(2026, 12, 24, 10, 0, 0, 0, time.Local)
	for i := 0; i < 25; i++ {
		if _, err := st.BackupTo(dataDir, "workbench", base.Add(time.Duration(i)*time.Second)); err != nil {
			t.Fatalf("第 %d 次备份失败：%v", i, err)
		}
	}
	entries, _ := os.ReadDir(filepath.Join(dataDir, "backups"))
	count := 0
	for _, e := range entries {
		if strings.HasSuffix(e.Name(), ".db") {
			count++
		}
	}
	if count != 20 {
		t.Fatalf("备份保留应为 20 份，实际 %d", count)
	}
	// 备份文件可独立打开且数据一致
	verify, err := Open(filepath.Join(dataDir, "backups", entries[0].Name()))
	if err != nil {
		t.Fatalf("备份文件无法独立打开：%v", err)
	}
	_ = verify.Close()
}

func TestRunsRecoverAndActivity(t *testing.T) {
	st := testStore(t)
	now := model.NowMillis()
	if err := st.InsertRun(model.RunSession{ID: "run-1", ItemID: "i1", ItemName: "任务一", Mode: model.RunModeInApp, Status: model.StatusRunning, StartedAt: now}, "user"); err != nil {
		t.Fatal(err)
	}
	if err := st.InsertRun(model.RunSession{ID: "run-2", ItemID: "i2", ItemName: "任务二", Mode: model.RunModeExternal, Status: model.StatusRunning, StartedAt: now}, "mcp"); err != nil {
		t.Fatal(err)
	}
	if n, err := st.RecoverRunningRuns(); err != nil || n != 2 {
		t.Fatalf("修正遗留运行记录失败：%v n=%d", err, n)
	}
	r1, _ := st.RunRecordByID("run-1")
	r2, _ := st.RunRecordByID("run-2")
	if r1.Status != model.StatusFailed || r2.Status != model.StatusExited || r2.ExitCode != nil {
		t.Fatalf("遗留记录状态修正不正确：%+v %+v", r1, r2)
	}
	entry, err := st.AddActivity(model.ActivityEntry{Action: "push", Summary: "添加了条目"})
	if err != nil || entry.ID == "" {
		t.Fatalf("写动态失败：%v %+v", err, entry)
	}
	acts, _ := st.Activities(10)
	if len(acts) != 1 || acts[0].Summary != "添加了条目" {
		t.Fatalf("读取动态失败：%+v", acts)
	}
	_ = st.ClearActivities()
	acts, _ = st.Activities(10)
	if len(acts) != 0 {
		t.Fatalf("清空动态失败：%+v", acts)
	}
}
