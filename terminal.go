package main

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/base64"
	"fmt"
	"image"
	"io"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/term"
)

const esc = "\x1b"
const csi = esc + "["

func packet(img *image.RGBA, cols, rows int) string {
	var compressed bytes.Buffer
	z, _ := zlib.NewWriterLevel(&compressed, zlib.BestSpeed)
	z.Write(img.Pix)
	z.Close()
	b := base64.StdEncoding.EncodeToString(compressed.Bytes())
	var out strings.Builder
	header := fmt.Sprintf("a=T,f=32,o=z,s=%d,v=%d,c=%d,r=%d,i=12522,p=1,C=1,", img.Bounds().Dx(), img.Bounds().Dy(), cols, rows)
	for len(b) > 0 {
		size := min(4096, len(b))
		more := "0"
		if size < len(b) {
			more = "1"
		}
		out.WriteString(esc + "_G" + header + "q=2,m=" + more + ";" + b[:size] + esc + "\\")
		header = ""
		b = b[size:]
	}
	return out.String()
}

const eraseImage = esc + "_Ga=d,d=I,i=12522,q=2" + esc + "\\"

type viewport struct{ cols, rows, x, y, w, h int }

func sizing() viewport {
	cols, rows, ratio := screenSize()
	w := min(cols, max(1, int(math.Round(float64(rows)*width/height/ratio))))
	h := min(rows, max(1, int(math.Round(float64(w)*ratio*height/width))))
	return viewport{cols, rows, (cols - w) / 2, (rows - h) / 2, w, h}
}

var sequences = map[string]string{"[5~": "pageup", "[6~": "pagedown", "[A": "up", "[B": "down", "[C": "right", "[D": "left", "[H": "home", "[F": "end", "[3~": "delete", "[1~": "home", "[4~": "end", "OA": "up", "OB": "down", "OC": "right", "OD": "left", "[200~": "paste", "[201~": "endpaste"}
var controls = map[byte]string{1: "ctrl+a", 3: "ctrl+c", 4: "ctrl+d", 5: "ctrl+e", 7: "ctrl+g", 8: "backspace", 9: "tab", 10: "enter", 12: "ctrl+l", 13: "enter", 18: "ctrl+r", 21: "ctrl+u", 127: "backspace"}

// Preserve incomplete UTF-8 and CSI sequences between reads. In bracketed
// paste mode, newlines are text, never a request to send data to a provider.
type parser struct {
	data  []byte
	paste bool
}

