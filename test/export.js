// lore export: a static site that works without the server, publishes nothing about the building
// machine, and is never read back in as part of the repo.
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';

process.env.LORE_HOME = mkdtempSync(join(tmpdir(), 'lore-home-'));
const { build } = await import('../src/pipeline.js');
const { exportCourse } = await import('../src/export.js');
const { cleanRemote, webRemote } = await import('../src/scan.js');

const root = mkdtempSync(join(tmpdir(), 'lore-export-'));
const git = (...a) => execFileSync('git', a, { cwd: root, stdio: 'ignore' });
mkdirSync(join(root, 'src'));
writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'tiny', description: 'A tiny server' }));
writeFileSync(join(root, 'src', 'server.js'), "import http from 'node:http';\nconst cache = new Map();\nexport function get(key) { return cache.get(key); }\nhttp.createServer((req, res) => res.end(get(req.url) || 'hi')).listen(3000);\n");
git('init', '-q'); git('add', '.'); git('-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
git('remote', 'add', 'origin', 'https://someone:secret-token@github.com/acme/tiny.git');

const { course } = await build(root, { config: { provider: 'none' } });
const out = join(root, 'site');
const r = exportCourse(root, out);
assert.ok(r.sourceFiles >= 2, 'source files are exported');
const html = readFileSync(join(out, 'index.html'), 'utf8');
assert.match(html, /window\.LORE_STATIC = \{"data":"data\/","course":"[^"]+"\}/, 'the app is switched to static mode');
const pub = readFileSync(join(out, 'data', course.id, 'course.json'), 'utf8');
assert.ok(!pub.includes(root), 'no local paths in the exported course');
assert.ok(!pub.includes('secret-token'), 'no credentials from the git remote');
assert.equal(JSON.parse(pub).exported.repoUrl, 'https://github.com/acme/tiny', 'links point at the repository host');
assert.ok(existsSync(join(out, 'data', course.id, 'src', 'src', 'server.js.json')), 'a source file is readable by path');
assert.ok(JSON.parse(readFileSync(join(out, 'data', course.id, 'search.json'), 'utf8')).docs.length > 3, 'search documents are exported');

// building again with the export inside the repo must not read the export as code
const again = await build(root, { config: { provider: 'none' } });
assert.ok(!again.course.analysis.totals || !JSON.stringify(readFileSync(join(root, '.lore', 'index.json'), 'utf8')).includes('site/app.js'), 'the export is not indexed');
// exporting over a folder that isn't an export is refused
const other = join(root, 'notes'); mkdirSync(other); writeFileSync(join(other, 'a.txt'), 'mine');
assert.throws(() => exportCourse(root, other), /not empty/, 'an unrelated folder is never emptied');
assert.equal(cleanRemote('https://u:p@host/x.git'), 'https://host/x.git');
assert.equal(webRemote('git@github.com:a/b.git'), 'https://github.com/a/b');
exportCourse(root, out, {source:false});
const withoutSource = name => JSON.parse(readFileSync(join(out,'data',course.id,name+'.json'),'utf8'));
assert.ok(withoutSource('course').lessons.every(l=>l.scenes.every(s=>!s.source)));
assert.ok(withoutSource('search').docs.every(d=>d.type!=='chunk'));
console.log('ok · export');

// the command itself starts (every module it imports loads)
const cli = (...a) => execFileSync(process.execPath, [new URL('../bin/lore.js', import.meta.url).pathname, ...a], { encoding: 'utf8', env: { ...process.env } });
assert.match(cli('--version'), /^lore \d+\.\d+\.\d+/, 'lore --version works');
assert.match(cli('--help'), /lore export/, 'lore --help lists the commands');
console.log('ok · cli');
