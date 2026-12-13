// Export a course as a static site: the same web app, reading JSON files instead of the local server.
//
// The result is a folder that any static host can serve (GitHub Pages, Netlify, S3, an intranet share),
// so new teammates watch the course in a browser without installing anything. It is read-only: the
// lessons, voice, checks, map, code view and search all work; building, updating and changing the
// writer stay with whoever runs lore on the repo (or a CI job).
//
// Layout of the output:
//   index.html, app.js, ...          the web app, unchanged except for one line that turns on static mode
//   data/projects.json               the course list (one course)
//   data/<id>/course.json            the course, without anything that points at the building machine
//   data/<id>/files.json             the file index (for the code view and the map)
//   data/<id>/src/<path>.json        source files, unless --no-source
//   data/<id>/search.json            the search documents (search runs in the browser)
//   data/<id>/audio/<hash>.m4a       recorded narration
import { createServer } from 'node:http';
import { extname, normalize } from 'node:path';
import { readFileSync, writeFileSync, existsSync, mkdirSync, cpSync, readdirSync, statSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadCourse, loreDir } from './pipeline.js';
import { buildIndex } from './search.js';
import { readJSON } from './util.js';
import { webRemote } from './scan.js';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const MAX_FILE = 400 * 1024;       // skip single source files larger than this
const MAX_SOURCE = 40 * 1024 ** 2; // and stop adding source past this total

const write = (p, data) => { mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, typeof data === 'string' ? data : JSON.stringify(data)); };
const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);

/** A copy of the course that is safe to publish: no local paths, no writer endpoints. */
function publicCourse(course, { source, repoUrl }) {
  const c = structuredClone(course);
  delete c.root;
  if (c.analysis) delete c.analysis.root;
  if (c.config) c.config = { provider: c.config.provider, model: c.config.model, name: c.config.name, voice: c.config.voice };
  if (c.writer) c.writer = { provider: c.writer.provider, model: c.writer.model };
  c.head = c.analysis?.git?.short || null;
  if (!source) {
    for (const l of c.lessons) for (const s of [...l.scenes,...(l.story?.scenes || [])]) {
      delete s.source;
      if (s.kind === 'code') s.data.lines = [];
    }
  }
  c.exported = { at: new Date().toISOString(), source, repoUrl };
  return c;
}

/**
 * Export the course in `root` to `out`. Options: `source` (include source files, default true),
 * `clean` (empty `out` first). Returns { out, files, bytes, audio, sourceFiles, skipped }.
 */
