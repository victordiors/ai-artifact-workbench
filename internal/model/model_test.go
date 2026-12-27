package model

import (
	"strings"
	"testing"
)

func TestPathAndSubtypeHelpers(t *testing.T) {
	if got := NormalizeWindowsPath(" d:/Work//demo/ "); got != `d:\Work\demo` {
		t.Fatalf("路径规范化异常：%q", got)
	}
	if got := PathKey(`C:\Work\Demo\`); got != "c:/work/demo" {
		t.Fatalf("路径键异常：%q", got)
	}
	if got := InferSubtypeFromPath(`D:\a\工具.CMD`); got != "script_cmd" {
		t.Fatalf("脚本识别异常：%q", got)
	}
	if got := InferSubtypeFromPath(`D:\a\服务.py`); got != "script_other" {
		t.Fatalf("python 识别异常：%q", got)
	}
}

func TestMaskEnvAndMerge(t *testing.T) {
	env := map[string]string{"API_TOKEN": "abc123", "MODE": "dev", "EMPTY_SECRET": ""}
	masked := MaskEnvRecord(env)
	if masked["API_TOKEN"] != MaskedValue || masked["MODE"] != "dev" || masked["EMPTY_SECRET"] != "" {
		t.Fatalf("脱敏结果异常：%+v", masked)
	}
	merged := MergeSensitiveEnv(map[string]string{"API_TOKEN": "old", "KEEP": "1"}, map[string]string{"API_TOKEN": MaskedValue, "KEEP": "2", "NEW": MaskedValue})
	if merged["API_TOKEN"] != "old" || merged["KEEP"] != "2" || merged["NEW"] != MaskedValue {
		t.Fatalf("合并敏感值规则异常：%+v", merged)
	}
}

func TestImportNormalizationRejectsBadPayload(t *testing.T) {
	if _, err := NormalizeImportPayload("not-json"); err == nil || !strings.Contains(err.Error(), "导入文件格式不正确") {
		t.Fatalf("非法内容应中文报错：%v", err)
	}
	if _, err := NormalizeImportPayload(map[string]any{"version": 2, "folders": []any{}, "items": []any{}}); err == nil || !strings.Contains(err.Error(), "版本号") {
		t.Fatalf("版本号错误应报错：%v", err)
	}
	parsed := map[string]any{
		"version": 1,
		"folders": []any{map[string]any{"id": "f1", "name": "目录"}, "bad"},
		"items": []any{
			map[string]any{"id": "i1", "name": "命令", "kind": "command", "command": "echo 1", "env": map[string]any{"token": "x", "mcpToken": "y", "AUTH_HEADER": "z"}, "tags": []any{"a", "a", "  "}},
			map[string]any{"name": ""},
		},
	}
	normalized, err := NormalizeImportPayload(parsed)
	if err != nil {
		t.Fatalf("清洗失败：%v", err)
	}
	if normalized.Skipped != 2 || len(normalized.Folders) != 1 || len(normalized.Details) != 1 {
		t.Fatalf("清洗统计异常：%+v", normalized)
	}
	env := normalized.Details[0].Env
	if _, ok := env["token"]; ok {
		t.Fatalf("敏感键 token 应跳过")
	}
	if _, ok := env["mcpToken"]; ok {
		t.Fatalf("敏感键 mcpToken 应跳过")
	}
	if env["AUTH_HEADER"] != "z" {
		t.Fatalf("普通键应保留：%+v", env)
	}
	if len(normalized.Details[0].Tags) != 2 || normalized.Details[0].Tags[0] != "a" {
		t.Fatalf("标签应去空并保持清洗规则：%+v", normalized.Details[0].Tags)
	}
}

func TestNormalizePageURL(t *testing.T) {
	cases := []struct {
		in   string
		want string
	}{
		{"", ""},
		{"   ", ""},
		{"127.0.0.1:5173", "http://127.0.0.1:5173"},
		{"http://localhost:5173", "http://localhost:5173"},
		{"HTTPS://Example.com/Demo?x=1", "https://Example.com/Demo?x=1"},
	}
	for _, c := range cases {
		got, err := NormalizePageURL(c.in)
		if err != nil || got != c.want {
			t.Fatalf("页面地址规范化异常：输入 %q 得到 %q 错误 %v", c.in, got, err)
		}
	}
	for _, bad := range []string{"ftp://example.com", "javascript:alert(1)", "http://", "a b", `C:\demo\a.exe`} {
		if _, err := NormalizePageURL(bad); err == nil {
			t.Fatalf("非法页面地址应报错：%q", bad)
		}
	}
}

func TestUniqueSiblingNameAndValidation(t *testing.T) {
	if got := UniqueSiblingName("工具", []string{"其他"}); got != "工具" {
		t.Fatalf("无冲突不应改名：%q", got)
	}
	if got := UniqueSiblingName("工具", []string{"工具"}); got != "工具（恢复）" {
		t.Fatalf("首次改名异常：%q", got)
	}
	if got := UniqueSiblingName("工具", []string{"工具", "工具（恢复）"}); got != "工具（恢复 2）" {
		t.Fatalf("递增改名异常：%q", got)
	}
	if err := ValidateFolderName("a/b"); err == nil {
		t.Fatalf("含斜杠应报错")
	}
	if err := ValidateAutoDelay(301); err == nil {
		t.Fatalf("超过 300 秒应报错")
	}
	if err := ValidateAutoDelay(30); err != nil {
		t.Fatalf("合法延迟不应报错：%v", err)
	}
}
