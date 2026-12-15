#!/bin/sh
# Build one self-contained executable. The Go toolchain is only needed at build time.
set -eu
cd "$(dirname "$0")"
dest=${LORE_BIN_DIR:-"$HOME/.local/bin"}
# Prefer a user bin directory that is already visible to the invoking shell.
if [ -z "${LORE_BIN_DIR:-}" ]; then
  for candidate in "$HOME/.local/bin" "$HOME/bin"; do
    case ":$PATH:" in *":$candidate:"*) dest=$candidate; break ;; esac
  done
fi
mkdir -p "$dest"
dest=$(cd "$dest" && pwd)
if [ -L "$dest/lore" ]; then
  echo "Refusing to replace a symlink at $dest/lore. Choose LORE_BIN_DIR." >&2
  exit 1
fi
if command -v go >/dev/null 2>&1; then
  builder=go
else
  version=go1.27.5
  case "$(uname -s)-$(uname -m)" in
    Darwin-arm64) platform=darwin-arm64; checksum=fc3e42ad253316ca380b8c79650e5949a2070035240bcba14020400eef19d2b0 ;;
    Darwin-x86_64) platform=darwin-amd64; checksum=830cfc7aa9cac957f03908131bee2a0e0e5d5b22f1596e2b5dcdd8740e1ee597 ;;
    Linux-aarch64|Linux-arm64) platform=linux-arm64; checksum=6646f0fca41f88090aef3ebbfc2b93a80b33c329f16f8a140302809eea0ebbdb ;;
    Linux-x86_64) platform=linux-amd64; checksum=174b28eaedab04ef98bf14ee72d24122d14f66fcde618c76028b61d9f88fff91 ;;
    *) echo "Install Go 1.24+ and retry." >&2; exit 1 ;;
  esac
  cache="${XDG_CACHE_HOME:-$HOME/.cache}/lore/$version.$platform"
  builder="$cache/go/bin/go"
  if [ ! -x "$builder" ]; then
    echo "Downloading the Go compiler into $cache for local builds."
    mkdir -p "$cache"
    archive=$(mktemp "$cache/archive.XXXXXXXX")
    curl -fsSL --retry 2 "https://go.dev/dl/$version.$platform.tar.gz" -o "$archive"
    if command -v sha256sum >/dev/null 2>&1; then
      actual=$(sha256sum "$archive" | cut -d' ' -f1)
    else
      actual=$(shasum -a 256 "$archive" | cut -d' ' -f1)
    fi
    [ "$actual" = "$checksum" ] || { echo 'Compiler checksum mismatch.' >&2; exit 1; }
    tar -xzf "$archive" -C "$cache"
    unlink "$archive"
  fi
fi
# Stage on the same filesystem so an interrupted update keeps the previous binary.
stage=$(mktemp -d "$dest/.lore.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
trap 'exit 1' HUP INT TERM
CGO_ENABLED=0 "$builder" build -trimpath -mod=readonly -ldflags='-s -w' -o "$stage/lore" .
mv -f "$stage/lore" "$dest/lore"
echo "Installed $dest/lore"
case ":$PATH:" in
  *":$dest:"*) echo "Run lore in your project. Try lore demo for offline examples." ;;
  *) echo "Run $dest/lore in your project."
     printf 'To also use the short command, add this to your shell profile:\n  export PATH="%s:$PATH"\n' "$dest" ;;
esac
