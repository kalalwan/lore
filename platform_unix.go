//go:build !windows

package main

import (
	"golang.org/x/sys/unix"
	"os"
	"os/signal"
	"syscall"
)

func lockExclusive(f *os.File) error {
	return syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
}
func screenSize() (int, int, float64) {
	ws, err := unix.IoctlGetWinsize(int(os.Stdout.Fd()), unix.TIOCGWINSZ)
	if err != nil || ws.Col == 0 || ws.Row == 0 {
		return 96, 30, .5
	}
	ratio := .5
	if ws.Xpixel > 0 && ws.Ypixel > 0 {
		ratio = float64(ws.Xpixel) * float64(ws.Row) / (float64(ws.Ypixel) * float64(ws.Col))
	}
	return int(ws.Col), int(ws.Row), ratio
}
func watchResize(ch chan os.Signal) func() {
	signal.Notify(ch, syscall.SIGWINCH)
	return func() { signal.Stop(ch) }
}
func enableOutput() (func(), error) { return func() {}, nil }
