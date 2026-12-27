package clients

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testRuntime(t *testing.T) Runtime {
	t.Helper()
	dir := t.TempDir()
	return Runtime{
		AppDir:      filepath.Join(dir, "app"),
		BridgePath:  filepath.Join(dir, "app", "mcp-bridge.exe"),
		Port:        17881,
		Token:       "abcdef0123456789",
		ProjectDir:  filepath.Join(dir, "project"),
		AppData:     filepath.Join(dir, "appdata"),
		UserProfile: filepath.Join(dir, "profile"),
	}
}

func jsonStdioForTest(rt Runtime) string {
	s, _ := rt.JSONTemplate(MethodStdio)
	return s
}

func TestRuntimeFromEnvOverrides(t *testing.T) {
	tmp := t.TempDir()
	traeConfig := filepath.Join(tmp, "custom", "mcp.json")
	codexHome := filepath.Join(tmp, "codexhome")
	t.Setenv("WORKBENCH_TRAE_GLOBAL_CONFIG", traeConfig)
	t.Setenv("CODEX_HOME", codexHome)
	t.Setenv("APPDATA", filepath.Join(tmp, "appdata"))
	rt := RuntimeFromEnv(filepath.Join(tmp, "app"))

	traePath, err := rt.TraeGlobalPath()
	if err != nil || traePath != traeConfig {
		t.Fatalf("期望 TRAE 全局路径使用环境变量覆盖，得到 %q, err=%v", traePath, err)
	}
	codexPath, err := rt.CodexConfigPath()
	if err != nil || codexPath != filepath.Join(codexHome, "config.toml") {
		t.Fatalf("期望 Codex 路径使用 CODEX_HOME，得到 %q, err=%v", codexPath, err)
	}
	if rt.ProjectDir != "" {
		t.Fatalf("默认项目目录应为空，得到 %q", rt.ProjectDir)
	}
}

