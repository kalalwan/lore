package main

import (
	"bytes"
	"compress/zlib"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}
func write(t *testing.T, root, path, content string) {
	t.Helper()
	must(t, os.WriteFile(filepath.Join(root, path), []byte(content), 0600))
}
func repo(t *testing.T) (Store, string) {
	t.Helper()
	t.Setenv("LORE_HOME", t.TempDir())
	dir, err := filepath.EvalSymlinks(t.TempDir())
	must(t, err)
	run := func(args ...string) string {
		t.Helper()
		v, err := git(t.Context(), dir, args...)
		must(t, err)
		return strings.TrimSpace(v)
	}
	run("init", "-q")
	run("config", "user.name", "Tester")
	run("config", "user.email", "test@example.org")
	run("config", "commit.gpgsign", "false")
	write(t, dir, "score board.go", "score = 1\nredraw()\n")
	write(t, dir, "removed.go", "removed()\n")
	write(t, dir, ".env.local", "do_not_sample")
	write(t, dir, "other.txt", "api_key = do_not_sample")
	run("add", ".")
	run("commit", "-qm", "First")
	s := store(dir)
	root, _ := resolveScope(t.Context(), dir, Options{Mode: "last"})
	if root.To == "" || root.From != "" {
		t.Fatal(root)
	}
	e, err := evidence(t.Context(), dir, root, "")
	must(t, err)
	if len(e.Refs) != 3 {
		t.Fatal(e)
	}
	write(t, dir, "score board.go", "score = 2\nredraw()\n")
	run("rm", "removed.go")
	run("commit", "-qam", "Goal")
	return s, root.To
}
func shell(t *testing.T, dir, program, body string) {
	t.Helper()
	must(t, os.WriteFile(filepath.Join(dir, program), []byte("#!/bin/sh\nset -eu\n"+body), 0700))
}
func TestScopes(t *testing.T) {
	s, base := repo(t)
	ctx := t.Context()
	read := func(o Options) Evidence {
		t.Helper()
		sc, err := resolveScope(ctx, s.Root, o)
		must(t, err)
		e, err := evidence(ctx, s.Root, sc, "")
		must(t, err)
		return e
	}
	last := read(Options{Mode: "last"})
	if !reflect.DeepEqual(last, read(Options{Mode: "base", Target: base})) {
		t.Fatal("wrong merge base")
	}
	if last.Refs["E1"].Side != "before" || last.Refs["E1"].File != "removed.go" {
		t.Fatal(last)
	}
	head, _ := git(ctx, s.Root, "rev-parse", "HEAD")
	bin := t.TempDir()
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	shell(t, bin, "gh", fmt.Sprintf("echo '{\"number\":4,\"baseRefOid\":\"%s\",\"headRefOid\":\"%s\"}'", base, strings.TrimSpace(head)))
	write(t, s.Root, "score board.go", "score = 3\nredraw()\n")
	_, err := git(ctx, s.Root, "add", "score board.go")
	must(t, err)
	write(t, s.Root, "untracked.txt", "untracked()\n")
	write(t, s.Root, ".gitignore", "ignored.txt\n")
	write(t, s.Root, "ignored.txt", "do_not_sample")
	must(t, os.Symlink(filepath.Join(s.Root, ".env.local"), filepath.Join(s.Root, "linked.txt")))
	if !reflect.DeepEqual(read(Options{Mode: "pr", Target: "4"}), last) {
		t.Fatal("PR used the working tree")
	}
	if e := read(Options{Path: "score board.go"}); len(e.Excerpts) != 1 {
		t.Fatal(e)
	}
	for _, mode := range []string{"changes", "project"} {
		b, _ := json.Marshal(read(Options{Mode: mode}))
		if bytes.Contains(b, []byte("do_not_sample")) || !bytes.Contains(b, []byte("untracked()")) || !bytes.Contains(b, []byte("score = 3")) {
			t.Fatal(string(b))
		}
	}
	if _, err := resolveScope(ctx, s.Root, Options{Path: "../"}); err == nil {
		t.Fatal("escaped checkout")
	}
	if _, err := parse([]string{"ask", "--last", "--changes"}); err == nil {
		t.Fatal("ambiguous scope")
	}
}

const lessonJSON = `{"lessons":[{"title":"A goal at the buzzer","slides":[
 {"title":"Score","caption":"A goal arrives","visual":"route","labels":["Goal","Board"],"values":["one","two"],"refs":["E1"]},
 {"title":"Show it","caption":"The crowd sees 2","visual":"tiles","labels":["Old","New"],"values":[1,2],"refs":["E1"]}],
 "quiz":{"question":"One more goal?","options":["Two","Three"],"answer":1,"explain":"Add one."},
 "next":["What if the goal is disallowed?"]}]}`

