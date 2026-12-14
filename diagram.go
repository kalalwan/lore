package main

import (
	"fmt"
	"math"
	"strings"
)

func clamp(x float64) float64 { return max(0., min(1., x)) }
func ease(x float64) float64  { x = clamp(x); return x * x * (3 - 2*x) }
func gains(mode string, v float64) (float64, float64) {
	if mode == "sine" {
		return math.Cos(math.Pi * v / 2), math.Sin(math.Pi * v / 2)
	}
	return 1 - v, v
}
func camera(mode string, v float64) (float64, float64) {
	zoom, dist := 1+v, 1+v
	if mode == "move" {
		zoom = 1
	}
	if mode == "zoom" {
		dist = 1
	}
	return zoom / dist, zoom * 9 / (8 + dist)
}
func effectText(s Slide, v float64) string {
	switch s.Mode {
	case "key":
		cloth, glass := "visible", "visible"
		if v > .12 {
			cloth = "removed"
		}
		if v > .63 {
			glass = "removed"
		}
		return fmt.Sprintf("Tolerance %.0f%%     Shadow %s     Window %s", v*58, cloth, glass)
	case "linear", "sine":
		a, b := gains(s.Mode, v)
		return fmt.Sprintf("Track A %.0f%%     Track B %.0f%%     Power %.0f%%", a*100, b*100, (a*a+b*b)*100)
	default:
		a, b := camera(s.Mode, v)
		return fmt.Sprintf("Diamond %.2fx     Skyline %.2fx", a, b)
	}
}
func description(s Slide, step int) string {
	if s.Type == "effect" {
		return effectText(s, s.To)
	}
	var rows []string
	if s.Quiz != nil {
		for i, v := range s.Quiz.Options {
			rows = append(rows, fmt.Sprintf("%d   %s", i+1, v))
		}
		return strings.Join(rows, "\n")
	}
	for i, k := range s.Labels {
		if i >= len(s.Values) {
			break
		}
		v := fmt.Sprint(s.Values[i])
		if step > 0 && i >= step {
			v = "?"
		}
		if s.Visual == "fork" && s.Pick == i {
			k = "→ " + k
		}
		rows = append(rows, k+"    "+v)
	}
	return strings.Join(rows, "\n")
}
func (c *canvas) polygon(col string, pts ...float64) {
	c.SetHexColor(col)
	c.MoveTo(pts[0], pts[1])
	for i := 2; i < len(pts); i += 2 {
		c.LineTo(pts[i], pts[i+1])
	}
	c.ClosePath()
	c.Fill()
}
func (c *canvas) gem(x, y, r float64, col string) {
	c.polygon(col, x-r, y, x, y-r*.75, x+r, y, x, y+r*.75)
	c.polygon(ink+"65", x-r, y, x, y+r*.75, x+r, y, x, y+.22*r)
	c.polygon("#ffffff66", x-r, y, x, y-r*.75, x, y+.22*r)
}
func (c *canvas) fit(s string, x, y, w float64, size int, col string) {
	for size > 14 {
		c.face("medium", size)
		if c.measure(s) <= w {
			break
		}
		size--
	}
	c.center(s, x, y, w, size, "medium", col)
}
func (c *canvas) diagram(x, y, w, h, p float64) {
	m := c.m
	s := m.slide()
	c.Push()
	defer c.Pop()
	if s.Type == "effect" {
		c.DrawRoundedRectangle(x, y, w, h, 16)
		c.Clip()
		defer c.ResetClip()
	}
	// Draw in absolute coordinates, including text and interactive regions.
	if s.Quiz != nil {
		dy := (h - 24) / float64(len(s.Quiz.Options))
		for i, v := range s.Quiz.Options {
			top := y + 12 + dy*float64(i)
			col := ash
			if i == m.picked {
				col = fire
				if s.Quiz.Answer != nil && *s.Quiz.Answer == i {
					col = sea
				}
			}
			c.box(x+14, top, w-28, dy-5, 10, focus)
			if i == m.picked {
				c.border(x+14, top, w-28, dy-5, 10, col)
			}
			c.center(fmt.Sprint(i+1), x+46, top+dy/2+4, 28, 19, "mono", col)
			n := 21
			for ; n > 13; n-- {
				c.face("regular", n)
				if float64(len(c.WordWrap(v, w-115))*n)*1.25 <= dy-8 {
					break
				}
			}
			c.face("regular", n)
			count := len(c.WordWrap(v, w-115))
			c.para(v, x+82, top+dy/2+4-float64(count-1)*float64(n)*.665, w-115, n, snow, count)
			c.hit(x+14, top, w-28, dy-5, fmt.Sprint(i+1))
		}
		return
	}
	if s.Type == "effect" {
		c.effect(x, y, w, h, s, s.From+(m.value-s.From)*p)
		return
	}
	if len(s.Labels) < 2 || len(s.Labels) > 5 || len(s.Labels) != len(s.Values) {
		return
	}
	// Dot field is a single path to avoid hundreds of separate raster passes.
	for i := 0; i < 34; i++ {
		for j := 0; j < int(h/26); j++ {
			c.DrawCircle(x+17+float64(i*26), y+18+float64(j*26), .85)
			c.NewSubPath()
		}
	}
	c.SetHexColor("#353640")
	c.Fill()
	mid := y + h/2
	n := len(s.Labels)
	gap := w / float64(n)
	at := func(i int) float64 { return x + gap*(float64(i)+.5) }
	phase := func(i int) float64 { return ease(p*(1+float64(n-1)*.52) - float64(i)*.52) }
	val := func(i int) string {
		if m.step != 0 && i >= m.step {
			return "?"
		}
		return fmt.Sprint(s.Values[i])
	}
	tone := func(i int) string {
		if m.step != 0 && i >= m.step {
			return faint
		}
		return palette[i]
	}
	switch s.Visual {
	case "route":
		for i := 1; i < n; i++ {
			u, v := at(i-1), at(i)
			c.line(u, mid, v, mid, 2, rule)
			t := phase(i)
			if val(i) == "?" {
				t = 0
			}
			c.line(u, mid, u+gap*t, mid, 2, tone(i))
			c.dot(u+gap*t, mid, 5, snow)
		}
		for i, l := range s.Labels {
			cx := at(i)
			r := 24 + phase(i)*10
			c.dot(cx, mid, r+7, ink)
			c.gem(cx, mid, r, tone(i))
			c.fit(l, cx, mid-h*.225, gap-14, 21, snow)
			c.fit(val(i), cx, mid+h*.27, gap-14, 23, tone(i))
		}
	case "fork":
		for i := 1; i <= 2; i++ {
			cy := mid + float64(2*i-3)*h*.225
			col := faint
			if s.Pick == i && val(i) != "?" {
				col = sea
			}
			for j := 0; j <= 40; j++ {
				t := float64(j) / 40
				xx, yy := x+329+t*150, mid+(cy-mid)*ease(t)
				if j == 0 {
					c.MoveTo(xx, yy)
				} else {
					c.LineTo(xx, yy)
				}
			}
			c.SetHexColor(col)
			c.SetLineWidth(2)
			c.Stroke()
			if col == sea {
				c.dot(x+329+p*150, mid+(cy-mid)*ease(p), 7, snow)
			}
			c.box(x+478, cy-h*.185, 390, h*.37, 12, focus)
			c.border(x+478, cy-h*.185, 390, h*.37, 12, col)
			c.fit(s.Labels[i], x+673, cy-6, 354, 19, snow)
			c.fit(val(i), x+673, cy+22, 354, 22, col)
		}
		c.gem(x+180, mid-46, 23, fire)
		c.fit(s.Labels[0], x+180, mid+6, 284, 22, snow)
		c.fit(val(0), x+180, mid+42, 287, 24, fire)
	case "tiles":
		size := 1
		for _, v := range s.Values {
			a, _ := v.(float64)
			size = max(size, min(10, int(math.Ceil(math.Sqrt(a)))))
		}
		cell := h * .54 / float64(size)
		for i, l := range s.Labels {
			cx := at(i)
			c.fit(l, cx, y+h*.15, gap-30, 21, snow)
			v, _ := s.Values[i].(float64)
			for a := 0; a < size; a++ {
				for b := 0; b < size; b++ {
					layer := max(a, b)
					num := layer*layer + b
					if b == layer {
						num += a
					}
					col := rule
					if float64(num) < phase(i)*v && val(i) != "?" {
						col = tone(i)
					}
					c.box(cx-h*.27+float64(a)*cell, y+h*.23+float64(b)*cell, cell*.86, cell*.86, cell*.12, col)
				}
			}
			c.fit(val(i), cx, y+h*.91, 290, 27, tone(i))
		}
	case "compare":
		c.line(x+w/2, y+32, x+w/2, y+h-32, 1, rule)
		for i, l := range s.Labels {
			cx := at(i)
			col := tone(i)
			c.fit(l, cx, y+.19*h, gap-45, 21, ash)
			for j := 0; j < 7; j++ {
				theta := phase(i)*math.Pi + float64(j)*.40
				c.Push()
				c.RotateAbout(theta, cx, mid-6)
				c.DrawEllipse(cx, mid-6, h*.19, h*.073)
				c.SetHexColor(col + "99")
				c.SetLineWidth(1.35)
				c.Stroke()
				c.dot(cx+h*.19, mid-6, 3, col)
				c.Pop()
			}
			c.gem(cx, mid-6, 23, col)
			c.fit(val(i), cx, y+.855*h, gap-36, 29, col)
		}
	case "bars", "stack":
		high := 1.e-10
		for _, v := range s.Values {
			num, _ := v.(float64)
			high = max(high, num)
		}
		dy := (h - 34) / float64(n)
		for i, l := range s.Labels {
			cy := y + 17 + (float64(i)+.5)*dy
			col := tone(i)
			if s.Visual == "bars" {
				num, _ := s.Values[i].(float64)
				c.fit(l, x+157, cy+6, 265, 20, snow)
				c.box(x+315, cy-8, 420, 16, 8, rule)
				if val(i) != "?" && num > 0 {
					b := 420 * phase(i) * num / high
					c.box(x+315, cy-8, b, 16, min(8., b/2), col)
				}
				c.fit(val(i), x+816, cy+7, 127, 24, col)
			} else {
				dx := x + 28 + 22*(1-phase(i))
				c.box(dx, cy-dy*.425, w-78, dy*.85, 9, focus)
				if s.Pick == i+1 {
					c.border(dx, cy-dy*.425, w-78, dy*.85, 9, col)
				}
				c.label(fmt.Sprintf("%02d", i+1), dx+18, cy+6, 45, 17, "mono", col)
				c.fit(l, dx+212, cy+6, 320, 20, snow)
				c.fit(val(i), dx+608, cy+6, 403, 22, col)
			}
		}
	}
}
func (c *canvas) effect(x, y, w, h float64, s Slide, v float64) {
	cx, cy := x+w*.5, y+h*.46
	for i := 0; i < 110; i++ {
		c.dot(x+float64((i*359)%900), y+math.Mod(float64(i*i*19), h), .9, ash)
	}
	switch s.Mode {
	case "key":
		cloth, glass := "#00FF00", "#22BC9D"
		if v < .0001 {
			c.box(x, y, w, h, 0, cloth)
		}
		if v < .12 {
			for i := 0; i < 4; i++ {
				c.box(x+float64(i)*251, y, 56, h, 0, "#00DC00")
			}
		}
		c.polygon(fire, cx-92, cy+32, cx-146, cy+74, cx-91, cy-24, cx+98, cy-23, cx+146, cy+74, cx+86, cy+32)
		c.box(cx-104, cy-55, 208, 112, 54, snow)
		if v >= .63 {
			glass = panel
		}
		c.dot(cx, cy, 47, ink)
		c.dot(cx, cy, 40, glass)
		if v >= .63 {
			c.dot(cx-14, cy-7, 2, snow)
			c.dot(cx+15, cy+9, 1.5, snow)
		}
	case "sine", "linear":
		a, b := gains(s.Mode, v)
		for i, t := range []float64{a, b} {
			for j := 0; j < 84; j++ {
				xx := x + 56 + float64(j)*9.5
				offset := -h * .19
				if i > 0 {
					offset = -offset
				}
				amp := 2 + t*h*.13*(1+math.Sin(float64(j)*.51+float64(i))*math.Cos(float64(j)*.14))
				c.line(xx, cy+offset-amp/2, xx, cy+offset+amp/2, 5, []string{fire, sea}[i])
			}
		}
		c.line(x+56+790*v, y+26, x+56+790*v, y+h-62, 2, snow)
	default:
		subject, skyline := camera(s.Mode, v)
		c.dot(cx+178*skyline, cy-32*skyline, 68*skyline, fire)
		for i := -19; i < 20; i++ {
			dx := cx + float64(i)*37*skyline
			dy := cy + (47-float64(i*i*41%81))*skyline
			c.box(dx, dy, 36*skyline, h, 1, "#343249")
			for j := 0; j < 4; j++ {
				c.box(dx+6*skyline, dy+float64(7+12*j)*skyline, 9*skyline, 3*skyline, 0, "#FFBD8B91")
			}
		}
		c.gem(cx, cy, 61*subject, sea)
	}
	c.box(x+12, y+h-51, w-24, 42, 9, ink)
	c.center(effectText(s, v), cx, y+h-23, w-47, 19, "mono", snow)
}
