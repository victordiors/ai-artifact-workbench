package logging

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLoggerWriteAndRedact(t *testing.T) {
	dir := t.TempDir()
	l, err := New(dir)
	if err != nil {
		t.Fatalf("创建日志失败：%v", err)
	}
	l.Info("启动完成 port=%d", 17865)
	l.Warn("请求头 Authorization: Bearer secret-token-123 被拒绝")
	l.Error("发生错误：%s", "示例")
	_ = l.Close()
	data, err := os.ReadFile(filepath.Join(dir, FileName))
	if err != nil {
		t.Fatalf("读取日志失败：%v", err)
	}
	text := string(data)
	if !strings.Contains(text, "启动完成 port=17865") {
		t.Fatalf("日志缺少普通内容：%s", text)
	}
	if strings.Contains(text, "secret-token-123") {
		t.Fatalf("日志不得记录口令原文：%s", text)
	}
	if !strings.Contains(text, "Bearer [已脱敏]") {
		t.Fatalf("日志应脱敏 Authorization：%s", text)
	}
}
