package services

// 工作台向前端推送的事件名。
const (
	EventChanged       = "workbench:changed"
	EventRunOutput     = "workbench:run-output"
	EventRunStatus     = "workbench:run-status"
	EventDataMigrating = "workbench:data-migrating"
	EventFilesDropped  = "workbench:files-dropped"
)

// ChangedPayload 是 workbench:changed 事件的载荷，前端收到后按需重新拉取快照。
type ChangedPayload struct {
	Reason string `json:"reason"`
}

// Emitter 抽象事件发送器，便于在无 Wails 运行时的测试中注入收集器。
type Emitter interface {
	Emit(name string, payload any)
}

// FnEmitter 将普通函数适配为 Emitter。
type FnEmitter func(name string, payload any)

// Emit 实现 Emitter。
func (f FnEmitter) Emit(name string, payload any) {
	if f != nil {
		f(name, payload)
	}
}

type noopEmitter struct{}

func (noopEmitter) Emit(string, any) {}
