package main

import (
	"golang.org/x/sys/windows"
	"golang.org/x/term"
	"os"
)

func lockExclusive(f *os.File) error {
	return windows.LockFileEx(windows.Handle(f.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, &windows.Overlapped{})
}
func screenSize() (int, int, float64) {
	w, h, err := term.GetSize(int(os.Stdout.Fd()))
	if err != nil || w <= 0 || h <= 0 {
		return 96, 30, .5
	}
	return w, h, .5
}

// Windows has no SIGWINCH. Sample console dimensions on the history tick.
func watchResize(chan os.Signal) func() { return func() {} }
func enableOutput() (func(), error) {
	handle := windows.Handle(os.Stdout.Fd())
	var old uint32
	if err := windows.GetConsoleMode(handle, &old); err != nil {
		return nil, err
	}
	if err := windows.SetConsoleMode(handle, old|windows.ENABLE_VIRTUAL_TERMINAL_PROCESSING|windows.ENABLE_PROCESSED_OUTPUT); err != nil {
		return nil, err
	}
	return func() { windows.SetConsoleMode(handle, old) }, nil
}
