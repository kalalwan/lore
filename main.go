package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"

	"golang.org/x/term"
)

const usage = `lore    Learn from the checkout in front of you.

  lore                              Ask a question or resume a lesson
  lore setup [codex|claude|grok]    Install personal agent skills
  lore ask "Why?" --agent codex     Teach a question directly
  lore ask --follow "Simpler?"      Continue from the current slide
  lore open                         Resume your place
  lore demo [--lesson lemonade]     Explore offline lessons
  lore forget                       Clear local history for this checkout

Scopes    --path src/player   --changes   --last   --pr 42   --base origin/main
Display   --ascii   --text   --graphics   --still   --no-open   --dir /path/to/project
Skills    lore brief --agent codex --question "..."   •   lore publish ID < plan.json
`

type Options struct {
	Command, Dir, Mode, Target, Path, Agent, Question, Lesson string
	ASCII, Text, Graphics, Still, NoOpen, Follow, Rescope     bool
	Args                                                      []string
}

func parse(args []string) (Options, error) {
	o := Options{Dir: "."}
	for len(args) > 0 {
		a := args[0]
		args = args[1:]
		switch a {
		case "--help", "-h":
			o.Command = "help"
			return o, nil
		case "--version", "-v":
			o.Command = "version"
			return o, nil
		case "--ascii":
			o.ASCII = true
			o.Text = true
		case "--text":
			o.Text = true
		case "--still":
			o.Still = true
		case "--graphics":
			o.Graphics = true
		case "--follow":
			o.Follow = true
		case "--no-open":
			o.NoOpen = true
		case "--last", "--changes", "--pr", "--base":
			if o.Mode != "" {
				return o, errors.New("choose one of --changes, --last, --pr or --base")
			}
			o.Mode = a[2:]
			if a == "--pr" || a == "--base" {
				if len(args) == 0 || strings.HasPrefix(args[0], "--") {
					return o, fmt.Errorf("%s needs a value", a)
				}
				o.Target = args[0]
				args = args[1:]
			}
		case "--agent", "--dir", "--path", "--question", "--lesson":
			if len(args) == 0 || strings.HasPrefix(args[0], "--") {
				return o, fmt.Errorf("%s needs a value", a)
			}
			key := map[string]*string{"--agent": &o.Agent, "--dir": &o.Dir, "--path": &o.Path, "--question": &o.Question, "--lesson": &o.Lesson}
			*key[a] = args[0]
			args = args[1:]
		default:
			if strings.HasPrefix(a, "-") {
				return o, fmt.Errorf("unknown flag %s", a)
			}
			if o.Command == "" {
				o.Command = a
			} else {
				o.Args = append(o.Args, a)
			}
		}
	}
	if o.Text && o.Graphics {
		return o, errors.New("choose either text or graphics")
	}
	if o.Follow && (o.Path != "" || o.Mode != "") {
		return o, errors.New("--follow uses the current scope")
	}
	if o.Agent != "" && !isAgent(o.Agent) {
		return o, errors.New("choose codex, claude or grok")
	}
	if o.Question == "" {
		o.Question = strings.Join(o.Args, " ")
	}
	return o, nil
}
func (s Store) viewLock() (*os.File, error) {
	if err := os.MkdirAll(s.Dir, 0700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(filepath.Join(s.Dir, "viewer.lock"), os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = lockExclusive(f); err != nil {
		f.Close()
		return nil, err
	}
	return f, nil
}
func (s Store) viewing() bool {
	f, err := s.viewLock()
	if err != nil {
		return true
	}
	f.Close()
	return false
}
func (s Store) publish(ctx context.Context, id string, r io.Reader) error {
	var job Job
	if err := s.read("request", &job); err != nil || job.ID != id || len(job.Evidence) == 0 {
		return errors.New("missing or superseded request. Run lore brief again")
	}
	data, err := io.ReadAll(io.LimitReader(r, 140001))
	if err != nil {
		return err
	}
	ls, err := validate(data, job)
	if err != nil {
		return err
	}
	return s.commit(ctx, job, ls)
}
func demoUnits() []Unit {
	var ls []Lesson
	if err := json.Unmarshal(examples, &ls); err != nil {
		panic(err)
	}
	return units([]Turn{{ID: "sample", Lessons: ls, Agent: "offline", Scope: Scope{Label: "Field guide"}}})
}
func chooseAgent(h []Turn) string {
	if len(h) > 0 && isAgent(h[len(h)-1].Agent) {
		return h[len(h)-1].Agent
	}
	for _, a := range agents {
		if _, err := exec.LookPath(a); err == nil {
			return a
		}
	}
	return agents[0]
}
func run(ctx context.Context, o Options) error {
	switch o.Command {
	case "help":
		fmt.Print(usage)
		return nil
	case "version":
		fmt.Println("lore 0.5.0")
		return nil
	case "setup":
		if len(o.Args) > 0 {
			return setup(o.Args[0])
		}
		return setup(o.Agent)
	}
	root, err := repository(o.Dir)
	if err != nil {
		return err
	}
	s := store(root)
	interactive := term.IsTerminal(int(os.Stdin.Fd())) && term.IsTerminal(int(os.Stdout.Fd()))
	if interactive && !o.NoOpen && !o.Text && !o.Graphics && !images() && desktopViewer() {
		switch o.Command {
		case "", "start", "open", "demo", "ask":
			if s.ghosttyWindow(os.Args[1:]) {
				return nil
			}
		}
	}
	switch o.Command {
	case "forget":
		if s.viewing() {
			return errors.New("close the viewer before clearing this checkout")
		}
		for _, file := range []string{"history.json", "position.json", "request.json", "viewer.json"} {
			if err := os.Remove(filepath.Join(s.Dir, file)); err != nil && !os.IsNotExist(err) {
				return err
			}
		}
		fmt.Println("Cleared local study history for this checkout.")
		return nil
	case "brief":
		job, prompt, err := s.prepare(ctx, o, nil, true)
		if err != nil {
			return err
		}
		if err = s.save("request", job); err != nil {
			return err
		}
		fmt.Printf("Request %s · publish with lore publish %s (JSON on stdin).\n%s\n", job.ID, job.ID, prompt)
		return nil
	case "publish":
		if len(o.Args) != 1 || term.IsTerminal(int(os.Stdin.Fd())) {
			return errors.New("use lore publish ID with JSON on standard input")
		}
		if err = s.publish(ctx, o.Args[0], os.Stdin); err != nil {
			return err
		}
		fmt.Println("Published. Run lore open from this checkout to resume.")
		if !o.NoOpen {
			s.launch()
		}
		return nil
	case "ask":
		if !interactive || o.NoOpen {
			err = s.ask(ctx, o, nil, func(status string) { fmt.Fprintln(os.Stderr, status) })
			if err != nil {
				return err
			}
			if o.NoOpen {
				fmt.Println("Ready. Run lore open to study.")
				return nil
			}
			o.Command = "open"
		}
	case "", "start", "open", "demo":
	default:
		return fmt.Errorf("unknown command %q. See lore --help", o.Command)
	}
	h, err := s.history()
	if err != nil {
		return err
	}
	if (o.Command == "open" || o.Follow) && len(h) == 0 {
		return errors.New("no saved lessons yet. Start with lore or lore demo")
	}
	m := newModel(s, h, o)
	if o.Command == "demo" {
		m.demo()
		if o.Lesson != "" {
			found := false
			for i, l := range m.units {
				if l.ID == o.Lesson || l.ID == "guided-"+o.Lesson {
					m.unit = i
					found = true
					break
				}
			}
			if !found {
				return errors.New("unknown lesson. Try lemonade, repeat, two-spaces, vertigo, key or mix")
			}
		}
	}
	if !interactive {
		if len(m.units) == 0 {
			fmt.Print(usage)
			return nil
		}
		for i, u := range m.units {
			if (o.Lesson != "" && i != m.unit) || (o.Command == "open" && u.Turn.ID != version(h)) {
				continue
			}
			fmt.Println(m.display(clean(u.Title)))
			for _, slide := range u.Slides {
				if slide.Type == "answer" {
					fmt.Println("\n" + m.display(slide.Title) + "\n" + m.display(slide.Caption))
					if detail := description(slide, -1); detail != "" {
						fmt.Println(m.display(detail))
					}
					continue
				}
				if o.ASCII {
					fmt.Println("\n" + ascii(clean(slide.Title)))
					if len(slide.Frames) > 0 {
						fmt.Println(ascii(description(slide, -1)))
					}
					for _, line := range diagramLines(slide, 72, 0, -1, slide.To, 1) {
						fmt.Println("  " + ascii(strings.TrimRight(line, " ")))
					}
					fmt.Println(ascii(clean(slide.Caption)))
				} else {
					fmt.Printf("  %s\n  %s\n  %s\n", clean(slide.Title), clean(description(slide, -1)), clean(slide.Caption))
				}
			}
		}
		return nil
	}
	return terminal(ctx, m, o)
}
func main() {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM, syscall.SIGHUP)
	o, err := parse(os.Args[1:])
	if err == nil {
		err = run(ctx, o)
	}
	cancel()
	if err != nil {
		fmt.Fprintln(os.Stderr, "lore · "+clean(err.Error()))
		os.Exit(1)
	}
}
