// End-to-end check: build a course for a tiny repo, change it, and confirm only the affected lesson updates.
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

process.env.LORE_HOME = mkdtempSync(join(tmpdir(), 'lore-home-'));
const { build } = await import('../src/pipeline.js');

const root = mkdtempSync(join(tmpdir(), 'lore-repo-'));
mkdirSync(join(root, 'src', 'cache'), { recursive: true });
mkdirSync(join(root, 'src', 'server'), { recursive: true });
writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'tiny', description: 'A tiny server with a cache, used to test lore.', scripts: { start: 'node src/server/index.js', test: 'node --test' } }));
writeFileSync(join(root, 'README.md'), '# tiny\n\nTiny is a small HTTP server that caches responses so repeated requests are fast.\n');
writeFileSync(join(root, 'src', 'cache', 'lru.js'), `const maxSize = 100;\n\n/** Keeps the most recently used entries and evicts the oldest. */\nexport class LRUCache {\n  constructor(size = maxSize) { this.size = size; this.map = new Map(); }\n  /** Returns a cached value, or undefined on a miss. */\n  get(key) {\n    if (!this.map.has(key)) return undefined;\n    const v = this.map.get(key);\n    this.map.delete(key);\n    this.map.set(key, v);\n    return v;\n  }\n  set(key, value) {\n    this.map.set(key, value);\n    if (this.map.size > this.size) this.map.delete(this.map.keys().next().value);\n  }\n}\n`);
writeFileSync(join(root, 'src', 'server', 'index.js'), `import http from 'node:http';\nimport { LRUCache } from '../cache/lru.js';\n\nconst cache = new LRUCache();\n\n/** Handles one request, answering from the cache when possible. */\nexport function handle(req, res) {\n  const hit = cache.get(req.url);\n  if (hit) return res.end(hit);\n  const body = 'hello ' + req.url;\n  cache.set(req.url, body);\n  res.end(body);\n}\n\nhttp.createServer(handle).listen(3000);\n`);
const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
git('init', '-q'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'add', '.'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');

const first = await build(root, { config: { provider: 'none' } });
const ids = first.course.lessons.map((l) => l.id);
assert.ok(ids.includes('overview') && ids.includes('setup'), 'overview and setup lessons exist');
assert.ok(ids.includes('concept-cache'), 'the cache mechanism is detected');
const cache = first.course.lessons.find((l) => l.id === 'concept-cache');
assert.equal(cache.concept.params.maxSize, 100, 'cache size is read from the code');

writeFileSync(join(root, 'src', 'cache', 'lru.js'), (await import('node:fs')).readFileSync(join(root, 'src', 'cache', 'lru.js'), 'utf8').replace('maxSize = 100', 'maxSize = 500'));
git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qam', 'bigger cache');
const second = await build(root, { config: { provider: 'none' } });
assert.ok(second.status.updated.includes('concept-cache'), 'cache lesson updated');
const changed = second.course.lessons.find((l) => l.id === 'concept-cache').change.text;
assert.match(changed, /maxSize 100 → 500/, 'change note names the parameter');
assert.ok(second.status.kept.includes('setup'), 'unrelated lessons are kept');

const third = await build(root, { config: { provider: 'none' } });
assert.equal(third.status.updated.length + third.status.added.length, 0, 'no changes means no rebuilds');
console.log(`ok · ${ids.length} lessons · updated after change: ${second.status.updated.join(', ')}`);