func TestTraeGlobalPathPreference(t *testing.T) {
	rt := testRuntime(t)
	cnPath := filepath.Join(rt.AppData, "Trae CN", "User", "mcp.json")
	preferred := filepath.Join(rt.AppData, "Trae", "User", "mcp.json")

	got, err := rt.TraeGlobalPath()
	if err != nil || got != cnPath {
		t.Fatalf("Trae 不存在时应回退到 Trae CN，得到 %q err=%v", got, err)
	}
	if err := os.MkdirAll(filepath.Dir(preferred), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(preferred, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	got, err = rt.TraeGlobalPath()
	if err != nil || got != preferred {
		t.Fatalf("Trae 配置存在时应优先使用，得到 %q err=%v", got, err)
	}
}

func TestTemplatesAndPreviews(t *testing.T) {
	rt := testRuntime(t)

	jsonHTTP, err := rt.JSONTemplate(MethodHTTP)
	if err != nil {
		t.Fatal(err)
	}
	wantJSONHTTP := `{
  "mcpServers": {
    "ai-artifact-workbench": {
      "type": "http",
      "url": "http://127.0.0.1:17881/mcp",
      "headers": {
        "Authorization": "Bearer abcdef0123456789"
      }
    }
  }
}`
	if jsonHTTP != wantJSONHTTP {
		t.Fatalf("TRAE HTTP 模板不符：\n%s\n期望：\n%s", jsonHTTP, wantJSONHTTP)
	}
	if !strings.Contains(jsonStdioForTest(rt), `"type": "stdio"`) {
		t.Fatalf("stdio 模板应包含 type=stdio")
	}

	jsonStdio, err := rt.JSONTemplate(MethodStdio)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(jsonStdio, `"command": "`+strings.ReplaceAll(rt.BridgePath, `\`, `\\`)+`"`) {
		t.Fatalf("stdio 模板缺少桥接程序路径：\n%s", jsonStdio)
	}
	if !strings.Contains(jsonStdio, `"WORKBENCH_MCP_URL": "http://127.0.0.1:17881/mcp"`) ||
		!strings.Contains(jsonStdio, `"WORKBENCH_MCP_TOKEN": "abcdef0123456789"`) {
		t.Fatalf("stdio 模板缺少 env 字段：\n%s", jsonStdio)
	}
	if !strings.Contains(jsonStdio, `"args": []`) {
		t.Fatalf("stdio 模板 args 应为空数组：\n%s", jsonStdio)
	}

	tomlHTTP, err := rt.TOMLTemplate(MethodHTTP)
	if err != nil {
		t.Fatal(err)
	}
	wantTOMLHTTP := "[mcp_servers.ai-artifact-workbench]\n" +
		`url = "http://127.0.0.1:17881/mcp"` + "\n" +
		`http_headers = { Authorization = "Bearer abcdef0123456789" }` + "\n" +
		`startup_timeout_sec = 20`
	if tomlHTTP != wantTOMLHTTP {
		t.Fatalf("Codex HTTP 模板不符：\n%s", tomlHTTP)
	}
	tomlStdio, err := rt.TOMLTemplate(MethodStdio)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(tomlStdio, "args = []") || !strings.Contains(tomlStdio, "WORKBENCH_MCP_TOKEN = \"abcdef0123456789\"") {
		t.Fatalf("Codex stdio 模板不符：\n%s", tomlStdio)
	}

	previews := rt.Previews()
	if len(previews) != 6 {
		t.Fatalf("应有 6 组预览，实际 %d", len(previews))
	}
	seen := map[string]bool{}
	for _, p := range previews {
		key := p.TargetID + ":" + p.Method
		seen[key] = true
		if p.Revealed == "" || p.Masked == "" {
			t.Fatalf("预览 %s 内容为空", key)
		}
		if strings.Contains(p.Masked, rt.Token) {
			t.Fatalf("掩码预览 %s 泄露了口令：%s", key, p.Masked)
		}
		if !strings.Contains(p.Revealed, rt.Token) {
			t.Fatalf("明文预览 %s 未包含口令：%s", key, p.Revealed)
		}
		if !strings.Contains(p.Masked, MaskValue) {
			t.Fatalf("掩码预览 %s 不含掩码：%s", key, p.Masked)
		}
		if p.Path == "" {
			t.Fatalf("预览 %s 缺少目标路径", key)
		}
	}
	for _, key := range []string{"trae-global:http", "trae-global:stdio", "trae-project:http", "trae-project:stdio", "codex:http", "codex:stdio"} {
		if !seen[key] {
			t.Fatalf("缺少预览 %s", key)
		}
	}
}

func TestJSONWriteStatusBackupAndMerge(t *testing.T) {
	rt := testRuntime(t)
	traePath, err := rt.TraeGlobalPath()
	if err != nil {
		t.Fatal(err)
	}
	if rt.Status(TargetTraeGlobal) != StatusUnconfigured {
		t.Fatalf("文件不存在应为 unconfigured")
	}
	if err := os.MkdirAll(filepath.Dir(traePath), 0o755); err != nil {
		t.Fatal(err)
	}
	original := "{\n  \"other\": true,\n  \"mcpServers\": {\n    \"keep-me\": { \"url\": \"http://example.com/mcp\" }\n  }\n}\n"
	if err := os.WriteFile(traePath, []byte(original), 0o600); err != nil {
		t.Fatal(err)
	}
	if rt.Status(TargetTraeGlobal) != StatusUnconfigured {
		t.Fatalf("只有其他服务时应为 unconfigured")
	}
	res, err := rt.Write(TargetTraeGlobal, MethodHTTP)
	if err != nil {
		t.Fatal(err)
	}
	if res.Path != traePath || res.BackupPath == "" {
		t.Fatalf("写入结果不符：%+v", res)
	}
	backupData, err := os.ReadFile(res.BackupPath)
	if err != nil || string(backupData) != original {
		t.Fatalf("备份内容应与原文件一致，err=%v", err)
	}
	data, err := os.ReadFile(traePath)
	if err != nil {
		t.Fatal(err)
	}
	var parsed map[string]any
	if err := json.Unmarshal(data, &parsed); err != nil {
		t.Fatal(err)
	}
	if parsed["other"] != true {
		t.Fatalf("应保留其他顶层键：%v", parsed)
	}
	servers := parsed["mcpServers"].(map[string]any)
	if _, ok := servers["keep-me"]; !ok {
		t.Fatalf("应保留其他 MCP 服务：%v", servers)
	}
	if _, ok := servers[ServerKey]; !ok {
		t.Fatalf("应写入工作台服务")
	}
	if !strings.Contains(string(data), "\n  \"other\": true") {
		t.Fatalf("应保持两空格缩进：\n%s", string(data))
	}
	if rt.Status(TargetTraeGlobal) != StatusConsistent {
		t.Fatalf("HTTP 写入后应为 consistent，实际 %s", rt.Status(TargetTraeGlobal))
	}

	// 改为 stdio 写入，原备份仍在，且状态匹配任一方式均为一致
	res2, err := rt.Write(TargetTraeGlobal, MethodStdio)
	if err != nil {
		t.Fatal(err)
	}
	if res2.BackupPath == "" || res2.BackupPath == res.BackupPath {
		t.Fatalf("第二次写入应生成新的备份名：%s", res2.BackupPath)
	}
	if rt.Status(TargetTraeGlobal) != StatusConsistent {
		t.Fatalf("stdio 写入后应为 consistent，实际 %s", rt.Status(TargetTraeGlobal))
	}

	// 口令变化后应为 needs_sync
	changed := rt
	changed.Token = "new-token-value"
	if changed.Status(TargetTraeGlobal) != StatusNeedsSync {
		t.Fatalf("口令变化后应为 needs_sync，实际 %s", changed.Status(TargetTraeGlobal))
	}
	if _, err := changed.Write(TargetTraeGlobal, MethodHTTP); err != nil {
		t.Fatal(err)
	}
	if changed.Status(TargetTraeGlobal) != StatusConsistent {
		t.Fatalf("重新同步后应为 consistent")
	}
}

func TestJSONWriteRejectsMalformedWithoutChanges(t *testing.T) {
	rt := testRuntime(t)
	path, _ := rt.TraeGlobalPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	broken := `{ "mcpServers": { "broken": ` // 截断
	if err := os.WriteFile(path, []byte(broken), 0o600); err != nil {
		t.Fatal(err)
	}
	if rt.Status(TargetTraeGlobal) != StatusNeedsSync {
		t.Fatalf("损坏 JSON 应为 needs_sync")
	}
	if _, err := rt.Write(TargetTraeGlobal, MethodHTTP); err == nil {
		t.Fatalf("损坏 JSON 应拒绝写入")
	} else if !strings.Contains(err.Error(), "JSON") {
		t.Fatalf("错误说明应指出 JSON 问题：%v", err)
	}
	data, _ := os.ReadFile(path)
	if string(data) != broken {
		t.Fatalf("失败后原文件不应改变")
	}
	// 需求要求解析失败时也自动备份原文件，便于用户恢复
	entries, _ := os.ReadDir(filepath.Dir(path))
	backupFound := ""
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), "mcp.json.bak-") {
			backupFound = e.Name()
		}
		if strings.Contains(e.Name(), ".tmp") {
			t.Fatalf("解析失败不应遗留临时文件：%s", e.Name())
		}
	}
	if backupFound == "" {
		t.Fatalf("解析失败时应自动备份原文件")
	}
	backupData, _ := os.ReadFile(filepath.Join(filepath.Dir(path), backupFound))
	if string(backupData) != broken {
		t.Fatalf("备份内容应与损坏原文件一致")
	}
}

