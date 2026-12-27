package runner

import (
	"sync"
)

const (
	maxBufferLines = 2000
	maxBufferBytes = 4 * 1024 * 1024
)

// outputBuffer 是容量上限 2000 行且约 4MB 的环形输出缓冲。
type outputBuffer struct {
	mu     sync.Mutex
	lines  []string
	start  int
	count  int
	bytes  int
	cap    int
	maxB   int
}

func newOutputBuffer() outputBuffer {
	return outputBuffer{cap: maxBufferLines, maxB: maxBufferBytes, lines: make([]string, maxBufferLines)}
}

func (b *outputBuffer) Append(line string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.cap == 0 {
		b.cap = maxBufferLines
		b.maxB = maxBufferBytes
		b.lines = make([]string, maxBufferLines)
	}
	if b.count < b.cap {
		idx := (b.start + b.count) % b.cap
		b.lines[idx] = line
		b.count++
		b.bytes += len(line) + 1
	} else {
		// 覆盖最旧一行。
		b.bytes -= len(b.lines[b.start]) + 1
		b.lines[b.start] = line
		b.start = (b.start + 1) % b.cap
		b.bytes += len(line) + 1
	}
	for b.bytes > b.maxB && b.count > 0 {
		b.bytes -= len(b.lines[b.start]) + 1
		b.lines[b.start] = ""
		b.start = (b.start + 1) % b.cap
		b.count--
	}
}

func (b *outputBuffer) Reset() {
	b.mu.Lock()
	defer b.mu.Unlock()
	for i := range b.lines {
		b.lines[i] = ""
	}
	b.start = 0
	b.count = 0
	b.bytes = 0
}

func (b *outputBuffer) Snapshot() []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	result := make([]string, 0, b.count)
	for i := 0; i < b.count; i++ {
		result = append(result, b.lines[(b.start+i)%b.cap])
	}
	return result
}

func (b *outputBuffer) Tail(n int) []string {
	if n <= 0 {
		n = 50
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.count == 0 {
		return []string{}
	}
	if n > b.count {
		n = b.count
	}
	result := make([]string, 0, n)
	offset := b.count - n
	for i := offset; i < b.count; i++ {
		result = append(result, b.lines[(b.start+i)%b.cap])
	}
	return result
}
