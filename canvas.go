package main

import (
	"embed"
	"fmt"
	"image"
	"math"
	"strings"
	"time"

	"github.com/fogleman/gg"
	"golang.org/x/image/font"
	"golang.org/x/image/font/opentype"
)

//go:embed assets/*.ttf
var fonts embed.FS

const (
	width  = 1344.
	height = 816.
	ink    = "#111217"
	panel  = "#1A1C23"
	focus  = "#27272E"
	rule   = "#34353B"
	snow   = "#F6F1E7"
	ash    = "#ACAEB7"
	faint  = "#858790"
	fire   = "#FF8155"
	honey  = "#FFCC7A"
	sea    = "#7CD9C7"
	sky    = "#8EBBFF"
	lilac  = "#C1A7F8"
)

var palette = []string{fire, honey, sea, sky, lilac}

type canvas struct {
	*gg.Context
	m     *Model
	faces map[string]font.Face
	fonts map[string]*opentype.Font
}

func newCanvas(m *Model) *canvas {
	c := &canvas{gg.NewContext(width, height), m, map[string]font.Face{}, map[string]*opentype.Font{}}
	for _, k := range []string{"serif", "mono", "regular", "medium"} {
		b, _ := fonts.ReadFile("assets/" + k + ".ttf")
		f, err := opentype.Parse(b)
		if err != nil {
			panic(err)
		}
		c.fonts[k] = f
	}
	return c
}
func (c *canvas) face(name string, n int) {
	key := fmt.Sprint(name, n)
	f := c.faces[key]
	if f == nil {
		var err error
		f, err = opentype.NewFace(c.fonts[name], &opentype.FaceOptions{Size: float64(n), DPI: 72, Hinting: font.HintingFull})
		if err != nil {
			panic(err)
		}
		c.faces[key] = f
	}
	c.SetFontFace(f)
}
func (c *canvas) measure(s string) float64 { w, _ := c.MeasureString(s); return w }
func (c *canvas) clip(s string, w float64) string {
	s = clean(s)
	if c.measure(s) <= w {
		return s
	}
	r := []rune(s)
	lo, hi := 0, len(r)
	for lo < hi {
		mid := (lo + hi + 1) / 2
		if c.measure(string(r[:mid])+"…") <= w {
			lo = mid
		} else {
			hi = mid - 1
		}
	}
	return string(r[:lo]) + "…"
}
func (c *canvas) label(s string, x, y, w float64, size int, f, col string) {
	c.face(f, size)
	c.SetHexColor(col)
	c.DrawString(c.clip(s, w), x, y)
}
func (c *canvas) center(s string, x, y, w float64, size int, f, col string) {
	c.face(f, size)
	s = c.clip(s, w)
	c.SetHexColor(col)
	c.DrawString(s, x-c.measure(s)/2, y)
}
func (c *canvas) box(x, y, w, h, r float64, col string) {
	c.SetHexColor(col)
	c.DrawRoundedRectangle(x, y, w, h, r)
	c.Fill()
}
func (c *canvas) border(x, y, w, h, r float64, col string) {
	c.SetHexColor(col)
	c.SetLineWidth(1.5)
	c.DrawRoundedRectangle(x, y, w, h, r)
	c.Stroke()
}
func (c *canvas) dot(x, y, r float64, col string) {
	c.SetHexColor(col)
	c.DrawCircle(x, y, r)
	c.Fill()
}
func (c *canvas) line(x, y, a, b, t float64, col string) {
	c.SetHexColor(col)
	c.SetLineWidth(t)
	c.DrawLine(x, y, a, b)
	c.Stroke()
}
func (c *canvas) hit(x, y, w, h float64, key string) {
	c.m.hits = append(c.m.hits, hit{x, y, w, h, key})
}
func (c *canvas) button(s, key string, x, y, w float64, active bool) {
	bg, fg := focus, snow
	if active {
		bg = fire
		fg = ink
	}
	c.box(x, y, w, 43, 10, bg)
	c.center(s, x+w/2, y+28, w-18, 18, "medium", fg)
	c.hit(x, y, w, 43, key)
}
func (c *canvas) para(s string, x, y, w float64, size int, col string, limit int) float64 {
	c.face("regular", size)
	h := float64(size) * 1.33
	lines := c.WordWrap(clean(s), w)
	for i, line := range lines {
		if i >= limit {
			break
		}
		if i == limit-1 && len(lines) > limit {
			line += " …"
		}
		c.label(line, x, y, w, size, "regular", col)
		y += h
	}
	return y
}
func (c *canvas) header(agent string) {
	for i := 0; i < 3; i++ {
		x := 48. + float64(i)*10
		c.line(x, 44, x+9, 22, 6, fire)
	}
	c.label("lore", 91, 44, 94, 32, "medium", snow)
	c.label("/", 174, 42, 35, 23, "mono", faint)
	name := c.m.name()
	if c.m.branch != "" {
		name += "     /     " + c.m.branch
	}
	c.label(name, 204, 41, 866, 20, "medium", ash)
	c.dot(1122, 34, 4, sea)
	if !c.m.available[agent] && agent != "offline" {
		c.dot(1122, 34, 5, fire)
	}
	name = map[string]string{"offline": "Offline", "codex": "Codex", "claude": "Claude Code", "grok": "Grok Build"}[agent]
	c.label(name, 1138, 41, 161, 20, "medium", snow)
	c.line(44, 69, width-44, 69, 1, rule)
}
func (c *canvas) footer(items ...action) {
	c.line(44, 751, width-44, 751, 1, rule)
	if c.m.notice != "" {
		c.label(c.m.notice, 48, 792, 1240, 20, "regular", honey)
		return
	}
	x := 48.
	for _, v := range items {
		left, tail, _ := strings.Cut(v.label, " ")
		c.face("mono", 16)
		w := c.measure(left) + 18
		c.box(x, 771, w, 28, 6, focus)
		c.center(left, x+w/2, 791, w, 16, "mono", snow)
		c.face("regular", 17)
		text := c.measure(tail)
		c.label(tail, x+w+9, 791, text+3, 17, "regular", ash)
		c.hit(x, 762, w+text+12, 48, v.key)
		x += w + text + 40
	}
}

