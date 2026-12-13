import { execFileSync } from 'node:child_process';
import { readdirSync, lstatSync, readFileSync, openSync, readSync, closeSync } from 'node:fs';
import { join, extname, basename, relative, sep } from 'node:path';
import { sha1 } from './util.js';

export const LANGS = {
  '.js': ['JavaScript', 'js'], '.mjs': ['JavaScript', 'js'], '.cjs': ['JavaScript', 'js'], '.jsx': ['JavaScript', 'js'],
  '.ts': ['TypeScript', 'js'], '.tsx': ['TypeScript', 'js'], '.mts': ['TypeScript', 'js'], '.cts': ['TypeScript', 'js'],
  '.vue': ['Vue', 'js'], '.svelte': ['Svelte', 'js'], '.astro': ['Astro', 'js'],
  '.py': ['Python', 'py'], '.pyi': ['Python', 'py'], '.pyx': ['Cython', 'py'],
  '.go': ['Go', 'go'],
  '.rs': ['Rust', 'rs'],
  '.java': ['Java', 'jvm'], '.kt': ['Kotlin', 'jvm'], '.kts': ['Kotlin', 'jvm'], '.scala': ['Scala', 'jvm'], '.groovy': ['Groovy', 'jvm'],
  '.cs': ['C#', 'jvm'], '.fs': ['F#', 'ml'], '.vb': ['Visual Basic', 'other'],
  '.c': ['C', 'c'], '.h': ['C', 'c'], '.cc': ['C++', 'c'], '.cpp': ['C++', 'c'], '.cxx': ['C++', 'c'], '.hpp': ['C++', 'c'], '.hh': ['C++', 'c'], '.m': ['Objective-C', 'c'], '.mm': ['Objective-C', 'c'],
  '.zig': ['Zig', 'c'], '.cu': ['CUDA', 'c'],
  '.rb': ['Ruby', 'rb'], '.rake': ['Ruby', 'rb'],
  '.php': ['PHP', 'php'],
  '.swift': ['Swift', 'swift'],
  '.dart': ['Dart', 'jvm'],
  '.ex': ['Elixir', 'ex'], '.exs': ['Elixir', 'ex'], '.erl': ['Erlang', 'ex'],
  '.hs': ['Haskell', 'ml'], '.ml': ['OCaml', 'ml'], '.mli': ['OCaml', 'ml'], '.elm': ['Elm', 'ml'],
  '.clj': ['Clojure', 'lisp'], '.cljs': ['Clojure', 'lisp'], '.lisp': ['Lisp', 'lisp'], '.el': ['Emacs Lisp', 'lisp'], '.scm': ['Scheme', 'lisp'], '.rkt': ['Racket', 'lisp'],
  '.lua': ['Lua', 'lua'], '.pl': ['Perl', 'other'], '.pm': ['Perl', 'other'], '.r': ['R', 'other'], '.R': ['R', 'other'], '.jl': ['Julia', 'other'],
  '.nim': ['Nim', 'py'], '.cr': ['Crystal', 'rb'], '.v': ['V', 'go'], '.sol': ['Solidity', 'js'],
  '.sh': ['Shell', 'sh'], '.bash': ['Shell', 'sh'], '.zsh': ['Shell', 'sh'], '.fish': ['Shell', 'sh'], '.ps1': ['PowerShell', 'sh'],
  '.sql': ['SQL', 'sql'], '.graphql': ['GraphQL', 'data'], '.gql': ['GraphQL', 'data'], '.proto': ['Protobuf', 'data'],
  '.tf': ['Terraform', 'data'], '.hcl': ['HCL', 'data'], '.nix': ['Nix', 'data'],
  '.html': ['HTML', 'markup'], '.css': ['CSS', 'style'], '.scss': ['SCSS', 'style'], '.sass': ['Sass', 'style'], '.less': ['Less', 'style'],
  '.json': ['JSON', 'data'], '.yaml': ['YAML', 'data'], '.yml': ['YAML', 'data'], '.toml': ['TOML', 'data'], '.xml': ['XML', 'markup'],
  '.md': ['Markdown', 'doc'], '.mdx': ['MDX', 'doc'], '.rst': ['reStructuredText', 'doc'], '.txt': ['Text', 'doc'],
  '.gradle': ['Gradle', 'jvm'], '.cmake': ['CMake', 'data'],
};

const SPECIAL = {
  Dockerfile: ['Dockerfile', 'data'], Makefile: ['Makefile', 'sh'], Rakefile: ['Ruby', 'rb'], Gemfile: ['Ruby', 'rb'],
  Justfile: ['Just', 'sh'], Procfile: ['Procfile', 'data'], 'CMakeLists.txt': ['CMake', 'data'], Vagrantfile: ['Ruby', 'rb'],
};

export const CODE_FAMILIES = new Set(['js', 'py', 'go', 'rs', 'jvm', 'c', 'rb', 'php', 'swift', 'ex', 'ml', 'lisp', 'lua', 'other', 'sh', 'sql']);

const IGNORE_DIRS = new Set([
  '.git', 'node_modules', 'vendor', 'dist', 'build', 'out', 'target', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache',
  '__pycache__', '.venv', 'venv', 'env', '.tox', '.mypy_cache', '.pytest_cache', 'coverage', '.idea', '.vscode', '.lore',
  'bower_components', 'Pods', 'DerivedData', '.gradle', '.terraform', 'site-packages', '.eggs', 'third_party', '.yarn',
]);
const IGNORE_FILE = /(\.min\.(js|css)$|\.map$|\.lock$|-lock\.json$|\.lockb$|\.snap$|\.pb\.go$|_pb2\.py$|\.generated\.|\.d\.ts$)/;
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|svg|bmp|tiff?|pdf|zip|gz|tgz|bz2|xz|7z|rar|jar|war|class|o|a|so|dylib|dll|exe|bin|wasm|woff2?|ttf|otf|eot|mp[34]|mov|avi|webm|wav|ogg|flac|psd|sketch|fig|db|sqlite3?|pkl|npy|npz|h5|onnx|pt|ckpt|parquet)$/i;

