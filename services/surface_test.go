package services

import (
	"reflect"
	"testing"
)

// TestExportedServiceSurfaceMatchesContract 用反射核对绑定到前端的服务方法清单，防止接口遗漏或误暴露内部方法。
func TestExportedServiceSurfaceMatchesContract(t *testing.T) {
	expected := map[string]bool{
		// 快照与设置
		"GetCapabilities":         true,
		"GetSnapshot":             true,
		"UpdateSettings":          true,
		"GetTokenForDisplay":      true,
		"RegenerateToken":         true,
		"GetClientConfigPreviews": true,
		"GetClientConfigText":     true,
		"ApplyClientConfig":       true,
		"TestMcpConnection":       true,
		"TestClientConnection":    true,
		"BackupNow":               true,
		"RestoreBackup":           true,
		"DeleteBackup":            true,
		"OpenBackupsDirectory":    true,
		"ChangeDataDirectory":     true,
		// 目录 5 项
		"CreateFolder":  true,
		"UpdateFolder":  true,
		"MoveFolder":    true,
		"ReorderFolder": true,
		"TrashFolder":   true,
		// 条目 11 项
		"CreateItem":     true,
		"UpdateItem":     true,
		"BatchMoveItems": true,
		"BatchSetTags":   true,
		"SetFavorite":    true,
		"SetRunMode":     true,
		"SetAutoLaunch":  true,
		"RelocateItem":   true,
		"GetItemDetail":  true,
		"SearchItems":    true,
		"TrashItems":     true,
		// 运行 9 项
		"LaunchItem":        true,
		"StopRun":           true,
		"RerunRun":          true,
		"SendRunInput":      true,
		"OpenRunDirectory":  true,
		"ClearRunOutput":    true,
		"ClearFinishedRuns": true,
		"GetRunHistory":     true,
		"GetRunOutput":      true,
		// 回收站与动态 4 项
		"RestoreTrashEntries": true,
		"PurgeTrashEntries":   true,
		"ClearTrash":          true,
		"ClearActivity":       true,
		// 数据 6 项
		"ExportData":    true,
		"PreviewImport": true,
		"ImportData":    true,
		"UndoLast":      true,
		// 额外界面能力 9 项
		"FindFreePort":       true,
		"OpenItemLocation":   true,
		"OpenItemProperties": true,
		"OpenItemExternal":   true,
		"OpenItemPage":       true,
		"OpenFolderLinked":   true,
		"OpenDirectory":      true,
		"OpenDataDirectory":  true,
		"ExtractAppIcon":     true,
		"SaveExportFile":     true,
	}

	lifecycle := map[string]bool{
		// 由 main.go 在 Go 侧调用的生命周期入口，不属于前端业务接口。
		"SetEmitter":      true,
		"Initialize":      true,
		"Shutdown":        true,
		"StartAutoLaunch": true,
	}

	typ := reflect.TypeOf(&WorkbenchService{})
	actual := map[string]bool{}
	for i := 0; i < typ.NumMethod(); i++ {
		name := typ.Method(i).Name
		if name == "" || name[0] < 'A' || name[0] > 'Z' {
			continue
		}
		actual[name] = true
	}

	for name := range expected {
		if !actual[name] {
			t.Errorf("服务缺少约定的导出方法：%s", name)
		}
	}
	for name := range actual {
		if !expected[name] && !lifecycle[name] {
			t.Errorf("服务导出了清单之外的公开方法：%s", name)
		}
	}
	for name := range lifecycle {
		if !actual[name] {
			t.Errorf("缺少 main.go 依赖的生命周期方法：%s", name)
		}
	}
}
