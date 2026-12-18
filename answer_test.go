package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"testing"
)

const answerJSON = `{"title":"From drawing to estimate","answer":[
 {"title":"The purpose","text":"Estimators need a list of materials before they can price a job.","refs":["E1"],"flow":[["Plan","A drawing","document"],["Inspect","Read the notes","scan"],["Export","A list","table"]]},
 {"title":"Example output","text":"An illustrative row.","table":[["Type","Length"],["PVC","20 m"]],"refs":["E1"]},
 {"title":"The tricky part","text":"The nearest note can point elsewhere.","refs":["E1"]}],"next":["What does the arrow mean?"]}`

func TestAnswerFormat(t *testing.T) {
	j := Job{Evidence: map[string]Source{"E1": {File: "a", Line: 1, Changed: true, Digest: "private"}}}
	out, err := validate([]byte(answerJSON), j)
	must(t, err)
	if len(out) != 1 || len(out[0].Slides) != 3 || out[0].Slides[2].Quiz != nil {
		t.Fatal("introduced extra pages")
	}
	b, err := json.Marshal(out)
	must(t, err)
	if bytes.Contains(b, []byte("private")) {
		t.Fatal("retained digest")
	}
	if !strings.Contains(description(out[0].Slides[1], 0), "20 m") {
		t.Fatal("missing table")
	}
	for _, bad := range []string{
		strings.Replace(answerJSON, "E1", "missing", 1),
		strings.Replace(answerJSON, "PVC", `\u001b`, 1),
		strings.Replace(answerJSON, `,"20 m"`, "", 1),
		strings.Replace(answerJSON, `"Inspect","Read the notes","scan"`, `"Inspect"`, 1),
		strings.Replace(answerJSON, `"flow":`, `"table":[["a","b"],["c","d"]],"flow":`, 1),
	} {
		if _, err := validate([]byte(bad), j); err == nil {
			t.Fatal("accepted invalid answer", bad)
		}
	}
	j.Evidence["E1"] = Source{File: "before"}
	if _, err := validate([]byte(answerJSON), j); err == nil {
		t.Fatal("accepted change answer without edited row")
	}
	j.Scope.Kind = "project"
	one := `{"title":"A rule","answer":[{"title":"A small change","text":"The boundary stays put.","visual":"scale","mark":5,"labels":["Distance"],"unit":"m","frames":[{"action":"Start","note":"Below","values":[4]},{"action":"Advance","note":"On the line","values":[5]}],"refs":["E1"]}]}`
	out, err = validate([]byte(one), j)
	must(t, err)
	if !strings.Contains(description(out[0].Slides[0], -1), "4 m") {
		t.Fatal("missing scale values in transcript")
	}
}

func TestAnswerViewer(t *testing.T) {
	s, _ := repo(t)
	job, prompt, err := s.prepare(t.Context(), Options{Agent: "codex"}, nil, true)
	must(t, err)
	if !strings.Contains(prompt, "answer") || strings.Contains(prompt, "Do not run tools") {
		t.Fatal("bad native prompt")
	}
	must(t, s.save("request", job))
	must(t, s.publish(t.Context(), job.ID, strings.NewReader(answerJSON)))
	h, err := s.history()
	must(t, err)
	m := newModel(s, h, Options{Command: "open"})
	c := newCanvas(m)
	for i, word := range []string{"Inspect", "Length", "arrow"} {
		m.gotoSlide(0, i)
		if !strings.Contains(m.text(100, 32), word) {
			t.Fatalf("missing %s", word)
		}
		c.render(.5)
		key := "2"
		if i == 2 {
			key = "1"
		}
		m.key(t.Context(), key)
		if m.pending || m.page != "compose" || !m.opts.Follow || !strings.Contains(string(m.buffer), word) {
			t.Fatal("unexpected action", m.page, string(m.buffer))
		}
		m.key(t.Context(), "esc")
	}
	m.key(t.Context(), "right")
	if m.page != "compose" || m.pending {
		t.Fatal("end of answer must wait for user")
	}
}

func TestOverviewAfterQuiz(t *testing.T) {
	s, _ := repo(t)
	job, _, err := s.prepare(t.Context(), Options{Agent: "codex"}, nil, true)
	must(t, err)
	ls, err := validate([]byte(lessonJSON), job)
	must(t, err)
	must(t, s.commit(t.Context(), job, ls))
	selected := 0
	pos := Cursor{ID: job.ID + "-0", Index: 2, Picked: &selected}
	for _, question := range []string{"what's the goal of this project", "What does this repo do?", "Give me the big picture"} {
		follow, brief, err := s.prepare(t.Context(), Options{Follow: true, Question: question}, &pos, false)
		must(t, err)
		if strings.Contains(brief, "One more goal?") || follow.Query != question || follow.Parent == nil {
			t.Fatal("anchored overview to prior quiz or lost return cursor")
		}
	}
	_, brief, err := s.prepare(t.Context(), Options{Follow: true, Question: "Why was my answer wrong?"}, &pos, false)
	must(t, err)
	if !strings.Contains(brief, "One more goal?") {
		t.Fatal("lost relevant context")
	}
}

func TestTwoSourceNeighborhoods(t *testing.T) {
	s, _ := repo(t)
	padding := strings.Repeat("some unrelated line\n", 200)
	write(t, s.Root, "decision.go", "determine label pointer\n"+padding+"choose pipe closest to pointer\n")
	for i := 0; i < 14; i++ {
		write(t, s.Root, fmt.Sprintf("pipeline%d.go", i), "pipeline\n"+padding)
	}
	e, err := evidence(t.Context(), s.Root, Scope{Kind: "project"}, "Which pipe is closest to this label pointer?")
	must(t, err)
	x := e.Excerpts[0]
	txt := strings.Join(x.Rows, " ")
	if x.File != "decision.go" || !strings.Contains(txt, "determine label") || !strings.Contains(txt, "choose pipe") {
		t.Fatal("lost a relevant region", x.File)
	}
}
