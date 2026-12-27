package clients

import (
	"strconv"
	"strings"
)

func isTargetSegs(segs []string) bool {
	return len(segs) >= 2 && segs[0] == "mcp_servers" && segs[1] == ServerKey
}

// parseTableHeaderLine 解析一行 TOML 表头（支持普通表与数组表、带引号的键名）。
func parseTableHeaderLine(line string) (segs []string, array bool, ok bool) {
	trimmed := strings.TrimSpace(line)
	if len(trimmed) == 0 || trimmed[0] != '[' {
		return nil, false, false
	}
	start := 1
	if strings.HasPrefix(trimmed, "[[") {
		array = true
		start = 2
	}
	inBasic := false
	inLiteral := false
	escaped := false
	closeIdx := -1
	i := start
	for i < len(trimmed) {
		c := trimmed[i]
		if inBasic {
			if escaped {
				escaped = false
			} else if c == '\\' {
				escaped = true
			} else if c == '"' {
				inBasic = false
			}
			i++
			continue
		}
		if inLiteral {
			if c == '\'' {
				inLiteral = false
			}
			i++
			continue
		}
		switch c {
		case '"':
			inBasic = true
			i++
		case '\'':
			inLiteral = true
			i++
		case ']':
			if array {
				if i+1 < len(trimmed) && trimmed[i+1] == ']' {
					closeIdx = i
					i += 2
					goto done
				}
				return nil, false, false
			}
			closeIdx = i
			i++
			goto done
		case '[':
			return nil, false, false
		default:
			i++
		}
	}
done:
	if closeIdx < 0 {
		return nil, false, false
	}
	rest := strings.TrimSpace(trimmed[i:])
	if rest != "" && !strings.HasPrefix(rest, "#") {
		return nil, false, false
	}
	inner := strings.TrimSpace(trimmed[start:closeIdx])
	if inner == "" {
		return nil, false, false
	}
	segs, ok = parseDottedKey(inner)
	if !ok {
		return nil, false, false
	}
	return segs, array, true
}

// parseDottedKey 解析裸键或带引号键组成的点分键名。
func parseDottedKey(s string) ([]string, bool) {
	var segs []string
	i := 0
	n := len(s)
	for {
		for i < n && (s[i] == ' ' || s[i] == '\t') {
			i++
		}
		if i >= n {
			return nil, false
		}
		var seg string
		switch s[i] {
		case '"':
			val, next, ok := parseTOMLBasicAt(s, i)
			if !ok {
				return nil, false
			}
			seg = val
			i = next
		case '\'':
			end := strings.IndexByte(s[i+1:], '\'')
			if end < 0 {
				return nil, false
			}
			seg = s[i+1 : i+1+end]
			i = i + 1 + end + 1
		default:
			start := i
			for i < n && s[i] != '.' && s[i] != ' ' && s[i] != '\t' {
				if s[i] == '"' || s[i] == '\'' || s[i] == '[' || s[i] == ']' || s[i] == '=' || s[i] == '{' || s[i] == '}' || s[i] == ',' {
					return nil, false
				}
				i++
			}
			seg = s[start:i]
			if seg == "" {
				return nil, false
			}
		}
		segs = append(segs, seg)
		for i < n && (s[i] == ' ' || s[i] == '\t') {
			i++
		}
		if i >= n {
			break
		}
		if s[i] != '.' {
			return nil, false
		}
		i++
		if i >= n {
			return nil, false
		}
	}
	return segs, true
}

func parseTOMLBasicAt(s string, start int) (string, int, bool) {
	if start >= len(s) || s[start] != '"' {
		return "", start, false
	}
	var b strings.Builder
	i := start + 1
	n := len(s)
	for i < n {
		c := s[i]
		if c == '"' {
			return b.String(), i + 1, true
		}
		if c != '\\' {
			b.WriteByte(c)
			i++
			continue
		}
		if i+1 >= n {
			return "", start, false
		}
		e := s[i+1]
		switch e {
		case 'b':
			b.WriteByte('\b')
			i += 2
		case 't':
			b.WriteByte('\t')
			i += 2
		case 'n':
			b.WriteByte('\n')
			i += 2
		case 'f':
			b.WriteByte('\f')
			i += 2
		case 'r':
			b.WriteByte('\r')
			i += 2
		case '"':
			b.WriteByte('"')
			i += 2
		case '\\':
			b.WriteByte('\\')
			i += 2
		case 'u':
			if i+6 > n {
				return "", start, false
			}
			v, err := strconv.ParseUint(s[i+2:i+6], 16, 32)
			if err != nil {
				return "", start, false
			}
			b.WriteRune(rune(v))
			i += 6
		case 'U':
			if i+10 > n {
				return "", start, false
			}
			v, err := strconv.ParseUint(s[i+2:i+10], 16, 32)
			if err != nil {
				return "", start, false
			}
			b.WriteRune(rune(v))
			i += 10
		default:
			return "", start, false
		}
	}
	return "", start, false
}

