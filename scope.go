package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"
)

type Scope struct {
	Kind   string `json:"kind"`
	From   string `json:"from,omitempty"`
	To     string `json:"to,omitempty"`
	Prefix string `json:"prefix"`
	Label  string `json:"label"`
}
type Source struct {
	File    string `json:"file"`
	Line    int    `json:"line"`
	Side    string `json:"side"`
	Changed bool   `json:"changed"`
	Digest  string `json:"digest,omitempty"`
}
type limitedBuffer struct {
	buf   bytes.Buffer
	limit int
}

func (b *limitedBuffer) Write(p []byte) (int, error) {
	if b.buf.Len()+len(p) > b.limit {
		return 0, errors.New("output exceeds size limit")
	}
	return b.buf.Write(p)
}
func command(ctx context.Context, root, name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	c := exec.CommandContext(ctx, name, args...)
	c.Dir = root
	c.Env = append(os.Environ(), "GIT_TERMINAL_PROMPT=0", "GH_PROMPT_DISABLED=1")
	b := &limitedBuffer{limit: 32 << 20}
	c.Stdout = b
	if err := c.Run(); err != nil {
		return "", fmt.Errorf("%s failed. Check the revision, fetch history or narrow the scope", name)
	}
	return b.buf.String(), nil
}
func git(ctx context.Context, root string, args ...string) (string, error) {
	return command(ctx, root, "git", append([]string{"-c", "core.quotePath=false"}, args...)...)
}
func repository(path string) (string, error) {
	base, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	if st, err := os.Stat(base); err != nil || !st.IsDir() {
		return "", errors.New("choose an existing directory")
	}
	if s, err := git(context.Background(), base, "rev-parse", "--show-toplevel"); err == nil {
		base = strings.TrimSuffix(s, "\n")
	}
	return filepath.EvalSymlinks(base)
}

var oid = regexp.MustCompile(`^([a-f0-9]{40}|[a-f0-9]{64})$`)

func resolveScope(ctx context.Context, root string, o Options) (Scope, error) {
	var s Scope
	if o.Path != "" {
		path := filepath.Clean(o.Path)
		if path != "." && !filepath.IsLocal(path) {
			return s, errors.New("use a path relative to the repository root")
		}
		if path != "." {
			s.Prefix = path
		}
	}
	s.Kind = "project"
	s.Label = "Whole project"
	if s.Prefix != "" {
		s.Label = s.Prefix
	}
	if o.Mode == "" || o.Mode == "project" {
		return s, nil
	}
	rev := func(name string) string {
		v, _ := git(ctx, root, "rev-parse", "--verify", "--end-of-options", name+"^{commit}")
		return strings.TrimSpace(v)
	}
	if _, err := git(ctx, root, "rev-parse", "--show-toplevel"); err != nil {
		return s, errors.New("this scope needs a Git checkout")
	}
	s.Kind = "diff"
	if o.Mode == "changes" {
		s.Kind = "changes"
		s.From = rev("HEAD")
		s.Label = "Working changes"
	} else {
		var base string
		if o.Mode == "pr" {
			args := []string{"pr", "view"}
			if o.Target != "" && o.Target != "current" {
				if n, e := strconv.Atoi(o.Target); e != nil || n < 1 {
					return s, errors.New("use a pull request number or current")
				}
				args = append(args, o.Target)
			}
			data, err := command(ctx, root, "gh", append(args, "--json", "number,baseRefOid,headRefOid")...)
			var pr struct {
				Number                 int
				BaseRefOid, HeadRefOid string
			}
			if err != nil || json.Unmarshal([]byte(data), &pr) != nil || !oid.MatchString(pr.HeadRefOid) || !oid.MatchString(pr.BaseRefOid) {
				return s, errors.New("cannot read that PR. Check gh auth status or use a base branch")
			}
			base = pr.BaseRefOid
			s.To = pr.HeadRefOid
			s.Label = fmt.Sprintf("PR #%d", pr.Number)
			for _, id := range []string{base, s.To} {
				if rev(id) == "" {
					if _, err := git(ctx, root, "fetch", "--no-tags", "--no-write-fetch-head", "--no-recurse-submodules", "origin", id); err != nil {
						return s, err
					}
				}
			}
		} else {
			s.To = rev("HEAD")
			if !oid.MatchString(s.To) {
				return s, errors.New("this checkout has no readable HEAD commit")
			}
			if o.Mode == "last" {
				s.Label = "Last commit"
				s.From = rev(s.To + "^1")
				if s.From == "" {
					body, e := git(ctx, root, "cat-file", "commit", s.To)
					if e != nil || strings.Contains(strings.SplitN(body, "\n\n", 2)[0], "\nparent ") {
						return s, errors.New("fetch the parent of HEAD before studying this commit")
					}
				}
			} else {
				base = rev(o.Target)
				if !oid.MatchString(base) {
					return s, errors.New("unknown base revision")
				}
				s.Label = "Branch vs " + o.Target
			}
		}
		if base != "" {
			merge, err := git(ctx, root, "merge-base", base, s.To)
			if err != nil {
				return s, err
			}
			s.From = strings.TrimSpace(merge)
		}
		s.Label += " · " + s.To[:8]
	}
	if s.Prefix != "" {
		s.Label += " · " + s.Prefix
	}
	return s, nil
}

