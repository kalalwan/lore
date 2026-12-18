package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

var agents = []string{"codex", "claude", "grok"}

func isAgent(name string) bool { return name == "codex" || name == "claude" || name == "grok" }

//go:embed skills/lore/SKILL.md
var skill string

func setup(target string) error {
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	if target != "" && target != "all" && !isAgent(target) {
		return errors.New("choose codex, claude, grok or all")
	}
	for i, name := range agents {
		if target != "" && target != "all" && target != name {
			continue
		}
		dir := filepath.Join(home, []string{".agents", ".claude", ".grok"}[i], "skills", "lore")
		if err := os.MkdirAll(dir, 0755); err != nil {
			return err
		}
		file := filepath.Join(dir, "SKILL.md")
		body := strings.ReplaceAll(skill, "LORE_CLIENT", name)
		f, err := os.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0644)
		if os.IsExist(err) {
			data, err := os.ReadFile(file)
			if err != nil {
				return err
			}
			if string(data) != body {
				if err := upgradeSkill(file, name, string(data), body); err != nil {
					return err
				}
			}
		} else if err != nil {
			return err
		} else {
			_, err = f.WriteString(body)
			closeErr := f.Close()
			if err != nil {
				return err
			}
			if closeErr != nil {
				return closeErr
			}
		}
		trigger := "/lore"
		if i == 0 {
			trigger = "$lore"
		}
		fmt.Printf("%-8s  %s explain my last commit   %s\n", name, trigger, file)
	}
	fmt.Println("Open a new agent session inside your checkout.")
	return nil
}

// Recognize only the two unedited 0.3/0.4 templates. The installed
// files have the name of their local CLI substituted at setup time.
func upgradeSkill(file, name, old, body string) error {
	const previous = "618b3868fbf19db4fde1fafd7054fd06a13bb7326be14ebdb4b97fd56c0993c5"
	normalized := strings.Replace(old, "--agent "+name, "--agent LORE_CLIENT", 1)
	normalized = strings.Replace(normalized, "lessons in Ghostty.", "lessons in the terminal.", 1)
	info, err := os.Lstat(file)
	if err != nil {
		return err
	}
	if !info.Mode().IsRegular() || fmt.Sprintf("%x", sha256.Sum256([]byte(normalized))) != previous {
		return fmt.Errorf("kept differing skill %s. Move it aside to install Lore", file)
	}
	tmp, err := os.CreateTemp(filepath.Dir(file), ".lore-*.md")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	if err = tmp.Chmod(info.Mode().Perm()); err == nil {
		_, err = tmp.WriteString(body)
	}
	closeErr := tmp.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(tmp.Name(), file)
}

