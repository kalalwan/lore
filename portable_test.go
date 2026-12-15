package main

import (
	"bytes"
	"github.com/mattn/go-runewidth"
	"strings"
	"testing"
)

func TestDisplayModes(t *testing.T) {
	for _, k := range []string{"TERM_PROGRAM", "TERM", "TMUX", "STY"} {
		t.Setenv(k, "")
	}
	for _, tc := range []struct {
		program, termName string
		graphics          bool
	}{
		{"", "xterm-256color", false}, {"ghostty", "xterm-ghostty", true}, {"", "xterm-kitty", true},
		{"ghostty", "screen-256color", false}, {"ghostty", "tmux-256color", false},
		{"vscode", "xterm-256color", false}, {"notkitty", "dumb", false},
	} {
		t.Setenv("TERM_PROGRAM", tc.program)
		t.Setenv("TERM", tc.termName)
		if images() != tc.graphics {
			t.Errorf("%+v", tc)
		}
	}
	t.Setenv("TERM", "xterm-kitty")
	for _, k := range []string{"STY", "TMUX"} {
		t.Setenv(k, "running")
		if images() {
			t.Error(k + " sent graphics")
		}
		t.Setenv(k, "")
	}
	opts, err := parse([]string{"--ascii", "demo", "--still"})
	if err != nil || !opts.ASCII || !opts.Text || !opts.Still {
		t.Fatal(opts, err)
	}
	if _, err := parse([]string{"--ascii", "--graphics"}); err == nil {
		t.Fatal("ambiguous display")
	}
}

func TestPortableLayouts(t *testing.T) {
	t.Setenv("NO_COLOR", "1")
	m := newModel(Store{Root: "/tmp/café"}, nil, Options{Text: true, ASCII: true})
	check := func() {
		for _, dim := range [][2]int{{18, 7}, {36, 12}, {80, 24}, {133, 42}} {
			w, h := dim[0], dim[1]
			frame := m.text(w, h)
			rows := strings.Split(frame, "\r\n")
			if len(rows) != h {
				t.Fatal(m.page, dim, len(rows))
			}
			for _, line := range rows {
				if runewidth.StringWidth(line) > w {
					t.Fatalf("overflow %s %d: %q", m.page, w, line)
				}
				for _, r := range line {
					if r < 32 || r > 126 {
						t.Fatalf("non-ASCII %q", line)
					}
				}
			}
		}
	}
	m.setBuffer(strings.Repeat("hello ", 60) + "é界")
	m.caret = 4
	if !strings.Contains(m.text(36, 12), "hell|") {
		t.Fatal("caret lost")
	}
	check()
	m.key(t.Context(), "tab")
	check()
	m.choice = 1
	m.key(t.Context(), "enter")
	check()
	m.demo()
	for i, u := range m.units {
		for j := range u.Slides {
			m.gotoSlide(i, j)
			check()
		}
	}
	for _, page := range []string{"help", "sources", "text", "history"} {
		m.page = page
		check()
	}
	m.page = "read"
	m.gotoSlide(0, 0)
	if m.textFrame(80, 24, 0) == m.textFrame(80, 24, 1) {
		t.Fatal("no motion")
	}
	m.key(t.Context(), "pagedown")
	if m.offset != 1 {
		t.Fatal("no scroll")
	}
	m.key(t.Context(), "right")
	if m.offset != 0 {
		t.Fatal("did not reset scroll")
	}
	if !strings.Contains(m.text(80, 24), "$9") {
		t.Fatal("missing updated total")
	}
	m.key(t.Context(), "[")
	if strings.Contains(m.text(80, 24), "$9") {
		t.Fatal("revealed later total")
	}
	m.key(t.Context(), "]")
	if m.frame != 1 {
		t.Fatal("did not advance step")
	}
}

func TestDiagramGrammar(t *testing.T) {
	for _, tc := range []struct {
		kind, token string
		labels      []string
		values      []any
	}{
		{"route", "-->", []string{"First", "Last"}, []any{"x", "y"}},
		{"fork", "->", []string{"Check", "Yes", "No"}, []any{"?", "pass", "stop"}},
		{"bars", "###", []string{"Small", "Large"}, []any{2., 5.}},
		{"stack", "02", []string{"First", "Last"}, []any{"one", "two"}},
		{"compare", "---", []string{"Before", "After"}, []any{"A", "B"}},
		{"tiles", "# #", []string{"A", "B"}, []any{4., 16.}},
	} {
		s := Slide{Visual: tc.kind, Labels: tc.labels, Values: tc.values, Pick: 1}
		result := strings.Join(diagramLines(s, 64, 0, -1, 0, 1), "\n")
		if !strings.Contains(result, tc.token) {
			t.Errorf("%s %s", tc.kind, result)
		}
		if tc.kind == "tiles" && strings.Count(result, "#") != 20 {
			t.Errorf("tile count: %s", result)
		}
	}
	for _, mode := range []string{"both", "move", "zoom", "linear", "sine", "key"} {
		s := Slide{Mode: mode, Type: "effect"}
		if strings.Join(effectLines(s, 60, 0), "") == strings.Join(effectLines(s, 60, 1), "") {
			t.Fatal(mode)
		}
	}
}

func TestLineTerminal(t *testing.T) {
	t.Setenv("TERM", "dumb")
	m := newModel(Store{}, nil, Options{})
	m.demo()
	var b bytes.Buffer
	must(t, m.lineMode(t.Context(), strings.NewReader("\n\n\n\n\n\n1\nq\n"), &b))
	if strings.Contains(b.String(), esc) || !strings.Contains(b.String(), "Exactly.") {
		t.Fatal("line mode", b.String())
	}
}
