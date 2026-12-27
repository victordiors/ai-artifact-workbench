package services

import (
	"errors"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"

	"ai-artifact-workbench/internal/model"
	"ai-artifact-workbench/internal/syswin"
)

// Capabilities 描述当前桌面壳具备的原生窗口能力与业务后台边界。
type Capabilities struct {
	DesktopShell    bool `json:"desktopShell"`
	NativeFileDrop  bool `json:"nativeFileDrop"`
	NativeDialogs   bool `json:"nativeDialogs"`
	TrayEnabled     bool `json:"trayEnabled"`
	BusinessBackend bool `json:"businessBackend"`
}

// FilesDroppedPayload 是操作系统拖入文件的绝对路径与落点标识。
type FilesDroppedPayload struct {
	Paths    []string `json:"paths"`
	TargetID string   `json:"targetId"`
	FolderID string   `json:"folderId"`
}

// PreviewShellService 提供桌面壳的系统对话框与能力声明。
type PreviewShellService struct{}

// NewPreviewShellService 创建桌面壳服务。
func NewPreviewShellService() *PreviewShellService {
	return &PreviewShellService{}
}

// GetCapabilities 在真实桌面端下全部返回 true。
func (s *PreviewShellService) GetCapabilities() Capabilities {
	return Capabilities{
		DesktopShell:    true,
		NativeFileDrop:  true,
		NativeDialogs:   true,
		TrayEnabled:     true,
		BusinessBackend: true,
	}
}

// ChooseFiles 弹出多选文件对话框；取消时返回空数组。
func (s *PreviewShellService) ChooseFiles() ([]string, error) {
	paths, err := application.Get().Dialog.OpenFile().
		CanChooseFiles(true).
		CanChooseDirectories(false).
		SetTitle("选择要登记的文件").
		PromptForMultipleSelection()
	if err != nil {
		return nil, err
	}
	if paths == nil {
		return []string{}, nil
	}
	return paths, nil
}

// ChooseDirectory 弹出单选目录对话框；取消时返回空字符串。
func (s *PreviewShellService) ChooseDirectory(title string) (string, error) {
	if title == "" {
		title = "选择目录"
	}
	path, err := application.Get().Dialog.OpenFile().
		CanChooseDirectories(true).
		CanChooseFiles(false).
		CanCreateDirectories(true).
		SetTitle(title).
		PromptForSingleSelection()
	if err != nil {
		return "", err
	}
	return path, nil
}

// ---------------------------------------------------------------------------
// 额外界面能力（由 WorkbenchService 暴露给 Wails 绑定）

// FindFreePort 依次尝试 17865、17881，再取系统临时空闲端口。
func (s *WorkbenchService) FindFreePort() (int, error) {
	for _, candidate := range []int{17865, 17881} {
		ln, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", candidate))
		if err == nil {
			addr, ok := ln.Addr().(*net.TCPAddr)
			_ = ln.Close()
			if ok && addr.Port > 0 {
				return addr.Port, nil
			}
			return candidate, nil
		}
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		if s.logger != nil {
			s.logger.Warn("探测空闲端口失败：%v", err)
		}
		return 0, errors.New("未找到可用端口，请稍后重试或在设置中手动填写端口。")
	}
	addr, ok := ln.Addr().(*net.TCPAddr)
	port := 0
	if ok {
		port = addr.Port
	}
	_ = ln.Close()
	if port <= 0 {
		return 0, errors.New("未找到可用端口，请稍后重试或在设置中手动填写端口。")
	}
	return port, nil
}

type openTarget struct {
	detail model.ItemDetail
	target string
}

func (s *WorkbenchService) itemForOpen(itemID string) (*openTarget, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.isReadyLocked(); err != nil {
		return nil, err
	}
	id := strings.TrimSpace(itemID)
	if id == "" {
		return nil, errors.New("请先选择要操作的产物。")
	}
	d, err := s.store.GetItemRaw(id)
	if err != nil {
		if s.logger != nil {
			s.logger.Warn("读取产物失败：%v", err)
		}
		return nil, errors.New("读取产物记录失败，请稍后重试。")
	}
	if d == nil {
		return nil, errors.New("未找到该产物记录，可能已被移除。")
	}
	if d.DeletedAt != nil {
		return nil, errors.New("该产物记录在回收站中，请先恢复后再操作。")
	}
	out := &openTarget{detail: *d}
	if d.Kind == model.KindFile {
		target := strings.TrimSpace(d.FilePath)
		if target == "" {
			return nil, errors.New("该产物尚未设置文件路径。")
		}
		out.target = target
	} else {
		workDir := strings.TrimSpace(d.WorkDir)
		if workDir == "" {
			workDir = strings.TrimSpace(depsFallbackWorkDir())
		}
		out.target = workDir
	}
	return out, nil
}

func depsFallbackWorkDir() string {
	if home, err := os.UserHomeDir(); err == nil {
		return home
	}
	return ""
}

