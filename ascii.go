package main

import (
	"fmt"
	"math"
	"strings"

	"github.com/mattn/go-runewidth"
	"golang.org/x/text/unicode/norm"
)

// The diagram alphabet stays printable on a basic terminal. Only strict
// --ascii also folds the learner's text. Normal text mode preserves languages.
var substitutions = strings.NewReplacer("—", "-", "–", "-", "“", "\"", "”", "\"", "’", "'", "‘", "'", "…", "...", "×", "x", "÷", "/", "·", "/", "→", "->", "←", "<-", "≥", ">=", "≤", "<=", "≈", "~", "½", "1/2", "¼", "1/4", "°", " deg", "•", "*", "≠", "!=")

func ascii(s string) string {
	return strings.Map(func(r rune) rune {
		switch {
		case r >= 32 && r <= 126 || r == '\n':
			return r
		case r >= 0x300 && r <= 0x36f:
			return -1
		default:
			return '?'
		}
	}, norm.NFKD.String(substitutions.Replace(s)))
}

func spaces(n int) string { return strings.Repeat(" ", max(0, n)) }
func centerText(s string, w int) string {
	pad := w - runewidth.StringWidth(s)
	return spaces(pad/2) + s + spaces(pad-pad/2)
}
func meter(v float64, w int) string {
	n := int(math.Round(clamp(v) * float64(w)))
	return strings.Repeat("#", n) + strings.Repeat(".", w-n)
}
func number(v any) float64 { f, _ := v.(float64); return f }

// Use the same values, reveal order and model parameters as the pixel canvas.
// No styling or control sequences here so a diagram also works in a pipe.
func diagramLines(s Slide, w, step, picked int, value, p float64) []string {
	w = max(10, w)
	if s.Type == "answer" && (s.Visual == "flow" || s.Visual == "table") {
		return s.answerLines()
	}
	if s.Type == "effect" {
		return effectLines(s, w, s.From+(value-s.From)*p)
	}
	var rows []string
	if s.Quiz != nil {
		for i, opt := range s.Quiz.Options {
			prefix := fmt.Sprintf("  %d  ", i+1)
			if i == picked {
				prefix = ">" + prefix[1:]
			}
			for _, part := range wrapText(clean(opt), w-5) {
				rows = append(rows, prefix+part)
				prefix = "     "
			}
		}
		return rows
	}
	n := len(s.Labels)
	if n == 0 || (n < 2 && s.Visual != "scale") || n != len(s.Values) {
		return nil
	}
	labels := make([]string, n)
	values := make([]string, n)
	hide := func(i int) bool { return step != 0 && i >= step }
	phase := func(i int) float64 {
		if hide(i) {
			return 0
		}
		return ease(p*(1+float64(n-1)*.52) - float64(i)*.52)
	}
	longest := 0
	pair := max(1, (w-4)/2)
	for i, l := range s.Labels {
		labels[i] = clean(l)
		longest = max(longest, runewidth.StringWidth(labels[i]))
		values[i] = clean(fmt.Sprint(s.Values[i]))
		if s.Visual == "scale" {
			values[i] = s.formatValue(number(s.Values[i]))
		}
		if hide(i) || phase(i) < .18 {
			values[i] = "?"
		}
	}
	switch s.Visual {
	case "route":
		col := (w - 5*(n-1)) / n
		fits := col >= 5
		var heads, stops, vals string
		for i, l := range labels {
			if runewidth.StringWidth(l) > col || runewidth.StringWidth(clean(fmt.Sprint(s.Values[i]))) > col {
				fits = false
				break
			}
			if i > 0 {
				heads += "     "
				vals += "     "
				on := int(phase(i) * 3)
				if on == 3 {
					stops += " --> "
				} else {
					stops += " " + strings.Repeat("-", on) + strings.Repeat(".", 3-on) + " "
				}
			}
			heads += centerText(l, col)
			mark := "( )"
			if phase(i) > .35 {
				mark = fmt.Sprintf("(%d)", i+1)
			}
			stops += centerText(mark, col)
			vals += centerText(values[i], col)
		}
		if fits {
			return []string{heads, stops, vals}
		}
	case "tiles", "compare":
		fits := longest <= pair
		for _, v := range values {
			fits = fits && runewidth.StringWidth(v) <= pair
		}
		if !fits {
			break
		}
		row := func(l, r string) string { return centerText(l, pair) + "    " + centerText(r, pair) }
		rows = append(rows, row(labels[0], labels[1]))
		if s.Visual == "tiles" {
			size := max(1, int(math.Ceil(math.Sqrt(max(number(s.Values[0]), number(s.Values[1]))))))
			if size > pair || size > 10 {
				break
			}
			for y := 0; y < size; y++ {
				var grids [2]string
				for i := range grids {
					cells := make([]string, size)
					for x := range cells {
						layer := max(x, y)
						pos := layer*layer + y
						if y == layer {
							pos += x
						}
						cells[x] = "."
						if float64(pos) < number(s.Values[i])*phase(i) {
							cells[x] = "#"
						}
					}
					sep := ""
					if size*2-1 <= pair {
						sep = " "
					}
					grids[i] = strings.Join(cells, sep)
				}
				rows = append(rows, row(grids[0], grids[1]))
			}
		} else {
			rows = append(rows, row(strings.Repeat("-", int(phase(0)*float64(pair-2))), strings.Repeat("-", int(phase(1)*float64(pair-2)))))
		}
		return append(rows, row(values[0], values[1]))
	case "bars", "scale":
		high := 0.
		if s.Visual == "scale" {
			high = s.limit()
		}
		digits := 1
		for i, v := range s.Values {
			high = max(high, number(v))
			digits = max(digits, runewidth.StringWidth(values[i]))
		}
		bar := w - longest - digits - 5
		if bar >= 4 {
			for i, l := range labels {
				amount := 0.
				if high > 0 {
					amount = number(s.Values[i]) / high
				}
				rows = append(rows, l+spaces(longest-runewidth.StringWidth(l))+"  "+meter(phase(i)*amount, bar)+"   "+values[i])
			}
			return rows
		}
	}
	// Narrow layouts and long names flow vertically without losing the values.
	rows = nil
	for i, l := range labels {
		prefix := fmt.Sprintf("%02d  ", i+1)
		switch s.Visual {
		case "fork":
			prefix = []string{"    ", "|-- ", "'-- "}[min(2, i)]
			if i == s.Pick && phase(i) > .18 {
				prefix = " -> "
			}
		case "route":
			if i > 0 {
				prefix = " v  "
			}
		}
		if s.Visual == "stack" && i == s.Pick && phase(i) > .18 {
			prefix = fmt.Sprintf(">%02d ", i+1)
		}
		gap := max(2, min(longest+3, w/2)-runewidth.StringWidth(l))
		text := l + spaces(gap) + values[i]
		for _, part := range strings.Split(runewidth.Wrap(text, max(5, w-4)), "\n") {
			rows = append(rows, prefix+part)
			prefix = "    "
		}
	}
	return rows
}

