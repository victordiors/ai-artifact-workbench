package syswin

import (
	"bytes"
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"image"
	"image/color"
	_ "image/jpeg"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"github.com/google/uuid"
	xdraw "golang.org/x/image/draw"
	_ "golang.org/x/image/webp"

	"golang.org/x/sys/windows"
)

var (
	user32             = windows.NewLazySystemDLL("user32.dll")
	gdi32              = windows.NewLazySystemDLL("gdi32.dll")
	procSHGetFileInfoW = shell32.NewProc("SHGetFileInfoW")
	procGetIconInfo    = user32.NewProc("GetIconInfo")
	procDestroyIcon    = user32.NewProc("DestroyIcon")
	procGetDC          = user32.NewProc("GetDC")
	procReleaseDC      = user32.NewProc("ReleaseDC")
	procCreateCompatDC = gdi32.NewProc("CreateCompatibleDC")
	procDeleteDC       = gdi32.NewProc("DeleteDC")
	procSelectObject   = gdi32.NewProc("SelectObject")
	procDeleteObject   = gdi32.NewProc("DeleteObject")
	procGetObjectW     = gdi32.NewProc("GetObjectW")
	procGetDIBits      = gdi32.NewProc("GetDIBits")
)

const (
	shgfiIcon      = 0x000000100
	shgfiLargeIcon = 0x000000000
	dibRGBColors   = 0
)

type shFileInfo struct {
	hIcon        uintptr
	iIcon        int32
	dwAttributes uint32
	szDisplay    [260]uint16
	szTypeName   [80]uint16
}

type iconInfo struct {
	isIcon   int32
	xHotspot uint32
	yHotspot uint32
	hbmMask  uintptr
	hbmColor uintptr
}

type bitmapHeader struct {
	bmType       int32
	bmWidth      int32
	bmHeight     int32
	bmWidthBytes int32
	bmPlanes     uint16
	bmBitsPixel  uint16
	bmBits       uintptr
}

type bitmapInfoHeader struct {
	biSize          uint32
	biWidth         int32
	biHeight        int32
	biPlanes        uint16
	biBitCount      uint16
	biCompression   uint32
	biSizeImage     uint32
	biXPelsPerMeter int32
	biYPelsPerMeter int32
	biClrUsed       uint32
	biClrImportant  uint32
}

type rgbQuad struct {
	rgbBlue     byte
	rgbGreen    byte
	rgbRed      byte
	rgbReserved byte
}

type bitmapInfo struct {
	bmiHeader bitmapInfoHeader
	bmiColors [1]rgbQuad
}