const MAX_READ = 400_000;

// A folder written by `lore export` carries this marker. Its files are a copy of the course, not code,
// so they are never read as part of the repo (an export inside the repo would otherwise teach itself).
export const EXPORT_MARKER = '.lore-export';
function dropExports(paths) {
  const roots = paths.filter((p) => p === EXPORT_MARKER || p.endsWith('/' + EXPORT_MARKER)).map((p) => p.slice(0, -EXPORT_MARKER.length));
  if (!roots.length) return paths;
  return paths.filter((p) => !roots.some((r) => (r ? p.startsWith(r) : true)));
}

function gitFiles(root) {
  try {
    const out = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
      cwd: root, maxBuffer: 512 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
    });
    return out.toString('utf8').split('\0').filter(Boolean);
  } catch {
    return null;
  }
}

function walk(root) {
  const out = [];
  const stack = [''];
  while (stack.length) {
    const rel = stack.pop();
    let ents;
    try { ents = readdirSync(join(root, rel), { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.name.startsWith('.') && e.name !== '.github') { if (e.isDirectory()) continue; }
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!IGNORE_DIRS.has(e.name)) stack.push(p); }
      else if (e.isFile()) out.push(p);
    }
  }
  return out;
}

// A remote URL can carry credentials (https://user:token@host/...). Never keep them.
export function cleanRemote(url) {
  return String(url || '').replace(/^(https?:\/\/)[^@/]+@/i, '$1');
}

/** A browsable https URL for a remote (GitHub, GitLab, Bitbucket and the like), or null. */
export function webRemote(url) {
  const u = cleanRemote(url).trim();
  let m = u.match(/^git@([^:]+):(.+?)(?:\.git)?$/) || u.match(/^ssh:\/\/git@([^/:]+)(?::\d+)?\/(.+?)(?:\.git)?$/);
  if (m) return `https://${m[1]}/${m[2]}`;
  m = u.match(/^https?:\/\/([^/]+)\/(.+?)(?:\.git)?\/?$/);
  return m ? `https://${m[1]}/${m[2]}` : null;
}

export function gitInfo(root) {
  const run = (args) => {
    try { return execFileSync('git', args, { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return ''; }
  };
  const head = run(['rev-parse', 'HEAD']);
  if (!head) return null;
  return {
    head,
    short: head.slice(0, 7),
    branch: run(['rev-parse', '--abbrev-ref', 'HEAD']),
    subject: run(['log', '-1', '--format=%s']),
    date: run(['log', '-1', '--format=%cI']),
    remote: cleanRemote(run(['config', '--get', 'remote.origin.url'])),
    commits: Number(run(['rev-list', '--count', 'HEAD'])) || 0,
  };
}

export function langOf(path) {
  const b = basename(path);
  if (SPECIAL[b]) return SPECIAL[b];
  return LANGS[extname(path)] || LANGS[extname(path).toLowerCase()] || null;
}

function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

export function scan(root, { onProgress } = {}) {
  let paths = dropExports(gitFiles(root) || walk(root));
  paths = paths
    .map((p) => p.split(sep).join('/'))
    .filter((p) => !p.split('/').some((seg) => IGNORE_DIRS.has(seg)) && !IGNORE_FILE.test(p) && !BINARY_EXT.test(p));

  const files = [];
  let i = 0;
  for (const path of paths) {
    i++;
    if (onProgress && i % 200 === 0) onProgress(i, paths.length);
    const full = join(root, path);
    let st;
    try { st = lstatSync(full); } catch { continue; }
    if (!st.isFile()) continue;
    const lang = langOf(path);
    const f = { path, size: st.size, lang: lang ? lang[0] : 'Other', family: lang ? lang[1] : 'other', known: !!lang, loc: 0, hash: '', text: null };
    if (st.size <= MAX_READ) {
      let buf;
      try { buf = readFileSync(full); } catch { continue; }
      if (isBinary(buf)) continue;
      const text = buf.toString('utf8');
      f.hash = sha1(text).slice(0, 12);
      f.loc = text ? text.split('\n').length : 0;
      f.text = text;
    } else {
      const fd = openSync(full, 'r');
      const buf = Buffer.alloc(8000);
      readSync(fd, buf, 0, 8000, 0);
      closeSync(fd);
      if (isBinary(buf)) continue;
      f.hash = `${st.size}-${Math.round(st.mtimeMs)}`;
      f.loc = Math.round(st.size / 40);
      f.large = true;
    }
    files.push(f);
  }
  if (onProgress) onProgress(paths.length, paths.length);
  return files;
}

export function languageStats(files) {
  const by = new Map();
  for (const f of files) {
    if (!f.known || f.family === 'doc' || f.family === 'data' || f.family === 'markup') continue;
    const e = by.get(f.lang) || { lang: f.lang, family: f.family, files: 0, loc: 0 };
    e.files++; e.loc += f.loc;
    by.set(f.lang, e);
  }
  const total = [...by.values()].reduce((a, b) => a + b.loc, 0) || 1;
  return [...by.values()].sort((a, b) => b.loc - a.loc).map((e) => ({ ...e, share: e.loc / total }));
}

export function relTo(root, p) {
  return relative(root, p).split(sep).join('/');
}