func TestPublishing(t *testing.T) {
	s, _ := repo(t)
	ctx := t.Context()
	job, _, err := s.prepare(ctx, Options{Agent: "codex", Mode: "last"}, nil, true)
	must(t, err)
	raw := []byte(lessonJSON)
	for _, bad := range []string{"{}", strings.ReplaceAll(lessonJSON, "E1", "E9999"), strings.ReplaceAll(lessonJSON, "route", "script"), strings.ReplaceAll(lessonJSON, "Score", `\u001b[2J`), strings.ReplaceAll(lessonJSON, `"answer":1`, `"answer":4`)} {
		if _, err := validate([]byte(bad), job); err == nil {
			t.Fatal("accepted malformed lesson")
		}
	}
	for k, r := range job.Evidence {
		if !r.Changed {
			if _, err := validate([]byte(strings.ReplaceAll(lessonJSON, "E1", k)), job); err == nil {
				t.Fatal("accepted unrelated diff")
			}
		}
	}
	must(t, s.save("request", job))
	publish := func(id string) error { return s.publish(ctx, id, bytes.NewReader(raw)) }
	if publish("wrong") == nil {
		t.Fatal("wrong request")
	}
	must(t, publish(job.ID))
	if publish(job.ID) == nil {
		t.Fatal("replayed stale response")
	}
	h, err := s.history()
	must(t, err)
	m := newModel(s, h, Options{Command: "open"})
	m.key(ctx, "end")
	m.key(ctx, "1")
	m.key(ctx, "s")
	if !strings.Contains(string(m.buffer), "simpler") {
		t.Fatal("shortcut lost")
	}
	m.key(ctx, "tab")
	m.key(ctx, "down")
	m.key(ctx, "enter")
	if m.opts.Mode != "project" {
		t.Fatal("scope switch failed")
	}
	follow, prompt, err := s.prepare(ctx, Options{Follow: true, Question: "Go back a step."}, nil, true)
	must(t, err)
	if !strings.Contains(prompt, `"selected": "Two"`) || follow.Scope.To != job.Scope.To {
		t.Fatal("lost context")
	}
	must(t, s.save("request", follow))
	must(t, publish(follow.ID))
	must(t, m.load())
	if m.unit != 1 {
		t.Fatal("missing update")
	}
	m.key(ctx, "b")
	if m.unit != 0 || m.index != 2 || m.picked != 0 {
		t.Fatal("return lost position")
	}
	local, _, err := s.prepare(ctx, Options{Path: "score board.go", Agent: "codex"}, nil, true)
	must(t, err)
	must(t, s.save("request", local))
	write(t, s.Root, "score board.go", "new score\n")
	if err := publish(local.ID); err == nil || !strings.Contains(err.Error(), "source changed") {
		t.Fatal(err)
	}
}

func TestCLIContracts(t *testing.T) {
	s, _ := repo(t)
	bin := t.TempDir()
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	t.Setenv("HOME", bin)
	must(t, setup("all"))
	must(t, setup("all"))
	for i, name := range agents {
		skillFile := filepath.Join(bin, []string{".agents", ".claude", ".grok"}[i], "skills/lore/SKILL.md")
		data, e := os.ReadFile(skillFile)
		must(t, e)
		if !bytes.Contains(data, []byte("--agent "+name)) {
			t.Fatal("missing skill")
		}
		must(t, os.WriteFile(skillFile, []byte("custom"), 0600))
		if setup(name) == nil {
			t.Fatal("skill overwritten")
		}
		shell(t, bin, name, `case "$*" in *"My prompt"*) exit 7;; esac
if [ -f lesson.txt ]; then grep -q 'My prompt' lesson.txt; else grep -q 'My prompt'; fi
if [ "$1" = exec ]; then
 while [ "$1" != -o ]; do shift; done
 cat > "$2" <<'EOF'
`+lessonJSON+`
EOF
else
 cat <<'EOF'
`+lessonJSON+`
EOF
fi`)
		must(t, s.ask(t.Context(), Options{Agent: name, Question: "My prompt", Mode: "last"}, nil, func(string) {}))
	}
}
func TestUI(t *testing.T) {
	s, _ := repo(t)
	m := newModel(s, nil, Options{})
	ctx := context.Background()
	m.checkout(ctx)
	if m.lastSubject != "Goal" {
		t.Fatal(m.lastSubject)
	}
	c := newCanvas(m)
	frame := c.render(1)
	wire := packet(frame, 118, 38)
	var payload strings.Builder
	for _, p := range strings.Split(wire, esc+"_G")[1:] {
		_, data, ok := strings.Cut(p, ";")
		if !ok {
			t.Fatal("packet")
		}
		data = strings.TrimSuffix(data, esc+"\\")
		if len(data) > 4096 {
			t.Fatal("oversized chunk")
		}
		payload.WriteString(data)
	}
	z, err := base64.StdEncoding.DecodeString(payload.String())
	must(t, err)
	reader, err := zlib.NewReader(bytes.NewReader(z))
	must(t, err)
	decoded, err := io.ReadAll(reader)
	must(t, err)
	reader.Close()
	if !bytes.Equal(decoded, frame.Pix) {
		t.Fatal("corrupt frame")
	}
	v := viewport{cols: 118, rows: 38, w: 118, h: 38}
	m.dispatch(ctx, "[<0;12;21M", v)
	if m.page != "scope" {
		t.Fatal("scope click")
	}
	m.key(ctx, "esc")
	m.suggest(1)
	if m.opts.Mode != "last" {
		t.Fatal("wrong suggestion scope")
	}
	var p parser
	m.setBuffer("")
	for _, b := range []byte("\x1b[200~café:\rhi\x1b[201~") {
		for _, key := range p.keys([]byte{b}, false) {
			m.dispatch(ctx, key, v)
		}
	}
	if string(m.buffer) != "café: hi" || m.pending {
		t.Fatalf("unexpected paste %q", m.buffer)
	}
	m.demo()
	n := 0
	for i, u := range m.units {
		for j := range u.Slides {
			m.gotoSlide(i, j)
			c.render(1)
			n++
			if m.text(80, 24) == "" {
				t.Fatal("empty text")
			}
		}
	}
	if n != 110 {
		t.Fatal(n)
	}
	m.key(ctx, "n")
	after := c.render(1)
	if !bytes.Equal(after.Pix, decoded) {
		t.Fatal("canvas state leaked across views")
	}
}
