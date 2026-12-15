package main

import (
	"math"
	"slices"
)

func markerSlot(f Frame) int {
	return slices.IndexFunc(f.Values, func(v any) bool { return v != "" })
}

// The seam between the last and first slots is one step in either direction.
func ringStep(from, to, n int) int {
	d := to - from
	if d > n/2 {
		return d - n
	}
	if d < -n/2 {
		return d + n
	}
	return d
}

// Parameterize by slot, including fractional slots. As the bend tends to
// zero, sin(angle*bend)/bend tends to angle, giving the original straight
// track. The final segment closes only after the ends have drawn together.
func ringPoint(slot float64, n int, bend float64) (float64, float64) {
	a := math.Pi * ((2*slot+1)/float64(n) - 1)
	if bend <= 0 {
		return 672 + 580*a/math.Pi, 355
	}
	radius := 580/math.Pi + (336-580/math.Pi)*bend
	return 672 + radius*math.Sin(a*bend)/bend, 355 - 85*(math.Cos(a*bend)-math.Cos(math.Pi*bend/2))
}

func (c *canvas) ring(s Slide, from, to int, p float64) {
	n := len(s.Labels)
	a, b := markerSlot(s.Frames[from]), markerSlot(s.Frames[to])
	bend, join := 1., 1.
	if from == to {
		bend = ease((p - .08) / .68)
		join = ease((p - .76) / .24)
	}
	at := func(slot float64) (float64, float64) { return ringPoint(slot, n, bend) }
	arc := func(start, end, width float64, col string) {
		steps := int(math.Ceil(math.Abs(end-start) * 48))
		if steps == 0 {
			return
		}
		c.MoveTo(at(start))
		for i := 1; i <= steps; i++ {
			c.LineTo(at(start + (end-start)*float64(i)/float64(steps)))
		}
		c.SetHexColor(col)
		c.SetLineWidth(width)
		c.Stroke()
	}
	arc(0, float64(n-1), 3, faint)
	arc(float64(n-1), float64(n-1)+join, 3, honey)
	pos := float64(a) + float64(ringStep(a, b, n))*p
	arc(float64(a), pos, 5, sea)
	for i, l := range s.Labels {
		x, y := at(float64(i))
		c.dot(x, y, 10, panel)
		c.dot(x, y, 6, ash)
		labelY := y - 18
		if y > 365 {
			labelY = y + 38
		}
		col := snow
		if math.Abs(pos-float64(i)) < .04 || math.Abs(pos-float64(i)) > float64(n)-.04 {
			col = sea
		}
		c.fit(l, x, labelY, 180, 21, col)
	}
	x, y := at(pos)
	c.dot(x, y, 19, "#204943")
	c.dot(x, y, 12, sea)
	c.dot(x, y, 5, ink)
	if bend > .94 {
		name := s.Frames[to].Values[b].(string)
		if from == to || p == 1 {
			name += "  ·  " + s.Labels[b]
		}
		c.fit(name, 672, 362, 301, 22, sea)
	}
}