var excluded = regexp.MustCompile(`(?i)(^|/)(\.git|\.lore|\.agents|\.claude|\.codex|\.grok|\.cache|\.venv|\.ssh|\.aws|\.docker|\.gnupg|node_modules|vendor|target|dist|build|coverage|[^/]*\.env(\..*)?|\.npmrc|\.pypirc|\.netrc|id_(rsa|ed25519)[^/]*|[^/]*(secret|credential|password|token)[^/]*)(/|$)|[\x00-\x1f\x7f]|(\.min\.js|\.map|\.lock|lock\.json|\.(pem|key|pfx|p12|keystore|jks|png|jpg|woff2?|ttf|mp4|pdf|zip))$`)
var sensitive = regexp.MustCompile(`(?i)(password|passwd|secret|api[_-]?key|access[_-]?token|authorization)\s*["']?\s*[:=]|-----BEGIN .*PRIVATE KEY|(?:gh[pousr]_|github_pat_|sk-|AKIA)[\w-]{12,}|://[^/\s]+:[^/\s]+@`)
var hunk = regexp.MustCompile(`^@@ -(\d+)(,\d+)? \+(\d+)`)

type row struct {
	line int
	mark byte
	text string
}
type group struct {
	file  string
	lines []row
	score int
}

func usable(s string) bool {
	return len(s) < 480 && strings.TrimSpace(s) != "" && utf8.ValidString(s) && !sensitive.MatchString(s)
}
func allowed(file, prefix string) bool {
	return filepath.IsLocal(file) && !excluded.MatchString(file) && (prefix == "" || file == prefix || strings.HasPrefix(file, prefix+"/"))
}