// ExtractAppIconDataURL 从可执行文件或快捷方式提取大图标并返回 PNG data URL。
func ExtractAppIconDataURL(path string) (string, error) {
	normalized := strings.TrimSpace(path)
	if normalized == "" {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	info, err := os.Stat(normalized)
	if err != nil || info.IsDir() {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	pathPtr, err := windows.UTF16PtrFromString(normalized)
	if err != nil {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	var infoStruct shFileInfo
	r1, _, _ := procSHGetFileInfoW.Call(
		uintptr(unsafe.Pointer(pathPtr)),
		0,
		uintptr(unsafe.Pointer(&infoStruct)),
		unsafe.Sizeof(infoStruct),
		shgfiIcon|shgfiLargeIcon,
	)
	if r1 == 0 || infoStruct.hIcon == 0 {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	hicon := infoStruct.hIcon
	defer procDestroyIcon.Call(hicon)

	var ii iconInfo
	ret, _, _ := procGetIconInfo.Call(hicon, uintptr(unsafe.Pointer(&ii)))
	if ret == 0 {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	if ii.hbmColor != 0 {
		defer procDeleteObject.Call(ii.hbmColor)
	}
	if ii.hbmMask != 0 {
		defer procDeleteObject.Call(ii.hbmMask)
	}
	if ii.hbmColor == 0 {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	var bm bitmapHeader
	got, _, _ := procGetObjectW.Call(ii.hbmColor, unsafe.Sizeof(bm), uintptr(unsafe.Pointer(&bm)))
	if got == 0 || bm.bmWidth <= 0 || bm.bmHeight <= 0 {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	width, height := int(bm.bmWidth), int(bm.bmHeight)
	screenDC, _, _ := procGetDC.Call(0)
	if screenDC == 0 {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	defer procReleaseDC.Call(0, screenDC)
	memDC, _, _ := procCreateCompatDC.Call(screenDC)
	if memDC == 0 {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	defer procDeleteDC.Call(memDC)
	old, _, _ := procSelectObject.Call(memDC, ii.hbmColor)
	if old != 0 {
		defer procSelectObject.Call(memDC, old)
	}
	bi := bitmapInfo{}
	bi.bmiHeader.biSize = uint32(unsafe.Sizeof(bitmapInfoHeader{}))
	bi.bmiHeader.biWidth = int32(width)
	bi.bmiHeader.biHeight = -int32(height)
	bi.bmiHeader.biPlanes = 1
	bi.bmiHeader.biBitCount = 32
	bi.bmiHeader.biCompression = 0
	buf := make([]byte, width*height*4)
	lines, _, _ := procGetDIBits.Call(memDC, ii.hbmColor, 0, uintptr(height),
		uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&bi)), dibRGBColors)
	if lines == 0 {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	hasAlpha := false
	for i := 3; i < len(buf); i += 4 {
		if buf[i] != 0 {
			hasAlpha = true
			break
		}
	}
	img := image.NewNRGBA(image.Rect(0, 0, width, height))
	for y := 0; y < height; y++ {
		for x := 0; x < width; x++ {
			off := (y*width + x) * 4
			b, g, r, a := buf[off], buf[off+1], buf[off+2], buf[off+3]
			if !hasAlpha {
				a = 255
			}
			img.SetNRGBA(x, y, color.NRGBA{R: r, G: g, B: b, A: a})
		}
	}
	var out bytes.Buffer
	if err := png.Encode(&out, img); err != nil {
		return "", fmt.Errorf("未能从该程序读取图标。")
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(out.Bytes()), nil
}

// IconDataURLPrefix 是上传图标 data URL 的前缀。
func parseIconDataURL(dataURL string) ([]byte, error) {
	trimmed := strings.TrimSpace(dataURL)
	lower := strings.ToLower(trimmed)
	var body string
	switch {
	case strings.HasPrefix(lower, "data:image/png;base64,"):
		body = trimmed[len("data:image/png;base64,"):]
	case strings.HasPrefix(lower, "data:image/jpeg;base64,"):
		body = trimmed[len("data:image/jpeg;base64,"):]
	case strings.HasPrefix(lower, "data:image/jpg;base64,"):
		body = trimmed[len("data:image/jpg;base64,"):]
	case strings.HasPrefix(lower, "data:image/webp;base64,"):
		body = trimmed[len("data:image/webp;base64,"):]
	default:
		return nil, fmt.Errorf("图标图片格式不支持，请选择 PNG、JPG 或 WebP 图片。")
	}
	decoded, err := base64.StdEncoding.DecodeString(body)
	if err != nil {
		return nil, fmt.Errorf("图标图片内容已损坏，请重新选择图片。")
	}
	if len(decoded) > 2*1024*1024 {
		return nil, fmt.Errorf("图标图片不能超过 2MB，请压缩后重试。")
	}
	return decoded, nil
}

// SaveUploadedIcon 将上传的图标 data URL 缩放为 128×128 PNG 保存到数据目录，返回相对存储路径。
func SaveUploadedIcon(dataDir string, dataURL string) (string, error) {
	raw, err := parseIconDataURL(dataURL)
	if err != nil {
		return "", err
	}
	img, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return "", fmt.Errorf("图标图片解码失败，请选择有效的 PNG、JPG 或 WebP 图片。")
	}
	canvas := image.NewNRGBA(image.Rect(0, 0, 128, 128))
	bounds := img.Bounds()
	w, h := bounds.Dx(), bounds.Dy()
	if w > 0 && h > 0 {
		scale := 128.0 / float64(w)
		if hs := 128.0 / float64(h); hs < scale {
			scale = hs
		}
		dw := int(float64(w)*scale + 0.5)
		dh := int(float64(h)*scale + 0.5)
		if dw < 1 {
			dw = 1
		}
		if dh < 1 {
			dh = 1
		}
		offsetX := (128 - dw) / 2
		offsetY := (128 - dh) / 2
		dst := image.Rect(offsetX, offsetY, offsetX+dw, offsetY+dh)
		xdraw.CatmullRom.Scale(canvas, dst, img, bounds, xdraw.Over, nil)
	}
	var out bytes.Buffer
	if err := png.Encode(&out, canvas); err != nil {
		return "", fmt.Errorf("保存图标失败：%w", err)
	}
	iconsDir := filepath.Join(dataDir, "icons")
	if err := os.MkdirAll(iconsDir, 0o755); err != nil {
		return "", fmt.Errorf("创建图标目录失败：%w", err)
	}
	name := uuid.NewString() + ".png"
	if err := os.WriteFile(filepath.Join(iconsDir, name), out.Bytes(), 0o644); err != nil {
		return "", fmt.Errorf("保存图标失败：%w", err)
	}
	return "icons/" + name, nil
}

// IsStoredIconPath 判断图标值是否指向数据目录中的图标文件。
func IsStoredIconPath(icon string) bool {
	return strings.HasPrefix(icon, "icons/")
}

// SaveExtractedIcon 将系统提取的图标 data URL 按原始尺寸保存到数据目录，返回相对存储路径。
func SaveExtractedIcon(dataDir string, dataURL string) (string, error) {
	raw, err := parseIconDataURL(dataURL)
	if err != nil {
		return "", err
	}
	if _, err := png.Decode(bytes.NewReader(raw)); err != nil {
		return "", fmt.Errorf("图标图片解码失败。")
	}
	iconsDir := filepath.Join(dataDir, "icons")
	if err := os.MkdirAll(iconsDir, 0o755); err != nil {
		return "", fmt.Errorf("创建图标目录失败：%w", err)
	}
	name := uuid.NewString() + ".png"
	if err := os.WriteFile(filepath.Join(iconsDir, name), raw, 0o644); err != nil {
		return "", fmt.Errorf("保存图标失败：%w", err)
	}
	return "icons/" + name, nil
}

// ResolveIconDataURL 将数据库中的相对图标路径转换为 data URL；非存储路径原样返回。
func ResolveIconDataURL(dataDir, icon string) string {
	if !IsStoredIconPath(icon) {
		return icon
	}
	name := filepath.Base(icon)
	if name == "" || name == "." || name == ".." {
		return ""
	}
	full := filepath.Join(dataDir, "icons", name)
	data, err := os.ReadFile(full)
	if err != nil {
		return ""
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(data)
}

// CleanupOrphanIcons 清理 icons 目录中未被引用的图标文件，仅作用于数据目录的 icons 子目录。
func CleanupOrphanIcons(dataDir string, referenced map[string]bool) int {
	iconsDir := filepath.Join(dataDir, "icons")
	absIcons, err := filepath.Abs(iconsDir)
	if err != nil {
		return 0
	}
	entries, err := os.ReadDir(absIcons)
	if err != nil {
		return 0
	}
	removed := 0
	for _, entry := range entries {
		if entry.IsDir() {
			continue
		}
		name := entry.Name()
		if referenced[name] || referenced["icons/"+name] {
			continue
		}
		full := filepath.Join(absIcons, name)
		clean, err := filepath.Abs(full)
		if err != nil || filepath.Dir(clean) != absIcons {
			continue
		}
		if err := os.Remove(clean); err == nil {
			removed++
		}
	}
	return removed
}

// unused 保留 binary 包引用以便未来处理图标资源格式。
var _ = binary.LittleEndian
var _ = syscall.Errno(0)