// OpenItemLocation 在资源管理器中定位产物文件（命令类产物则打开其工作目录）。
func (s *WorkbenchService) OpenItemLocation(itemID string) error {
	ot, err := s.itemForOpen(itemID)
	if err != nil {
		return err
	}
	if ot.detail.Kind == model.KindFile {
		info, statErr := os.Stat(ot.target)
		if statErr != nil || info.IsDir() {
			return fmt.Errorf("文件路径不存在：%s", ot.target)
		}
		if err := syswin.RevealInExplorer(ot.target); err != nil {
			if s.logger != nil {
				s.logger.Warn("打开文件位置失败：%v", err)
			}
			return errors.New("无法打开文件所在位置，请检查资源管理器是否可用。")
		}
		return nil
	}
	if strings.TrimSpace(ot.target) == "" {
		return errors.New("该命令类产物没有可打开的工作目录。")
	}
	info, statErr := os.Stat(ot.target)
	if statErr != nil || !info.IsDir() {
		return fmt.Errorf("工作目录不存在：%s", ot.target)
	}
	if err := syswin.OpenDirectory(ot.target); err != nil {
		if s.logger != nil {
			s.logger.Warn("打开工作目录失败：%v", err)
		}
		return errors.New("无法打开工作目录，请检查资源管理器是否可用。")
	}
	return nil
}

// OpenItemProperties 打开产物文件的 Windows 属性窗口。
func (s *WorkbenchService) OpenItemProperties(itemID string) error {
	ot, err := s.itemForOpen(itemID)
	if err != nil {
		return err
	}
	if ot.detail.Kind != model.KindFile {
		return errors.New("命令类产物不支持查看文件属性；文件类产物才可查看属性。")
	}
	info, statErr := os.Stat(ot.target)
	if statErr != nil {
		return fmt.Errorf("文件路径不存在：%s", ot.target)
	}
	_ = info
	if err := syswin.OpenProperties(ot.target); err != nil {
		if s.logger != nil {
			s.logger.Warn("打开文件属性失败：%v", err)
		}
		return errors.New("无法打开文件属性窗口，请检查系统外壳是否可用。")
	}
	return nil
}

// OpenItemExternal 使用系统默认关联程序打开文件类产物。
func (s *WorkbenchService) OpenItemExternal(itemID string) error {
	ot, err := s.itemForOpen(itemID)
	if err != nil {
		return err
	}
	if ot.detail.Kind != model.KindFile {
		return errors.New("命令类产物不支持用系统默认程序打开，请直接运行。")
	}
	info, statErr := os.Stat(ot.target)
	if statErr != nil || info.IsDir() {
		return fmt.Errorf("文件路径不存在：%s", ot.target)
	}
	workDir := strings.TrimSpace(ot.detail.WorkDir)
	if workDir == "" {
		workDir = filepath.Dir(ot.target)
	}
	if err := syswin.OpenItemWithDefaultApp(ot.target, strings.TrimSpace(ot.detail.LaunchArguments), workDir); err != nil {
		if s.logger != nil {
			s.logger.Warn("打开文件失败：%v", err)
		}
		return errors.New("无法使用系统默认程序打开该文件，请确认文件类型已关联默认程序。")
	}
	return nil
}

// OpenItemPage 使用系统默认浏览器打开产物配置的页面地址。
func (s *WorkbenchService) OpenItemPage(itemID string) error {
	ot, err := s.itemForOpen(itemID)
	if err != nil {
		return err
	}
	rawURL := strings.TrimSpace(ot.detail.PageURL)
	if rawURL == "" {
		return errors.New("该产物尚未配置页面地址，请先在编辑产物中填写页面地址。")
	}
	normalized, err := model.NormalizePageURL(rawURL)
	if err != nil {
		return err
	}
	open := s.deps.OpenURL
	if open == nil {
		open = syswin.OpenURL
	}
	if err := open(normalized); err != nil {
		if s.logger != nil {
			s.logger.Warn("打开产物页面失败：%v", err)
		}
		return errors.New("无法打开页面，请确认系统默认浏览器可用。")
	}
	return nil
}

// OpenFolderLinked 打开目录设置中关联的项目目录。
func (s *WorkbenchService) OpenFolderLinked(folderID string) error {
	s.mu.Lock()
	var linked string
	var err error
	if readyErr := s.isReadyLocked(); readyErr != nil {
		s.mu.Unlock()
		return readyErr
	}
	id := strings.TrimSpace(folderID)
	if id == "" {
		s.mu.Unlock()
		return errors.New("请先选择要打开关联目录的文件夹。")
	}
	f, lookupErr := s.store.FolderByID(id)
	if lookupErr != nil {
		s.mu.Unlock()
		if s.logger != nil {
			s.logger.Warn("读取目录失败：%v", lookupErr)
		}
		return errors.New("读取目录失败，请稍后重试。")
	}
	if f == nil || f.DeletedAt != nil {
		s.mu.Unlock()
		return errors.New("未找到该目录，可能已被移入回收站。")
	}
	linked = strings.TrimSpace(f.LinkedPath)
	s.mu.Unlock()
	if linked == "" {
		return errors.New("该目录尚未设置关联项目目录，可先在目录编辑中填写关联路径。")
	}
	info, statErr := os.Stat(linked)
	if statErr != nil || !info.IsDir() {
		return fmt.Errorf("关联的项目目录不存在：%s", linked)
	}
	if err = syswin.OpenDirectory(linked); err != nil {
		if s.logger != nil {
			s.logger.Warn("打开关联目录失败：%v", err)
		}
		return errors.New("无法打开关联的项目目录，请检查资源管理器是否可用。")
	}
	return nil
}

