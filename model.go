package main

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode"
)

type action struct{ label, key string }
type hit struct {
	x, y, w, h float64
	key        string
}
type Model struct {
	store                     Store
	history                   []Turn
	units                     []Unit
	unit, index, picked, step int
	frame, previousFrame      int
	value                     float64
	demoing                   bool
	page, returnPage          string
	field                     string
	buffer                    []rune
	caret, choice, offset     int
	opts                      Options
	pending                   bool
	status                    progress
	result                    chan error
	cancel                    context.CancelFunc
	started, anim             time.Time
	notice                    string
	graphics, still           bool
	available                 map[string]bool
	hits                      []hit
	branch, lastSubject       string
	dirtyFiles                int
}

var scopes = []action{{"This slide", "follow"}, {"Whole project", "project"}, {"File or folder", "path"}, {"Working changes", "changes"}, {"Last commit", "last"}, {"Pull request", "pr"}, {"Branch vs base", "base"}}
var presets = map[string]string{
	"s": "Make this simpler. Use a familiar example and no jargon.",
	"f": "Start one step earlier. What first principle am I missing?",
	"e": "Show me the edge case I should test before I ship this.",
}

func newModel(s Store, h []Turn, o Options) *Model {
	m := &Model{store: s, history: h, units: units(h), picked: -1, opts: o, still: o.Still, available: map[string]bool{}, result: make(chan error, 1)}
	if m.opts.Agent == "" {
		m.opts.Agent = chooseAgent(h)
	}
	m.restore(s.resume(h))
	if o.Command == "open" {
		m.page = "read"
	} else {
		m.compose(false, o.Question)
	}
	return m
}
func (m *Model) current() Unit { return m.units[m.unit] }
func (m *Model) slide() Slide  { return m.current().Slides[m.index] }
func (m *Model) focus() Cursor {
	c := Cursor{Version: version(m.history), ID: m.current().ID, Index: m.index, Frame: m.frame}
	if m.picked >= 0 {
		p := m.picked
		c.Picked = &p
	}
	return c
}
func (m *Model) remember() {
	if len(m.units) > 0 && !m.demoing {
		if err := m.store.save("position", m.focus()); err != nil {
			m.notice = "Could not save your place."
		}
	}
}
func (m *Model) reset() {
	m.picked = -1
	m.step = 0
	m.frame, m.previousFrame = 0, 0
	m.value = m.slide().To
	m.offset = 0
	m.anim = time.Now()
}
func (m *Model) restore(c Cursor) bool {
	for i, u := range m.units {
		if u.ID == c.ID && c.Index >= 0 && c.Index < len(u.Slides) {
			m.unit = i
			m.index = c.Index
			m.reset()
			if c.Frame > 0 && c.Frame < len(m.slide().Frames) {
				m.frame, m.previousFrame = c.Frame, c.Frame-1
			}
			if c.Picked != nil && m.slide().Quiz != nil && *c.Picked >= 0 && *c.Picked < len(m.slide().Quiz.Options) {
				m.picked = *c.Picked
			}
			return true
		}
	}
	return false
}
func (m *Model) gotoSlide(unit, index int) {
	if unit < 0 || unit >= len(m.units) || index < 0 || index >= len(m.units[unit].Slides) {
		return
	}
	m.unit = unit
	m.index = index
	m.page = "read"
	m.reset()
	m.remember()
}
func (m *Model) demo() {
	m.units = demoUnits()
	m.demoing = true
	m.gotoSlide(0, 0)
}
func (m *Model) leaveDemo() {
	m.demoing = false
	m.units = units(m.history)
	m.unit = 0
	m.index = 0
	m.restore(m.store.resume(m.history))
}
func (m *Model) load() error {
	h, err := m.store.history()
	if err != nil {
		return err
	}
	if version(h) == version(m.history) || len(h) == 0 {
		return nil
	}
	m.history = h
	m.demoing = false
	m.units = units(h)
	m.restore(m.store.resume(h))
	m.page = "read"
	m.remember()
	m.notice = ""
	return nil
}
func (m *Model) setBuffer(s string) {
	m.buffer = []rune(s)
	m.caret = len(m.buffer)
	m.choice = -1
}
func (m *Model) compose(follow bool, text string) {
	if m.demoing {
		m.leaveDemo()
	}
	m.page = "compose"
	m.setBuffer(text)
	m.offset = 0
	m.opts.Follow = follow
	m.opts.Rescope = false
	if follow {
		m.opts.Agent = m.current().Turn.Agent
		m.opts.Mode = "follow"
		m.opts.Path = ""
		m.opts.Target = ""
	} else if m.opts.Mode == "follow" {
		m.opts.Mode = "project"
	}
	if m.opts.Mode == "" {
		m.opts.Mode = "project"
	}
	if m.opts.Path != "" && m.opts.Mode == "project" {
		m.opts.Mode = "path"
	}
	m.anim = time.Now()
}
func (m *Model) scopeName() string {
	o := m.opts
	if o.Mode == "path" {
		return o.Path
	}
	if o.Mode == "pr" && o.Target != "current" {
		return "PR #" + o.Target
	}
	if o.Mode == "base" {
		return "vs " + o.Target
	}
	for _, v := range scopes {
		if v.key == o.Mode {
			return v.label
		}
	}
	return "Whole project"
}
func (m *Model) checkout(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, 1500*time.Millisecond)
	defer cancel()
	branch, _ := git(ctx, m.store.Root, "branch", "--show-current")
	m.branch = clean(branch)
	subject, _ := git(ctx, m.store.Root, "log", "-1", "--format=%s")
	m.lastSubject = clean(subject)
	if len([]rune(m.lastSubject)) > 59 {
		m.lastSubject = string([]rune(m.lastSubject)[:58]) + "…"
	}
	status, _ := git(ctx, m.store.Root, "status", "--porcelain=v1", "-z", "--no-renames")
	m.dirtyFiles = strings.Count(status, "\x00")
}
func (m *Model) suggest(i int) {
	list := m.suggestions()
	if i < 0 || i >= len(list) {
		return
	}
	m.setBuffer(list[i])
	if m.opts.Mode == "project" {
		if i == 1 && m.lastSubject != "" {
			m.opts.Mode = "last"
		}
		if i == 2 && m.dirtyFiles > 0 {
			m.opts.Mode = "changes"
		}
	}
}
func (m *Model) suggestions() []string {
	if m.opts.Mode == "follow" && len(m.units) > 0 {
		return m.current().Next
	}
	if slices.Contains([]string{"changes", "last", "pr", "base"}, m.opts.Mode) {
		return []string{
			"What changed for the person using this?", "Walk me through a case that used to fail.", "Which assumption should I test before shipping?"}
	}
	list := []string{"What does this project do, who uses it, and why?", "Which parts work together, and why?", "Teach me the building blocks from first principles."}
	if m.opts.Mode == "project" {
		if m.lastSubject != "" {
			list[1] = "Explain my last commit — " + m.lastSubject
		}
		if m.dirtyFiles > 0 {
			list[2] = "What behavior changed in my uncommitted edits?"
		}
	}
	return list
}
func (m *Model) scopeList() []action {
	if m.opts.Follow {
		return scopes
	}
	return scopes[1:]
}
func (m *Model) scopePicker() {
	m.page = "scope"
	m.choice = 0
	for i, v := range m.scopeList() {
		if v.key == m.opts.Mode {
			m.choice = i
		}
	}
}
func (m *Model) chooseScope(i int) {
	if i < 0 || i >= len(m.scopeList()) {
		return
	}
	mode := m.scopeList()[i].key
	m.choice = -1
	if mode == "path" || mode == "pr" || mode == "base" {
		m.page = "field"
		m.field = mode
		m.returnPage = string(m.buffer)
		m.setBuffer("")
		return
	}
	m.opts.Mode = mode
	m.opts.Path = ""
	m.opts.Target = ""
	m.page = "compose"
}
func (m *Model) switchAgent() {
	i := slices.Index(agents, m.opts.Agent)
	m.opts.Agent = agents[(i+1)%len(agents)]
}
func (m *Model) submit(ctx context.Context) {
	if m.pending {
		return
	}
	q := strings.TrimSpace(string(m.buffer))
	suggestions := m.suggestions()
	if m.choice >= 0 && m.choice < len(suggestions) {
		m.suggest(m.choice)
		q = string(m.buffer)
	}
	if q == "" {
		m.notice = "Type a question or use the arrow keys to choose one."
		return
	}
	if !m.available[m.opts.Agent] {
		m.notice = m.opts.Agent + " is missing from PATH. Press Ctrl+A to change agent."
		return
	}
	o := m.opts
	o.Question = q
	if o.Mode == "path" {
		o.Mode = "project"
	}
	o.Rescope = o.Follow && o.Mode != "follow"
	if o.Mode == "follow" {
		o.Mode = ""
	}
	var at *Cursor
	if o.Follow && len(m.units) > 0 {
		c := m.focus()
		at = &c
	}
	ctx, m.cancel = context.WithCancel(ctx)
	m.setBuffer(q)
	m.pending = true
	m.started = time.Now()
	m.status.set("Reading source")
	go func() { m.result <- m.store.ask(ctx, o, at, m.status.set) }()
}
func (m *Model) edit(key string) {
	switch key {
	case "left":
		m.caret = max(0, m.caret-1)
	case "right":
		m.caret = min(len(m.buffer), m.caret+1)
	case "home":
		m.caret = 0
	case "end", "ctrl+e":
		m.caret = len(m.buffer)
	case "ctrl+u":
		m.setBuffer("")
	case "backspace":
		if m.caret > 0 {
			m.buffer = slices.Delete(m.buffer, m.caret-1, m.caret)
			m.caret--
		}
	case "delete":
		if m.caret < len(m.buffer) {
			m.buffer = slices.Delete(m.buffer, m.caret, m.caret+1)
		}
	default:
		r := []rune(key)
		if len(r) == 1 && unicode.IsPrint(r[0]) && len(m.buffer) < 1500 {
			m.buffer = slices.Insert(m.buffer, m.caret, r[0])
			m.caret++
		}
	}
	m.choice = -1
}
func (m *Model) key(ctx context.Context, k string) bool {
	if k == "ctrl+c" {
		return true
	}
	m.notice = ""
	if m.pending {
		if k == "esc" {
			m.cancel()
			m.status.set("Cancelling")
		}
		return false
	}
	if (k == "pageup" || k == "pagedown") && (m.page == "read" || m.page == "help" || m.page == "sources" || m.page == "text") {
		if k == "pageup" {
			m.offset = max(0, m.offset-1)
		} else {
			m.offset++
		}
		return false
	}
	if k == "ctrl+g" || (k == "g" && m.page == "read") {
		if !m.graphics && !images() && !m.opts.Graphics {
			m.notice = "ASCII view. Use --graphics only with Kitty image support."
			return false
		}
		m.graphics = !m.graphics
		return false
	}
	switch m.page {
	case "field":
		if k == "esc" || k == "enter" {
			if k == "enter" {
				text := strings.TrimSpace(string(m.buffer))
				if text == "" {
					text = map[string]string{"base": "origin/main", "pr": "current"}[m.field]
				}
				if text == "" {
					m.notice = "Enter a path from the checkout root."
					return false
				}
				m.opts.Mode = m.field
				m.opts.Target = text
				m.opts.Path = ""
				if m.field == "path" {
					m.opts.Path = text
				}
			}
			m.page = "compose"
			m.setBuffer(m.returnPage)
		} else {
			m.edit(k)
		}
	case "scope", "history":
		n := len(m.units)
		if m.page == "scope" {
			n = len(m.scopeList())
		}
		switch k {
		case "esc", "q":
			if m.page == "scope" {
				m.page = "compose"
				m.choice = -1
			} else {
				m.page = m.returnPage
				m.choice = -1
			}
		case "down", "tab", "j":
			m.choice = (m.choice + 1) % n
		case "up", "k":
			m.choice = (m.choice + n - 1) % n
		case "enter":
			if m.page == "scope" {
				m.chooseScope(m.choice)
			} else {
				m.gotoSlide(m.choice, 0)
			}
		}
	case "compose":
		switch k {
		case "esc":
			if len(m.units) == 0 {
				return true
			}
			m.page = "read"
			m.choice = -1
		case "tab":
			m.scopePicker()
		case "ctrl+a":
			m.switchAgent()
		case "ctrl+d":
			m.demo()
		case "ctrl+r":
			if len(m.units) > 0 {
				m.page = "read"
			}
		case "ctrl+l":
			if len(m.units) > 0 {
				m.returnPage = "compose"
				m.page = "history"
				m.choice = m.unit
			}
		case "up", "down":
			n := len(m.suggestions())
			if n == 0 {
				break
			}
			if k == "down" {
				m.choice = (m.choice + 1) % n
			} else if m.choice < 0 {
				m.choice = n - 1
			} else {
				m.choice = (m.choice + n - 1) % n
			}
		case "enter":
			m.submit(ctx)
		default:
			m.edit(k)
		}
	case "sources", "help", "text":
		switch k {
		case "q", "esc", "a", "?", "t", "enter":
			m.page = "read"
			m.offset = 0
		case "up", "k":
			m.offset = max(0, m.offset-1)
		case "down", "j":
			m.offset++
		}
	case "read":
		u := m.current()
		s := m.slide()
		switch k {
		case "q":
			return true
		case "n", "esc":
			m.opts.Path = ""
			m.opts.Mode = "project"
			m.opts.Target = ""
			m.compose(false, "")
		case "/", "s", "f", "e":
			if m.demoing {
				m.notice = "Offline example. Press N to ask about your checkout."
			} else {
				m.compose(true, presets[k])
			}
		case "b":
			if u.Turn.Parent == nil || !m.restore(*u.Turn.Parent) {
				m.notice = "No earlier question on this path."
			} else {
				m.remember()
			}
		case "m", "ctrl+l":
			m.returnPage = "read"
			m.page = "history"
			m.choice = m.unit
		case "a", "?", "t":
			m.page = map[string]string{"a": "sources", "?": "help", "t": "text"}[k]
			m.offset = 0
		case "r":
			m.step = 0
			m.value = s.To
			m.anim = time.Now()
		case "home":
			m.gotoSlide(m.unit, 0)
		case "end":
			m.gotoSlide(m.unit, len(u.Slides)-1)
		case "down", "j":
			m.gotoSlide(m.unit+1, 0)
		case "up", "k":
			m.gotoSlide(m.unit-1, 0)
		case "left", "h", "H":
			if m.selectFrame(m.frame - 1) {
				break
			}
			if m.index > 0 {
				m.gotoSlide(m.unit, m.index-1)
				m.selectFrame(len(m.slide().Frames) - 1)
			} else if m.unit > 0 {
				m.gotoSlide(m.unit-1, len(m.units[m.unit-1].Slides)-1)
			}
		case "right", "l", "L", "enter", " ":
			if m.selectFrame(m.frame + 1) {
				break
			}
			if m.index+1 < len(u.Slides) {
				m.gotoSlide(m.unit, m.index+1)
			} else if s.Type == "answer" {
				m.compose(true, "")
			} else if m.unit+1 < len(m.units) {
				m.gotoSlide(m.unit+1, 0)
			} else if !m.demoing {
				m.compose(true, "")
			} else {
				m.demo()
			}
		case "[", "]":
			m.anim = time.Time{}
			dir := 1
			if k == "[" {
				dir = -1
			}
			if len(s.Frames) > 0 {
				m.selectFrame(m.frame + dir)
				break
			}
			if s.Type == "effect" {
				m.value = min(1, max(0, m.value+.05*float64(dir)))
			}
			if n := len(s.Labels); n > 0 {
				if m.step == 0 && dir < 0 {
					m.step = n
				}
				m.step = max(1, min(n, m.step+dir))
			}
		case "1", "2", "3", "4":
			i := int(k[0] - '1')
			if s.Type == "answer" && len(s.Frames) == 0 {
				targets := s.targets(u.Next)
				if i < len(targets) {
					m.compose(true, targets[i])
				}
				break
			}
			if s.Quiz != nil && i < len(s.Quiz.Options) {
				m.picked = i
				m.offset = 0
				m.remember()
			}
		}
	}
	return false
}
func (m *Model) finish(err error) {
	m.pending = false
	m.cancel()
	if err == nil {
		err = m.load()
	}
	if errors.Is(err, context.Canceled) {
		m.notice = "Cancelled. Your question is still here."
	} else if err != nil {
		m.notice = clean(err.Error())
	}
}
func (m *Model) caption() string {
	s := m.slide()
	if len(s.Frames) > 0 {
		return s.Frames[m.frame].Note
	}
	if s.Quiz != nil && m.picked >= 0 {
		if s.Quiz.Answer != nil && m.picked == *s.Quiz.Answer {
			return "Exactly. " + s.Quiz.Explain
		}
		if m.picked < len(s.Quiz.Hints) {
			return "Try again. " + s.Quiz.Hints[m.picked]
		}
		return "Try again. " + s.Quiz.Explain
	}
	return s.Caption
}
func (m *Model) details() (string, []string) {
	u := m.current()
	s := m.slide()
	if m.page == "help" {
		return "Keyboard", []string{"Left / Right    Move through each experiment, then the next slide", "Up / Down    Switch chapter", "[   ]    Change a value or reveal a step", "1 – 4    Explore a step or column, or answer a prediction", "R    Replay animation", "/    Ask about this slide", "S    Simpler     F    First principles     E    Edge case", "B    Return from a detour", "A    Source locations     T    Transcript", "M    All lessons     N    New question", "PgUp / PgDn    Scroll text     G    Toggle graphics     Q    Quit"}
	}
	if m.page == "text" {
		var text []string
		for i, l := range u.Slides {
			text = append(text, fmt.Sprintf("%02d   %s", i+1, l.Title), l.Caption)
			text = append(text, l.answerLines()...)
			for j := range l.Frames {
				text = append(text, l.frameText(j))
			}
		}
		return u.Title, text
	}
	lines := []string{u.Turn.Scope.Label, s.Title}
	lines = append(lines, u.Links...)
	refs := s.Sources
	if len(refs) == 0 {
		for _, v := range u.Slides {
			refs = append(refs, v.Sources...)
		}
	}
	for _, r := range refs {
		v := u.Turn.Scope.To
		if r.Side == "before" {
			v = u.Turn.Scope.From
		}
		if len(v) > 10 {
			v = v[:10]
		}
		line := fmt.Sprintf("%s %s   %s:%d", r.Side, v, r.File, r.Line)
		if r.Changed {
			line += "   • changed"
		}
		if !slices.Contains(lines, line) {
			lines = append(lines, line)
		}
	}
	return "Source locations", lines
}
func (m *Model) name() string { return clean(filepath.Base(m.store.Root)) }
