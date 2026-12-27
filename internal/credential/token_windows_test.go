package credential

import (
	"os"
	"strings"
	"testing"
)

func TestMemoryStore(t *testing.T) {
	store := NewMemoryStore("")
	token, err := store.Load()
	if err != nil || len(token) != 64 {
		t.Fatalf("自动生成口令应为 64 位十六进制：%v %q", err, token)
	}
	again, _ := store.Load()
	if again != token {
		t.Fatal("重复读取应返回同一口令")
	}
	next, err := store.Regenerate()
	if err != nil || next == token || len(next) != 64 {
		t.Fatalf("重新生成口令异常：%v %q", err, next)
	}
}

func TestWindowsCredentialStore(t *testing.T) {
	target := "AI产物工作台/MCP-单元测试-" + os.Getenv("WORKBENCH_CREDENTIAL_TEST_SUFFIX")
	if strings.HasSuffix(target, "-") {
		target = "AI产物工作台/MCP-单元测试-default"
	}
	store := NewWindowsStore(target)
	_ = store.Delete()
	defer func() { _ = store.Delete() }()

	token, err := store.Load()
	if err != nil {
		t.Fatalf("写入 Windows 凭据管理器失败：%v", err)
	}
	if len(token) != 64 {
		t.Fatalf("口令长度应为 64：%d", len(token))
	}
	reloaded, err := store.Load()
	if err != nil || reloaded != token {
		t.Fatalf("读回口令不一致：%v", err)
	}
	next, err := store.Regenerate()
	if err != nil || next == token {
		t.Fatalf("重新生成失败：%v", err)
	}
	reloaded2, _ := store.Load()
	if reloaded2 != next {
		t.Fatal("重新生成后读回不一致")
	}
	if err := store.Delete(); err != nil {
		t.Fatalf("删除凭据失败：%v", err)
	}
	reloaded3, err := store.Load()
	if err != nil || reloaded3 == next {
		t.Fatalf("删除后应生成新口令：%v", err)
	}
}