// parseTOMLStringPrefix 解析以引号开头的值并返回剩余文本。
func parseTOMLStringPrefix(s string) (string, string, bool) {
	s = strings.TrimLeft(s, " \t")
	if len(s) == 0 {
		return "", "", false
	}
	if s[0] == '"' {
		val, next, ok := parseTOMLBasicAt(s, 0)
		if !ok {
			return "", "", false
		}
		return val, s[next:], true
	}
	if s[0] == '\'' {
		end := strings.IndexByte(s[1:], '\'')
		if end < 0 {
			return "", "", false
		}
		return s[1 : 1+end], s[2+end:], true
	}
	return "", "", false
}

// stripTOMLComment 去除引号外的 # 注释。
func stripTOMLComment(s string) string {
	inBasic := false
	inLiteral := false
	escaped := false
	for i := 0; i < len(s); i++ {
		c := s[i]
		if inBasic {
			if escaped {
				escaped = false
			} else if c == '\\' {
				escaped = true
			} else if c == '"' {
				inBasic = false
			}
			continue
		}
		if inLiteral {
			if c == '\'' {
				inLiteral = false
			}
			continue
		}
		switch c {
		case '"':
			inBasic = true
		case '\'':
			inLiteral = true
		case '#':
			return s[:i]
		}
	}
	return s
}

// findEqualsOutsideQuotes 查找引号外、括号深度为 0 的第一个等号。
func findEqualsOutsideQuotes(s string) int {
	inBasic := false
	inLiteral := false
	escaped := false
	depth := 0
	for i := 0; i < len(s); i++ {
		c := s[i]
		if inBasic {
			if escaped {
				escaped = false
			} else if c == '\\' {
				escaped = true
			} else if c == '"' {
				inBasic = false
			}
			continue
		}
		if inLiteral {
			if c == '\'' {
				inLiteral = false
			}
			continue
		}
		switch c {
		case '"':
			inBasic = true
		case '\'':
			inLiteral = true
		case '{', '[':
			depth++
		case '}', ']':
			depth--
		case '=':
			if depth == 0 {
				return i
			}
		}
	}
	return -1
}

// splitTopLevel 在引号与括号外的指定分隔符处切分。
func splitTopLevel(s string, sep byte) []string {
	var parts []string
	inBasic := false
	inLiteral := false
	escaped := false
	depth := 0
	start := 0
	for i := 0; i < len(s); i++ {
		c := s[i]
		if inBasic {
			if escaped {
				escaped = false
			} else if c == '\\' {
				escaped = true
			} else if c == '"' {
				inBasic = false
			}
			continue
		}
		if inLiteral {
			if c == '\'' {
				inLiteral = false
			}
			continue
		}
		switch c {
		case '"':
			inBasic = true
		case '\'':
			inLiteral = true
		case '{', '[':
			depth++
		case '}', ']':
			depth--
		default:
			if c == sep && depth == 0 {
				parts = append(parts, s[start:i])
				start = i + 1
			}
		}
	}
	parts = append(parts, s[start:])
	return parts
}

func trimInlineTable(s string) (string, bool) {
	t := strings.TrimSpace(s)
	if len(t) < 2 || t[0] != '{' || t[len(t)-1] != '}' {
		return "", false
	}
	return strings.TrimSpace(t[1 : len(t)-1]), true
}

// parseInlineTable 解析 TOML 行内表，返回扁平的键值字符串映射。
func parseInlineTable(s string) (map[string]string, bool) {
	inner, ok := trimInlineTable(s)
	if !ok {
		return nil, false
	}
	out := map[string]string{}
	if inner == "" {
		return out, true
	}
	for _, part := range splitTopLevel(inner, ',') {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		eq := findEqualsOutsideQuotes(part)
		if eq < 0 {
			return nil, false
		}
		keySegs, ok := parseDottedKey(strings.TrimSpace(part[:eq]))
		if !ok {
			return nil, false
		}
		key := strings.Join(keySegs, ".")
		val := strings.TrimSpace(part[eq+1:])
		if strings.HasPrefix(val, "{") {
			sub, subOK := parseInlineTable(val)
			if !subOK {
				return nil, false
			}
			for k, v := range sub {
				out[key+"."+k] = v
			}
			continue
		}
		if strings.HasPrefix(val, "\"") || strings.HasPrefix(val, "'") {
			str, rest, strOK := parseTOMLStringPrefix(val)
			if !strOK || strings.TrimSpace(stripTOMLComment(rest)) != "" {
				return nil, false
			}
			out[key] = str
			continue
		}
		out[key] = val
	}
	return out, true
}