func TestProjectTargetRequiresDirectory(t *testing.T) {
	rt := testRuntime(t)
	rt.ProjectDir = ""
	target, _ := rt.ResolveTarget(TargetTraeProject)
	if target.Path != "" || target.Reason == "" {
		t.Fatalf("未选项目目录时应给出原因：%+v", target)
	}
	if rt.Status(TargetTraeProject) != StatusUnconfigured {
		t.Fatalf("未选项目目录应为 unconfigured")
	}
	if _, err := rt.Write(TargetTraeProject, MethodHTTP); err == nil || !strings.Contains(err.Error(), "项目目录") {
		t.Fatalf("未选项目目录写入应报中文错误：%v", err)
	}
	if _, err := rt.Write(TargetTraeProject, "bogus"); err == nil {
		t.Fatalf("不支持的方式应报错")
	}
}

func TestCodexTOMLWriteMergePreserveCommentsAndCRLF(t *testing.T) {
	rt := testRuntime(t)
	path, _ := rt.CodexConfigPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	original := strings.Join([]string{
		"# 顶部注释",
		"model = \"gpt-5\"",
		"",
		"[mcp_servers.other]",
		"command = \"other.exe\"",
		"args = [\"--flag\"]",
		"",
		"[mcp_servers.ai-artifact-workbench]",
		"url = \"http://127.0.0.1:1/mcp\"",
		"# 旧注释",
		"[mcp_servers.ai-artifact-workbench.http_headers]",
		"Authorization = \"Bearer old\"",
		"",
		"[profiles.default]",
		"# 末尾注释",
		"approval = \"never\"",
		"",
	}, "\r\n")
	if err := os.WriteFile(path, []byte(original), 0o600); err != nil {
		t.Fatal(err)
	}
	if rt.Status(TargetCodex) != StatusNeedsSync {
		t.Fatalf("旧配置应为 needs_sync，实际 %s", rt.Status(TargetCodex))
	}
	res, err := rt.Write(TargetCodex, MethodHTTP)
	if err != nil {
		t.Fatal(err)
	}
	if res.BackupPath == "" {
		t.Fatalf("应生成备份")
	}
	data, _ := os.ReadFile(path)
	got := string(data)
	if !strings.Contains(got, "\r\n") {
		t.Fatalf("应保留 CRLF 换行：%q", got)
	}
	if strings.Contains(strings.ReplaceAll(got, "\r\n", "\n"), "\n\n\n") {
		t.Fatalf("不应产生多余空行：\n%s", got)
	}
	for _, want := range []string{
		"# 顶部注释", `model = "gpt-5"`, "[mcp_servers.other]", "command = \"other.exe\"",
		"[profiles.default]", "# 末尾注释", `approval = "never"`,
		"[mcp_servers.ai-artifact-workbench]",
		`url = "http://127.0.0.1:17881/mcp"`,
		`http_headers = { Authorization = "Bearer abcdef0123456789" }`,
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("更新后缺少 %q：\n%s", want, got)
		}
	}
	if strings.Contains(got, "http_headers.Authorization") || strings.Contains(got, "旧注释") {
		t.Fatalf("旧子表与旧段内容应被替换：\n%s", got)
	}
	if strings.Contains(got, "mcp-servers") {
		t.Fatalf("不应改写其他段")
	}
	if rt.Status(TargetCodex) != StatusConsistent {
		t.Fatalf("写入后应为 consistent，实际 %s", rt.Status(TargetCodex))
	}

	// stdio 模式替换原有 http 段
	if _, err := rt.Write(TargetCodex, MethodStdio); err != nil {
		t.Fatal(err)
	}
	data, _ = os.ReadFile(path)
	got = string(data)
	if !strings.Contains(got, "command = ") || !strings.Contains(got, "WORKBENCH_MCP_TOKEN = \"abcdef0123456789\"") {
		t.Fatalf("stdio 段未写入：\n%s", got)
	}
	if strings.Contains(got, "http_headers") {
		t.Fatalf("stdio 替换后不应保留旧 http_headers：\n%s", got)
	}
	if rt.Status(TargetCodex) != StatusConsistent {
		t.Fatalf("stdio 写入后应为 consistent")
	}
	// 其他配置段仍在
	if !strings.Contains(got, "[profiles.default]") || !strings.Contains(got, "# 顶部注释") {
		t.Fatalf("其他内容应保留：\n%s", got)
	}
}