func invoke(ctx context.Context, agent, prompt string) ([]byte, error) {
	cwd, err := os.MkdirTemp("", "lore-turn-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(cwd)
	path, err := exec.LookPath(agent)
	if err != nil {
		return nil, fmt.Errorf("%s is missing from PATH. Switch agents or install its CLI", agent)
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Minute)
	defer cancel()
	var args []string
	output := filepath.Join(cwd, "answer.txt")
	switch agent {
	case "codex":
		args = []string{"exec"}
		if os.Getenv("LORE_CODEX_EFFORT") != "inherit" {
			args = append(args, "-c", `model_reasoning_effort="low"`)
		}
		args = append(args, "--sandbox", "read-only", "--ephemeral", "--skip-git-repo-check", "--color", "never", "-o", output, "-")
	case "claude":
		args = []string{"-p", "--output-format", "text", "--tools", "", "--strict-mcp-config"}
	case "grok":
		if err := os.WriteFile(filepath.Join(cwd, "lesson.txt"), []byte(prompt), 0600); err != nil {
			return nil, err
		}
		args = []string{"--no-auto-update", "--no-memory", "--no-subagents", "--disable-web-search", "--tools", "Read", "--output-format", "plain", "-p", "Read lesson.txt in this directory once and return the lesson JSON only."}
	default:
		return nil, errors.New("unknown agent")
	}
	c := exec.CommandContext(ctx, path, args...)
	c.Dir = cwd
	c.WaitDelay = time.Second
	if agent != "grok" {
		c.Stdin = strings.NewReader(prompt)
	}
	stdout := &limitedBuffer{limit: 512000}
	stderr := &limitedBuffer{limit: 2 << 20}
	c.Stdout = stdout
	c.Stderr = stderr
	err = c.Run()
	if ctx.Err() != nil {
		return nil, ctx.Err()
	}
	if err != nil {
		if bytes.Contains(stderr.buf.Bytes(), []byte("not_found_error")) || bytes.Contains(stdout.buf.Bytes(), []byte("not_found_error")) {
			return nil, fmt.Errorf("%s model unavailable. Update the CLI or choose a supported model", agent)
		}
		return nil, fmt.Errorf("%s failed. Check the CLI version, login and usage limits", agent)
	}
	if agent == "codex" {
		return os.ReadFile(output)
	}
	return stdout.buf.Bytes(), nil
}
func (s Store) ask(ctx context.Context, o Options, at *Cursor, status func(string)) error {
	status("Reading source")
	job, prompt, err := s.prepare(ctx, o, at, false)
	if err != nil {
		return err
	}
	status(fmt.Sprintf("Answering with %s   /   %d source lines", job.Agent, len(job.Evidence)))
	raw, err := invoke(ctx, job.Agent, prompt)
	if err != nil {
		return err
	}
	status("Checking references")
	lessons, err := validate(raw, job)
	if err != nil && len(raw) > 0 && len(raw) <= 80000 {
		status("Correcting the answer format")
		raw, err = invoke(ctx, job.Agent, prompt+"\nRepair this invalid plan. "+err.Error()+"\n"+string(raw))
		if err != nil {
			return err
		}
		lessons, err = validate(raw, job)
	}
	if err != nil {
		return err
	}
	status("Saving your answer")
	return s.commit(ctx, job, lessons)
}

// Only hand off to a desktop window in a local session.
func desktopViewer() bool {
	return os.Getenv("LORE_NO_OPEN") == "" && os.Getenv("SSH_CONNECTION") == "" && os.Getenv("SSH_TTY") == "" && !textOnlyTerminal()
}

func (s Store) launch() {
	if desktopViewer() && !s.viewing() {
		s.ghosttyWindow([]string{"open"})
	}
}

// Use argv throughout. Project paths and learner queries are never shell code.
// The explicit display flag prevents another handoff in the new process.
func (s Store) ghosttyWindow(command []string) bool {
	exe, err := os.Executable()
	if err != nil {
		return false
	}
	args := []string{"--title=Lore", "--window-width=118", "--window-height=38", "-e", "/usr/bin/env", "PATH=" + os.Getenv("PATH")}
	if home := os.Getenv("LORE_HOME"); home != "" {
		abs, _ := filepath.Abs(home)
		args = append(args, "LORE_HOME="+abs)
	}
	args = append(args, exe, "--graphics")
	args = append(args, command...)
	args = append(args, "--dir", s.Root)
	home, _ := os.UserHomeDir()
	for _, app := range []string{filepath.Join(home, "Applications/Ghostty.app"), "/Applications/Ghostty.app"} {
		if _, err := os.Stat(app); err == nil {
			return exec.Command("open", append([]string{"-na", app, "--args"}, args...)...).Run() == nil
		}
	}
	if os.Getenv("DISPLAY") != "" || os.Getenv("WAYLAND_DISPLAY") != "" {
		c := exec.Command("ghostty", args...)
		if c.Start() == nil {
			_ = c.Process.Release()
			return true
		}
	}
	return false
}

// Keep UI updates synchronized without blocking a child CLI on a slow terminal.
type progress struct {
	sync.Mutex
	message string
}

func (p *progress) set(m string) { p.Lock(); defer p.Unlock(); p.message = m }
func (p *progress) get() string  { p.Lock(); defer p.Unlock(); return p.message }
