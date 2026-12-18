package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha1"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"unicode"
	"unicode/utf8"
)

//go:embed assets/teacher.txt
var contract string

//go:embed assets/examples.json
var examples []byte

type Quiz struct {
	Hints    []string `json:"hints,omitempty"`
	Question string   `json:"question"`
	Options  []string `json:"options"`
	Answer   *int     `json:"answer"`
	Explain  string   `json:"explain"`
}
type Slide struct {
	Symbols []string   `json:"symbols,omitempty"`
	Table   [][]string `json:"table,omitempty"`
	Frames  []Frame    `json:"frames,omitempty"`
	Mark    *float64   `json:"mark,omitempty"`
	Unit    string     `json:"unit,omitempty"`
	Type    string     `json:"type"`
	Title   string     `json:"title"`
	Caption string     `json:"caption"`
	Nav     string     `json:"nav,omitempty"`
	Stage   string     `json:"stage"`
	Visual  string     `json:"visual,omitempty"`
	Labels  []string   `json:"labels,omitempty"`
	Values  []any      `json:"values,omitempty"`
	Pick    int        `json:"pick,omitempty"`
	Refs    []string   `json:"refs,omitempty"`
	Sources []Source   `json:"sources,omitempty"`
	Quiz    *Quiz      `json:"quiz,omitempty"`
	Mode    string     `json:"mode,omitempty"`
	From    float64    `json:"from,omitempty"`
	To      float64    `json:"to,omitempty"`
}
type Lesson struct {
	Title   string   `json:"title"`
	Slides  []Slide  `json:"slides"`
	Quiz    *Quiz    `json:"quiz,omitempty"`
	Next    []string `json:"next,omitempty"`
	ID      string   `json:"id,omitempty"`
	Project string   `json:"project,omitempty"`
	Links   []string `json:"links,omitempty"`
}
type Cursor struct {
	Frame   int    `json:"frame,omitempty"`
	Version string `json:"version,omitempty"`
	ID      string `json:"id"`
	Index   int    `json:"index"`
	Picked  *int   `json:"picked,omitempty"`
}
type Turn struct {
	ID       string   `json:"id"`
	Scope    Scope    `json:"scope"`
	Question string   `json:"question"`
	Parent   *Cursor  `json:"parent,omitempty"`
	Agent    string   `json:"agent"`
	Lessons  []Lesson `json:"lessons"`
}
type Job struct {
	Turn
	Query    string
	Version  string
	Evidence map[string]Source
}
type Unit struct {
	Lesson
	Turn *Turn
}