type tomlTargetSection struct {
	values  map[string]string
	hasArgs bool
}

// parseTOMLTargetSections 扫描文本中所有 [mcp_servers.ai-artifact-workbench...] 段落的值。
func parseTOMLTargetSections(text string) []tomlTargetSection {
	norm := strings.ReplaceAll(text, "\r\n", "\n")
	lines := strings.Split(norm, "\n")
	var sections []tomlTargetSection
	inTarget := false
	var current *tomlTargetSection
	var sub []string
	flush := func() {
		if current != nil {
			sections = append(sections, *current)
			current = nil
		}
	}
	for _, raw := range lines {
		trimmed := strings.TrimSpace(raw)
		if segs, _, ok := parseTableHeaderLine(raw); ok {
			if isTargetSegs(segs) {
				flush()
				inTarget = true
				current = &tomlTargetSection{values: map[string]string{}}
				sub = append([]string{}, segs[2:]...)
			} else {
				flush()
				inTarget = false
				sub = nil
			}
			continue
		}
		if !inTarget || current == nil {
			continue
		}
		if trimmed == "" || strings.HasPrefix(trimmed, "#") {
			continue
		}
		clean := strings.TrimSpace(stripTOMLComment(trimmed))
		if clean == "" {
			continue
		}
		eq := findEqualsOutsideQuotes(clean)
		if eq < 0 {
			continue
		}
		keySegs, ok := parseDottedKey(strings.TrimSpace(clean[:eq]))
		if !ok {
			continue
		}
		fullKey := strings.Join(append(append([]string{}, sub...), keySegs...), ".")
		val := strings.TrimSpace(clean[eq+1:])
		if val == "" {
			continue
		}
		switch val[0] {
		case '{':
			table, tableOK := parseInlineTable(val)
			if !tableOK {
				continue
			}
			for k, v := range table {
				current.values[fullKey+"."+k] = v
			}
		case '[':
			if fullKey == "args" {
				current.hasArgs = true
			}
		case '"', '\'':
			str, rest, strOK := parseTOMLStringPrefix(val)
			if !strOK {
				continue
			}
			if strings.TrimSpace(stripTOMLComment(rest)) != "" {
				continue
			}
			current.values[fullKey] = str
		default:
			current.values[fullKey] = strings.TrimSpace(stripTOMLComment(val))
		}
	}
	flush()
	return sections
}

// updateTOML 仅替换目标配置段，保留其余内容、注释与换行风格；缺失时追加。
func updateTOML(existing, block string) string {
	if strings.TrimSpace(existing) == "" {
		return block + "\n"
	}
	eol := "\n"
	if strings.Contains(existing, "\r\n") {
		eol = "\r\n"
	}
	norm := strings.ReplaceAll(existing, "\r\n", "\n")
	hadTrailing := strings.HasSuffix(norm, "\n")
	lines := strings.Split(norm, "\n")
	if hadTrailing {
		lines = lines[:len(lines)-1]
	}
	blockLines := strings.Split(block, "\n")
	var out []string
	inserted := false
	for i := 0; i < len(lines); {
		if segs, _, ok := parseTableHeaderLine(lines[i]); ok && isTargetSegs(segs) {
			j := i + 1
			for j < len(lines) {
				if nextSegs, _, nextOK := parseTableHeaderLine(lines[j]); nextOK && !isTargetSegs(nextSegs) {
					break
				}
				j++
			}
			if !inserted {
				out = append(out, blockLines...)
				if j < len(lines) {
					out = append(out, "")
				}
				inserted = true
			}
			i = j
			continue
		}
		out = append(out, lines[i])
		i++
	}
	if !inserted {
		if len(out) > 0 && strings.TrimSpace(out[len(out)-1]) != "" {
			out = append(out, "")
		}
		out = append(out, blockLines...)
	}
	return strings.Join(out, eol) + eol
}
