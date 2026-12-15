#!/bin/sh
# Download into a private temporary directory, even when run inside another repo.
# Keep the entry point last so a partial download cannot start installation.
install_lore() (
  set -eu
  ref=${LORE_REF:-main}
  work=$(mktemp -d "${TMPDIR:-/tmp}/lore.XXXXXXXX")
  trap 'rm -rf "$work"' EXIT
  trap 'exit 1' HUP INT TERM
  mkdir "$work/src"
  echo "Downloading kalalwan/lore ($ref)..."
  archive="$work/lore.tar.gz"
  if command -v gh >/dev/null 2>&1 && gh auth status --active --hostname github.com >/dev/null 2>&1; then
    gh api --hostname github.com "repos/kalalwan/lore/tarball/$ref" > "$archive"
  else
    curl -fsSL --retry 2 "https://github.com/kalalwan/lore/archive/$ref.tar.gz" -o "$archive" || {
      echo 'For a private checkout, sign in with gh auth login first.' >&2
      exit 1
    }
  fi
  tar -xzf "$archive" -C "$work/src" --strip-components=1
  cd "$work/src"
  GOWORK=off sh ./install.sh
)
install_lore

