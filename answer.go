package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"
)

// The author supplies paragraphs and data. Layout, navigation and motion
// stay in Lore, including when an agent publishes from a live conversation.
type answerPlan struct {
	Title  string `json:"title"`
	Answer []struct {
		Title  string     `json:"title"`
		Text   string     `json:"text"`
		Flow   [][]string `json:"flow"`
		Table  [][]string `json:"table"`
		Refs   []string   `json:"refs"`
		Visual string     `json:"visual"`
		Labels []string   `json:"labels"`
		Frames []Frame    `json:"frames"`
		Mark   *float64   `json:"mark"`
		Unit   string     `json:"unit"`
	} `json:"answer"`
	Next []string `json:"next"`
}

func validateAnswer(data []byte, j Job) ([]Lesson, error) {
	var a answerPlan
	if json.Unmarshal(data, &a) != nil || !valid(a.Title, 80) || len(a.Answer) < 1 || len(a.Answer) > 7 || !texts(a.Next, 0, 3, 150) {
		return nil, errors.New("give the answer a short title, 1–7 sections and up to 3 next questions")
	}
	l := Lesson{Title: a.Title, Next: a.Next}
	var changed bool
	for i, p := range a.Answer {
		fail := func(msg string) ([]Lesson, error) { return nil, fmt.Errorf("section %d: %s", i+1, msg) }
		if !valid(p.Title, 80) || !valid(p.Text, 420) || !texts(p.Refs, 1, 4, 12) {
			return fail("check title, paragraph length and references")
		}
		s := Slide{Type: "answer", Title: p.Title, Caption: p.Text}
		for _, id := range p.Refs {
			r, ok := j.Evidence[id]
			if !ok {
				return fail("unknown evidence ID " + id)
			}
			r.Digest = ""
			changed = changed || r.Changed
			s.Sources = append(s.Sources, r)
		}
		switch {
		case len(p.Flow) > 0:
			if len(p.Flow) < 2 || len(p.Flow) > 4 || len(p.Table) > 0 || len(p.Frames) > 0 {
				return fail("use one flow of 2–4 steps")
			}
			s.Visual = "flow"
			for _, pair := range p.Flow {
				if (len(pair) != 2 && len(pair) != 3) || !valid(pair[0], 26) || !valid(pair[1], 65) {
					return fail("each step needs a short name and detail")
				}
				symbol := ""
				if len(pair) == 3 && valid(pair[2], 18) {
					symbol = pair[2]
				}
				s.Symbols = append(s.Symbols, symbol)
				s.Labels = append(s.Labels, pair[0])
				s.Values = append(s.Values, pair[1])
			}
		case len(p.Table) > 0:
			if len(p.Table) < 2 || len(p.Table) > 4 || len(p.Frames) > 0 || !texts(p.Table[0], 2, 4, 34) {
				return fail("table needs headers and 1–3 rows")
			}
			for _, row := range p.Table[1:] {
				if !texts(row, len(p.Table[0]), len(p.Table[0]), 34) {
					return fail("each table row must match its headers")
				}
			}
			s.Visual = "table"
			s.Table = p.Table
		case len(p.Frames) > 0 || p.Visual != "":
			s.Visual = p.Visual
			s.Labels = p.Labels
			s.Frames = p.Frames
			s.Mark = p.Mark
			s.Unit = p.Unit
			if len(p.Frames) == 0 {
				return fail("use flow, table, or an experiment with frames")
			}
			if reason := checkFrames(s); reason != "" {
				return fail(reason)
			}
		}
		l.Slides = append(l.Slides, s)
	}
	if j.Scope.Kind != "project" && !changed {
		return nil, errors.New("cite an edited row in this answer")
	}
	return []Lesson{l}, nil
}

func (s Slide) answerLines() []string {
	var rows []string
	for _, row := range s.Table {
		rows = append(rows, strings.Join(row, "  |  "))
	}
	if s.Visual == "flow" {
		for i, k := range s.Labels {
			rows = append(rows, fmt.Sprintf("%d. %s   %v", i+1, k, s.Values[i]))
		}
	}
	return rows
}
