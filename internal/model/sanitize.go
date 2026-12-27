package model

import (
	"fmt"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"
)

// MaskedValue 是敏感环境变量值在界面与导出中的统一掩码。
const MaskedValue = "••••••"

// ValidKinds 列出允许的产物类型。
var ValidKinds = []string{KindFile, KindCommand}

// ValidRunModes 列出允许的运行方式。
var ValidRunModes = []string{RunModeInApp, RunModeExternal}

// ValidShells 列出允许的命令解释器类型。
var ValidShells = []string{ShellCMD, ShellPowerShell}

// ValidSubtypes 列出允许的细分类型。
var ValidSubtypes = []string{
	"exe", "doc", "sheet", "presentation", "pdf", "image", "archive", "shortcut", "other",
	"script_cmd", "script_ps", "script_other", "command",
}

// ValidSources 列出允许的记录来源。
var ValidSources = []string{SourceManual, SourceDragDrop, SourceImport, SourceMCP}

// ValidSourceClients 列出允许的来源客户端标识。
var ValidSourceClients = []string{"manual", "dragdrop", "import", "trae", "codex", "other_ai"}

// ContainsString 判断切片是否包含目标字符串。
func ContainsString(list []string, target string) bool {
	for _, v := range list {
		if v == target {
			return true
		}
	}
	return false
}

