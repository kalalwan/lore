// API keys for cloud model providers. Never written into a course, a repo, or a log.
//
// Where a key comes from, first match wins:
//   1. an environment variable (ANTHROPIC_API_KEY, OPENAI_API_KEY, ...)
//   2. the macOS Keychain, under the service "lore.<provider>" (saved by `lore connect` on a Mac)
//   3. ~/.lore/keys.json, readable only by you (saved by `lore connect` elsewhere)
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, chmodSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LORE_HOME } from './util.js';

const FILE = () => join(LORE_HOME, 'keys.json');
const useKeychain = () => process.platform === 'darwin' && !process.env.LORE_NO_KEYCHAIN && spawnSync('which', ['security'], { stdio: 'ignore' }).status === 0;

function readFile() { try { return JSON.parse(readFileSync(FILE(), 'utf8')); } catch { return {}; } }
function writeFile(data) {
  mkdirSync(LORE_HOME, { recursive: true });
  writeFileSync(FILE(), JSON.stringify(data, null, 2), { mode: 0o600 });
  try { chmodSync(FILE(), 0o600); } catch {}
}

/** Returns { key, source } or null. `envNames` are checked in order. */
export function getKey(provider, envNames = []) {
  for (const n of envNames) if (process.env[n]?.trim()) return { key: process.env[n].trim(), source: `the ${n} environment variable` };
  if (useKeychain()) {
    const r = spawnSync('security', ['find-generic-password', '-a', 'lore', '-s', `lore.${provider}`, '-w'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) return { key: r.stdout.trim(), source: 'your macOS Keychain' };
  }
  const f = readFile()[provider];
  if (f) return { key: f, source: `${FILE()}` };
  return null;
}

/** Saves a key. Returns where it went, in words. */
export function setKey(provider, key) {
  key = String(key || '').trim();
  if (!key) throw new Error('The key is empty.');
  if (useKeychain()) {
    // -U updates an existing item. The key is passed as an argument for a moment; it never touches disk outside the Keychain.
    const r = spawnSync('security', ['add-generic-password', '-U', '-a', 'lore', '-s', `lore.${provider}`, '-l', `lore: ${provider} API key`, '-w', key], { stdio: 'ignore' });
    if (r.status === 0) { const d = readFile(); if (d[provider]) { delete d[provider]; writeFile(d); } return 'your macOS Keychain'; }
  }
  const d = readFile();
  d[provider] = key;
  writeFile(d);
  return `${FILE()} (readable only by you)`;
}

export function deleteKey(provider) {
  let removed = false;
  if (useKeychain()) removed = spawnSync('security', ['delete-generic-password', '-a', 'lore', '-s', `lore.${provider}`], { stdio: 'ignore' }).status === 0 || removed;
  const d = readFile();
  if (d[provider]) { delete d[provider]; writeFile(d); removed = true; }
  return removed;
}

/** For display only: "sk-ant-…3f9a". */
export const mask = (key) => (key ? `${key.slice(0, Math.min(7, Math.max(0, key.length - 8)))}…${key.slice(-4)}` : '');

export const keysFileExists = () => existsSync(FILE());