func TestTOMLAppendAndPreserveBOM(t *testing.T) {
	rt := testRuntime(t)
	path, _ := rt.CodexConfigPath()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	original := "\xef\xbb\xbf# 仅注释\nmodel = \"gpt-5\"\n"
	if err := os.WriteFile(path, []byte(original), 0o600); err != nil {
		t.Fatal(err)
	}
	if rt.Status(TargetCodex) != StatusUnconfigured {
		t.Fatalf("没有目标段应为 unconfigured")
	}
	if _, err := rt.Write(TargetCodex, MethodHTTP); err != nil {
		t.Fatal(err)
	}
	data, _ := os.ReadFile(path)
	got := string(data)
	if !strings.HasPrefix(got, "\xef\xbb\xbf") {
		t.Fatalf("应保留 UTF-8 BOM")
	}
	if !strings.Contains(got, "model = \"gpt-5\"\n\n[mcp_servers.ai-artifact-workbench]") {
		t.Fatalf("缺失时应空一行追加：\n%q", got)
	}
	if rt.Status(TargetCodex) != StatusConsistent {
		t.Fatalf("追加后应一致")
	}
}

func TestTOMLParserEdgeCases(t *testing.T) {
	text := `[mcp_servers."ai-artifact-workbench"]
url = "http://127.0.0.1:17881/mcp" # 行内注释
http_headers = { Authorization = "Bearer abcdef0123456789", X = 'literal # not comment' }

[mcp_servers.'ai-artifact-workbench'.env]
WORKBENCH_MCP_URL = "http://127.0.0.1:17881/mcp"
WORKBENCH_MCP_TOKEN = 'abcdef0123456789'

[other]
url = "x"
`
	rt := testRuntime(t)
	if got := rt.tomlStatus(text); got != StatusConsistent {
		t.Fatalf("应解析带引号键名/子表/字面量字符串，得到 %s", got)
	}
	sections := parseTOMLTargetSections(text)
	if len(sections) != 2 {
		t.Fatalf("应识别 2 个目标段，得到 %d", len(sections))
	}
	if sections[1].values["env.WORKBENCH_MCP_TOKEN"] != "abcdef0123456789" {
		t.Fatalf("子表 env 解析失败：%v", sections[1].values)
	}
	// 更新后应合并为一个目标段
	updated := updateTOML(text, "[mcp_servers.ai-artifact-workbench]\nurl = \"http://127.0.0.1:17881/mcp\"\nhttp_headers = { Authorization = \"Bearer abcdef0123456789\" }")
	if strings.Count(updated, "ai-artifact-workbench") != 1 {
		t.Fatalf("重复目标段应合并：\n%s", updated)
	}
	if !strings.Contains(updated, "[other]") || !strings.Contains(updated, `url = "x"`) {
		t.Fatalf("其他段应保留：\n%s", updated)
	}
	if !strings.HasSuffix(updated, "\n") {
		t.Fatalf("输出应以换行结尾")
	}
}