// NormalizeWindowsPath 规整 Windows 路径的斜杠、重复分隔符与尾部反斜杠。
func NormalizeWindowsPath(input string) string {
	trimmed := strings.ReplaceAll(strings.TrimSpace(input), "/", "\\")
	if trimmed == "" {
		return ""
	}
	isUNC := strings.HasPrefix(trimmed, `\\`)
	body := trimmed
	if isUNC {
		body = trimmed[2:]
	}
	for strings.Contains(body, `\\`) {
		body = strings.ReplaceAll(body, `\\`, `\`)
	}
	result := body
	if isUNC {
		result = `\\` + body
	}
	rootLike := isDriveRoot(result) || isUNCRoot(result)
	if !rootLike {
		result = strings.TrimRight(result, `\`)
	}
	return result
}

func isDriveRoot(p string) bool {
	if len(p) == 3 && ((p[0] >= 'A' && p[0] <= 'Z') || (p[0] >= 'a' && p[0] <= 'z')) && p[1] == ':' && p[2] == '\\' {
		return true
	}
	return false
}

func isUNCRoot(p string) bool {
	if !strings.HasPrefix(p, `\\`) {
		return false
	}
	rest := p[2:]
	parts := strings.Split(rest, `\`)
	return len(parts) == 2 && parts[0] != "" && parts[1] != ""
}

// PathKey 返回用于幂等匹配的规范化路径键（小写、正斜杠、去尾部斜杠）。
func PathKey(input string) string {
	normalized := NormalizeWindowsPath(input)
	if normalized == "" {
		return ""
	}
	key := strings.ToLower(strings.ReplaceAll(normalized, `\`, "/"))
	key = strings.TrimRight(key, "/")
	if len(key) == 2 && key[1] == ':' {
		key += "/"
	}
	return key
}

// GetBaseName 返回路径最后一段。
func GetBaseName(input string) string {
	normalized := NormalizeWindowsPath(input)
	if normalized == "" {
		return ""
	}
	idx := strings.LastIndex(normalized, `\`)
	if idx >= 0 {
		return normalized[idx+1:]
	}
	return normalized
}

// StripExtension 移除文件名最后一段扩展名。
func StripExtension(name string) string {
	idx := strings.LastIndex(name, ".")
	if idx <= 0 {
		return name
	}
	return name[:idx]
}

// GetParentPath 返回路径所在目录。
func GetParentPath(input string) string {
	normalized := NormalizeWindowsPath(input)
	if isDriveRoot(normalized) {
		return normalized
	}
	idx := strings.LastIndex(normalized, `\`)
	if idx < 0 {
		return ""
	}
	if idx == 2 && len(normalized) >= 2 && normalized[1] == ':' {
		return normalized[:3]
	}
	return normalized[:idx]
}

// JoinWindowsPath 拼接目录与相对路径。
func JoinWindowsPath(dir, relative string) string {
	d := NormalizeWindowsPath(dir)
	r := strings.TrimLeft(strings.ReplaceAll(relative, "/", `\`), `\`)
	if d == "" {
		return r
	}
	return NormalizeWindowsPath(d + `\` + r)
}

// InferSubtypeFromPath 按扩展名推断细分类型。
func InferSubtypeFromPath(input string) string {
	name := strings.ToLower(GetBaseName(input))
	ext := ""
	if idx := strings.LastIndex(name, "."); idx >= 0 {
		ext = name[idx:]
	}
	switch ext {
	case ".exe", ".msi":
		return "exe"
	case ".doc", ".docx", ".txt", ".md":
		return "doc"
	case ".xls", ".xlsx", ".csv":
		return "sheet"
	case ".ppt", ".pptx":
		return "presentation"
	case ".pdf":
		return "pdf"
	case ".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".svg":
		return "image"
	case ".zip", ".7z", ".rar":
		return "archive"
	case ".lnk", ".url":
		return "shortcut"
	case ".ps1":
		return "script_ps"
	case ".cmd", ".bat":
		return "script_cmd"
	case ".py", ".js", ".vbs", ".ts", ".mjs":
		return "script_other"
	default:
		return "other"
	}
}

// DefaultIconForSubtype 返回细分类型对应的内置默认图标标识。
func DefaultIconForSubtype(subtype string) string {
	switch subtype {
	case "exe":
		return "app-window"
	case "doc":
		return "file-text"
	case "sheet":
		return "file-sheet"
	case "presentation":
		return "monitor"
	case "pdf":
		return "book-open"
	case "image":
		return "image"
	case "archive":
		return "file-archive"
	case "shortcut":
		return "link"
	case "script_cmd", "script_ps", "script_other":
		return "file-code"
	case "command":
		return "terminal"
	default:
		return "package"
	}
}

// DefaultColorForSubtype 返回细分类型对应的默认强调色。
func DefaultColorForSubtype(subtype string) string {
	switch subtype {
	case "exe":
		return "#0F8A7E"
	case "doc":
		return "#2563EB"
	case "sheet":
		return "#15803D"
	case "presentation":
		return "#D97706"
	case "pdf":
		return "#DC2626"
	case "image":
		return "#C2410C"
	case "archive":
		return "#7C5B45"
	case "shortcut":
		return "#4F46E5"
	case "script_cmd":
		return "#475569"
	case "script_ps":
		return "#0E7490"
	case "script_other":
		return "#B45309"
	case "command":
		return "#0B7268"
	default:
		return "#64748B"
	}
}

// SanitizeText 限制文本长度，非字符串时返回回退值。
func SanitizeText(value any, fallback string) string {
	if s, ok := value.(string); ok {
		return truncateRunes(s, 2000)
	}
	return fallback
}

// SanitizeStringArray 清洗标签数组：去空、限制单项 24 字与最多 20 项。
func SanitizeStringArray(value any) []string {
	result := []string{}
	arr, ok := value.([]any)
	if !ok {
		if typed, ok2 := value.([]string); ok2 {
			for _, v := range typed {
				trimmed := strings.TrimSpace(v)
				if trimmed == "" {
					continue
				}
				result = append(result, truncateRunes(trimmed, 24))
				if len(result) >= 20 {
					break
				}
			}
			return result
		}
		return result
	}
	for _, item := range arr {
		s, ok := item.(string)
		if !ok {
			continue
		}
		trimmed := strings.TrimSpace(s)
		if trimmed == "" {
			continue
		}
		result = append(result, truncateRunes(trimmed, 24))
		if len(result) >= 20 {
			break
		}
	}
	return result
}

// SanitizeTags 清洗已定型字符串切片的标签。
func SanitizeTags(tags []string) []string {
	result := []string{}
	for _, tag := range tags {
		trimmed := strings.TrimSpace(tag)
		if trimmed == "" {
			continue
		}
		result = append(result, truncateRunes(trimmed, 24))
		if len(result) >= 20 {
			break
		}
	}
	return result
}

// SanitizeEnv 清洗环境变量：忽略敏感口令键与空键，值限制 500 字。
func SanitizeEnv(value any) map[string]string {
	env := map[string]string{}
	switch typed := value.(type) {
	case map[string]any:
		for k, v := range typed {
			if isSkippedImportEnvKey(k) {
				continue
			}
			s, ok := v.(string)
			if !ok {
				continue
			}
			key := strings.TrimSpace(k)
			if key == "" {
				continue
			}
			env[key] = truncateRunes(s, 500)
		}
	case map[string]string:
		for k, v := range typed {
			if isSkippedImportEnvKey(k) {
				continue
			}
			key := strings.TrimSpace(k)
			if key == "" {
				continue
			}
			env[key] = truncateRunes(v, 500)
		}
	}
	return env
}

func isSkippedImportEnvKey(k string) bool {
	switch strings.ToLower(strings.TrimSpace(k)) {
	case "token", "mcptoken", "access_token":
		return true
	}
	return false
}

func truncateRunes(s string, max int) string {
	if utf8.RuneCountInString(s) <= max {
		return s
	}
	runes := []rune(s)
	return string(runes[:max])
}

// IsSensitiveKey 判断环境变量键名是否包含敏感词。
func IsSensitiveKey(key string) bool {
	upper := strings.ToUpper(key)
	for _, word := range []string{"TOKEN", "PASSWORD", "SECRET", "KEY", "AUTH"} {
		if strings.Contains(upper, word) {
			return true
		}
	}
	return false
}

// MaskValue 对敏感键的非空值返回统一掩码。
func MaskValue(key, value string) string {
	if !IsSensitiveKey(key) {
		return value
	}
	if value == "" {
		return ""
	}
	return MaskedValue
}

// MaskEnvRecord 返回敏感值被掩码后的环境变量副本。
func MaskEnvRecord(env map[string]string) map[string]string {
	next := make(map[string]string, len(env))
	for k, v := range env {
		next[k] = MaskValue(k, v)
	}
	return next
}

// MergeSensitiveEnv 合并导入环境变量：掩码值保留旧值，其余覆盖。
func MergeSensitiveEnv(previous, incoming map[string]string) map[string]string {
	merged := make(map[string]string, len(previous)+len(incoming))
	for k, v := range previous {
		merged[k] = v
	}
	for k, v := range incoming {
		if v == MaskedValue {
			if _, ok := previous[k]; ok {
				continue
			}
		}
		merged[k] = v
	}
	return merged
}

// UniqueSiblingName 在同级重名时生成「（恢复）」或递增序号的新名称。
func UniqueSiblingName(name string, taken []string) string {
	lower := make(map[string]struct{}, len(taken))
	for _, t := range taken {
		lower[strings.ToLower(t)] = struct{}{}
	}
	if _, exists := lower[strings.ToLower(name)]; !exists {
		return name
	}
	first := name + "（恢复）"
	if _, exists := lower[strings.ToLower(first)]; !exists {
		return first
	}
	i := 2
	for {
		candidate := fmt.Sprintf("%s（恢复 %d）", name, i)
		if _, exists := lower[strings.ToLower(candidate)]; !exists {
			return candidate
		}
		i++
	}
}

// NormalizePageURL 规范化并校验产物页面地址：允许留空；未带协议时补 http://，仅允许 http 或 https。
func NormalizePageURL(input string) (string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", nil
	}
	if utf8.RuneCountInString(trimmed) > 2048 {
		return "", fmt.Errorf("页面地址不能超过 2048 个字符。")
	}
	if strings.ContainsAny(trimmed, " \t\r\n") || strings.Contains(trimmed, `\`) {
		return "", fmt.Errorf("页面地址格式不正确，请填写 http:// 或 https:// 开头的完整网址。")
	}
	candidate := trimmed
	if !strings.Contains(candidate, "://") {
		candidate = "http://" + candidate
	}
	parsed, err := url.Parse(candidate)
	if err != nil || parsed.Host == "" {
		return "", fmt.Errorf("页面地址格式不正确，请填写 http:// 或 https:// 开头的完整网址。")
	}
	scheme := strings.ToLower(parsed.Scheme)
	if scheme != "http" && scheme != "https" {
		return "", fmt.Errorf("页面地址仅支持 http 或 https 协议。")
	}
	parsed.Scheme = scheme
	return parsed.String(), nil
}

// ValidateAutoDelay 校验自动运行延迟秒数范围。
func ValidateAutoDelay(sec int) error {
	if sec < 0 || sec > 300 {
		return fmt.Errorf("延迟秒数需为 0 到 300 之间的整数。")
	}
	return nil
}

// ValidateFolderName 校验目录名称：非空且不含路径分隔符与非法字符。
func ValidateFolderName(name string) error {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return fmt.Errorf("请填写目录名称。")
	}
	if len([]rune(trimmed)) > 80 {
		return fmt.Errorf("目录名称不能超过 80 个字符。")
	}
	for _, r := range trimmed {
		if strings.ContainsRune(`/\:*?"<>|`, r) {
			return fmt.Errorf("目录名称「%s」不能包含 / \\ : * ? \" < > | 等特殊字符。", trimmed)
		}
	}
	if trimmed == "." || trimmed == ".." {
		return fmt.Errorf("目录名称不能为 . 或 ..。")
	}
	return nil
}

// FormatNowMillis 返回当前毫秒时间戳。
func NowMillis() int64 {
	return time.Now().UnixMilli()
}