// OpenDirectory 在资源管理器中打开指定绝对目录。
func (s *WorkbenchService) OpenDirectory(path string) error {
	target := strings.TrimSpace(path)
	if target == "" {
		return errors.New("目录路径为空，无法打开。")
	}
	target = model.NormalizeWindowsPath(target)
	if !filepath.IsAbs(target) {
		return errors.New("只能打开绝对路径的目录。")
	}
	info, statErr := os.Stat(target)
	if statErr != nil || !info.IsDir() {
		return fmt.Errorf("目录不存在：%s", target)
	}
	if err := syswin.OpenDirectory(target); err != nil {
		if s.logger != nil {
			s.logger.Warn("打开目录失败：%v", err)
		}
		return errors.New("无法打开该目录，请检查资源管理器是否可用。")
	}
	return nil
}

// OpenDataDirectory 打开当前生效的数据目录。
func (s *WorkbenchService) OpenDataDirectory() error {
	s.mu.Lock()
	dir := s.dataDir
	logger := s.logger
	s.mu.Unlock()
	if strings.TrimSpace(dir) == "" {
		return errors.New("数据目录尚未就绪，请稍后重试。")
	}
	info, statErr := os.Stat(dir)
	if statErr != nil || !info.IsDir() {
		return fmt.Errorf("数据目录不存在：%s", dir)
	}
	if err := syswin.OpenDirectory(dir); err != nil {
		if logger != nil {
			logger.Warn("打开数据目录失败：%v", err)
		}
		return errors.New("无法打开数据目录，请检查资源管理器是否可用。")
	}
	return nil
}

// ExtractAppIcon 从可执行文件或快捷方式提取图标并返回 PNG data URL。
func (s *WorkbenchService) ExtractAppIcon(path string) (string, error) {
	target := strings.TrimSpace(path)
	if target == "" {
		return "", errors.New("请选择要提取图标的程序文件。")
	}
	ext := strings.ToLower(filepath.Ext(target))
	if ext != ".exe" && ext != ".lnk" {
		return "", errors.New("仅支持从 .exe 程序或 .lnk 快捷方式提取图标。")
	}
	dataURL, err := syswin.ExtractAppIconDataURL(target)
	if err != nil {
		if s.logger != nil {
			s.logger.Warn("提取程序图标失败：%v", err)
		}
		return "", errors.New("未能从该程序读取图标，请确认文件完整且不是系统受保护文件。")
	}
	return dataURL, nil
}

// SaveExportFile 弹出保存对话框并把导出文本写入用户选择的位置。
func (s *WorkbenchService) SaveExportFile(defaultName string, content string) (model.SaveExportResult, error) {
	name := strings.TrimSpace(defaultName)
	if name == "" {
		name = "AI产物工作台-导出.txt"
	}
	name = filepath.Base(name)
	var path string
	var err error
	canceled := false
	if s.deps.SaveFileDialog != nil {
		var saved bool
		path, saved, err = s.deps.SaveFileDialog(name)
		if err == nil && !saved {
			canceled = true
		}
	} else {
		path, err = application.Get().Dialog.SaveFile().
			CanCreateDirectories(true).
			SetFilename(name).
			PromptForSingleSelection()
	}
	if err != nil {
		if s.logger != nil {
			s.logger.Warn("打开保存对话框失败：%v", err)
		}
		return model.SaveExportResult{}, errors.New("无法打开保存对话框，请稍后重试。")
	}
	path = strings.TrimSpace(path)
	if canceled || path == "" {
		return model.SaveExportResult{Saved: false, Path: ""}, nil
	}
	path = model.NormalizeWindowsPath(path)
	parent := filepath.Dir(path)
	if info, statErr := os.Stat(parent); statErr != nil || !info.IsDir() {
		return model.SaveExportResult{}, fmt.Errorf("保存位置所在目录不存在：%s", parent)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		if s.logger != nil {
			s.logger.Warn("写入导出文件失败：%v", err)
		}
		return model.SaveExportResult{}, errors.New("保存导出文件失败，请检查保存位置是否可写或文件是否被其他程序占用。")
	}
	return model.SaveExportResult{Saved: true, Path: path}, nil
}
