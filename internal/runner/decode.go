package runner

import (
	"bytes"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding/simplifiedchinese"
	"golang.org/x/text/transform"
)

const maxPendingDecodeBytes = 4096

// LineDecoder 按行切分输出字节，并在 UTF-8 与 GB18030 之间自动解码，保留不完整多字节尾部。
type LineDecoder struct {
	pending []byte
}

// Feed 送入新读到的字节，按行触发回调。
func (d *LineDecoder) Feed(data []byte, onLine func(string)) {
	if len(data) == 0 {
		return
	}
	d.pending = append(d.pending, data...)
	for {
		idx := bytes.IndexByte(d.pending, '\n')
		if idx < 0 {
			break
		}
		line := d.pending[:idx]
		if len(line) > 0 && line[len(line)-1] == '\r' {
			line = line[:len(line)-1]
		}
		onLine(decodeBytes(line, true))
		d.pending = d.pending[idx+1:]
	}
	if len(d.pending) > maxPendingDecodeBytes {
		complete, tail := splitDecodable(d.pending, false)
		if len(complete) > 0 {
			onLine(decodeBytes(complete, false))
		}
		next := make([]byte, len(tail))
		copy(next, tail)
		d.pending = next
	}
}

// Flush 在流结束时输出剩余内容。
func (d *LineDecoder) Flush(onLine func(string)) {
	if len(d.pending) == 0 {
		return
	}
	line := d.pending
	if len(line) > 0 && line[len(line)-1] == '\r' {
		line = line[:len(line)-1]
	}
	onLine(decodeBytes(line, true))
	d.pending = nil
}

func isIncompleteUTF8Sequence(tail []byte) bool {
	if len(tail) == 0 || len(tail) >= 4 {
		return false
	}
	b := tail[0]
	need := 0
	switch {
	case b&0xE0 == 0xC0:
		need = 2
	case b&0xF0 == 0xE0:
		need = 3
	case b&0xF8 == 0xF0:
		need = 4
	default:
		return false
	}
	if len(tail) >= need {
		return false
	}
	for _, c := range tail[1:] {
		if c&0xC0 != 0x80 {
			return false
		}
	}
	return true
}

// splitDecodable 将字节切分为可立即解码的完整部分与需要保留的尾部。
func splitDecodable(data []byte, final bool) (complete []byte, tail []byte) {
	if len(data) == 0 {
		return nil, nil
	}
	if final {
		return data, nil
	}
	if utf8.Valid(data) {
		return data, nil
	}
	// 检查是否仅因末尾缺失 UTF-8 续字节导致整体非法。
	for k := 1; k <= 3 && k <= len(data); k++ {
		suffix := data[len(data)-k:]
		if isIncompleteUTF8Sequence(suffix) && utf8.Valid(data[:len(data)-k]) {
			return data[:len(data)-k], suffix
		}
	}
	// 按 GB18030 检测是否存在不完整尾字节。
	decoder := simplifiedchinese.GB18030.NewDecoder()
	dst := make([]byte, len(data)*4+16)
	_, nSrc, err := decoder.Transform(dst, data, false)
	if err == transform.ErrShortSrc && nSrc > 0 && nSrc <= len(data) {
		return data[:nSrc], data[nSrc:]
	}
	return data, nil
}

func decodeBytes(raw []byte, final bool) string {
	if len(raw) == 0 {
		return ""
	}
	if utf8.Valid(raw) {
		return string(raw)
	}
	decoder := simplifiedchinese.GB18030.NewDecoder()
	dst := make([]byte, len(raw)*4+32)
	nDst, _, err := decoder.Transform(dst, raw, final)
	if err == nil || err == transform.ErrShortDst {
		return strings.TrimRight(string(dst[:nDst]), "\x00")
	}
	// 最后兜底：以替换字符显示无法解码的部分，保证不丢行。
	return strings.ToValidUTF8(string(raw), "\uFFFD")
}

// EncodeGB18030 供 CMD 临时脚本与输入编码使用。
func EncodeGB18030(text string) ([]byte, error) {
	encoder := simplifiedchinese.GB18030.NewEncoder()
	out, _, err := transform.Bytes(encoder, []byte(text))
	if err != nil {
		return nil, err
	}
	return out, nil
}