func effectLines(s Slide, w int, v float64) []string {
	var rows []string
	switch s.Mode {
	case "linear", "sine":
		a, b := gains(s.Mode, v)
		for i, n := range []float64{a, b, a*a + b*b} {
			label := []string{"A    ", "B    ", "Power"}[i]
			rows = append(rows, fmt.Sprintf("%s  %s %3.0f%%", label, meter(n, max(1, w-12)), 100*n))
		}
		return rows
	case "key":
		stage := []string{"###########", "#    ~    #", "#   /O\\   #", "#   /|\\   #", "#   / \\   #", "###########"}
		for i, row := range stage {
			if v > .12 {
				row = strings.ReplaceAll(row, "#", " ")
			}
			if v > .63 {
				row = strings.ReplaceAll(row, "~", " ")
			}
			stage[i] = centerText(row, w)
		}
		return append(stage, effectText(s, v))
	default:
		near, far := camera(s.Mode, v)
		// A projected subject in front of a skyline. Move and zoom have
		// different effects on the size of each plane.
		span := min(w, 64)
		r := max(1, int(math.Round(near*2)))
		for y := -4; y <= 4; y++ {
			var row strings.Builder
			for x := 0; x < span; x++ {
				dx := absInt(x - span/2)
				block := int(float64(dx) / far)
				ch := ' '
				if y >= 2-block/5%3 && block%5 < 4 {
					ch = '.'
					if block%5 == 0 {
						ch = '|'
					} else if y == 2-block/5%3 {
						ch = '_'
					}
				}
				if dx <= 2*(r-absInt(y)) {
					ch = '+'
					if dx < 2*(r-absInt(y)) {
						ch = '#'
					}
				}
				row.WriteRune(ch)
			}
			rows = append(rows, centerText(row.String(), w))
		}
		return append(rows, effectText(s, v))
	}
}

func absInt(x int) int {
	if x < 0 {
		return -x
	}
	return x
}
