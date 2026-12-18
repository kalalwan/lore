package main

import (
	"fmt"
	"strings"
)

// Keep the complete explanation visible during the animation. The author
// provides the information; the reader controls how far to follow it.
func (c *canvas) answer(s Slide, p float64) {
	m := c.m
	u := m.current()
	c.label(fmt.Sprintf("%02d / %02d    %s", m.index+1, len(u.Slides), u.Title), 64, 118, 939, 18, "mono", fire)
	c.button("History   M", "m", 1004, 90, 130, false)
	c.button("Sources   A", "a", 1148, 90, 145, false)
	c.leftFit(s.Title, 64, 184, 1216, 42, snow)
	size := 27
	for ; size > 18; size-- {
		c.face("regular", size)
		if float64(len(c.WordWrap(clean(s.Caption), 1216))*size)*1.33 < 176 {
			break
		}
	}
	c.para(s.Caption, 65, 238, 1216, size, snow, 7)
	switch s.Visual {
	case "flow":
		c.flow(s, p)
	case "table":
		c.dataTable(s, p)
	default:
		c.line(65, 420, 1279, 420, 1, rule)
		c.label("Explore further", 66, 465, 500, 20, "medium", sea)
		for i, q := range u.Next {
			y := 505. + float64(i)*64
			c.label(fmt.Sprint(i+1), 75, y+8, 35, 18, "mono", fire)
			c.leftFit(q, 113, y+9, 1145, 22, snow)
			c.hit(64, y-25, 1216, 59, fmt.Sprint(i+1))
		}
		if len(u.Next) == 0 {
			c.button("Ask a question   /", "/", 65, 493, 237, true)
		}
	}
	// Jump directly to any section. Reaching the end never starts a CLI call.
	c.button("←   Back", "left", 51, 688, 126, false)
	for i := range u.Slides {
		x := 672 + float64(2*i-len(u.Slides)+1)*24
		col := rule
		if i == m.index {
			col = fire
		} else if i < m.index {
			col = ash
		}
		c.box(x-19, 706, 38, 5, 2, col)
		c.hit(x-23, 683, 46, 50, fmt.Sprint("slide:", i))
	}
	next := "Next   →"
	if m.index+1 == len(u.Slides) {
		next = "Ask more   →"
	}
	c.button(next, "right", 1124, 688, 156, true)
	items := []action{{"/ Ask", "/"}, {"S Simpler", "s"}, {"F Basics", "f"}}
	if n := len(s.targets(u.Next)); n > 0 {
		label := fmt.Sprintf("1–%d Explore", n)
		if n == 1 {
			label = "1 Explore"
		}
		items = append(items, action{label, "1"})
	}
	if u.Turn.Parent != nil {
		items = append(items, action{"B Return", "b"})
	}
	items = append(items, action{"N New", "n"}, action{"? Keys", "?"}, action{"Q Quit", "q"})
	c.footer(items...)
}
func (c *canvas) leftFit(text string, x, y, width float64, size int, col string) {
	for ; size > 16; size-- {
		c.face("medium", size)
		if c.measure(clean(text)) <= width {
			break
		}
	}
	c.label(text, x, y, width, size, "medium", col)
}

var steps = []string{sky, honey, lilac, sea}

func (c *canvas) flow(s Slide, p float64) {
	n := len(s.Labels)
	gap := 1216. / float64(n)
	at := func(i int) float64 { return 64 + gap*(float64(i)+.5) }
	c.box(54, 396, 1236, 271, 18, panel)
	for i, label := range s.Labels {
		x := at(i)
		col := steps[i]
		if i == n-1 {
			col = sea
		}
		phase := ease(p*float64(n) - float64(i))
		if i > 0 {
			left, right := at(i-1)+68, x-68
			c.line(left, 472, right, 472, 2, rule)
			t := ease(p*float64(n) - float64(i) + .45)
			end := left + t*(right-left)
			c.line(left, 472, end, 472, 2, col)
			if t > 0 {
				c.line(end-8, 465, end, 472, 2, col)
				c.line(end-8, 479, end, 472, 2, col)
			}
		}
		icon := ""
		if i < len(s.Symbols) {
			icon = s.Symbols[i]
		}
		c.symbol(icon, x, 472, phase, col, i+1)
		c.fit(label, x, 550, gap-28, 23, col)
		detail := fmt.Sprint(s.Values[i])
		size := 19
		for ; size > 14; size-- {
			c.face("regular", size)
			if len(c.WordWrap(detail, gap-34)) <= 3 {
				break
			}
		}
		c.face("regular", size)
		for k, line := range c.WordWrap(detail, gap-34) {
			if k == 3 {
				break
			}
			c.fit(line, x, 588+float64(k)*25, gap-30, size, snow)
		}
		c.hit(x-gap/2, 396, gap, 271, fmt.Sprint(i+1))
	}
}

