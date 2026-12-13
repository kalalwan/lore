import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join, basename } from 'node:path';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const wrap = (a, b) => (s) => (useColor ? `\x1b[${a}m${s}\x1b[${b}m` : String(s));
export const c = {
  bold: wrap(1, 22),
  dim: wrap(2, 22),
  italic: wrap(3, 23),
  under: wrap(4, 24),
  inverse: wrap(7, 27),
  strike: wrap(9, 29),
  red: wrap(31, 39),
  green: wrap(32, 39),
  yellow: wrap(33, 39),
  blue: wrap(34, 39),
  magenta: wrap(35, 39),
  cyan: wrap(36, 39),
  gray: wrap(90, 39),
  hl: (s) => (useColor ? `\x1b[38;2;27;36;51m\x1b[48;2;242;193;78m${s}\x1b[0m` : String(s)),
};

/** An error the person can fix: shown as a plain message, without a stack trace. */
export class LoreError extends Error {}

export const sha1 = (s) => createHash('sha1').update(s).digest('hex');
export const shortHash = (s) => sha1(s).slice(0, 10);

export const LORE_HOME = process.env.LORE_HOME || join(homedir(), '.lore');
export const REGISTRY = join(LORE_HOME, 'registry.json');

export function ensureDir(d) {
  if (!existsSync(d)) mkdirSync(d, { recursive: true });
  return d;
}

export function readJSON(p, fallback = null) {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return fallback;
  }
}

export function writeJSON(p, data) {
  writeFileSync(p, JSON.stringify(data, null, 2));
}

export function slug(s) {
  return String(s)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'x';
}

export function projectId(root) {
  return `${slug(basename(root))}-${shortHash(root).slice(0, 6)}`;
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function truncate(s, n) {
  s = String(s ?? '');
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function humanize(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_\-.]+/g, ' ')
    .trim()
    .toLowerCase();
}

export function plural(n, word, pl) {
  return `${n.toLocaleString('en-US')} ${n === 1 ? word : pl || word + 's'}`;
}

export function listJoin(arr, conj = 'and') {
  const a = arr.filter(Boolean);
  if (a.length <= 1) return a.join('');
  if (a.length === 2) return `${a[0]} ${conj} ${a[1]}`;
  return `${a.slice(0, -1).join(', ')}, ${conj} ${a[a.length - 1]}`;
}

export function wordsDuration(text, min = 4) {
  const words = String(text || '').split(/\s+/).filter(Boolean).length;
  return Math.max(min, Math.round((words / 2.5 + 1.2) * 10) / 10);
}

export function seeded(seed) {
  let h = 2166136261 >>> 0;
  for (const ch of String(seed)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h += 0x6d2b79f5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(arr, rnd) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