func units(history []Turn) []Unit {
	var out []Unit
	for i := range history {
		for j, l := range history[i].Lessons {
			if l.ID == "" {
				l.ID = fmt.Sprintf("%s-%d", history[i].ID, j)
			}
			out = append(out, Unit{l, &history[i]})
		}
	}
	return out
}
func version(h []Turn) string {
	if len(h) == 0 {
		return ""
	}
	return h[len(h)-1].ID
}
func clean(s string) string {
	return strings.Join(strings.Fields(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || unicode.Is(unicode.Cf, r) {
			return ' '
		}
		return r
	}, s)), " ")
}
func valid(s string, n int) bool {
	return clean(s) != "" && utf8.RuneCountInString(s) <= n && strings.IndexFunc(s, func(r rune) bool { return unicode.IsControl(r) || unicode.Is(unicode.Cf, r) }) < 0
}
func texts(a []string, lo, hi, n int) bool {
	if len(a) < lo || len(a) > hi {
		return false
	}
	for _, s := range a {
		if !valid(s, n) {
			return false
		}
	}
	return true
}
func duplicate(items []string) bool {
	seen := map[string]bool{}
	for _, v := range items {
		key := strings.ToLower(clean(v))
		if seen[key] {
			return true
		}
		seen[key] = true
	}
	return false
}
func validate(raw []byte, j Job) ([]Lesson, error) {
	if len(raw) > 140000 {
		return nil, errors.New("response exceeds 140 KB")
	}
	raw = bytes.TrimSpace(raw)
	for _, prefix := range []string{"```json", "```"} {
		raw = bytes.TrimPrefix(raw, []byte(prefix))
	}
	raw = bytes.TrimSuffix(raw, []byte("```"))
	var envelope struct{ Answer json.RawMessage }
	if err := json.Unmarshal(raw, &envelope); err != nil {
		return nil, errors.New("expected a JSON object")
	}
	if envelope.Answer != nil {
		return validateAnswer(raw, j)
	}
	var plan struct{ Lessons []Lesson }
	if json.Unmarshal(raw, &plan) != nil || len(plan.Lessons) < 1 || len(plan.Lessons) > 6 {
		return nil, errors.New("expected a JSON object with 1–6 lessons")
	}
	stages := map[string]string{"ring": "Cycle", "scale": "Experiment", "track": "Trace", "route": "Trace", "fork": "Decision", "compare": "Compare", "stack": "State", "bars": "Measure", "tiles": "Count"}
	for i, l := range plan.Lessons {
		if !valid(l.Title, 80) || len(l.Slides) < 2 || len(l.Slides) > 7 || !texts(l.Next, 1, 3, 150) {
			return nil, fmt.Errorf("lesson %d needs a title, 2–7 slides and 1–3 next questions", i+1)
		}
		q := l.Quiz
		if q == nil || !valid(q.Question, 150) || !valid(q.Explain, 420) || !texts(q.Options, 2, 4, 150) || q.Answer == nil || *q.Answer < 0 || *q.Answer >= len(q.Options) {
			return nil, fmt.Errorf("lesson %d needs quiz question, options, zero-based answer and explain", i+1)
		}
		if len(q.Hints) > 0 && !texts(q.Hints, len(q.Options), len(q.Options), 165) {
			return nil, fmt.Errorf("lesson %d needs one short hint per option", i+1)
		}
		if duplicate(q.Options) {
			return nil, fmt.Errorf("lesson %d needs distinct quiz options", i+1)
		}
		var titles []string
		var refs []Source
		changed := false
		for k, s := range l.Slides {
			n := len(s.Labels)
			fail := func(reason string) ([]Lesson, error) {
				return nil, fmt.Errorf("lesson %d slide %d: %s", i+1, k+1, reason)
			}
			if !valid(s.Title, 80) || !valid(s.Caption, 420) {
				return fail("check title and caption length")
			}
			titles = append(titles, s.Title)
			if duplicate(titles) {
				return fail("give each slide a distinct teaching point and title")
			}
			if len(s.Frames) > 0 && len(q.Hints) == 0 {
				return fail("include a quiz hint for each prediction option")
			}
			if reason := checkFrames(s); reason != "" {
				return fail(reason)
			}
			if stages[s.Visual] == "" || len(s.Frames) == 0 && (!texts(s.Labels, 2, 5, 32) || len(s.Values) != n) {
				return fail("check visual, labels and matching values")
			}
			switch s.Visual {
			case "compare", "tiles":
				if n != 2 {
					return fail("expected two labels")
				}
			case "fork":
				if n != 3 || s.Pick < 1 || s.Pick > 2 {
					return fail("expected three labels and pick 1 or 2")
				}
			case "bars":
				if n > 4 {
					return fail("at most four bars")
				}
			}
			for _, v := range s.Values {
				if s.Visual == "bars" || s.Visual == "tiles" {
					x, ok := v.(float64)
					if !ok || x < 0 || x > 1e12 || s.Visual == "tiles" && (x > 100 || x != float64(int(x))) {
						return fail("use numeric values within range")
					}
				} else {
					switch v.(type) {
					case string, float64:
						if !valid(fmt.Sprint(v), 40) {
							return fail("value too long")
						}
					default:
						return fail("expected plain values")
					}
				}
			}
			if !texts(s.Refs, 1, 4, 12) {
				return fail("cite 1–4 E numbers")
			}
			s.Sources = nil
			for _, id := range s.Refs {
				ref, ok := j.Evidence[id]
				if !ok {
					return fail("unknown evidence ID " + id)
				}
				ref.Digest = ""
				changed = changed || ref.Changed
				refs = append(refs, ref)
				s.Sources = append(s.Sources, ref)
			}
			if !valid(s.Nav, 25) {
				s.Nav = ""
			}
			s.Type = "model"
			s.Stage = stages[s.Visual]
			s.Quiz = nil
			s.Refs = nil
			s.Mode = ""
			s.From = 0
			s.To = 0
			if s.Visual != "fork" {
				s.Pick = 0
			}
			l.Slides[k] = s
		}
		if j.Scope.Kind != "project" && !changed {
			return nil, fmt.Errorf("cite an edited row in lesson %d", i+1)
		}
		l.Slides = append(l.Slides, Slide{Type: "quiz", Title: q.Question, Quiz: q, Stage: "Predict", Caption: "Make a prediction. Choose a number to check your reasoning.", Sources: refs})
		plan.Lessons[i] = Lesson{Title: l.Title, Slides: l.Slides, Next: l.Next}
	}
	return plan.Lessons, nil
}