func (p *parser) keys(chunk []byte, timeout bool) []string {
	p.data = append(p.data, chunk...)
	var keys []string
	for len(p.data) > 0 {
		b := p.data[0]
		k := ""
		if b == 27 {
			if len(p.data) == 1 && !timeout {
				break
			}
			if len(p.data) > 1 && (p.data[1] == '[' || p.data[1] == 'O') {
				n := 2
				for n < len(p.data) && !(p.data[n] >= 64 && p.data[n] <= 126) {
					n++
				}
				if n == len(p.data) {
					if timeout || n > 64 {
						p.data = nil
					}
					break
				}
				seq := string(p.data[1 : n+1])
				p.data = p.data[n+1:]
				k = sequences[seq]
				if strings.HasPrefix(seq, "[<") && strings.HasSuffix(seq, "M") {
					k = seq
				}
			} else {
				p.data = p.data[1:]
				k = "esc"
			}
		} else {
			if !utf8.FullRune(p.data) {
				break
			}
			r, n := utf8.DecodeRune(p.data)
			p.data = p.data[n:]
			k = controls[b]
			if k == "" && r >= 32 {
				k = string(r)
			}
		}
		if k == "paste" {
			p.paste = true
			continue
		}
		if k == "endpaste" {
			p.paste = false
			continue
		}
		if p.paste {
			if k == "enter" || k == "tab" {
				k = " "
			}
			if utf8.RuneCountInString(k) != 1 {
				continue
			}
			k = "paste:" + k
		}
		if k != "" {
			keys = append(keys, k)
		}
	}
	return keys
}
func (m *Model) dispatch(ctx context.Context, k string, v viewport) bool {
	if strings.HasPrefix(k, "paste:") {
		if !m.pending && (m.page == "compose" || m.page == "field") {
			m.edit(strings.TrimPrefix(k, "paste:"))
		}
		return false
	}
	if strings.HasPrefix(k, "[<") {
		var b, x, y int
		if _, err := fmt.Sscanf(k, "[<%d;%d;%dM", &b, &x, &y); err != nil {
			return false
		}
		if b == 64 || b == 65 {
			if b == 64 {
				k = "up"
			} else {
				k = "down"
			}
		} else if b == 0 {
			xx := (float64(x-v.x) - .5) * width / float64(v.w)
			yy := (float64(y-v.y) - .5) * height / float64(v.h)
			k = ""
			for _, hit := range m.hits {
				if xx >= hit.x && xx < hit.x+hit.w && yy >= hit.y && yy < hit.y+hit.h {
					k = hit.key
				}
			}
		} else {
			return false
		}
	}
	if m.pending {
		return m.key(ctx, k)
	}
	if cmd, i, ok := strings.Cut(k, ":"); ok && cmd != "" {
		n, _ := strconv.Atoi(i)
		switch cmd {
		case "frame":
			if m.page == "read" {
				m.selectFrame(n)
			}
		case "slide":
			m.gotoSlide(m.unit, n)
		case "select":
			m.choice = n
			return m.key(ctx, "enter")
		case "suggest":
			if n < len(m.suggestions()) {
				m.suggest(n)
			}
		}
		return false
	}
	return m.key(ctx, k)
}
func ghostty() bool {
	return strings.EqualFold(os.Getenv("TERM_PROGRAM"), "ghostty") || os.Getenv("TERM") == "xterm-ghostty"
}
func textOnlyTerminal() bool {
	termName := strings.ToLower(os.Getenv("TERM"))
	return os.Getenv("TMUX") != "" || os.Getenv("STY") != "" || strings.HasPrefix(termName, "screen") || strings.HasPrefix(termName, "tmux") || termName == "dumb"
}
func images() bool {
	if textOnlyTerminal() {
		return false
	}
	program := strings.ToLower(os.Getenv("TERM_PROGRAM"))
	termName := strings.ToLower(os.Getenv("TERM"))
	return ghostty() || program == "kitty" || termName == "xterm-kitty"
}
func terminal(ctx context.Context, m *Model, o Options) error {
	if o.Command != "demo" {
		m.checkout(ctx)
	}
	m.graphics = !o.Text && (o.Graphics || images())
	for _, name := range agents {
		_, err := exec.LookPath(name)
		m.available[name] = err == nil
	}
	if lock, err := m.store.viewLock(); err == nil {
		defer lock.Close()
	}
	start := func() {
		m.remember()
		if o.Command == "ask" {
			if o.Follow {
				m.opts.Follow = true
				m.opts.Mode = "follow"
			}
			m.submit(ctx)
		}
	}
	if os.Getenv("TERM") == "dumb" {
		stop := context.AfterFunc(ctx, func() { os.Stdin.Close() })
		defer stop()
		start()
		return m.lineMode(ctx, os.Stdin, os.Stdout)
	}
	resize := make(chan os.Signal, 1)
	stopResize := watchResize(resize)
	defer stopResize()
	restoreOutput, err := enableOutput()
	if err != nil {
		return err
	}
	defer restoreOutput()
	inputFD := int(os.Stdin.Fd())
	state, err := term.MakeRaw(inputFD)
	if err != nil {
		return err
	}
	var displayed, mouse, animate bool
	var lastDraw time.Time
	var previous []string
	defer func() {
		if displayed {
			fmt.Print(eraseImage)
		}
		fmt.Print(csi + "?2026l" + csi + "?1000l" + csi + "?1006l" + csi + "?2004l" + csi + "?25h" + csi + "?7h" + csi + "?1049l")
		term.Restore(inputFD, state)
	}()
	fmt.Print(csi + "?1049h" + csi + "?25l" + csi + "?7l" + csi + "?2004h")
	var c *canvas
	v := sizing()
	draw := func() error {
		graphical := m.graphics && !m.pending && v.w >= 60 && v.h >= 18
		var b strings.Builder
		b.WriteString(csi + "?2026h")
		if mouse != graphical {
			if graphical {
				b.WriteString(csi + "?1000h" + csi + "?1006h")
			} else {
				b.WriteString(csi + "?1000l" + csi + "?1006l")
			}
			mouse = graphical
		}
		if displayed && !graphical {
			b.WriteString(eraseImage)
		}
		if displayed != graphical || (!graphical && previous == nil) {
			b.WriteString(csi + "2J" + csi + "H")
		}
		displayed = graphical
		p := 1.
		if !m.still {
			duration := 1.45
			if m.page == "read" && len(m.slide().Frames) > 0 {
				duration = .88
				if m.slide().Visual == "ring" && m.previousFrame == m.frame {
					duration = 2.2
				}
			}
			p = ease(time.Since(m.anim).Seconds() / duration)
		}
		animate = p < 1 && (m.page == "read" && m.slide().Quiz == nil || graphical && m.page == "compose" && !m.opts.Follow)
		if graphical {
			previous = nil
			if c == nil {
				c = newCanvas(m)
			}
			fmt.Fprintf(&b, csi+"%d;%dH", v.y+1, v.x+1)
			b.WriteString(packet(c.render(p), v.w, v.h))
		} else {
			m.hits = nil
			lines := strings.Split(m.textFrame(v.cols, v.rows, p), "\r\n")
			for i, row := range lines {
				if i >= len(previous) || row != previous[i] {
					fmt.Fprintf(&b, csi+"%d;1H"+csi+"2K%s", i+1, row)
				}
			}
			previous = lines
		}
		b.WriteString(csi + "?2026l")
		lastDraw = time.Now()
		_, err := io.WriteString(os.Stdout, b.String())
		return err
	}
	input := make(chan []byte, 8)
	go func() {
		defer close(input)
		for {
			chunk := make([]byte, 4096)
			n, err := os.Stdin.Read(chunk)
			if err != nil {
				return
			}
			select {
			case input <- chunk[:n]:
			case <-ctx.Done():
				return
			}
		}
	}()
	var p parser
	var timeout <-chan time.Time
	start()
	tick := time.NewTicker(40 * time.Millisecond)
	defer tick.Stop()
	watch := time.NewTicker(550 * time.Millisecond)
	defer watch.Stop()
	stamp := func() time.Time {
		st, err := os.Stat(filepath.Join(m.store.Dir, "history.json"))
		if err != nil {
			return time.Time{}
		}
		return st.ModTime()
	}
	prev := stamp()
	dirty := true
	for {
		if dirty {
			if err := draw(); err != nil {
				return err
			}
			dirty = false
		}
		var keys []string
		select {
		case <-ctx.Done():
			if m.pending {
				m.cancel()
				<-m.result
			}
			return nil
		case <-resize:
			if displayed {
				fmt.Print(eraseImage)
				displayed = false
			}
			v = sizing()
			previous = nil
			dirty = true
		case <-tick.C:
			dirty = animate || (m.pending && time.Since(lastDraw) > 200*time.Millisecond)
		case <-watch.C:
			if runtime.GOOS == "windows" && sizing() != v {
				v = sizing()
				previous = nil
				dirty = true
			}
			now := stamp()
			if !m.pending && !now.Equal(prev) {
				if (m.page == "compose" && len(m.buffer) > 0) || m.page == "field" {
					m.notice = "New lesson available. Press Esc to finish editing."
				} else {
					prev = now
					if err := m.load(); err != nil {
						m.notice = err.Error()
					}
				}
				dirty = true
			}
		case err := <-m.result:
			m.finish(err)
			prev = stamp()
			dirty = true
		case chunk, ok := <-input:
			if !ok {
				if m.pending {
					m.cancel()
					<-m.result
				}
				return nil
			}
			keys = p.keys(chunk, false)
			if len(p.data) > 0 {
				timeout = time.After(65 * time.Millisecond)
			} else {
				timeout = nil
			}
		case <-timeout:
			keys = p.keys(nil, true)
			timeout = nil
		}
		for _, key := range keys {
			if m.dispatch(ctx, key, v) {
				if m.pending {
					m.cancel()
					<-m.result
				}
				return nil
			}
			dirty = true
		}
	}
}
