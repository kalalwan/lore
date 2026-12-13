// Storytelling helpers: who the "hero" of the codebase is, how each mechanism is framed as a problem,
// and short plain-English notes for lines of code.
import { posix } from 'node:path';
import { humanize, listJoin } from './util.js';

export function archetype(a) {
  const ids = new Set(a.concepts.map((c) => c.id));
  if (a.manifest.bin && a.entries[0]?.why.some(w => /command/.test(w))) return "cli";
  const serverEntry = a.entries.some((e) => e.why.some((w) => /server/.test(w)));
  const deps = (a.manifest.deps || []).join(' ').toLowerCase();
  if (ids.has('routing') || serverEntry || /express|fastify|koa|flask|django|fastapi|gin|echo|actix|axum|rails|spring|nestjs|hapi/.test(deps)) return 'web';
  if (ids.has('cli') || a.manifest.bin || a.entries.some((e) => /cli|cmd|main/.test(e.path))) return 'cli';
  if (/react|vue|svelte|angular|next|nuxt|solid/.test(deps)) return 'ui';
  return 'library';
}

export function protagonist(a, arch) {
  const lbl = (id) => a.concepts.find((c) => c.id === id)?.labels || [];
  if (arch === 'web') {
    const routes = lbl('routing').filter((r) => r.startsWith('/'));
    const clean = routes.filter((r) => !/path:|\*|\.\w+$|\?/.test(r) && r.length < 28);
    const route = clean.find((r) => /[:{<]/.test(r)) || clean.find((r) => r.length > 1) || null;
    return route
      ? { kind: 'request', label: `GET ${route}`, phrase: `a request for ${route}`, short: 'the request' }
      : { kind: 'request', label: 'GET /', phrase: 'an incoming request', short: 'the request' };
  }
  if (arch === 'cli') {
    const cmds = lbl('cli').filter((c) => !c.startsWith('-'));
    const bin = a.manifest.bin ? Object.keys(a.manifest.bin)[0] : a.name.toLowerCase();
    const cmd = cmds[0] ? `${bin} ${cmds[0]}` : bin;
    return { kind: 'command', label: `$ ${cmd}`, phrase: `the command ${cmd}`, short: 'the command' };
  }
  if (arch === 'ui') return { kind: 'event', label: 'click', phrase: 'a click', short: 'the click' };
  const entry = a.entries[0];
  const f = entry && a.files.find((x) => x.path === entry.path);
  const sym = f?.symbols.find((s) => s.exported && s.kind !== 'type') || f?.symbols[0];
  return sym
    ? { kind: 'call', label: `${sym.name}()`, phrase: `a call to ${sym.name}`, short: 'the call' }
    : { kind: 'call', label: 'call()', phrase: 'a single call into the library', short: 'the call' };
}

export function bigQuestion(a, hero, arch) {
  if (arch === 'web') return `What really happens between ${hero.phrase} arriving and the response going back?`;
  if (arch === 'cli') return `You type ${hero.label.replace(/^\$ /, '')} and press enter. What happens next?`;
  if (arch === 'ui') return 'Someone clicks. What chain of code turns that into a new screen?';
  return `You make ${hero.phrase}. Where does it go, and what comes back?`;
}

export const CONCEPT_STORY = {
  routing: { hook: 'Every request shows up at the same front door. So how does each one end up in exactly the right function?', stakes: 'Get this wrong and requests land in the wrong place, or nowhere at all.' },
  middleware: { hook: 'Logging, auth, parsing. Every request needs them, but nobody wants to repeat them in every handler.', stakes: 'This is how shared work happens once, in order, for everyone.' },
  cache: { hook: 'Some work is slow. Doing the same slow work twice is a waste.', stakes: 'A good cache makes the second time almost free. A bad one serves stale answers.' },
  queue: { hook: 'Some jobs are too slow to make a user wait for.', stakes: 'A queue lets work pile up safely and get done in the background.' },
  ratelimit: { hook: 'What stops a flood of requests from knocking everything over?', stakes: 'Without a limit, one noisy caller can take the whole system down.' },
  pool: { hook: 'Opening a connection is expensive. Opening one per request is ruinous.', stakes: 'A pool keeps a few open and shares them.' },
  events: { hook: 'One part of the code needs to tell others something happened, without knowing who cares.', stakes: 'Events keep the pieces loosely coupled.' },
  retry: { hook: 'Networks fail. Services hiccup. What should the code do when a call doesn\'t come back?', stakes: 'Retry too eagerly and you make it worse. Give up too soon and you fail for no reason.' },
  state: { hook: 'Some things can only happen in a certain order.', stakes: 'A state machine makes the illegal moves impossible.' },
  parsing: { hook: 'Text comes in as a long string of characters. The program needs structure.', stakes: 'Parsing is where raw input becomes something the code can reason about.' },
  auth: { hook: 'Before any real work happens, the code has to answer one question: who is this, and are they allowed?', stakes: 'This is the gate everything else trusts.' },
  storage: { hook: 'Everything else is temporary. Data is what survives.', stakes: 'This is how records are shaped, saved and found again.' },
  scheduler: { hook: 'Some work isn\'t triggered by anyone. It just has to happen, on time.', stakes: 'Here the clock is the caller.' },
  cli: { hook: 'Everything starts with a line typed into a terminal.', stakes: 'The CLI turns words and flags into function calls.' },
  concurrency: { hook: 'Doing one thing at a time is safe, and slow.', stakes: 'Concurrency is speed, with rules about what can be shared.' },
};

export function lineNote(line, nextLines = []) {
  const l = line.trim();
  let m;
  if ((m = l.match(/^(?:export\s+)?(?:pub(?:\([^)]*\))?\s+)?(?:async\s+)?(?:def|function|fn|func)\s*(?:\([^)]*\)\s*)?\*?\s*([A-Za-z_]\w*)\s*(?:<[^>]*>)?\(([^)]*)\)?/))) {
    const params = (m[2] || '').split(',').map((p) => p.trim().replace(/=.*$/, '').trim()).filter((p) => p && !p.startsWith('*') && !p.startsWith('...') && !/^&?(mut\s+)?self\b/.test(p)).map((p) => {
      const mm = p.match(/^([A-Za-z_]\w*)\??\s*(?::\s*(.+)|\s+(.+))?$/);
      if (!mm) return null;
      const name = mm[1];
      const type = (mm[2] || mm[3] || '').replace(/^[*&\[\]]+/, '').replace(/^.*\./, '').replace(/[<\[(].*$/, '').trim();
      if (/^(self|cls|this|ctx|context)$/.test(name)) return null;
      return name.length <= 2 && type ? (/^[A-Z]/.test(type) ? `${/^[AEIOU]/.test(type) ? 'an' : 'a'} ${type}` : humanize(type)) : humanize(name);
    }).filter(Boolean);
    return params.length ? `takes ${listJoin(params.slice(0, 3))}` : 'takes no inputs';
  }
  if (/^(?:export\s+)?(?:abstract\s+)?class\s/.test(l)) return 'a class: data plus behavior';
  if (/^(?:pub\s+)?(?:struct|type|interface)\s/.test(l)) return 'the shape of the data';
  if (/^(?:return|yield)\b/.test(l)) return 'hands the result back';
  if (/^(?:raise|throw)\b|panic\(|abort\(/.test(l)) return 'fails loudly here';
  if (/^(?:if|elif|else if|unless|guard|when)\b/.test(l)) return /not|!|None|null|nil|undefined|err/.test(l) ? 'guards against a bad case' : 'branches on a condition';
  if (/^(?:for|while|loop)\b|\.forEach\(|\.map\(/.test(l)) return 'repeats for each item';
  if (/^(?:try)\b/.test(l)) return 'prepares for something to go wrong';
  if (/^(?:except|catch|rescue)\b/.test(l)) return 'handles the failure';
  if (/\bawait\b/.test(l)) return 'waits for slow work to finish';
  if (/^(?:with)\b/.test(l)) return 'opens a resource and cleans it up after';
  if (/^(?:import|from|use|require|#include)\b/.test(l)) return 'pulls in what it needs';
  if (/^@/.test(l)) return 'a decorator wraps what follows';
  if ((m = l.match(/(?:self|this)\.(\w+)\s*=/))) return `remembers ${humanize(m[1])}`;
  if ((m = l.match(/^(?:const|let|var|val)?\s*(\w+)\s*:?=\s*(?:await\s+)?([\w.]+)\(/))) return `${humanize(m[1])} comes from ${m[2].split('.').pop()}`;
  if ((m = l.match(/^([\w.]+)\(/))) return `calls ${m[1].split('.').pop()}`;
  return null;
}

export function fileLabel(paths, p) {
  return paths.filter((q) => posix.basename(q) === posix.basename(p)).length > 1 ? p.split('/').slice(-2).join('/') : posix.basename(p);
}
