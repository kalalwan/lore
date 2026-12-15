package main

import (
	"fmt"
	"math"
	"slices"
	"strings"
	"time"
)

// A frame changes the contents of a fixed set of slots. Only inert strings
// and numbers cross the agent boundary. Lore owns movement and layout.
type Frame struct {
	Action string `json:"action"`
	Values []any  `json:"values"`
	Note   string `json:"note"`
}

func checkFrames(s Slide) string {
	if s.Visual != "track" && s.Visual != "scale" && s.Visual != "ring" {
		if len(s.Frames) > 0 || s.Mark != nil || s.Unit != "" {
			return "only track, ring and scale take frames"
		}
		return ""
	}
	if !valid(s.Caption, 90) {
		return "keep the shared experiment caption within 90 characters"
	}
	isScale := s.Visual == "scale"
	if len(s.Frames) < 2 || len(s.Frames) > 6 || len(s.Values) != 0 {
		return "give 2-6 frames with values inside each frame only"
	}
	if isScale {
		if !texts(s.Labels, 1, 3, 18) || (s.Unit != "" && !valid(s.Unit, 9)) {
			return "scale needs 1-3 short labels and an optional unit"
		}
		if s.Mark != nil && (*s.Mark < 0 || *s.Mark > 1e12) {
			return "mark must be between 0 and 1e12"
		}
	} else if s.Visual == "ring" {
		if !texts(s.Labels, 3, 6, 16) || s.Mark != nil || s.Unit != "" {
			return "ring needs 3-6 short positions, no mark or unit"
		}
	} else if !texts(s.Labels, 2, 5, 18) || s.Mark != nil || s.Unit != "" {
		return "track needs 2-5 short slot names, no mark or unit"
	}
	names := map[string]bool{}
	for _, l := range s.Labels {
		id := strings.ToLower(clean(l))
		if names[id] {
			return "use distinct slot names"
		}
		names[id] = true
	}
	var marker string
	last := -1
	for i, f := range s.Frames {
		if len(f.Values) != len(s.Labels) || !valid(f.Action, 52) || !valid(f.Note, 165) {
			return fmt.Sprintf("frame %d needs a short action, one value per label and a note", i+1)
		}
		seen := map[string]bool{}
		for _, v := range f.Values {
			if isScale {
				x, ok := v.(float64)
				if !ok || x < 0 || x > 1e12 {
					return "scale needs nonnegative numbers up to 1e12"
				}
			} else {
				name, ok := v.(string)
				if !ok || name != "" && (!valid(name, 18) || clean(name) != name || seen[name]) {
					return "each moving item needs a unique short name within a frame, or an empty string for a vacant slot"
				}
				seen[name] = true
			}
		}
		if s.Visual == "ring" {
			pos := markerSlot(f)
			if pos < 0 || len(seen) != 2 || !seen[""] {
				return "ring needs one marker and empty strings in every other slot"
			}
			name := f.Values[pos].(string)
			if i > 0 && (name != marker || absInt(ringStep(last, pos, len(f.Values))) != 1) {
				return "move the same ring marker by one position per step"
			}
			marker, last = name, pos
		}
		if i > 0 && slices.Equal(f.Values, s.Frames[i-1].Values) {
			return "each new frame must change the state"
		}
	}
	return ""
}

func (s Slide) atFrame(i int) Slide {
	if i < 0 || i >= len(s.Frames) {
		return s
	}
	f := s.Frames[i]
	s.Values = f.Values
	if s.Visual == "track" || s.Visual == "ring" {
		s.Visual = "stack"
		s.Values = slices.Clone(f.Values)
		for j, v := range s.Values {
			if v == "" {
				s.Values[j] = "-"
			}
		}
	}
	return s
}

func (s Slide) frameText(i int) string {
	f := s.Frames[i]
	title := f.Action
	if s.Mark != nil {
		title += fmt.Sprintf("   /   mark %s", s.formatValue(*s.Mark))
	}
	view := s.atFrame(i)
	view.Frames = nil
	if s.Visual == "scale" {
		view.Values = slices.Clone(view.Values)
		for j, v := range view.Values {
			view.Values[j] = s.formatValue(number(v))
		}
	}
	return title + "\n" + description(view, 0) + "\n" + f.Note
}
func (s Slide) formatValue(x float64) string {
	val := fmt.Sprint(x)
	if s.Unit == "$" || s.Unit == "£" || s.Unit == "€" {
		return s.Unit + val
	}
	if s.Unit == "%" || s.Unit == "" {
		return val + s.Unit
	}
	return val + " " + s.Unit
}
func (s Slide) limit() float64 {
	high := 0.
	if s.Mark != nil {
		high = *s.Mark
	}
	for _, f := range s.Frames {
		for _, v := range f.Values {
			high = max(high, number(v))
		}
	}
	if high <= 0 {
		return 1
	}
	return high
}
func (m *Model) selectFrame(i int) bool {
	if i < 0 || i >= len(m.slide().Frames) {
		return false
	}
	if i != m.frame {
		m.previousFrame, m.frame = m.frame, i
		// A jump via the scrubber must not invent a path through skipped states.
		if absInt(m.previousFrame-i) > 1 {
			m.previousFrame = i - 1
			if i == 0 {
				m.previousFrame = 1
			}
		}
		m.offset = 0
		m.anim = time.Now()
		m.remember()
	}
	return true
}

