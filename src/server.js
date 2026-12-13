import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, createReadStream } from 'node:fs';
import { join, extname, normalize, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { registry, loadCourse, build, loreDir } from './pipeline.js';
import { readJSON } from './util.js';
import { buildIndex, snippet } from './search.js';
import { makeClient, detectProviders, CLOUD, listCloudModels, readCustomBase } from './llm.js';
import { getKey, setKey, deleteKey, mask } from './keys.js';
import { writeJSON, LORE_HOME } from './util.js';

const PREFS = () => join(LORE_HOME, 'prefs.json');
const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', 'web');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

function send(res, code, body, type = 'application/json') {
  res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
}

function readBody(req) {
  return new Promise((resolve) => {
    let d = '';
    req.on('data', (c) => { d += c; if (d.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(d || '{}')); } catch { resolve({}); } });
  });
}

function head(root) {
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; }
}

/**
 * Video jobs (`lore render`): the render page posts frames, encoded video and the soundtrack here.
 * Each job has an unguessable token; only this machine can reach the server.
 */
export const renderJobs = new Map();

export function startServer({ port = 4317, host = '127.0.0.1', onListen } = {}) {
  const indexes = new Map();
  const files = new Map();
  const busy = new Map();
  const clients = new Set();

  const projects = () => registry().projects.filter((p) => existsSync(join(p.root, '.lore', 'course.json')));
  const find = (id) => projects().find((p) => p.id === id);
  const getFiles = (p) => {
    const key = p.root + ':' + statSync(join(loreDir(p.root), 'index.json')).mtimeMs;
    if (!files.has(key)) files.set(key, readJSON(join(loreDir(p.root), 'index.json'), { files: [] }).files);
    return files.get(key);
  };
  const getIndex = (p, course) => {
    const key = p.root + ':' + course.updatedAt;
    if (!indexes.has(key)) indexes.set(key, buildIndex(p.root, course, getFiles(p)));
    return indexes.get(key);
  };

  const broadcast = (msg) => { for (const c of clients) c.write(`data: ${JSON.stringify(msg)}\n\n`); };
  const watched = new Map();
  const timer = setInterval(() => {
    for (const p of projects()) {
      const h = head(p.root);
      let m = 0;
      try { m = statSync(join(loreDir(p.root), 'course.json')).mtimeMs; } catch {}
      const prev = watched.get(p.id);
      if (prev && prev.m !== m && !busy.get(p.id)) broadcast({ type: 'course-updated', id: p.id });
      else if (prev && prev.h !== h && h) broadcast({ type: 'new-commits', id: p.id, head: h });
      watched.set(p.id, { h, m });
    }
  }, 4000);
  timer.unref();

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const path = decodeURIComponent(url.pathname);
    // The API only answers this app. Another website open in the same browser can't read keys, change the
    // writer or start builds: the Host must be this machine (no DNS rebinding), cross-site requests are refused,
    // and writes must be JSON (which a plain cross-site form can't send).
    if (path.startsWith('/api/')) {
      const hostOk = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.headers.host || '');
      const site = req.headers['sec-fetch-site'];
      const origin = req.headers.origin;
      const originOk = !origin || /^https?:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(origin);
      if (!hostOk || (site && site !== 'same-origin' && site !== 'none') || !originOk) return send(res, 403, { error: 'Requests from other sites are not allowed.' });
      if (req.method === 'POST' && !/^application\/json/i.test(req.headers['content-type'] || '')) return send(res, 415, { error: 'Send JSON.' });
    }
    if (path.startsWith('/render-sink/') && req.method === 'POST') {
      const hostOk = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(req.headers.host || '');
      const [, , token, ...rest] = path.split('/');
      const job = renderJobs.get(token);
      if (!hostOk || !job) return send(res, 404, { error: 'No such render job.' });
      const chunks = [];
      req.on('data', (d) => chunks.push(d));
      req.on('end', async () => {
        try { await job.receive(rest.join('/'), Buffer.concat(chunks)); send(res, 200, { ok: true }); } catch (e) { send(res, 500, { error: e.message }); }
      });
      return;
    }
    try {
      if (path === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(': hi\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (path === '/api/projects') {
        const list = projects().map((p) => {
          const c = loadCourse(p.root);
          return c && { id: c.id, name: c.name, description: c.description, root: c.root, updatedAt: c.updatedAt, lessons: c.lessons.length, minutes: Math.round(c.lessons.reduce((a, l) => a + l.duration, 0) / 60), languages: c.analysis.languages.slice(0, 3), totals: c.analysis.totals, git: c.analysis.git, model: c.config?.model, head: head(c.root) };
        }).filter(Boolean);
        return send(res, 200, list);
      }
      if (path === '/api/providers') return send(res, 200, await detectProviders());
      if (path === '/api/writers') {
        const found = await detectProviders();
        const prefs = readJSON(PREFS(), {});
        const local = found.filter((p) => p.local).map((p) => ({ id: p.id, name: p.name, base: p.base, kind: 'local', connected: true, models: p.models }));
        if (!local.some((p) => p.id === 'ollama')) local.unshift({ id: 'ollama', name: 'Ollama', kind: 'local', connected: false, models: [] });
        const cloud = Object.entries(CLOUD).map(([id, p]) => {
          const f = found.find((x) => x.id === id);
          const k = getKey(id, p.env);
          return { id, name: p.name, kind: 'cloud', connected: !!f?.running, keySource: k?.source || null, keyMask: k ? mask(k.key) : null, models: f?.models || [], error: f?.error || null, keyUrl: p.keyUrl, keyHint: p.keyHint, needsBase: id === 'custom', base: id === 'custom' ? readCustomBase() : null, fromEnv: !!p.env.find((n) => process.env[n]) };
        });
        return send(res, 200, { providers: [...local, ...cloud], last: { provider: prefs.provider || null, model: prefs.model || null } });
      }
      if (path === '/api/writers/connect' && req.method === 'POST') {
        const { provider, key, base } = await readBody(req);
        const p = CLOUD[provider];
        if (!p) return send(res, 400, { error: 'Unknown provider.' });
        const useKey = String(key || '').trim() || getKey(provider, p.env)?.key;
        if (!useKey) return send(res, 400, { error: 'Paste an API key first.' });
        const b = provider === 'custom' ? String(base || '').trim().replace(/\/$/, '') : p.base;
        if (provider === 'custom' && !/^https?:\/\//.test(b)) return send(res, 400, { error: 'The base URL needs to start with https://' });
        let models;
        try { models = await listCloudModels(provider, useKey, b); } catch (e) { return send(res, 400, { error: e.message }); }
        const where = key ? setKey(provider, useKey) : null;
        if (provider === 'custom') writeJSON(PREFS(), { ...readJSON(PREFS(), {}), customBase: b });
        return send(res, 200, { models, savedTo: where, keyMask: mask(useKey) });
      }
      if (path === '/api/writers/disconnect' && req.method === 'POST') {
        const { provider } = await readBody(req);
        if (!CLOUD[provider]) return send(res, 400, { error: 'Unknown provider.' });
        return send(res, 200, { removed: deleteKey(provider), stillInEnv: CLOUD[provider].env.find((n) => process.env[n]) || null });
      }
      const m = path.match(/^\/api\/projects\/([^/]+)(\/.*)?$/);
      if (m) {
        const p = find(m[1]);
        if (!p) return send(res, 404, { error: 'No course with that id. Run lore in the repo first.' });
        const course = loadCourse(p.root);
        const sub = m[2] || '';
        if (!sub) return send(res, 200, { ...course, head: head(p.root) });
        if (sub === '/files') return send(res, 200, getFiles(p).map(({ imports, ...f }) => ({ ...f, imports: imports.length })));
        if (sub === '/file') {
          const fp = url.searchParams.get('path') || '';
          const meta = getFiles(p).find((f) => f.path === fp);
          const full = normalize(join(p.root, fp));
          if (!meta || !full.startsWith(normalize(p.root))) return send(res, 404, { error: 'That file is not part of the indexed repo.' });
          return send(res, 200, { ...meta, text: readFileSync(full, 'utf8') });
        }
        if (sub.startsWith('/audio/')) {
          const name = sub.slice(7);
          if (!/^[a-f0-9]{16}\.(m4a|wav)$/.test(name)) return send(res, 404, { error: 'No such audio' });
          const fp = join(loreDir(p.root), 'audio', name);
          if (!existsSync(fp)) return send(res, 404, { error: 'No such audio' });
          const size = statSync(fp).size;
          const type = name.endsWith('.m4a') ? 'audio/mp4' : 'audio/wav';
          const range = req.headers.range && req.headers.range.match(/bytes=(\d*)-(\d*)/);
          if (range) {
            const start = range[1] ? Number(range[1]) : 0;
            const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
            res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${start}-${end}/${size}`, 'accept-ranges': 'bytes', 'content-length': end - start + 1, 'cache-control': 'max-age=31536000, immutable' });
            return createReadStream(fp, { start, end }).pipe(res);
          }
          res.writeHead(200, { 'content-type': type, 'content-length': size, 'accept-ranges': 'bytes', 'cache-control': 'max-age=31536000, immutable' });
          return createReadStream(fp).pipe(res);
        }
        if (sub === '/ask' && req.method === 'POST') {
          const { question, history = [] } = await readBody(req);
          if (!question?.trim()) return send(res, 400, { error: 'Ask a question about the code.' });
          const hits = getIndex(p, course).search(question, 8);
          const sources = hits.map((h) => {
            if (h.type === 'lesson') return { type: 'lesson', lesson: h.lesson, title: h.title };
            const sn = snippet(p.root, h.path, h.start, h.end, 24);
            return { type: h.type, path: h.path, title: h.title, start: sn?.start, end: sn?.end, lines: sn?.lines || [] };
          });
          const client = makeClient(course.config);
          if (client) {
            const ctx = sources.filter((s) => s.lines?.length).slice(0, 6).map((s, i) => `[${i + 1}] ${s.path}:${s.start}-${s.end}\n${s.lines.join('\n')}`).join('\n\n');
            const lessonCtx = sources.filter((s) => s.type === 'lesson').map((s) => course.lessons.find((l) => l.id === s.lesson)).filter(Boolean).slice(0, 2).map((l) => `Lesson "${l.title}": ${l.summary} ${l.transcript.slice(0, 800)}`).join('\n');
            try {
              const answer = await client.chat([
                { role: 'system', content: `You answer questions about the ${course.name} codebase for a new teammate. Use only the excerpts provided. Cite excerpts like [1]. Name real files and functions. If the excerpts don't answer it, say what to open next. Keep it under 180 words. Plain text with short paragraphs; code names in backticks.` },
                ...history.slice(-4).map((h) => ({ role: h.role, content: String(h.content).slice(0, 1500) })),
                { role: 'user', content: `Question: ${question}\n\nLessons:\n${lessonCtx}\n\nCode excerpts:\n${ctx}` },
              ], { maxTokens: 700 });
              const cited = sources.filter((s) => s.lines?.length).slice(0, 6);
              return send(res, 200, { mode: 'model', model: client.label, answer, sources: [...cited, ...sources.filter((s) => s.type === 'lesson')] });
            } catch (e) {
              return send(res, 200, { mode: 'search', note: `The local model did not respond (${e.message}). Showing the closest matches instead.`, sources });
            }
          }
          return send(res, 200, { mode: 'search', sources });
        }
        if (sub === '/writer' && req.method === 'POST') {
          const { provider, model, base, name } = await readBody(req);
          if (busy.get(p.id)) return send(res, 409, { error: 'An update is already running.' });
          const cfg = { ...course.config };
          if (!provider || provider === 'none') Object.assign(cfg, { provider: 'none', model: null, base: null, name: null });
          else {
            if (!model) return send(res, 400, { error: 'Choose a model.' });
            if (CLOUD[provider] && !getKey(provider, CLOUD[provider].env)) return send(res, 400, { error: `Connect ${CLOUD[provider].name} first.` });
            Object.assign(cfg, { provider, model, name: name || CLOUD[provider]?.name || provider, base: CLOUD[provider] ? (provider === 'custom' ? base || readCustomBase() : null) : base || null });
          }
          const full = loadCourse(p.root);
          if (!full.writer) full.writer = { provider: full.config?.provider || 'none', model: full.config?.model || null };
          full.config = cfg;
          writeJSON(join(loreDir(p.root), 'course.json'), full);
          try { watched.set(p.id, { h: head(p.root), m: statSync(join(loreDir(p.root), 'course.json')).mtimeMs }); } catch {}
          writeJSON(PREFS(), { ...readJSON(PREFS(), {}), provider: cfg.provider === 'none' ? null : cfg.provider, model: cfg.model });
          return send(res, 200, { config: cfg });
        }
        if (sub === '/refresh' && req.method === 'GET') {
          res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
          if (busy.get(p.id)) { res.write(`data: ${JSON.stringify({ type: 'error', message: 'An update is already running.' })}\n\n`); return res.end(); }
          busy.set(p.id, true);
          const full = url.searchParams.get('full') === '1';
          try {
            await build(p.root, { config: course.config, full, onEvent: (e) => {
              if (e.type === 'done') res.write(`data: ${JSON.stringify({ type: 'done', status: e.status, ms: e.ms })}\n\n`);
              else if (e.type !== 'progress' || e.i % 500 === 0) res.write(`data: ${JSON.stringify(e.type === 'analyzed' ? { type: 'analyzed' } : e)}\n\n`);
            } });
          } catch (e) {
            res.write(`data: ${JSON.stringify({ type: 'error', message: e.message })}\n\n`);
          } finally {
            busy.set(p.id, false);
            // This update was asked for here, so don't also announce it as a background update.
            try { watched.set(p.id, { h: head(p.root), m: statSync(join(loreDir(p.root), 'course.json')).mtimeMs }); } catch {}
            res.end();
          }
          return;
        }
        return send(res, 404, { error: 'Unknown endpoint' });
      }
      let fp = normalize(join(WEB, path === '/' ? 'index.html' : path));
      if (!fp.startsWith(WEB) || !existsSync(fp) || statSync(fp).isDirectory()) fp = join(WEB, 'index.html');
      return send(res, 200, readFileSync(fp), MIME[extname(fp)] || 'application/octet-stream');
    } catch (e) {
      return send(res, 500, { error: e.message });
    }
  });

  return new Promise((resolve, reject) => {
    const tryPort = (pt, n = 0) => {
      server.once('error', (e) => { if (e.code === 'EADDRINUSE' && n < 20) tryPort(pt + 1, n + 1); else reject(e); });
      server.listen(pt, host, () => { const real = server.address().port; const url = `http://${host === '0.0.0.0' ? 'localhost' : host}:${real}`; onListen?.(url); resolve({ server, url, port: real }); });
    };
    tryPort(port);
  });
}