type Store struct{ Root, Dir string }

func store(root string) Store {
	home := os.Getenv("LORE_HOME")
	if home == "" {
		h, _ := os.UserHomeDir()
		home = filepath.Join(h, ".lore")
	}
	// Keep existing per-checkout study history readable.
	return Store{root, filepath.Join(home, "study", fmt.Sprintf("%x", sha1.Sum([]byte(root))))}
}
func (s Store) read(name string, v any) error {
	b, err := os.ReadFile(filepath.Join(s.Dir, name+".json"))
	if err != nil {
		return err
	}
	if json.Unmarshal(b, v) != nil {
		return fmt.Errorf("could not read %s in %s", name, s.Dir)
	}
	return nil
}
func (s Store) save(name string, v any) error {
	if err := os.MkdirAll(s.Dir, 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(s.Dir, ".writing-")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	err = json.NewEncoder(f).Encode(v)
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(f.Name(), filepath.Join(s.Dir, name+".json"))
}
func (s Store) history() ([]Turn, error) {
	var h []Turn
	if err := s.read("history", &h); err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	for _, u := range units(h) {
		if len(u.Slides) == 0 {
			return nil, errors.New("empty saved chapter")
		}
	}
	return h, nil
}
func (s Store) resume(h []Turn) Cursor {
	var c Cursor
	if len(h) == 0 {
		return c
	}
	if s.read("position", &c) == nil && c.Version == version(h) {
		for _, u := range units(h) {
			if u.ID == c.ID && c.Index >= 0 && c.Index < len(u.Slides) {
				return c
			}
		}
	}
	return Cursor{ID: version(h) + "-0", Version: version(h)}
}
func (s Store) prepare(ctx context.Context, o Options, at *Cursor, native bool) (Job, string, error) {
	var j Job
	h, err := s.history()
	if err != nil {
		return j, "", err
	}
	j.Version = version(h)
	j.Agent = o.Agent
	j.Question = strings.TrimSpace(o.Question)
	if j.Question == "" {
		j.Question = "Show me how this works from first principles."
	}
	if !valid(j.Question, 1500) {
		return j, "", errors.New("ask a question of up to 1500 characters")
	}
	j.Query = j.Question
	extra := map[string]any{"learner": j.Question, "project": filepath.Base(s.Root)}
	if o.Follow {
		if at == nil {
			c := s.resume(h)
			at = &c
		}
		byID := map[string]Unit{}
		for _, u := range units(h) {
			byID[u.ID] = u
		}
		u, ok := byID[at.ID]
		if !ok || at.Index < 0 || at.Index >= len(u.Slides) {
			return j, "", errors.New("open a lesson first")
		}
		j.Parent = at
		j.Scope = u.Turn.Scope
		if j.Agent == "" {
			j.Agent = u.Turn.Agent
		}
		slide := u.Slides[at.Index]
		prior := map[string]any{"chapter": u.Title, "slide": slide, "scope": u.Turn.Scope}
		if at.Frame >= 0 && at.Frame < len(slide.Frames) {
			prior["currentFrame"] = slide.Frames[at.Frame]
			prior["stepNumber"] = at.Frame + 1
		}
		if slide.Quiz != nil && at.Picked != nil && *at.Picked >= 0 && *at.Picked < len(slide.Quiz.Options) {
			prior["selected"] = slide.Quiz.Options[*at.Picked]
		}
		var covered, questions []string
		for _, prev := range u.Slides[:at.Index] {
			covered = append(covered, prev.Caption)
			if n := len(prev.Frames); n > 0 {
				covered = append(covered, prev.Frames[n-1].Note)
			}
		}
		for turn := u.Turn; turn != nil && len(questions) < 6; {
			questions = append([]string{turn.Question}, questions...)
			if turn.Parent == nil {
				break
			}
			turn = byID[turn.Parent.ID].Turn
		}
		prior["covered"] = covered
		prior["questions"] = questions
		extra["previous"] = prior
		if overviewQuestion(j.Question) {
			// The trail still works with B, but the example no longer biases retrieval.
			delete(extra, "previous")
		} else if !o.Rescope {
			for _, ref := range slide.Sources {
				j.Query += " " + filepath.Base(ref.File)
			}
			j.Query += " " + u.Title
		}
	}
	if j.Agent == "" && len(h) > 0 {
		j.Agent = h[len(h)-1].Agent
	}
	if !isAgent(j.Agent) {
		return j, "", errors.New("choose --agent codex, claude or grok")
	}
	if !o.Follow || o.Rescope {
		j.Scope, err = resolveScope(ctx, s.Root, o)
		if err != nil {
			return j, "", err
		}
		extra["scopeChanged"] = o.Rescope
	}
	e, err := evidence(ctx, s.Root, j.Scope, j.Query)
	if err != nil {
		return j, "", err
	}
	extra["scope"] = j.Scope
	extra["sample"] = e
	j.Evidence = e.Refs
	var id [16]byte
	rand.Read(id[:])
	j.ID = fmt.Sprintf("%x", id)
	prompt := contract
	if native {
		prompt = strings.Replace(prompt, "Do not run tools, edit code, or expose secrets.", "Use tools for inspection and publication only. Never edit project code or expose secrets.", 1)
	}
	var b []byte
	if native {
		b, _ = json.MarshalIndent(extra, "", "  ")
	} else {
		b, _ = json.Marshal(extra)
	}
	return j, prompt + "\n" + string(b), nil
}
func (s Store) commit(ctx context.Context, j Job, lessons []Lesson) error {
	if j.Scope.Kind != "diff" {
		current, err := evidence(ctx, s.Root, j.Scope, j.Query)
		if err != nil {
			return err
		}
		if !reflect.DeepEqual(current.Refs, j.Evidence) {
			return errors.New("source changed while teaching. Ask again against the new checkout")
		}
	}
	if err := os.MkdirAll(s.Dir, 0700); err != nil {
		return err
	}
	lock, err := os.OpenFile(filepath.Join(s.Dir, "publish.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return err
	}
	defer lock.Close()
	if err = lockExclusive(lock); err != nil {
		return errors.New("another lesson is publishing. Retry shortly")
	}
	h, err := s.history()
	if err != nil {
		return err
	}
	if version(h) != j.Version {
		return errors.New("a newer lesson arrived. Ask again from the latest slide")
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	j.Lessons = lessons
	return s.save("history", append(h[max(0, len(h)-23):], j.Turn))
}