// Items keep their color and shape when they cross paths or leave and return.
func (c *canvas) tracks(s Slide, from, to int, p float64) {
	old, now := s.Frames[from].Values, s.Frames[to].Values
	gap := 1160. / float64(len(s.Labels))
	at := func(i int) float64 { return 92 + gap*(float64(i)+.5) }
	for i, l := range s.Labels {
		x := at(i)
		c.fit(l, x, 453, gap-12, 20, ash)
		c.line(x-gap*.38, 414, x+gap*.38, 414, 2, rule)
		if now[i] == "" {
			c.dot(x, 354, 3, faint)
		}
	}
	var names []string
	for _, f := range s.Frames {
		for _, v := range f.Values {
			if n := v.(string); n != "" && !slices.Contains(names, n) {
				names = append(names, n)
			}
		}
	}
	for i, name := range names {
		a, b := slices.Index(old, any(name)), slices.Index(now, any(name))
		if a < 0 && b < 0 {
			continue
		}
		size := 1.
		if from == to {
			size = ease(p*1.5 - .1*float64(b))
		} else if a < 0 {
			a = b
			size = ease((p - .42) / .58)
		} else if b < 0 {
			b = a
			size = 1 - ease(p/.46)
		}
		if size < .015 {
			continue
		}
		x := at(a) + (at(b)-at(a))*p
		y := 346.
		if a != b {
			arc := math.Sin(math.Pi * p)
			if a < b {
				y -= 74 * arc
			} else {
				y += 46 * arc
			}
		}
		col := palette[i%len(palette)]
		w := min(198., gap-23) * size
		c.box(x-w/2, y-30*size, w, 60*size, 12*size, col)
		if size > .83 {
			c.fit(name, x, y+7, w-12, 21, ink)
		}
	}
}

func (c *canvas) scaleDiagram(s Slide, from, to int, p float64) {
	const left, right = 311., 1140.
	high := s.limit()
	at := func(v float64) float64 { return left + (right-left)*(v/high) }
	// All positions, including the reference mark, use the same domain for
	// every step. A rising bar cannot silently change its own scale.
	if s.Mark != nil {
		x := at(*s.Mark)
		for y := 259.; y < 448; y += 10 {
			c.line(x, y, x, y+5, 2, honey)
		}
		c.fit(s.formatValue(*s.Mark), x, 247, 260, 21, honey)
	}
	ticks := 10
	if high <= 20 && math.Trunc(high) == high {
		ticks = int(high)
	}
	for i, l := range s.Labels {
		y := 261 + 188*(float64(i)+.5)/float64(len(s.Labels))
		c.fit(l, 181, y+7, 208, 21, snow)
		base := number(s.Frames[from].Values[i])
		v := number(s.Frames[to].Values[i])
		current := base + (v-base)*p
		if from == to {
			current = v * p
		}
		if p == 1 {
			current = v
		}
		x := at(current)
		col := palette[(i*2)%len(palette)]
		c.line(left, y, right, y, 3, rule)
		for k := 0; k <= ticks; k++ {
			xx := left + (right-left)*float64(k)/float64(ticks)
			c.line(xx, y-6, xx, y+6, 1.5, faint)
		}
		c.line(left, y, x, y, 6, col)
		if base != v && p > 0 {
			c.dot(at(base), y, 7, ink)
			c.dot(at(base), y, 5, ash)
		}
		c.dot(x, y, 14, ink)
		c.dot(x, y, 10, col)
		if base != v && p < 1 {
			c.fit(s.formatValue(base)+" → "+s.formatValue(v), 1223, y+7, 129, 20, col)
			continue
		}
		c.fit(s.formatValue(v), 1223, y+7, 129, 22, col)
	}
}
func (c *canvas) experiment(s Slide, p float64) {
	i := c.m.frame
	f := s.Frames[i]
	c.box(48, 175, 1248, 376, 18, panel)
	c.label(fmt.Sprintf("%02d / %02d", i+1, len(s.Frames)), 83, 217, 157, 18, "mono", fire)
	c.fit(f.Action, 672, 216, 840, 25, snow)
	if s.Visual == "scale" {
		c.scaleDiagram(s, c.m.previousFrame, i, p)
	} else if s.Visual == "ring" {
		c.ring(s, c.m.previousFrame, i, p)
	} else {
		c.tracks(s, c.m.previousFrame, i, p)
	}
	// The same control works for a two-state contrast and a longer trace.
	start := 672 - float64(len(s.Frames)-1)*27
	for j := range s.Frames {
		x := start + float64(j*54)
		col := rule
		if j == i {
			col = fire
		} else if j < i {
			col = ash
		}
		c.box(x-22, 502, 44, 5, 2, col)
		c.hit(x-26, 482, 52, 47, fmt.Sprint("frame:", j))
	}
	c.button("Previous", "left", 70, 481, 160, false)
	c.button("Next   →", "right", 1110, 481, 160, false)
	c.para(f.Note, 76, 600, 1192, 26, snow, 3)
}