// A bundle of phase-shifted paths shares a single turn, like the strands
// of a cable. The home animation settles so an idle terminal consumes no frames.
func (c *canvas) ribbon(p float64) {
	for j := 0; j < 42; j++ {
		a := float64(j) / 41
		c.SetRGBA(1, .36+.48*a, .22+.36*a, .40+.54*a)
		c.SetLineWidth(1.45)
		for i := 0; i <= 145; i++ {
			t := float64(i) / 145
			phi := t*math.Pi*2 + .64*a + (1-p)*1.45
			x := 1018 + 205*math.Cos(phi) + 64*math.Sin(2*phi+a*1.3) + 34*(a-.5)
			y := 213 + 75*math.Sin(2*phi+.8*a) + 32*math.Cos(3*phi-2*a) + 20*(a-.5) - .13*(x-1018)
			if i == 0 {
				c.MoveTo(x, y)
			} else {
				c.LineTo(x, y)
			}
		}
		c.Stroke()
	}
}
func (c *canvas) editor(x, y, w float64) {
	m := c.m
	c.box(x, y, w, 136, 18, panel)
	c.border(x, y, w, 136, 18, "#6E493D")
	c.face("regular", 25)
	if len(m.buffer) == 0 {
		hint := "Ask about this project…"
		if m.opts.Follow {
			hint = "What would you like to understand better?"
		}
		if m.page == "field" {
			hint = map[string]string{"path": "Path from project root, e.g. src/player", "pr": "PR number or current", "base": "Base branch, e.g. origin/main"}[m.field]
		}
		c.label(hint, x+29, y+45, w-70, 25, "regular", faint)
	}
	// Scroll the input around the insertion point, including long pasted questions.
	r := m.buffer[:m.caret]
	if len(r) > 170 {
		r = r[len(r)-170:]
	}
	for len(r) > 0 && c.measure(string(r)) > w-92 {
		r = r[1:]
	}
	left := string(r)
	right := string(m.buffer[m.caret:])
	cx := x + 25 + c.measure(left)
	c.SetHexColor(snow)
	c.DrawString(left, x+25, y+45)
	c.label(right, cx+2, y+45, max(1., x+w-23-cx), 25, "regular", snow)
	c.line(cx, y+20, cx, y+51, 2, fire)
	if m.page == "field" {
		c.label("Enter to use this scope     Esc to cancel", x+25, y+105, w-45, 18, "regular", ash)
		return
	}
	c.button("Tab    "+m.scopeName(), "tab", x+22, y+73, 237, false)
	c.button("Ctrl+A    "+m.opts.Agent, "ctrl+a", x+271, y+73, 186, false)
	c.button("Ask Lore   ↵", "enter", x+w-174, y+73, 151, true)
}
func (c *canvas) compose(p float64) {
	m := c.m
	c.header(m.opts.Agent)
	if m.opts.Follow && len(m.units) > 0 {
		c.label("FOLLOW-UP     /     "+strings.ToUpper(m.current().Title), 81, 135, 1150, 17, "mono", fire)
		c.label(m.slide().Title, 79, 207, 1170, 52, "serif", snow)
		c.para(m.caption(), 81, 252, 1168, 21, ash, 3)
	} else {
		c.ribbon(p)
		c.label("What do you want", 78, 205, 696, 86, "serif", snow)
		c.label("to understand?", 78, 293, 696, 86, "serif", snow)
	}
	if m.pending {
		c.box(80, 346, 1184, 136, 18, panel)
		c.label(string(m.buffer), 106, 398, 1115, 24, "medium", snow)
		sec := time.Since(m.started).Seconds()
		for i := 0; i < 4; i++ {
			c.dot(110+float64(i*12), 445, 3+1.6*math.Sin(sec*5-float64(i)), fire)
		}
		c.label(fmt.Sprintf("%s    /    %.0fs", m.status.get(), sec), 169, 452, 990, 19, "mono", fire)
		c.footer(action{"Esc Cancel request", "esc"})
		return
	}
	c.editor(80, 346, 1184)
	if m.page == "field" {
		c.footer(action{"Esc Back", "esc"})
		return
	}
	if m.page == "scope" {
		m.hits = nil
		c.box(0, 70, width, 680, 0, "#111217DA")
		c.box(70, 99, 556, 518, 20, panel)
		c.border(70, 99, 556, 518, 20, rule)
		c.label("CHOOSE A SCOPE", 100, 146, 440, 17, "mono", fire)
		for i, v := range m.scopeList() {
			y := 170 + float64(i*60)
			if m.choice == i {
				c.box(86, y, 524, 54, 11, focus)
				c.label("↵", 560, y+35, 45, 21, "regular", fire)
			}
			c.label(v.label, 105, y+36, 430, 23, "medium", snow)
			c.hit(86, y, 524, 54, fmt.Sprint("select:", i))
		}
		c.footer(action{"↑↓ Select", "down"}, action{"Enter Confirm", "enter"}, action{"Esc Back", "esc"})
		return
	}
	c.label("SUGGESTED QUESTIONS", 82, 531, 550, 16, "mono", ash)
	if !m.opts.Follow && len(m.units) > 0 {
		c.label("Resume    /    "+m.current().Title, 615, 531, 644, 17, "medium", sea)
		c.hit(603, 500, 660, 47, "ctrl+r")
	}
	for i, q := range m.suggestions() {
		y := 550 + float64(i*51)
		if m.choice == i {
			c.box(80, y, 1184, 47, 10, focus)
		}
		c.label("↗", 94, y+31, 30, 22, "medium", fire)
		c.label(q, 140, y+31, 1095, 21, "regular", snow)
		c.hit(80, y, 1184, 48, fmt.Sprint("suggest:", i))
	}
	c.label("Enter sends your question and scoped excerpts to "+m.opts.Agent+".", 83, 730, 1160, 17, "regular", faint)
	items := []action{{"↑↓ Suggestions", "down"}, {"Tab Scope", "tab"}, {"Ctrl+D Examples", "ctrl+d"}}
	if len(m.units) > 0 {
		items = append(items, action{"Ctrl+R Resume", "ctrl+r"}, action{"Ctrl+L History", "ctrl+l"})
	}
	items = append(items, action{"Esc Back / exit", "esc"})
	c.footer(items...)
}
func (c *canvas) read(p float64) {
	m := c.m
	s := m.slide()
	u := m.current()
	c.header(u.Turn.Agent)
	c.line(352, 97, 352, 724, 1, rule)
	scope := u.Turn.Scope.Label
	if m.demoing {
		scope = u.Project
	}
	c.label(strings.ToUpper(scope), 46, 125, 286, 16, "mono", fire)
	c.face("medium", 23)
	title := c.WordWrap(clean(u.Title), 273)
	for i, line := range title[:min(len(title), 4)] {
		c.label(line, 46, 170+float64(i*29), 282, 23, "medium", snow)
	}
	sy := 204 + float64(min(len(title), 4)*29)
	for i, v := range u.Slides {
		y := sy + float64(i*45)
		if i+1 < len(u.Slides) {
			c.line(55, y, 55, y+45, 1.5, rule)
		}
		col := faint
		if i == m.index {
			col = snow
			c.dot(55, y, 10, "#553123")
			c.dot(55, y, 5, fire)
		} else if i < m.index {
			col = ash
			c.dot(55, y, 4, sea)
		} else {
			c.dot(55, y, 4, rule)
		}
		name := v.Nav
		if name == "" {
			name = v.Title
		}
		if v.Quiz != nil {
			name = "Make a prediction"
		}
		if m.demoing {
			name = v.Stage
		}
		c.label(name, 79, y+6, 245, 17, "medium", col)
		c.hit(42, y-17, 279, 40, fmt.Sprint("slide:", i))
	}
	c.button("All lessons    M", "m", 45, 680, 264, false)
	x, w := 394., 903.
	c.label(fmt.Sprintf("%02d  /  %02d     %s", m.index+1, len(u.Slides), strings.ToUpper(s.Stage)), x, 123, w-220, 17, "mono", fire)
	c.button("Sources   A", "a", 1144, 92, 152, false)
	size := 46
	for ; size > 28; size -= 2 {
		c.face("serif", size)
		if len(c.WordWrap(s.Title, w)) <= 2 {
			break
		}
	}
	c.face("serif", size)
	lines := c.WordWrap(s.Title, w)
	for i, line := range lines[:min(len(lines), 2)] {
		c.label(line, x, 181+float64(i*size), w, size, "serif", snow)
	}
	top := 204. + float64((min(len(lines), 2)-1)*size)
	c.face("regular", 21)
	n := len(c.WordWrap(clean(m.caption()), w))
	bottom := min(568., 642.-28*float64(n))
	bottom = max(bottom, 455.)
	c.box(x, top, w, bottom-top, 16, panel)
	c.diagram(x, top, w, bottom-top, p)
	c.para(m.caption(), x, bottom+34, w, 21, snow, 7)
	if !m.demoing {
		c.button("/    Ask a follow-up", "/", x, 680, 215, true)
		c.button("S   Simpler", "s", x+229, 680, 138, false)
		c.button("F   First principles", "f", x+380, 680, 201, false)
		c.button("E   Edge case", "e", x+594, 680, 155, false)
		if u.Turn.Parent != nil {
			c.button("B   Return", "b", x+762, 680, 140, false)
		}
	} else {
		c.button("N   Ask about my checkout", "n", x, 680, 298, true)
	}
	items := []action{{"Left Back", "left"}, {"Right Next", "right"}, {"R Replay", "r"}, {"[] Adjust", "]"}, {"N New", "n"}, {"? Keys", "?"}, {"Q Quit", "q"}}
	if s.Quiz != nil {
		items[3] = action{"1–4 Predict", "1"}
	}
	c.footer(items...)
}
func (c *canvas) overlay() {
	m := c.m
	c.header(m.opts.Agent)
	if m.page == "history" {
		c.label("Your lessons", 80, 160, 1160, 57, "serif", snow)
		start := min(max(0, len(m.units)-7), max(0, m.choice-3))
		for i := start; i < min(start+7, len(m.units)); i++ {
			u := m.units[i]
			y := 194. + float64(i-start)*76
			if m.choice == i {
				c.box(70, y, 1196, 69, 12, focus)
			}
			label := u.Turn.Scope.Label
			if m.demoing {
				label = u.Project
			}
			c.label(label, 92, y+41, 263, 18, "mono", fire)
			c.label(u.Title, 376, y+42, 851, 22, "medium", snow)
			c.hit(70, y, 1196, 69, fmt.Sprint("select:", i))
		}
		c.footer(action{"↑↓ Select", "down"}, action{"Enter Open", "enter"}, action{"Esc Back", "esc"})
		return
	}
	title, content := m.details()
	c.label(title, 80, 157, 1184, 50, "serif", snow)
	var lines []string
	c.face("regular", 22)
	for _, v := range content {
		lines = append(lines, c.WordWrap(clean(v), 1170)...)
	}
	m.offset = min(m.offset, max(0, len(lines)-14))
	for i, line := range lines[m.offset:min(m.offset+14, len(lines))] {
		col := snow
		if i == 0 {
			col = fire
		}
		c.label(line, 82, 212+float64(i*38), 1180, 22, "regular", col)
	}
	c.footer(action{"↑↓ Scroll", "down"}, action{"Esc Return", "esc"})
}
func (c *canvas) render(p float64) *image.RGBA {
	c.m.hits = nil
	c.SetHexColor(ink)
	c.Clear()
	switch c.m.page {
	case "compose", "field", "scope":
		c.compose(p)
	case "read":
		c.read(p)
	default:
		c.overlay()
	}
	return c.Image().(*image.RGBA)
}
