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
  curl -fsSL --retry 2 "https://github.com/kalalwan/lore/archive/$ref.tar.gz" -o "$archive"
  tar -xzf "$archive" -C "$work/src" --strip-components=1
  cd "$work/src"
  GOWORK=off sh ./install.sh
)
install_lore
