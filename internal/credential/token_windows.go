// Package credential 封装 Windows 凭据管理器中的 MCP 访问口令读写。
package credential

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"os"
	"strings"
	"sync"

	"github.com/danieljoos/wincred"
)

const (
	// DefaultTarget 是默认凭据目标名。
	DefaultTarget = "AI产物工作台/MCP"
	// TargetEnv 允许测试通过环境变量隔离凭据目标。
	TargetEnv = "WORKBENCH_CREDENTIAL_TARGET"
	// UserName 是凭据用户名。
	UserName = "mcp-token"
)

// Store 是访问口令的存储抽象。
type Store interface {
	// Load 读取口令；不存在时自动生成并保存。
	Load() (string, error)
	// Regenerate 生成新口令并覆盖保存。
	Regenerate() (string, error)
	// Delete 删除口令（主要供测试清理）。
	Delete() error
}

// GenerateToken 生成 32 字节随机数的 64 位十六进制口令。
func GenerateToken() (string, error) {
	buf := make([]byte, 32)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("生成访问口令失败：%w", err)
	}
	return hex.EncodeToString(buf), nil
}

// Target 返回当前生效的凭据目标名。
func Target() string {
	if v := strings.TrimSpace(os.Getenv(TargetEnv)); v != "" {
		return v
	}
	return DefaultTarget
}

// WindowsStore 使用 Windows 凭据管理器保存口令。
type WindowsStore struct {
	target string
	mu     sync.Mutex
}

// NewWindowsStore 创建 Windows 凭据存储；target 为空时使用默认或环境变量目标。
func NewWindowsStore(target string) *WindowsStore {
	if strings.TrimSpace(target) == "" {
		target = Target()
	}
	return &WindowsStore{target: target}
}

// Load 读取口令，读不到时生成新口令并写入凭据管理器。
func (s *WindowsStore) Load() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if token, err := s.read(); err == nil && token != "" {
		return token, nil
	}
	token, err := GenerateToken()
	if err != nil {
		return "", err
	}
	if err := s.write(token); err != nil {
		return "", err
	}
	return token, nil
}

// Regenerate 重新生成并覆盖保存口令。
func (s *WindowsStore) Regenerate() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	token, err := GenerateToken()
	if err != nil {
		return "", err
	}
	if err := s.write(token); err != nil {
		return "", err
	}
	return token, nil
}

// Delete 删除当前凭据目标。
func (s *WindowsStore) Delete() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	cred, err := wincred.GetGenericCredential(s.target)
	if err != nil {
		if errors.Is(err, wincred.ErrElementNotFound) {
			return nil
		}
		return err
	}
	return cred.Delete()
}

func (s *WindowsStore) read() (string, error) {
	cred, err := wincred.GetGenericCredential(s.target)
	if err != nil {
		if errors.Is(err, wincred.ErrElementNotFound) {
			return "", nil
		}
		return "", fmt.Errorf("读取本机访问口令失败：%w", err)
	}
	if cred == nil {
		return "", nil
	}
	return strings.TrimSpace(string(cred.CredentialBlob)), nil
}

func (s *WindowsStore) write(token string) error {
	cred := wincred.NewGenericCredential(s.target)
	cred.UserName = UserName
	cred.CredentialBlob = []byte(token)
	cred.Persist = wincred.PersistLocalMachine
	if err := cred.Write(); err != nil {
		return fmt.Errorf("保存本机访问口令到 Windows 凭据管理器失败：%w", err)
	}
	return nil
}

// MemoryStore 是供自动化测试使用的内存口令存储。
type MemoryStore struct {
	mu    sync.Mutex
	token string
}

// NewMemoryStore 创建内存口令存储；token 为空时首次 Load 自动生成。
func NewMemoryStore(token string) *MemoryStore {
	return &MemoryStore{token: token}
}

// Load 返回当前口令，不存在时生成。
func (s *MemoryStore) Load() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.token != "" {
		return s.token, nil
	}
	token, err := GenerateToken()
	if err != nil {
		return "", err
	}
	s.token = token
	return token, nil
}

// Regenerate 重新生成口令。
func (s *MemoryStore) Regenerate() (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	token, err := GenerateToken()
	if err != nil {
		return "", err
	}
	s.token = token
	return token, nil
}

// Delete 清空内存口令。
func (s *MemoryStore) Delete() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.token = ""
	return nil
}
