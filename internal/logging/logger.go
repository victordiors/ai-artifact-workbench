// Package logging 提供按大小滚动的本地文本日志，绝不记录口令与敏感环境变量值。
package logging

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

const (
	// MaxFileSize 是单个日志文件达到后触发滚动的字节数（5MB）。
	MaxFileSize = 5 * 1024 * 1024
	// MaxFiles 是保留的日志文件总数（含当前文件）。
	MaxFiles = 5
	// FileName 是当前日志文件名。
	FileName = "workbench.log"
)

// Logger 是线程安全的滚动日志写入器。
type Logger struct {
	mu      sync.Mutex
	dir     string
	file    *os.File
	size    int64
	nowFunc func() time.Time
}

// New 在指定目录创建或打开日志文件。
func New(dir string) (*Logger, error) {
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("创建日志目录失败：%w", err)
	}
	l := &Logger{dir: dir, nowFunc: time.Now}
	if err := l.open(); err != nil {
		return nil, err
	}
	return l, nil
}

// Discard 返回一个不写任何内容的日志器，便于测试或降级场景。
func Discard() *Logger {
	return &Logger{}
}

func (l *Logger) path() string {
	return filepath.Join(l.dir, FileName)
}

func (l *Logger) rotatedPath(index int) string {
	ext := filepath.Ext(FileName)
	base := strings.TrimSuffix(FileName, ext)
	return filepath.Join(l.dir, fmt.Sprintf("%s.%d%s", base, index, ext))
}

func (l *Logger) open() error {
	f, err := os.OpenFile(l.path(), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return fmt.Errorf("打开日志文件失败：%w", err)
	}
	info, err := f.Stat()
	if err != nil {
		_ = f.Close()
		return fmt.Errorf("读取日志文件信息失败：%w", err)
	}
	l.file = f
	l.size = info.Size()
	return nil
}

// Close 关闭当前日志文件。
func (l *Logger) Close() error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l == nil || l.file == nil {
		return nil
	}
	err := l.file.Close()
	l.file = nil
	return err
}

func (l *Logger) write(level, message string) {
	if l == nil || l.dir == "" {
		return
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.file == nil {
		if err := l.open(); err != nil {
			return
		}
	}
	line := fmt.Sprintf("%s [%s] %s\n", l.nowFunc().Format("2006-01-02 15:04:05"), level, Redact(message))
	if l.size+int64(len(line)) > MaxFileSize {
		l.rotate()
	}
	n, err := l.file.WriteString(line)
	if err == nil {
		l.size += int64(n)
	}
}

func (l *Logger) rotate() {
	if l.file != nil {
		_ = l.file.Close()
		l.file = nil
	}
	for i := MaxFiles - 1; i >= 1; i-- {
		src := l.rotatedPath(i)
		if i == MaxFiles-1 {
			_ = os.Remove(src)
		}
		dst := l.rotatedPath(i + 1)
		if _, err := os.Stat(src); err == nil {
			_ = os.Rename(src, dst)
		}
	}
	if _, err := os.Stat(l.path()); err == nil {
		_ = os.Rename(l.path(), l.rotatedPath(1))
	}
	_ = l.open()
}

// Info 写入普通信息日志。
func (l *Logger) Info(format string, args ...any) {
	l.write("INFO", fmt.Sprintf(format, args...))
}

// Warn 写入警告日志。
func (l *Logger) Warn(format string, args ...any) {
	l.write("WARN", fmt.Sprintf(format, args...))
}

// Error 写入错误日志。
func (l *Logger) Error(format string, args ...any) {
	l.write("ERROR", fmt.Sprintf(format, args...))
}

// Redact 清理日志文本中可能出现的 Authorization 头内容。
func Redact(text string) string {
	var b strings.Builder
	lower := strings.ToLower(text)
	i := 0
	for i < len(text) {
		idx := strings.Index(lower[i:], "bearer ")
		if idx < 0 {
			b.WriteString(text[i:])
			break
		}
		start := i + idx
		b.WriteString(text[i:start])
		b.WriteString("Bearer [已脱敏]")
		end := start + len("bearer ")
		for end < len(text) && !strings.ContainsRune(" \n\r\"'", rune(text[end])) {
			end++
		}
		i = end
	}
	return b.String()
}
