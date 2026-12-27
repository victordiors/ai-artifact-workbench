package services

import "ai-artifact-workbench/internal/mcpserver"

// mcpBackend 将 MCP 工具调用适配到 WorkbenchService 的内部业务方法，
// 仅传给 MCP HTTP 服务，不注册到 Wails 前端绑定。
type mcpBackend struct {
	svc *WorkbenchService
}

func newMcpBackend(svc *WorkbenchService) *mcpBackend {
	return &mcpBackend{svc: svc}
}

func (b *mcpBackend) GuideSnapshot() (mcpserver.GuideSnapshot, error) {
	return b.svc.guideSnapshot()
}

func (b *mcpBackend) ListDirectoriesForMcp(in mcpserver.ListDirectoriesIn) (mcpserver.ListDirectoriesOut, error) {
	return b.svc.listDirectoriesForMcp(in)
}

func (b *mcpBackend) CreateDirectoryForMcp(in mcpserver.CreateDirectoryIn, clientKey string) (mcpserver.CreateDirectoryOut, error) {
	return b.svc.createDirectoryForMcp(in, clientKey)
}

func (b *mcpBackend) ListItemsForMcp(in mcpserver.ListItemsIn) (mcpserver.ListItemsOut, error) {
	return b.svc.listItemsForMcp(in)
}

func (b *mcpBackend) GetItemForMcp(in mcpserver.GetItemIn) (mcpserver.GetItemOut, error) {
	return b.svc.getItemForMcp(in)
}

func (b *mcpBackend) PushItemForMcp(in mcpserver.PushItemIn, clientKey string) (mcpserver.PushItemOut, error) {
	return b.svc.pushItemForMcp(in, clientKey)
}

func (b *mcpBackend) UpdateItemForMcp(in mcpserver.UpdateItemIn, clientKey string) (mcpserver.UpdateItemOut, error) {
	return b.svc.updateItemForMcp(in, clientKey)
}

func (b *mcpBackend) MoveToTrashForMcp(in mcpserver.MoveToTrashIn, clientKey string) (mcpserver.MoveToTrashOut, error) {
	return b.svc.moveToTrashForMcp(in, clientKey)
}

func (b *mcpBackend) RestoreFromTrashForMcp(in mcpserver.RestoreFromTrashIn, clientKey string) (mcpserver.RestoreFromTrashOut, error) {
	return b.svc.restoreFromTrashForMcp(in, clientKey)
}

func (b *mcpBackend) LaunchItemForMcp(in mcpserver.LaunchItemIn, clientKey string) (mcpserver.LaunchItemOut, error) {
	return b.svc.launchItemForMcp(in, clientKey)
}

func (b *mcpBackend) GetRunStatusForMcp(in mcpserver.GetRunStatusIn) (mcpserver.GetRunStatusOut, error) {
	return b.svc.getRunStatusForMcp(in)
}

func (b *mcpBackend) StopRunForMcp(in mcpserver.StopRunIn, clientKey string) (mcpserver.StopRunOut, error) {
	return b.svc.stopRunForMcp(in, clientKey)
}

func (b *mcpBackend) PromptExtra() string {
	return b.svc.mcpPromptExtra()
}

// Language 返回当前界面语言，用于选择 MCP 提示词与工具说明语言。
func (b *mcpBackend) Language() string {
	return b.svc.mcpLanguage()
}