func TestTOMLParseTableHeader(t *testing.T) {
	cases := []struct {
		line  string
		segs  []string
		ok    bool
		array bool
	}{
		{"[mcp_servers.ai-artifact-workbench]", []string{"mcp_servers", "ai-artifact-workbench"}, true, false},
		{`  [ mcp_servers . "ai-artifact-workbench" ] # c`, []string{"mcp_servers", "ai-artifact-workbench"}, true, false},
		{`[mcp_servers.'ai-artifact-workbench'.env]`, []string{"mcp_servers", "ai-artifact-workbench", "env"}, true, false},
		{`[[a.b]]`, []string{"a", "b"}, true, true},
		{`# [mcp_servers.ai-artifact-workbench]`, nil, false, false},
		{`key = "x"`, nil, false, false},
		{`[unclosed`, nil, false, false},
	}
	for _, c := range cases {
		segs, arr, ok := parseTableHeaderLine(c.line)
		if ok != c.ok || arr != c.array {
			t.Fatalf("行 %q 解析状态不符：ok=%v arr=%v segs=%v", c.line, ok, arr, segs)
		}
		if ok {
			if len(segs) != len(c.segs) {
				t.Fatalf("行 %q 段数不符：%v", c.line, segs)
			}
			for i := range segs {
				if segs[i] != c.segs[i] {
					t.Fatalf("行 %q 第 %d 段不符：%v", c.line, i, segs)
				}
			}
		}
	}
}
