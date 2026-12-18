package main

import (
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/mattn/go-runewidth"
)

const (
	strong = "1"
	accent = "1;33"
	hint   = "36"
	quiet  = "2"
)

func fitText(s string, w int) string {
	if w < 4 {
		return runewidth.Truncate(s, max(0, w), "")
	}
	return runewidth.Truncate(s, w, "...")
}

func wrapText(s string, w int) []string {
	var lines []string
	for _, word := range strings.Fields(s) {
		i := len(lines) - 1
		if i >= 0 && runewidth.StringWidth(lines[i]+" "+word) <= w {
			lines[i] += " " + word
			continue
		}
		lines = append(lines, strings.Split(runewidth.Wrap(word, w), "\n")...)
	}
	return lines
}

func (m *Model) display(s string) string {
	if m.opts.ASCII {
		return ascii(s)
	}
	return s
}

func (m *Model) text(cols, rows int) string { return m.textFrame(cols, rows, 1) }
func (m *Model) textFrame(cols, rows int, p float64) string {
	margin := min(3, max(0, (cols-26)/10))
	w := min(84, max(1, cols-2*margin))
	pad := spaces(max(0, (cols-w)/2))
	color := os.Getenv("NO_COLOR") == "" && os.Getenv("TERM") != "dumb"
	style := func(code, s string) string {
		if !color || code == "" || len(s) == 0 {
			return s
		}
		return csi + code + "m" + s + csi + "0m"
	}
	clip := func(s string) string { return fitText(m.display(s), w) }
	var lines []string
	add := func(code, s string) { lines = append(lines, style(code, clip(strings.TrimRight(s, " ")))) }
	wrap := func(code, s string) {
		for _, part := range wrapText(m.display(clean(s)), w) {
			add(code, part)
		}
	}
	blank := func() {
		if rows >= 17 {
			add("", "")
		}
	}
	pair := func(l, r string) string {
		r = clip(r)
		l = fitText(m.display(l), max(0, w-runewidth.StringWidth(r)-2))
		return l + spaces(w-runewidth.StringWidth(l)-runewidth.StringWidth(r)) + r
	}
	agent := m.opts.Agent
	name := clean(m.name())
	if m.demoing {
		agent = "offline"
		name = "Examples"
	} else if m.branch != "" && w >= 55 {
		name += " / " + m.branch
	}
	if m.page == "read" {
		agent = m.current().Turn.Agent
	}
	header := style(strong, pair("/// lore    "+name, agent))
	footer := ""
	focusRow := -1
	selected := func(i int, s string) {
		if m.choice == i {
			focusRow = len(lines)
			add(accent, "> "+clean(s))
		} else {
			add("", "  "+clean(s))
		}
	}
	switch m.page {
	case "compose", "field":
		if m.pending {
			add(hint, clean(m.scopeName()))
			blank()
			wrap(strong, string(m.buffer))
			blank()
			elapsed := time.Since(m.started)
			// A moving signal, never a fabricated completion percentage.
			span := min(31, max(4, w-12))
			signal := []byte(strings.Repeat(".", span))
			pos := span - 1
			if !m.still {
				pos = absInt(int(elapsed/(200*time.Millisecond))%(2*span-2) - (span - 1))
			}
			signal[pos] = '*'
			add(accent, fmt.Sprintf("[%s]   %ds", signal, int(elapsed.Seconds())))
			focusRow = len(lines)
			wrap("", m.status.get())
			footer = "Esc Cancel"
			break
		}

		if m.page == "field" {
			wrap(strong, map[string]string{"path": "File or folder from project root", "base": "Base revision (default origin/main)", "pr": "PR number (default current)"}[m.field])
		} else {
			if m.opts.Follow && len(m.units) > 0 {
				wrap(strong, m.slide().Title)
			} else {
				wrap(strong, "What do you want to understand?")
			}
			add(hint, clean(m.scopeName())+"   [Tab]")
		}
		blank()
		focusRow = len(lines)
		left, right := m.display(string(m.buffer[:m.caret])), m.display(string(m.buffer[m.caret:]))
		room := max(1, w-3)
		if n := runewidth.StringWidth(left); n > room {
			left = runewidth.TruncateLeft(left, n-room+1, "<")
		}
		add(accent, "> "+left+"|"+fitText(right, room-runewidth.StringWidth(left)))
		blank()
		if m.page == "field" {
			footer = "Enter Apply   Esc Cancel"
			break
		}
		for i, q := range m.suggestions() {
			selected(i, q)
		}
		blank()
		if len(m.units) > 0 && !m.opts.Follow {
			add(hint, "Ctrl+R   Resume "+clean(m.current().Title))
		}
		if !m.available[agent] {
			wrap(hint, "No "+agent+" on PATH. Ctrl+A switches agents. Ctrl+D opens examples.")
		} else {
			wrap(quiet, "Enter sends this question and scoped excerpts to "+agent+".")
		}
		footer = "Tab Scope   Ctrl+A Agent   Ctrl+D Examples   Up/Down Pick   Esc Back"
		if w < len(footer) {
			footer = "Tab Scope  ^D Demo  ^A Agent  Esc Back"
		}
	case "scope", "history":
		title := "Choose a scope"
		if m.page == "history" {
			title = "Your lessons"
		}
		add(strong, title)
		blank()
		if m.page == "scope" {
			for i, v := range m.scopeList() {
				selected(i, v.label)
			}
		} else {
			for i, u := range m.units {
				selected(i, u.Title)
			}
		}
		footer = "Up/Down Choose   Enter Open   Esc Back"
	case "read":
		u, s := m.current(), m.slide()
		add(hint, pair(clean(u.Title), fmt.Sprintf("%02d / %02d", m.index+1, len(u.Slides))))
		blank()
		wrap(strong, s.Title)
		if s.Type == "answer" && len(s.Frames) == 0 {
			blank()
			wrap("", s.Caption)
			blank()
			for _, line := range s.answerLines() {
				wrap(accent, line)
			}
			if s.Visual == "" {
				for i, q := range u.Next {
					wrap(hint, fmt.Sprintf("%d. %s", i+1, q))
				}
			}
			footer = "Left/Right Step   / Ask   1-4 Explore   A Sources   ? Keys   Q Quit"
			if u.Turn.Parent != nil {
				footer = "Left/Right Step   B Return   / Ask   1-4 Explore   ? Keys   Q Quit"
			}
			break
		}
		if len(s.Frames) > 0 {
			wrap("", s.Caption)
			add(hint, fmt.Sprintf("%d/%d   %s", m.frame+1, len(s.Frames), s.Frames[m.frame].Action))
			if s.Mark != nil {
				add(hint, "Mark   "+s.formatValue(*s.Mark))
			}
			s = s.atFrame(m.frame)
		}
		blank()
		if m.opts.ASCII {
			s.Labels = append([]string(nil), s.Labels...)
			s.Values = append([]any(nil), s.Values...)
			for i, l := range s.Labels {
				s.Labels[i] = ascii(l)
			}
			for i, v := range s.Values {
				if str, ok := v.(string); ok {
					s.Values[i] = ascii(str)
				}
			}
		}
		for _, d := range diagramLines(s, w, m.step, m.picked, m.value, p) {
			for _, row := range strings.Split(runewidth.Wrap(m.display(d), w), "\n") {
				add(accent, row)
			}
		}
		blank()
		wrap("", m.caption())
		footer = "Left/Right Step   / Ask   S Simpler   A Sources   ? Keys   Q Quit"
		if u.Turn.Parent != nil {
			footer = "Left/Right Step   / Ask   B Return   ? Keys   Q Quit"
		}
		if m.demoing {
			footer = "Left/Right Step   [ ] Adjust   M Lessons   N Project   ? Keys   Q Quit"
		}
		if w < len(footer) {
			footer = "H/L Step  / Ask  ? Keys  Q Quit"
			if m.demoing {
				footer = "H/L Step  M Menu  ? Keys  Q Quit"
			}
		}
		if s.Quiz != nil {
			footer = fmt.Sprintf("1-%d Predict   ? Keys   Q Quit", len(s.Quiz.Options))
			if !m.demoing && w >= 42 {
				footer = fmt.Sprintf("1-%d Predict   / Ask   ? Keys   Q Quit", len(s.Quiz.Options))
			}
		}
	default:
		title, parts := m.details()
		add(strong, title)
		blank()
		for _, line := range parts {
			wrap("", line)
		}
		footer = "Up/Down Scroll   Esc Back"
	}

	if rows < 3 {
		return pad + clip("lore   Ctrl+C Quit")
	}
	height := rows - 2
	offset := 0
	if len(lines) > height {
		if focusRow >= 0 {
			offset = min(max(0, focusRow-height+1), len(lines)-height)
		} else {
			m.offset = min(max(0, m.offset), len(lines)-height)
			offset = m.offset
			if m.page == "read" {
				footer = "PgUp/Dn Scroll   " + footer
			}
		}
	}
	if m.notice != "" {
		footer = clean(m.notice)
	}
	lines = lines[offset:min(offset+height, len(lines))]
	top := min(3, max(0, (height-len(lines))/2))
	body := []string{header}
	for i := 0; i < top; i++ {
		body = append(body, "")
	}
	body = append(body, lines...)
	for len(body) < rows-1 {
		body = append(body, "")
	}
	body = append(body, style(hint, clip(footer)))
	return pad + strings.Join(body, "\r\n"+pad)
}
