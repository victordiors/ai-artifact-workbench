package clients

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// WriteResult 是一次客户端配置写入的结果。
type WriteResult struct {
	Path       string
	BackupPath string
	Method     string
}

const utf8BOM = "\xef\xbb\xbf"

func readTextFile(path string) (text string, exists bool, hadBOM bool, err error) {
	data, readErr := os.ReadFile(path)
	if readErr != nil {
		if os.IsNotExist(readErr) {
			return "", false, false, nil
		}
		return "", false, false, readErr
	}
	text = string(data)
	if strings.HasPrefix(text, utf8BOM) {
		hadBOM = true
		text = strings.TrimPrefix(text, utf8BOM)
	}
	return text, true, hadBOM, nil
}

// Write 按指定方式写入客户端配置：写入前备份原文件、临时文件原子替换、失败不改原文件。
func (r Runtime) Write(targetID, method string) (WriteResult, error) {
	if method != MethodHTTP && method != MethodStdio {
		return WriteResult{}, fmt.Errorf("不支持的配置方式：%s（仅支持 http 或 stdio）。", method)
	}
	target, err := r.ResolveTarget(targetID)
	if err != nil {
		return WriteResult{}, err
	}
	if target.Path == "" {
		if target.Reason != "" {
			return WriteResult{}, errors.New(target.Reason)
		}
		return WriteResult{}, fmt.Errorf("无法定位客户端 %s 的配置文件路径。", targetID)
	}
	if strings.TrimSpace(r.Token) == "" {
		return WriteResult{}, errors.New("缺少本机访问口令，无法生成客户端配置，请先在设置中重新生成口令。")
	}
	existing, exists, hadBOM, err := readTextFile(target.Path)
	if err != nil {
		return WriteResult{}, fmt.Errorf("读取配置文件失败：%v", err)
	}
	_ = exists

	var updated string
	if targetID == TargetCodex {
		block, tplErr := r.TOMLTemplate(method)
		if tplErr != nil {
			return WriteResult{}, tplErr
		}
		updated = updateTOML(existing, block)
	} else {
		updated, err = r.updateJSONFile(existing, method)
		if err != nil {
			// 需求要求解析失败时也不覆盖原文件，同时把原文件备份一份供用户恢复。
			if _, bakErr := backupExistingFile(target.Path); bakErr != nil {
				return WriteResult{}, fmt.Errorf("%v；另外备份原文件失败：%v", err, bakErr)
			}
			return WriteResult{}, err
		}
	}
	data := []byte(updated)
	if hadBOM {
		data = append([]byte(utf8BOM), data...)
	}
	backupPath, err := writeConfigAtomic(target.Path, data)
	if err != nil {
		return WriteResult{}, err
	}
	return WriteResult{Path: target.Path, BackupPath: backupPath, Method: method}, nil
}

func (r Runtime) updateJSONFile(existing, method string) (string, error) {
	root := map[string]any{}
	if strings.TrimSpace(existing) != "" {
		var parsed any
		if err := json.Unmarshal([]byte(existing), &parsed); err != nil {
			return "", errors.New("目标配置文件不是合法的 JSON，为避免破坏原配置未做任何修改；请先修复文件内容或备份后重试。")
		}
		obj, ok := parsed.(map[string]any)
		if !ok || obj == nil {
			return "", errors.New("目标配置文件顶层不是 JSON 对象，为避免破坏原配置未做任何修改。")
		}
		root = obj
	}
	servers := map[string]any{}
	if raw, ok := root["mcpServers"]; ok && raw != nil {
		existingServers, ok := raw.(map[string]any)
		if !ok {
			return "", errors.New("目标配置文件中的 mcpServers 字段不是对象，无法安全合并，未做任何修改。")
		}
		servers = existingServers
	}
	entry, err := r.serverEntry(method)
	if err != nil {
		return "", err
	}
	servers[ServerKey] = entry
	root["mcpServers"] = servers
	var buf bytes.Buffer
	enc := json.NewEncoder(&buf)
	enc.SetEscapeHTML(false)
	enc.SetIndent("", "  ")
	if err := enc.Encode(root); err != nil {
		return "", fmt.Errorf("生成 JSON 配置失败：%v", err)
	}
	return buf.String(), nil
}

// writeConfigAtomic 在写入前备份原文件，并用同目录临时文件原子替换目标文件。
// backupExistingFile 在原文件存在时按 <文件名>.bak-YYYYMMDD-HHmmss 备份一份。
func backupExistingFile(path string) (string, error) {
	original, err := os.ReadFile(path)
	if err != nil {
		if os.IsNotExist(err) {
			return "", nil
		}
		return "", err
	}
	base := path + ".bak-" + time.Now().Format("20060102-150405")
	candidate := base
	for n := 2; ; n++ {
		if _, statErr := os.Stat(candidate); os.IsNotExist(statErr) {
			break
		}
		candidate = fmt.Sprintf("%s-%d", base, n)
	}
	if writeErr := os.WriteFile(candidate, original, 0o600); writeErr != nil {
		return "", writeErr
	}
	return candidate, nil
}

func writeConfigAtomic(path string, data []byte) (string, error) {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("创建配置目录失败：%v", err)
	}
	backupPath, backupErr := backupExistingFile(path)
	if backupErr != nil {
		return "", fmt.Errorf("备份原配置文件失败，未修改原文件：%v", backupErr)
	}

	tmp, err := os.CreateTemp(dir, ".workbench-config-*.tmp")
	if err != nil {
		return "", fmt.Errorf("创建临时配置文件失败，未修改原文件：%v", err)
	}
	tmpName := tmp.Name()
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(tmpName)
		}
	}()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return "", fmt.Errorf("写入临时配置文件失败，未修改原文件：%v", err)
	}
	if err := tmp.Close(); err != nil {
		return "", fmt.Errorf("保存临时配置文件失败，未修改原文件：%v", err)
	}
	if err := os.Rename(tmpName, path); err != nil {
		return "", fmt.Errorf("替换目标配置文件失败，原文件未修改：%v", err)
	}
	cleanup = false
	return backupPath, nil
}
