package clients

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"

	"ai-artifact-workbench/internal/model"
)

type authHeader struct {
	Authorization string `json:"Authorization"`
}

type httpServerEntry struct {
	Type    string     `json:"type"`
	URL     string     `json:"url"`
	Headers authHeader `json:"headers"`
}

type stdioEnvEntry struct {
	WorkbenchMCPURL   string `json:"WORKBENCH_MCP_URL"`
	WorkbenchMCPToken string `json:"WORKBENCH_MCP_TOKEN"`
}

type stdioServerEntry struct {
	Type    string        `json:"type"`
	Command string        `json:"command"`
	Args    []string      `json:"args"`
	Env     stdioEnvEntry `json:"env"`
}

type traeRoot struct {
	MCPServers map[string]any `json:"mcpServers"`
}

func (r Runtime) serverEntry(method string) (any, error) {
	switch method {
	case MethodHTTP:
		return httpServerEntry{
			Type:    "http",
			URL:     r.Endpoint(),
			Headers: authHeader{Authorization: r.Bearer()},
		}, nil
	case MethodStdio:
		return stdioServerEntry{
			Type:    "stdio",
			Command: r.BridgePathOrDefault(),
			Args:    []string{},
			Env: stdioEnvEntry{
				WorkbenchMCPURL:   r.Endpoint(),
				WorkbenchMCPToken: r.Token,
			},
		}, nil
	default:
		return nil, fmt.Errorf("不支持的配置方式：%s（仅支持 http 或 stdio）。", method)
	}
}

// JSONTemplate 返回 TRAE 使用的 mcp.json 配置文本（两空格缩进，不含末尾换行）。
func (r Runtime) JSONTemplate(method string) (string, error) {
	entry, err := r.serverEntry(method)
	if err != nil {
		return "", err
	}
	root := traeRoot{MCPServers: map[string]any{ServerKey: entry}}
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(root); err != nil {
		return "", err
	}
	return strings.TrimRight(buf.String(), "\n"), nil
}

// tomlQuote 将字符串编码为 TOML 基本字符串。
func tomlQuote(s string) string {
	var b strings.Builder
	b.WriteByte('"')
	for _, r := range s {
		switch r {
		case '\\':
			b.WriteString(`\\`)
		case '"':
			b.WriteString(`\"`)
		case '\b':
			b.WriteString(`\b`)
		case '\t':
			b.WriteString(`\t`)
		case '\n':
			b.WriteString(`\n`)
		case '\f':
			b.WriteString(`\f`)
		case '\r':
			b.WriteString(`\r`)
		default:
			if r < 0x20 || r == 0x7f {
				fmt.Fprintf(&b, `\u%04X`, r)
			} else {
				b.WriteRune(r)
			}
		}
	}
	b.WriteByte('"')
	return b.String()
}

// TOMLTemplate 返回 Codex 使用的 config.toml 目标配置段（不含末尾换行）。
func (r Runtime) TOMLTemplate(method string) (string, error) {
	lines := []string{fmt.Sprintf("[mcp_servers.%s]", ServerKey)}
	switch method {
	case MethodHTTP:
		lines = append(lines,
			fmt.Sprintf("url = %s", tomlQuote(r.Endpoint())),
			fmt.Sprintf("http_headers = { Authorization = %s }", tomlQuote(r.Bearer())),
			"startup_timeout_sec = 20",
		)
	case MethodStdio:
		lines = append(lines,
			fmt.Sprintf("command = %s", tomlQuote(r.BridgePathOrDefault())),
			"args = []",
			fmt.Sprintf("env = { WORKBENCH_MCP_URL = %s, WORKBENCH_MCP_TOKEN = %s }", tomlQuote(r.Endpoint()), tomlQuote(r.Token)),
		)
	default:
		return "", fmt.Errorf("不支持的配置方式：%s（仅支持 http 或 stdio）。", method)
	}
	return strings.Join(lines, "\n"), nil
}

// Template 返回指定目标与方式的配置文本。
func (r Runtime) Template(targetID, method string) (string, error) {
	switch targetID {
	case TargetTraeGlobal, TargetTraeProject:
		return r.JSONTemplate(method)
	case TargetCodex:
		return r.TOMLTemplate(method)
	default:
		return "", fmt.Errorf("未知的客户端配置目标：%s", targetID)
	}
}

// MaskSecret 将文本中的口令替换为掩码。
func MaskSecret(text, secret string) string {
	if secret == "" {
		return text
	}
	return strings.ReplaceAll(text, secret, MaskValue)
}

// Previews 返回 6 组目标×方式的掩码与明文预览。
func (r Runtime) Previews() []model.ClientConfigPreviewEntry {
	methods := []string{MethodHTTP, MethodStdio}
	var out []model.ClientConfigPreviewEntry
	for _, target := range r.ResolveTargets() {
		for _, method := range methods {
			revealed, err := r.Template(target.ID, method)
			if err != nil {
				revealed = ""
			}
			out = append(out, model.ClientConfigPreviewEntry{
				TargetID: target.ID,
				Method:   method,
				Masked:   MaskSecret(revealed, r.Token),
				Revealed: revealed,
				Path:     target.Path,
			})
		}
	}
	return out
}

// PreviewFor 返回特定目标与方式的预览条目。
func (r Runtime) PreviewFor(targetID, method string) (model.ClientConfigPreviewEntry, error) {
	text, err := r.Template(targetID, method)
	if err != nil {
		return model.ClientConfigPreviewEntry{}, err
	}
	target, err := r.ResolveTarget(targetID)
	if err != nil {
		return model.ClientConfigPreviewEntry{}, err
	}
	return model.ClientConfigPreviewEntry{
		TargetID: targetID,
		Method:   method,
		Masked:   MaskSecret(text, r.Token),
		Revealed: text,
		Path:     target.Path,
	}, nil
}