// -U3 gives exact coordinates for both deleted lines and their replacements.
// Disable rename folding so additions and deletions each retain a path.
func diffGroups(patch, prefix string) []group {
	var groups []group
	var file string
	var active *group
	old, next := 0, 0
	for _, line := range strings.Split(patch, "\n") {
		switch {
		case strings.HasPrefix(line, "diff --git "):
			file = ""
			active = nil
			old = 0
			next = 0
		case old+next == 0 && strings.HasPrefix(line, "--- a/"):
			file = strings.TrimSuffix(line[6:], "\t")
		case old+next == 0 && strings.HasPrefix(line, "+++ "):
			if strings.HasPrefix(line, "+++ b/") {
				file = strings.TrimSuffix(line[6:], "\t")
			} else if line != "+++ /dev/null" {
				file = ""
			}
			if allowed(file, prefix) {
				groups = append(groups, group{file: file})
				active = &groups[len(groups)-1]
			}
		case strings.HasPrefix(line, "@@ "):
			if m := hunk.FindStringSubmatch(line); m != nil {
				old, _ = strconv.Atoi(m[1])
				next, _ = strconv.Atoi(m[3])
			}
		case active != nil && old+next > 0 && len(line) > 0 && strings.ContainsRune("+- ", rune(line[0])):
			n := next
			if line[0] == '-' {
				n = old
			}
			if usable(line[1:]) {
				active.lines = append(active.lines, row{n, line[0], line[1:]})
			}
			if line[0] != '+' {
				old++
			}
			if line[0] != '-' {
				next++
			}
		}
	}
	return groups
}
func collect(ctx context.Context, root string, s Scope) ([]group, error) {
	var groups []group
	var paths []string
	if s.Prefix != "" {
		paths = []string{":(literal)" + s.Prefix}
	}
	if s.Kind != "project" && (s.From != "" || s.To != "") {
		args := []string{"diff", "--no-ext-diff", "--no-textconv", "--no-renames", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "-U3"}
		if s.From == "" {
			args[0] = "diff-tree"
			args = append(args, "--root", "-r", "-p")
		} else {
			args = append(args, s.From)
		}
		if s.To != "" {
			args = append(args, s.To)
		}
		patch, err := git(ctx, root, append(append(args, "--"), paths...)...)
		if err != nil {
			return nil, err
		}
		groups = diffGroups(patch, s.Prefix)
	}
	if s.Kind == "diff" {
		return groups, nil
	}
	args := []string{"ls-files", "--others", "--exclude-standard", "-z"}
	if s.Kind == "project" || s.From == "" {
		args = append(args, "--cached")
	}
	list, err := git(ctx, root, append(append(args, "--"), paths...)...)
	if err != nil {
		if _, err := os.Stat(filepath.Join(root, ".git")); err == nil || s.Kind != "project" {
			return nil, errors.New("cannot list Git files")
		}
		err = filepath.WalkDir(root, func(path string, e fs.DirEntry, err error) error {
			if err != nil {
				return err
			}
			if ctx.Err() != nil {
				return ctx.Err()
			}
			name, _ := filepath.Rel(root, path)
			if e.IsDir() {
				if excluded.MatchString(name) {
					return fs.SkipDir
				}
				return nil
			}
			if e.Type().IsRegular() && allowed(name, s.Prefix) {
				groups = append(groups, group{file: name})
			}
			return nil
		})
		return groups, err
	}
	seen := map[string]bool{}
	for _, name := range strings.Split(list, "\x00") {
		if !seen[name] && allowed(name, s.Prefix) {
			groups = append(groups, group{file: name})
			seen[name] = true
		}
	}
	return groups, nil
}
func localLines(root, name string, mark byte) []row {
	path := filepath.Join(root, name)
	real, err := filepath.EvalSymlinks(path)
	if err != nil || real != path {
		return nil
	}
	st, err := os.Stat(path)
	if err != nil || !st.Mode().IsRegular() || st.Size() > 500000 {
		return nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil
	}
	defer f.Close()
	buf, err := io.ReadAll(io.LimitReader(f, 500001))
	if err != nil || bytes.IndexByte(buf, 0) >= 0 || bytes.Contains(buf, []byte("PRIVATE KEY-----")) {
		return nil
	}
	var out []row
	for i, t := range strings.Split(string(buf), "\n") {
		if usable(t) {
			out = append(out, row{i + 1, mark, t})
		}
	}
	return out
}

type Evidence struct {
	Files    int               `json:"files"`
	Excerpts []Excerpt         `json:"excerpts"`
	Other    []string          `json:"otherPaths,omitempty"`
	Refs     map[string]Source `json:"-"`
}
type Excerpt struct {
	File string   `json:"file"`
	Rows []string `json:"rows"`
}

