import readline from 'node:readline';
import { c } from './util.js';

const out = process.stdout;
const isTTY = !!(process.stdin.isTTY && out.isTTY);
const W = () => Math.min(out.columns || 80, 92);

const S = {
  bar: c.gray('│'),
  barEnd: c.gray('└'),
  barStart: c.gray('┌'),
  step: c.yellow('◆'),
  done: c.green('◇'),
  active: c.yellow('●'),
  inactive: c.gray('○'),
  checked: c.yellow('■'),
  unchecked: c.gray('□'),
  warn: c.yellow('▲'),
  error: c.red('■'),
};

export function strip(s) { return String(s).replace(/\x1b\[[0-9;]*m/g, ''); }

export function line(s = '') { out.write(`${S.bar}  ${s}\n`); }
export function blank() { out.write(`${S.bar}\n`); }
export function intro(title) { out.write(`\n${S.barStart}  ${title}\n${S.bar}\n`); }
export function outro(msg) { out.write(`${S.barEnd}  ${msg}\n\n`); }
export function note(title, lines) {
  const w = Math.max(strip(title).length + 4, ...lines.map((l) => strip(l).length + 4), 30);
  out.write(`${S.done}  ${title}\n`);
  for (const l of lines) out.write(`${S.bar}  ${c.gray('·')} ${l}\n`);
  void w;
  out.write(`${S.bar}\n`);
}
export function warn(msg) { out.write(`${S.warn}  ${msg}\n${S.bar}\n`); }
export function fail(msg) { out.write(`${S.error}  ${c.red(msg)}\n`); }

let rawRefs = 0;
function withKeys(handler) {
  return new Promise((resolve) => {
    if (!isTTY) return resolve(null);
    readline.emitKeypressEvents(process.stdin);
    if (rawRefs++ === 0) process.stdin.setRawMode(true);
    process.stdin.resume();
    out.write('\x1b[?25l');
    const finish = (v) => {
      process.stdin.off('keypress', onKey);
      if (--rawRefs === 0) { process.stdin.setRawMode(false); process.stdin.pause(); }
      out.write('\x1b[?25h');
      resolve(v);
    };
    const onKey = (str, key) => {
      if (key && key.ctrl && key.name === 'c') { out.write('\x1b[?25h\n'); process.exit(130); }
      handler(str, key || {}, finish);
    };
    process.stdin.on('keypress', onKey);
  });
}

function renderer() {
  let prev = 0;
  return (text) => {
    if (prev) out.write(`\x1b[${prev}A\x1b[0J`);
    out.write(text);
    prev = text.split('\n').length - 1;
  };
}

export async function select(message, options, { initial = 0 } = {}) {
  if (!isTTY) return options[initial]?.value;
  let i = Math.max(0, initial);
  const draw = renderer();
  const render = (doneVal) => {
    if (doneVal !== undefined) {
      const o = options.find((x) => x.value === doneVal);
      return `${S.done}  ${message}\n${S.bar}  ${c.dim(strip(o.label))}\n${S.bar}\n`;
    }
    let s = `${S.step}  ${c.bold(message)}\n`;
    options.forEach((o, j) => {
      const on = j === i;
      s += `${S.bar}  ${on ? S.active : S.inactive} ${on ? o.label : c.dim(strip(o.label))}${on && o.hint ? c.gray(`  ${o.hint}`) : ''}\n`;
    });
    s += `${S.bar}  ${c.gray('↑↓ to move · enter to choose')}\n`;
    return s;
  };
  draw(render());
  return withKeys((str, key, finish) => {
    if (key.name === 'up' || str === 'k') i = (i - 1 + options.length) % options.length;
    else if (key.name === 'down' || str === 'j') i = (i + 1) % options.length;
    else if (key.name === 'return') { draw(render(options[i].value)); return finish(options[i].value); }
    else if (/^[1-9]$/.test(str || '') && Number(str) <= options.length) i = Number(str) - 1;
    draw(render());
  });
}

export async function multiselect(message, options, { initial } = {}) {
  if (!isTTY) return options.filter((o, j) => !initial || initial.includes(o.value)).map((o) => o.value);
  let i = 0;
  const sel = new Set(initial || options.map((o) => o.value));
  const draw = renderer();
  const render = (done) => {
    if (done) return `${S.done}  ${message}\n${S.bar}  ${c.dim(options.filter((o) => sel.has(o.value)).map((o) => strip(o.label)).join(', ') || 'none')}\n${S.bar}\n`;
    let s = `${S.step}  ${c.bold(message)}\n`;
    options.forEach((o, j) => {
      const on = j === i;
      s += `${S.bar}  ${sel.has(o.value) ? S.checked : S.unchecked} ${on ? o.label : c.dim(strip(o.label))}${o.hint ? c.gray(`  ${o.hint}`) : ''}\n`;
    });
    s += `${S.bar}  ${c.gray('space to toggle · enter to confirm')}\n`;
    return s;
  };
  draw(render());
  return withKeys((str, key, finish) => {
    if (key.name === 'up') i = (i - 1 + options.length) % options.length;
    else if (key.name === 'down') i = (i + 1) % options.length;
    else if (key.name === 'space') { const v = options[i].value; sel.has(v) ? sel.delete(v) : sel.add(v); }
    else if (str === 'a') { if (sel.size === options.length) sel.clear(); else options.forEach((o) => sel.add(o.value)); }
    else if (key.name === 'return') { if (!sel.size) return; draw(render(true)); return finish(options.filter((o) => sel.has(o.value)).map((o) => o.value)); }
    draw(render());
  });
}

export async function confirm(message, { initial = true } = {}) {
  if (!isTTY) return initial;
  let v = initial;
  const draw = renderer();
  const render = (done) => done
    ? `${S.done}  ${message}\n${S.bar}  ${c.dim(v ? 'Yes' : 'No')}\n${S.bar}\n`
    : `${S.step}  ${c.bold(message)}\n${S.bar}  ${v ? `${S.active} Yes` : `${S.inactive} ${c.dim('Yes')}`}  ${!v ? `${S.active} No` : `${S.inactive} ${c.dim('No')}`}\n`;
  draw(render());
  return withKeys((str, key, finish) => {
    if (['left', 'right', 'tab', 'up', 'down'].includes(key.name)) v = !v;
    else if (str === 'y') v = true;
    else if (str === 'n') v = false;
    else if (key.name === 'return') { draw(render(true)); return finish(v); }
    draw(render());
  });
}

const FRAMES = ['◒', '◐', '◓', '◑'];
export function spinner(initialText) {
  let text = initialText;
  let f = 0;
  let sub = '';
  const draw = renderer();
  const frame = () => `${c.yellow(FRAMES[f++ % FRAMES.length])}  ${text}${sub ? `\n${S.bar}  ${c.gray(sub)}` : ''}\n`;
  const t = isTTY ? setInterval(() => draw(frame()), 90) : null;
  if (isTTY) draw(frame()); else out.write(`${S.step}  ${text}\n`);
  return {
    update(s) { text = s; },
    sub(s) { sub = s; },
    stop(final, ok = true) {
      if (t) clearInterval(t);
      if (isTTY) draw(`${ok ? S.done : S.error}  ${final || text}\n${S.bar}\n`);
      else out.write(`${ok ? S.done : S.error}  ${final || text}\n`);
    },
  };
}

export function progressBar(i, n, width = 24) {
  const r = n ? Math.min(1, i / n) : 0;
  const fill = Math.round(r * width);
  return `${c.yellow('━'.repeat(fill))}${c.gray('━'.repeat(width - fill))} ${c.gray(`${i}/${n}`)}`;
}

export function langBars(langs, width = 28) {
  return langs.map((l) => {
    const n = Math.max(1, Math.round(l.share * width));
    return `${l.lang.padEnd(12).slice(0, 12)} ${c.yellow('█'.repeat(n))}${c.gray('░'.repeat(Math.max(0, width - n)))} ${c.gray(`${Math.round(l.share * 100)}%`)}`;
  });
}

export function logo() {
  const y = c.yellow;
  return [
    '',
    `   ${c.bold('lore')} ${c.gray('· learn any codebase, with lessons that keep up with it')}`,
    `   ${y('▔▔▔▔')}`,
  ].join('\n');
}

export { isTTY, W, S };

/** A one-line text prompt. Enter submits (empty is allowed), esc clears. */
export async function input(message, { placeholder = '', hint = '', empty = '', secret = false } = {}) {
  if (!isTTY) return '';
  let v = '';
  let cur = 0;
  const draw = renderer();
  // A secret (an API key) is never echoed: dots while typing, the last four characters once entered.
  const look = (x) => (secret ? '•'.repeat(Math.min(x.length, 48)) : x);
  const render = (done) => {
    if (done) return `${S.done}  ${message}\n${S.bar}  ${c.dim(secret && v ? `•••• ${v.slice(-4)}` : v || empty || placeholder)}\n${S.bar}\n`;
    const lv = look(v);
    const shown = v ? `${lv.slice(0, cur)}${c.inverse(lv[cur] || ' ')}${lv.slice(cur + 1)}` : `${c.inverse(placeholder[0] || ' ')}${c.gray(placeholder.slice(1))}`;
    return `${S.step}  ${c.bold(message)}\n${S.bar}  ${c.yellow('›')} ${shown}\n${hint ? `${S.bar}  ${c.gray(hint)}\n` : ''}`;
  };
  draw(render());
  return withKeys((str, key, finish) => {
    if (key.name === 'return') { draw(render(true)); return finish(v.trim()); }
    if (key.name === 'escape') { v = ''; cur = 0; }
    else if (key.name === 'backspace') { if (cur > 0) { v = v.slice(0, cur - 1) + v.slice(cur); cur--; } }
    else if (key.name === 'delete') { v = v.slice(0, cur) + v.slice(cur + 1); }
    else if (key.name === 'left') cur = Math.max(0, cur - 1);
    else if (key.name === 'right') cur = Math.min(v.length, cur + 1);
    else if (key.name === 'home' || (key.ctrl && key.name === 'a')) cur = 0;
    else if (key.name === 'end' || (key.ctrl && key.name === 'e')) cur = v.length;
    else if (key.ctrl && key.name === 'u') { v = v.slice(cur); cur = 0; }
    else if (key.ctrl && key.name === 'w') { const b = v.slice(0, cur).replace(/\S+\s*$/, ''); v = b + v.slice(cur); cur = b.length; }
    else if (str && !key.ctrl && !key.meta && str.length >= 1 && str >= ' ') { v = v.slice(0, cur) + str + v.slice(cur); cur += str.length; }
    draw(render());
  });
}
