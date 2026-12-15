package main

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"strings"
)

// Simple line-oriented terminals have neither cursor addressing nor raw keys.
// Reuse the same actions and lesson model, with explicit navigation commands.
func (m *Model) lineMode(ctx context.Context, in io.Reader, out io.Writer) error {
	m.opts.ASCII = true
	m.still = true
	scanner := bufio.NewScanner(in)
	for {
		if m.pending {
			fmt.Fprintln(out, "Asking "+m.opts.Agent+"...")
			m.finish(<-m.result)
		}
		if ctx.Err() != nil {
			return nil
		}
		// Print once per action. There is no alternate screen to clear or restore.
		frame := strings.Split(m.text(80, 100), "\r\n")
		for _, line := range frame[:len(frame)-1] {
			if strings.TrimSpace(line) != "" {
				fmt.Fprintln(out, strings.TrimRight(line, " "))
			}
		}
		if m.notice != "" {
			fmt.Fprintln(out, strings.TrimSpace(frame[len(frame)-1]))
		}
		editing := m.page == "compose" || m.page == "field"
		help := "Enter next | left | / ask | m menu | ? help | q quit"
		if editing {
			help = "Type a question | :tab scope | :ctrl+a agent | :ctrl+d examples | :esc back"
		}
		if m.page == "field" {
			help = "Enter a value or :esc to cancel"
		}
		if !editing && m.page != "read" {
			help = "up | down | Enter select | esc back"
		}
		fmt.Fprint(out, help+"\n> ")
		if !scanner.Scan() {
			if ctx.Err() != nil {
				return nil
			}
			return scanner.Err()
		}
		line := scanner.Text()
		key := strings.ToLower(strings.TrimSpace(line))
		if editing && line != "" && !strings.HasPrefix(line, ":") {
			// Typing a line fills the editor. Only an empty line confirms a send.
			if len([]rune(line)) > 1500 {
				m.notice = "Keep the input under 1500 characters."
				continue
			}
			m.setBuffer(clean(line))
			m.notice = "Press Enter to confirm or type a replacement."
			continue
		}
		key = strings.TrimPrefix(key, ":")
		if key == "" {
			key = "enter"
		}
		if m.key(ctx, key) {
			return nil
		}
	}
}