export function exportCourse(root, out, { source = true, clean = true, onEvent = () => {} } = {}) {
  const course = loadCourse(root);
  if (!course) throw new Error('There is no course here yet. Run lore build first.');
  if (clean && existsSync(out)) {
    // only empty a folder that is clearly an earlier export (or empty), never someone's directory
    const entries = readdirSync(out);
    if (entries.length && !existsSync(join(out, '.lore-export')) && !existsSync(join(out, 'data', 'projects.json'))) throw new Error(`${out} is not empty and does not look like a lore export. Pick an empty folder.`);
    for (const e of entries) rmSync(join(out, e), { recursive: true, force: true });
  }
  mkdirSync(out, { recursive: true });
  const id = course.id;
  const repoUrl = webRemote(course.analysis?.git?.remote);
  const stats = { files: 0, bytes: 0, audio: 0, sourceFiles: 0, skipped: 0 };
  const put = (rel, data) => { const p = join(out, rel); write(p, data); stats.files++; stats.bytes += statSync(p).size; };

  // the app
  cpSync(WEB, out, { recursive: true });
  // the render page drives `lore render` against the local server; a static site has no use for it
  for (const f of ['render.html', 'render.js']) rmSync(join(out, f), { force: true });
  for (const f of readdirSync(out, { recursive: true })) { const p = join(out, f); if (statSync(p).isFile()) { stats.files++; stats.bytes += statSync(p).size; } }
  const html = readFileSync(join(WEB, 'index.html'), 'utf8')
    .replace('<title>lore</title>', `<title>${esc(course.name)} · lore</title>`)
    .replace('<script type="module" src="app.js"></script>', `<script>window.LORE_STATIC = ${JSON.stringify({ data: 'data/', course: id })};</script>\n<script type="module" src="app.js"></script>`);
  if (!html.includes('LORE_STATIC')) throw new Error('web/index.html changed: the app script tag was not found.');
  write(join(out, 'index.html'), html);
  // GitHub Pages runs Jekyll by default, which hides folders starting with _ and is not needed here
  write(join(out, '.nojekyll'), '');
  // marks the folder as an export, so lore never reads it as part of the repo (see scan.js)
  write(join(out, '.lore-export'), 'This folder was written by lore export. It is a copy of a course, not source code.\n');

  // the course
  onEvent({ type: 'phase', phase: 'course' });
  const pub = publicCourse(course, { source, repoUrl });
  const minutes = Math.round(course.lessons.reduce((a, l) => a + (l.duration || 0), 0) / 60);
  put('data/projects.json', [{ id, name: course.name, description: course.description, updatedAt: course.updatedAt, lessons: course.lessons.length, minutes, languages: course.analysis.languages.slice(0, 3), totals: course.analysis.totals, git: { short: course.analysis.git?.short || null }, head: pub.head }]);
  put(`data/${id}/course.json`, pub);

  // the file index
  const files = readJSON(join(loreDir(root), 'index.json'), { files: [] }).files;
  put(`data/${id}/files.json`, files.map(({ imports, ...f }) => ({ ...f, imports: (imports || []).length })));

  // source files
  if (source) {
    onEvent({ type: 'phase', phase: 'source' });
    let total = 0;
    for (const f of files) {
      const full = join(root, f.path);
      let size;
      try { size = statSync(full).size; } catch { continue; }
      if (size > MAX_FILE || total + size > MAX_SOURCE || f.binary) { stats.skipped++; continue; }
      let text;
      try { text = readFileSync(full, 'utf8'); } catch { stats.skipped++; continue; }
      if (text.includes('\u0000')) { stats.skipped++; continue; }
      const { imports, ...meta } = f;
      put(`data/${id}/src/${f.path}.json`, { ...meta, imports: (imports || []).length, text });
      total += size;
      stats.sourceFiles++;
    }
  }

  // search: the documents, without the term counts (the browser rebuilds those)
  onEvent({ type: 'phase', phase: 'search' });
  const idx = buildIndex(root, course, files);
  const docs = idx.docs.filter(d => source || d.type !== 'chunk').map(({ tf, len, ...d }) => {
    if (d.type === 'chunk') {
      // a chunk's text is its path and its lines: ship the lines, so search results can show them
      const lines = d.text.slice(d.path.length + 1).split('\n');
      return { type: d.type, path: d.path, start: d.start, end: d.end, title: d.title, boost: d.boost, lines };
    }
    return d;
  });
  put(`data/${id}/search.json`, { docs });

  // audio
  onEvent({ type: 'phase', phase: 'audio' });
  const audioDir = join(loreDir(root), 'audio');
  const used = new Set();
  for (const l of course.lessons) for (const s of [...l.scenes, ...(l.story?.scenes || [])]) if (s.audio?.file) used.add(s.audio.file);
  for (const name of used) {
    const from = join(audioDir, name);
    if (!existsSync(from)) continue;
    mkdirSync(join(out, 'data', id, 'audio'), { recursive: true });
    cpSync(from, join(out, 'data', id, 'audio', name));
    stats.files++; stats.bytes += statSync(from).size; stats.audio++;
  }
  return { out, ...stats };
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };

/** Serve an exported folder the way a static host would (no API), to check it before publishing. */
export function previewSite(dir, port = 4318) {
  const root = normalize(dir);
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let fp = normalize(join(root, path === '/' ? 'index.html' : path));
    if (!fp.startsWith(root) || !existsSync(fp) || statSync(fp).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    const size = statSync(fp).size;
    const range = req.headers.range && req.headers.range.match(/bytes=(\d*)-(\d*)/);
    const type = MIME[extname(fp)] || 'application/octet-stream';
    if (range) {
      const start = range[1] ? Number(range[1]) : 0, end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
      res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1 });
      return res.end(readFileSync(fp).subarray(start, end + 1));
    }
    res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes' });
    res.end(readFileSync(fp));
  });
  return new Promise((resolve, reject) => {
    const tryPort = (p, n = 0) => {
      server.once('error', (e) => (e.code === 'EADDRINUSE' && n < 20 ? tryPort(p + 1, n + 1) : reject(e)));
      server.listen(p, '127.0.0.1', () => resolve(`http://127.0.0.1:${p}`));
    };
    tryPort(port);
  });
}
