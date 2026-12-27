package clients

import (
	"encoding/json"
	"strings"
)

const (
	StatusUnconfigured = "unconfigured"
	StatusNeedsSync    = "needs_sync"
	StatusConsistent   = "consistent"
)

// Status 返回单个客户端配置目标的三态状态。
func (r Runtime) Status(targetID string) string {
	target, err := r.ResolveTarget(targetID)
	if err != nil || target.Path == "" {
		return StatusUnconfigured
	}
	text, exists, _, err := readTextFile(target.Path)
	if err != nil || !exists {
		return StatusUnconfigured
	}
	if strings.TrimSpace(text) == "" {
		return StatusUnconfigured
	}
	if targetID == TargetCodex {
		return r.tomlStatus(text)
	}
	return r.jsonStatus(text)
}

// StatusAll 返回三个目标的当前状态映射。
func (r Runtime) StatusAll() map[string]string {
	out := map[string]string{}
	for _, t := range r.ResolveTargets() {
		out[t.ID] = r.Status(t.ID)
	}
	return out
}

// ConsistentMethod 返回当前配置匹配的方式（http 或 stdio）；不一致或未配置时返回空字符串。
func (r Runtime) ConsistentMethod(targetID string) string {
	target, err := r.ResolveTarget(targetID)
	if err != nil || target.Path == "" {
		return ""
	}
	text, exists, _, readErr := readTextFile(target.Path)
	if readErr != nil || !exists || strings.TrimSpace(text) == "" {
		return ""
	}
	if targetID == TargetCodex {
		for _, section := range parseTOMLTargetSections(text) {
			if r.tomlSectionMatchesHTTP(section.values) {
				return MethodHTTP
			}
			if r.tomlSectionMatchesStdio(section.values) {
				return MethodStdio
			}
		}
		return ""
	}
	var root map[string]any
	if err := json.Unmarshal([]byte(text), &root); err != nil || root == nil {
		return ""
	}
	servers, ok := root["mcpServers"].(map[string]any)
	if !ok {
		return ""
	}
	entry, ok := servers[ServerKey].(map[string]any)
	if !ok {
		return ""
	}
	if r.jsonEntryMatchesHTTP(entry) {
		return MethodHTTP
	}
	if r.jsonEntryMatchesStdio(entry) {
		return MethodStdio
	}
	return ""
}

func (r Runtime) jsonStatus(text string) string {
	var root map[string]any
	if err := json.Unmarshal([]byte(text), &root); err != nil || root == nil {
		return StatusNeedsSync
	}
	rawServers, ok := root["mcpServers"]
	if !ok || rawServers == nil {
		return StatusUnconfigured
	}
	servers, ok := rawServers.(map[string]any)
	if !ok {
		return StatusNeedsSync
	}
	rawEntry, ok := servers[ServerKey]
	if !ok || rawEntry == nil {
		return StatusUnconfigured
	}
	entry, ok := rawEntry.(map[string]any)
	if !ok {
		return StatusNeedsSync
	}
	if r.jsonEntryMatchesHTTP(entry) || r.jsonEntryMatchesStdio(entry) {
		return StatusConsistent
	}
	return StatusNeedsSync
}

func jsonString(m map[string]any, key string) string {
	v, ok := m[key]
	if !ok {
		return ""
	}
	s, ok := v.(string)
	if !ok {
		return ""
	}
	return s
}

func (r Runtime) jsonEntryMatchesHTTP(entry map[string]any) bool {
	if jsonString(entry, "url") != r.Endpoint() {
		return false
	}
	headersRaw, ok := entry["headers"]
	if !ok {
		return false
	}
	headers, ok := headersRaw.(map[string]any)
	if !ok {
		return false
	}
	return jsonString(headers, "Authorization") == r.Bearer()
}

func (r Runtime) jsonEntryMatchesStdio(entry map[string]any) bool {
	if jsonString(entry, "command") != r.BridgePathOrDefault() {
		return false
	}
	envRaw, ok := entry["env"]
	if !ok {
		return false
	}
	env, ok := envRaw.(map[string]any)
	if !ok {
		return false
	}
	return jsonString(env, "WORKBENCH_MCP_URL") == r.Endpoint() &&
		jsonString(env, "WORKBENCH_MCP_TOKEN") == r.Token
}

func (r Runtime) tomlSectionMatchesHTTP(values map[string]string) bool {
	return values["url"] == r.Endpoint() && values["http_headers.Authorization"] == r.Bearer()
}

func (r Runtime) tomlSectionMatchesStdio(values map[string]string) bool {
	return values["command"] == r.BridgePathOrDefault() &&
		values["env.WORKBENCH_MCP_URL"] == r.Endpoint() &&
		values["env.WORKBENCH_MCP_TOKEN"] == r.Token
}

func (r Runtime) tomlStatus(text string) string {
	sections := parseTOMLTargetSections(text)
	if len(sections) == 0 {
		return StatusUnconfigured
	}
	for _, section := range sections {
		if r.tomlSectionMatchesHTTP(section.values) || r.tomlSectionMatchesStdio(section.values) {
			return StatusConsistent
		}
	}
	return StatusNeedsSync
}