var words = regexp.MustCompile(`[\pL\pN]{3,}`)
var overview = regexp.MustCompile(`(?i)\b(big picture|zoom out|high.level|overview|overall|what.{0,30}(project|repo|codebase|app|tool) (do|about|for)|(goal|purpose) of (this|the) (project|repo|codebase|app|tool)|who uses (it|this))\b`)

func overviewQuestion(q string) bool { return overview.MatchString(q) }

var entry = regexp.MustCompile(`(?i)(^|/)(app|main|index|server|cli|lib|routes|readme|__init__)\.`)

func evidence(ctx context.Context, root string, s Scope, question string) (Evidence, error) {
	groups, err := collect(ctx, root, s)
	if err != nil {
		return Evidence{}, err
	}
	e := Evidence{Files: len(groups), Refs: map[string]Source{}}
	// Match whole words, including the individual words in snake_case names.
	// Repeated terms and the checkout name should not bias every search.
	terms := map[string]bool{}
	rootName := strings.ToLower(filepath.Base(root))
	for _, w := range words.FindAllString(strings.ToLower(question), 48) {
		switch w {
		case "the", "and", "why", "does", "who", "this", "that", "how", "are", "what", "goal", "project", "through", "about", "with", "repo", "from", "for", "codebase", "you", "can", "have", "will", "where", "which", "when", "teach", "explain", "example", "work", "works", "without", "first", "principles", "one", "take", "here", "more", "step", "detail":
			continue
		}
		if w != rootName && !strings.HasPrefix(rootName, w+"-") {
			terms[w] = true
		}
	}
	score := func(text string) int {
		if len(terms) == 0 {
			return 0
		}
		text = strings.ToLower(text)
		// Fast negative check before tokenizing long source files.
		for key := range terms {
			if strings.Contains(text, key) {
				seen := map[string]bool{}
				for _, w := range words.FindAllString(text, -1) {
					if terms[w] {
						seen[w] = true
					}
				}
				return len(seen)
			}
		}
		return 0
	}
	for i, g := range groups {
		n := score(g.file)*8 - strings.Count(g.file, "/")
		if s.Kind == "project" && len(terms) == 0 && strings.HasPrefix(strings.ToLower(g.file), "readme.") {
			n += 10
		}
		if entry.MatchString(g.file) {
			n += 6
		}
		if strings.HasPrefix(g.file, "src/") {
			n += 4
		}
		groups[i].score = n
	}
	rank := func() { sort.SliceStable(groups, func(i, j int) bool { return groups[i].score > groups[j].score }) }
	rank()
	candidates := make([]group, 0, 180)
	for _, g := range groups[:min(180, len(groups))] {
		if ctx.Err() != nil {
			return e, ctx.Err()
		}
		if g.lines == nil && s.Kind != "diff" {
			mark := byte(' ')
			if s.Kind == "changes" {
				mark = '+'
			}
			g.lines = localLines(root, g.file, mark)
		}
		if len(g.lines) == 0 {
			continue
		}
		// Select neighborhoods around the strongest match and both sides of an edit.
		best := map[byte]int{}
		priority := map[byte]int{}
		var hits []int
		for i, l := range g.lines {
			p := 1 + score(l.text)
			if s.Kind == "project" && len(terms) > 0 {
				hits = append(hits, p-1)
			}
			if s.Kind == "project" && len(terms) == 0 && !strings.HasPrefix(strings.ToLower(g.file), "readme.") && (strings.HasPrefix(l.text, "def ") || strings.HasPrefix(l.text, "func ") || strings.HasPrefix(l.text, "export function ")) {
				p++
			}
			if p > priority[l.mark] {
				priority[l.mark] = p
				best[l.mark] = i
			}
		}
		if s.Kind != "project" && priority['+']+priority['-'] == 0 {
			continue
		}
		g.score += 9 * max(priority[' '], priority['+'], priority['-'])
		full := g.lines
		order := make([]row, 0, min(len(full), 140))
		used := map[int]bool{}
		var centers []int
		for _, mark := range []byte("+- ") {
			if idx, ok := best[mark]; ok {
				centers = append(centers, idx)
			}
		}
		// A feature often has a candidate-selection step and a later decision.
		// Preserve both neighborhoods instead of cutting off the actual rule.
		if len(hits) > 0 && priority[' '] > 1 {
			window := func(i int) int {
				sum := 3 * hits[i]
				for _, count := range hits[max(i-7, 0):min(i+8, len(hits))] {
					sum += count
				}
				return sum
			}
			centers = nil
			for len(centers) < 2 {
				bestIndex, high := -1, 0
				for i, h := range hits {
					if h == 0 || len(centers) > 0 && absInt(i-centers[0]) < 26 {
						continue
					}
					if points := window(i); points > high {
						bestIndex, high = i, points
					}
				}
				if bestIndex < 0 {
					break
				}
				if len(centers) == 0 {
					g.score += min(high, 18)
				}
				centers = append(centers, bestIndex)
			}
		}
		for d := 0; d < len(full) && len(order) < 140; d++ {
			for _, idx := range centers {
				for _, k := range []int{idx + d, idx - d} {
					if k >= 0 && k < len(full) && !used[k] {
						order = append(order, full[k])
						used[k] = true
					}
				}
			}
		}
		g.lines = order
		candidates = append(candidates, g)
	}
	groups = candidates
	rank()
	if len(groups) == 0 {
		return e, errors.New("no readable lines in scope. Check the path or choose another change")
	}
	total := 0
	budget := 22500
	shortOverview := s.Kind == "project" && s.Prefix == "" && overviewQuestion(question)
	if shortOverview {
		budget = 10500
	}
	quota := budget / min(12, len(groups))
	for rank, g := range groups {
		if len(e.Excerpts) >= 24 || total >= budget {
			if len(e.Other) < 80 {
				e.Other = append(e.Other, g.file)
			}
			continue
		}
		allowance := quota
		// Keep enough context to read the decision after its inputs.
		if rank < 3 && len(terms) > 0 && s.Kind == "project" && !shortOverview {
			allowance = max(allowance, 4400)
			if rank == 0 {
				allowance = max(allowance, 6500)
			}
		}
		if s.Kind == "project" && strings.HasPrefix(strings.ToLower(g.file), "readme.") && len(groups) > 1 {
			allowance = max(allowance, min(2300, budget/4))
		}
		selected := map[row]bool{}
		size := 0
		for _, l := range g.lines {
			if size >= allowance {
				break
			}
			selected[l] = true
			size += len(l.text) + 16
		}
		total += size
		// Emit stable citation IDs even when the same line number occurs on both sides.
		var rows []row
		for l := range selected {
			rows = append(rows, l)
		}
		sort.Slice(rows, func(i, j int) bool {
			if rows[i].line == rows[j].line {
				return rows[i].mark > rows[j].mark
			}
			return rows[i].line < rows[j].line
		})
		ex := Excerpt{File: g.file}
		for _, r := range rows {
			id := "E" + strconv.Itoa(len(e.Refs)+1)
			side := "local"
			if s.Kind != "project" {
				side = "after"
				if r.mark == '-' {
					side = "before"
				}
			}
			e.Refs[id] = Source{g.file, r.line, side, r.mark != ' ', fmt.Sprintf("%x", sha256.Sum256([]byte(r.text)))}
			ex.Rows = append(ex.Rows, fmt.Sprintf("%s %c%d %s", id, r.mark, r.line, strings.TrimSpace(r.text)))
		}
		e.Excerpts = append(e.Excerpts, ex)
	}
	return e, nil
}