func (c *canvas) dataTable(s Slide, p float64) {
	rows := s.Table
	if len(rows) < 2 || len(rows[0]) == 0 {
		return
	}
	w := 1216. / float64(len(rows[0]))
	h := min(79., 252./float64(len(rows)))
	top := 528. - h*float64(len(rows))/2
	c.box(64, top, 1216, h*float64(len(rows)), 14, panel)
	for i, row := range rows {
		y := top + float64(i)*h
		if i > 0 {
			c.line(82, y, 1262, y, 1, rule)
		}
		for j, cell := range row {
			x := 64 + float64(j)*w
			col := snow
			if i == 0 {
				col = steps[j]
				c.line(x+14, y+h-2, x+14+(w-28)*ease(p*float64(len(row))-float64(j)), y+h-2, 3, col)
				c.hit(x, top, w, h*float64(len(rows)), fmt.Sprint(j+1))
			}
			c.fit(cell, x+w/2, y+h/2+8, w-24, 22, col)
		}
	}
}

// These small vector drawings depict actions. No executable drawing
// instructions come from the agent.
func (c *canvas) symbol(icon string, x, y, p float64, col string, n int) {
	c.Push()
	defer c.Pop()
	c.Translate(x, y)
	c.Scale(.90+.1*p, .90+.1*p)
	switch icon {
	case "document":
		c.border(-28, -36, 56, 72, 6, col)
		for i, v := range []float64{15, 9, 15, 4} {
			yy := float64(i*13) - 19
			c.line(-16, yy, -16+(16+v)*p, yy, 3, col)
		}
	case "scan":
		c.border(-36, -29, 72, 58, 5, ash)
		c.border(-24, -18, 18, 17, 2, col)
		c.border(3, -7, 22, 23, 2, col)
		xx := -36 + 72*p
		c.line(xx, -37, xx, 37, 3, col)
	case "measure":
		c.line(-40, 14, 40, 14, 3, col)
		for i := -4; i <= 4; i++ {
			xx := float64(i * 10)
			c.line(xx, 14, xx, 3+float64(absInt(i)%2)*6, 2, col)
		}
		c.line(-40, -13, -40+p*80, -13, 2, col)
		c.dot(-40, -13, 5, col)
		c.dot(-40+p*80, -13, 5, col)
	case "match", "branch":
		for i, to := range []float64{0, 25, -25} {
			start := float64(i-1) * 25
			if icon == "branch" {
				start = 0
			}
			c.line(-35, start, 35, to, 1, rule)
			c.line(-35, start, -35+p*70, start+(to-start)*p, 2, col)
			c.dot(-35, start, 6, col)
			c.dot(35, to, 6, col)
		}
	case "table":
		c.border(-39, -30, 78, 60, 5, col)
		for i := 0; i < 2; i++ {
			dx := float64(i)*26 - 13
			dy := float64(i)*20 - 10
			c.line(dx, -30, dx, -30+60*p, 2, col)
			c.line(-39, dy, -39+78*p, dy, 2, col)
		}
	case "store":
		for i := 0; i < 3; i++ {
			yy := float64(i-1) * 24
			c.border(-34, yy-9, 68, 18, 4, col)
			c.dot(-23, yy, 3, col)
			c.line(-12, yy, -12+34*p, yy, 2, col)
		}
	default:
		c.dot(0, 0, 33, focus)
		c.dot(0, 0, 30, panel)
		c.DrawArc(0, 0, 32, -1.571, -1.571+6.283*p)
		c.SetHexColor(col)
		c.SetLineWidth(3)
		c.Stroke()
		c.center(fmt.Sprintf("%02d", n), 0, 8, 56, 22, "mono", col)
	}
}

func (s Slide) targets(next []string) []string {
	switch s.Visual {
	case "flow":
		out := make([]string, len(s.Labels))
		for i, k := range s.Labels {
			out[i] = fmt.Sprintf("Explain the %s step in more detail. How does it work here?", k)
		}
		return out
	case "table":
		if len(s.Table) == 0 {
			return nil
		}
		out := make([]string, len(s.Table[0]))
		for i, k := range s.Table[0] {
			out[i] = fmt.Sprintf("What does %s mean here, and where does it come from?", strings.TrimSpace(k))
		}
		return out
	}
	return next
}
