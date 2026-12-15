package main

import (
	"encoding/json"
	"math"
	"strings"
	"testing"
	"time"
)

func TestExperimentContract(t *testing.T) {
	// The same data must round trip through the agent protocol and the demos.
	var payload struct{ Lessons []Lesson }
	must(t, json.Unmarshal([]byte(lessonJSON), &payload))
	l := &payload.Lessons[0]
	l.Quiz.Hints = []string{"Look at the starting score.", "You added one."}
	job := Job{Evidence: map[string]Source{"E1": {Changed: true}}}
	check := func(s Slide, want bool) {
		t.Helper()
		s.Refs = []string{"E1"}
		l.Slides[0] = s
		b, err := json.Marshal(payload)
		must(t, err)
		plans, err := validate(b, job)
		if (err == nil) != want {
			t.Fatalf("%s accepted=%v: %v", s.Title, err == nil, err)
		}
		if want && len(plans[0].Slides[0].Frames) != len(s.Frames) {
			t.Fatal("lost frames")
		}
	}
	for _, u := range demoUnits() {
		for _, s := range u.Slides {
			if len(s.Frames) > 0 {
				check(s, true)
			}
		}
	}
	get := func(kind string) Slide {
		for _, u := range demoUnits() {
			for _, s := range u.Slides {
				if s.Visual == kind {
					return s
				}
			}
		}
		t.Fatal("missing example", kind)
		return Slide{}
	}
	s := get("scale")
	if s.limit() != 9 || !strings.Contains(s.frameText(0), "$6") {
		t.Fatal("changed scale or missing unit")
	}
	s.Frames[1].Values[0] = 6.
	check(s, false)
	s.Frames[1].Values[0] = []any{1}
	check(s, false)
	s.Frames[1].Values[0] = -1.
	check(s, false)
	s = get("track")
	s.Frames[0].Values[1] = s.Frames[0].Values[0]
	check(s, false)
	s = get("ring")
	s.Frames[1].Values[2] = "Another marker"
	check(s, false)
	s = get("ring")
	s.Labels = append(s.Labels, "Last")
	for i := range s.Frames {
		s.Frames[i].Values = append(s.Frames[i].Values, "")
	}
	check(s, false) // the first step now skips a neighbor
	s = get("scale")
	s.Values = []any{1}
	check(s, false)
	l.Quiz.Hints = l.Quiz.Hints[:1]
	check(get("scale"), false)
}

func TestLoopGeometry(t *testing.T) {
	for n := 3; n <= 6; n++ {
		if ringStep(0, n-1, n) != -1 || ringStep(n-1, 0, n) != 1 {
			t.Fatal("wrong seam direction")
		}
		x, y := ringPoint(-1, n, 1)
		u, v := ringPoint(float64(n-1), n, 1)
		if math.Hypot(x-u, y-v) > 1e-8 {
			t.Fatal("open loop")
		}
		for i := 0; i < n; i++ {
			x, y = ringPoint(float64(i), n, 0)
			u, v = ringPoint(float64(i), n, 1e-9)
			if math.Hypot(x-u, y-v) > .001 {
				t.Fatal("jump on first frame")
			}
		}
	}
}

func TestReversibleLesson(t *testing.T) {
	s, _ := repo(t)
	ctx := t.Context()
	job, _, err := s.prepare(ctx, Options{Agent: "codex", Mode: "last"}, nil, true)
	must(t, err)
	sample := demoUnits()[0].Lesson
	sample.ID = ""
	must(t, s.commit(ctx, job, []Lesson{sample}))
	h, err := s.history()
	must(t, err)
	m := newModel(s, h, Options{Command: "open"})
	press := func(k string) { m.key(ctx, k) }
	press("right")
	if m.frame != 1 || m.index != 0 || m.previousFrame != 0 {
		t.Fatal("skipped the experiment")
	}
	press("r")
	if m.frame != 1 {
		t.Fatal("replay changed the step")
	}
	press("right")
	press("left")
	if m.frame != 1 || m.index != 0 {
		t.Fatal("back should land on the last frame")
	}
	m = newModel(s, h, Options{Command: "open"})
	if m.frame != 1 {
		t.Fatal("resume lost frame")
	}
	follow, prompt, err := s.prepare(ctx, Options{Follow: true, Question: "Why?"}, nil, true)
	must(t, err)
	if !strings.Contains(prompt, `"stepNumber": 2`) || !strings.Contains(prompt, `"currentFrame"`) || !strings.Contains(prompt, m.caption()) {
		t.Fatal("missing experiment context")
	}
	must(t, s.commit(ctx, follow, []Lesson{sample}))
	must(t, m.load())
	press("b")
	if m.frame != 1 || m.unit != 0 {
		t.Fatal("detour lost step")
	}
	press("end")
	press("2")
	q := m.slide().Quiz
	if !strings.Contains(m.caption(), q.Hints[1]) || strings.Contains(m.caption(), q.Explain) {
		t.Fatal("hint gave the answer away")
	}
	press("1")
	if !strings.Contains(m.caption(), q.Explain) {
		t.Fatal("missing reasoning")
	}
}

func TestDesktopGeneration(t *testing.T) {
	for _, key := range []string{"TERM", "STY", "TMUX", "SSH_TTY", "SSH_CONNECTION", "LORE_NO_OPEN"} {
		t.Setenv(key, "")
	}
	if !desktopViewer() {
		t.Fatal("local viewer disabled")
	}
	for _, key := range []string{"STY", "TMUX", "SSH_TTY", "SSH_CONNECTION", "LORE_NO_OPEN"} {
		t.Setenv(key, "1")
		if desktopViewer() {
			t.Fatal(key)
		}
		t.Setenv(key, "")
	}
	t.Setenv("TERM", "screen-256color")
	if desktopViewer() {
		t.Fatal("multiplexer handoff")
	}
	m := newModel(Store{Root: "test"}, nil, Options{Agent: "codex", Question: "What moved?"})
	m.pending = true
	m.started = time.Now()
	m.status.set("Reading source")
	txt := m.text(80, 24)
	for _, s := range []string{"Reading source", "What moved?", "Esc Cancel", "*", "codex"} {
		if !strings.Contains(txt, s) {
			t.Fatal("missing", s)
		}
	}
}
