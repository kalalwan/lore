// Detects the mechanisms a codebase is built from, so each can be explained as a working machine.
export const CONCEPTS = [
  { id: 'routing', title: 'Routing requests', figure: 'router', path: /(route|router|routes|controller|handler|endpoint|api|views?)\b/i, sym: /^(route|router|handle|handler|controller|endpoint|dispatch)|Router$|Controller$|Handler$/i, text: /\b(app|router|r|e|server|api|engine|group|g|mux)\.(get|post|put|patch|delete|route|handle|HandleFunc|GET|POST|PUT|PATCH|DELETE|Handle|Any)\(|@(app|router|bp|api)\.(route|get|post)|@(Get|Post|Put|Delete|Request)Mapping|HandleFunc\(|path\(\s*['"]/g, blurb: 'how an incoming request finds the code that handles it' },
  { id: 'middleware', title: 'The middleware pipeline', figure: 'pipeline', path: /(middleware|pipeline|interceptor|plugin|hooks?)\b/i, sym: /middleware|pipeline|interceptor|^use$|plugin|hook/i, text: /\.use\(|\bnext\(\)|middleware|interceptor|pipeline/gi, blurb: 'how each request passes through a chain of steps before and after the main work' },
  { id: 'cache', title: 'Caching', figure: 'cache', path: /(cache|memo|lru)/i, sym: /cache|memo|lru|ttl|evict/i, text: /\bcache[ds]?\b|\bmemoi[sz]e|\blru\b|\bttl\b|evict/gi, blurb: 'how results are kept around so repeated work can be skipped' },
  { id: 'queue', title: 'Queues and background work', figure: 'queue', path: /(queue|jobs?|workers?|tasks?|consumer|producer)\b/i, sym: /queue|enqueue|dequeue|worker|job|consumer|producer|dispatch/i, text: /\b(en|de)queue\b|\bqueue\b|\bworkers?\b|\bjobs?\b|\bchannel\b|chan\s+\w|\basyncio\.Queue|BlockingQueue/gi, blurb: 'how work is lined up and processed by workers in the background' },
  { id: 'ratelimit', title: 'Rate limiting', figure: 'ratelimit', path: /(rate.?limit|throttl|limiter|bucket)/i, sym: /rate.?limit|throttle|limiter|bucket|debounce/i, text: /rate.?limit|throttl|token.?bucket|leaky.?bucket|debounce/gi, blurb: 'how the system protects itself from too many requests at once' },
  { id: 'pool', title: 'Connection pooling', figure: 'pool', path: /(pool)/i, sym: /pool|acquire|release|checkout|borrow/i, text: /\bpool\b|\bacquire\(|\brelease\(|max_?connections|pool_?size/gi, blurb: 'how a fixed set of expensive connections is shared and reused' },
  { id: 'events', title: 'Events and subscribers', figure: 'pubsub', path: /(events?|emitter|bus|pubsub|signals?|listeners?|observers?|subscri)/i, sym: /(emit|subscri|publish|listener|observer|signal|Emit|Subscri|Publish|Listener|Observer|Signal|EventBus)|^on[A-Z_]/, text: /\.emit\(|\.on\(\s*['"]|\bsubscribe\(|\bpublish\(|EventEmitter|addEventListener|\bsignal\b|observer/gi, blurb: 'how one part announces something happened and others react without knowing each other' },
  { id: 'retry', title: 'Retries and backoff', figure: 'retry', path: /(retry|backoff|resilien)/i, sym: /retry|backoff|attempt/i, text: /\bretr(y|ies)\b|backoff|max_?attempts|exponential/gi, blurb: 'how the system copes when a call fails by trying again, waiting longer each time' },
  { id: 'state', title: 'State and transitions', figure: 'statemachine', path: /(state|store|reducer|fsm|machine|slice)/i, sym: /reducer|transition|state|store|dispatch|machine/i, text: /\btransition\b|\breducer\b|createStore|createSlice|useReducer|state\s*machine|\bfsm\b|setState/gi, blurb: 'how the system moves between well-defined states as events arrive' },
  { id: 'parsing', title: 'Parsing input', figure: 'parser', path: /(pars|lex|token|grammar|ast|compil|syntax)/i, sym: /^(parse|lex|tokeni[sz]e|scan)|Parser$|Lexer$|Token$|^ast$/i, text: /\btokeni[sz]e|\blexer\b|\bparser\b|\bAST\b|\bparse[A-Z(]/g, blurb: 'how raw text is broken into tokens and assembled into a structure the program can work with' },
  { id: 'auth', title: 'Authentication', figure: 'auth', path: /(auth|login|session|oauth|jwt|identity|permission|acl|guard)/i, sym: /auth|login|logout|session|token|verify|permission|guard|password/i, text: /\bauth(enticat|ori[sz])|\bjwt\b|\bbearer\b|\bsession\b|\bpassword\b|\boauth\b|\bpermission/gi, blurb: 'how the system checks who is calling and what they are allowed to do' },
  { id: 'storage', title: 'Storing data', figure: 'storage', path: /(models?|db|database|repositor|migrations?|schema|entities|dao|store|persistence|sql|orm)/i, sym: /model|repository|repo$|^query|migrat|schema|entity|dao$|^insert|^upsert/i, text: /\bSELECT\b|\bINSERT\b|\bCREATE TABLE\b|\.query\(|\.findOne\(|\.save\(|session\.add|models\.Model|@Entity|prisma\.|knex|sqlalchemy|gorm|diesel|ActiveRecord/g, blurb: 'how data is shaped, saved and read back' },
  { id: 'scheduler', title: 'Scheduling and timers', figure: 'scheduler', path: /(cron|schedul|timer|tick|clock|periodic)/i, sym: /schedule|cron|timer|tick|interval|periodic/i, text: /setInterval\(|\bcron\b|schedule\.|time\.Ticker|NewTicker|@Scheduled|apscheduler|celery\.beat/gi, blurb: 'how work is triggered on a clock instead of by a request' },
  { id: 'cli', title: 'The command line interface', figure: 'cli', path: /(cli|commands?|cmd|bin)\b/i, sym: /^(cmd|command|cli|parseArgs|args|subcommand)|Command$/i, minText: 3, text: /process\.argv|argparse|add_argument|add_parser|click\.(command|option)|cobra\.Command|clap::|\.command\(\s*['"]|commander|yargs|flag\.(String|Bool|Int)\(|typer/g, blurb: 'how text typed in a terminal becomes a call into the program' },
  { id: 'concurrency', title: 'Concurrency', figure: 'concurrency', path: /(async|concurr|parallel|thread|goroutine|executor)/i, sym: /async|await|spawn|thread|goroutine|mutex|lock|parallel|executor/i, text: /\bgo\s+func\b|\bgo\s+\w+\(|sync\.(Mutex|WaitGroup)|Promise\.all|asyncio\.gather|tokio::spawn|ThreadPool|Executor|threading\.Thread|\bMutex\b/g, blurb: 'how several pieces of work run at the same time without stepping on each other' },
];

const PARAM_FOR = {
  cache: /ttl|size|capacity|max|expir|entries/i,
  ratelimit: /rate|limit|burst|capacity|refill|window|interval|per/i,
  queue: /worker|concurren|size|capacity|max|batch|prefetch/i,
  pool: /pool|size|max|min|idle|conn|timeout/i,
  retry: /retr|attempt|backoff|delay|max|factor/i,
  scheduler: /interval|delay|period|cron|every/i,
  concurrency: /worker|concurren|thread|parallel|max/i,
  routing: /port/i,
};

const PARAM_RE = /\b([A-Za-z_][\w]*?(capacity|size|limit|max[A-Za-z_]*|ttl|timeout|retries|retry[A-Za-z_]*|attempts|workers|concurrency|interval|rate|window|delay|backoff|port|count|threshold|burst|refill|expire[A-Za-z_]*)[A-Za-z_]*)\s*(?::\s*[\w<>[\]]+\s*)?[:=]\s*(\d[\d_]*(?:\.\d+)?)(\s*\*\s*\d+)*/gi;

function extractParams(text) {
  const out = {};
  PARAM_RE.lastIndex = 0;
  let m;
  let guard = 0;
  while ((m = PARAM_RE.exec(text)) && guard++ < 400) {
    const key = m[1];
    if (key.length > 40 || key.startsWith('_') || /^(i|j|k|n|len)$/i.test(key)) continue;
    let v = Number(m[3].replace(/_/g, ''));
    const mult = m[0].match(/\*\s*(\d+)/g);
    if (mult) for (const x of mult) v *= Number(x.replace(/\D/g, ''));
    if (!Number.isFinite(v) || v > 1e9 || v === 0) continue;
    if (!(key in out)) out[key] = v;
  }
  return out;
}

function labels(id, text) {
  const set = new Set();
  const add = (s) => { s = String(s || '').trim(); if (s && s.length <= 40 && set.size < 14) set.add(s); };
  const grab = (re, g = 1) => { re.lastIndex = 0; let m; let n = 0; while ((m = re.exec(text)) && n++ < 200) add(m[g]); };
  if (id === 'routing') {
    grab(/\.(?:get|post|put|patch|delete|route|all)\(\s*['"`]([^'"`]+)['"`]/gi);
    grab(/@\w+\.(?:route|get|post|put|delete)\(\s*['"]([^'"]+)['"]/g);
    grab(/@(?:Get|Post|Put|Delete|Request)Mapping\(\s*(?:value\s*=\s*)?"([^"]+)"/g);
    grab(/HandleFunc\(\s*"([^"]+)"/g);
    grab(/path\(\s*['"]([^'"]*)['"]/g);
  } else if (id === 'middleware') {
    grab(/\.use\(\s*([A-Za-z_$][\w$.]*)/g);
  } else if (id === 'events') {
    grab(/\.(?:emit|on|once|subscribe|publish)\(\s*['"`]([\w:.-]+)['"`]/g);
  } else if (id === 'cli') {
    grab(/\.command\(\s*['"`]([\w:-]+)/g);
    grab(/add_parser\(\s*['"]([\w-]+)['"]/g);
    grab(/Use:\s*"([\w-]+)/g);
    grab(/add_argument\(\s*['"](--?[\w-]+)['"]/g);
    grab(/\.option\(\s*['"`](--?[\w-]+)/g);
  } else if (id === 'state') {
    grab(/case\s+['"`]([\w/:-]+)['"`]\s*:/g);
    grab(/type:\s*['"`]([\w/:-]+)['"`]/g);
  } else if (id === 'storage') {
    grab(/CREATE TABLE\s+(?:IF NOT EXISTS\s+)?["`]?(\w+)/gi);
    grab(/class\s+(\w+)\s*\(\s*(?:db\.)?Model/g);
    grab(/model\s+(\w+)\s*\{/g);
    grab(/@Entity[\s\S]{0,80}?class\s+(\w+)/g);
  } else if (id === 'queue') {
    grab(/(?:queue|Queue)\(\s*['"`]([\w:-]+)['"`]/g);
  } else if (id === 'parsing') {
    grab(/(?:TokenType|TokenKind|Token)\.([A-Z_][A-Za-z_]+)/g);
  }
  return [...set];
}

// The words a mechanism's own functions use, for choosing which ones to show, and names that look related
// but are about something else.
const CORE = {
  routing: /route|routing|url_rule|url_map|urlpattern|endpoint|dispatch|router|match_request|add_url/i,
  middleware: /middleware|pipeline|interceptor|before_request|after_request|use\b|next/i,
  auth: /auth|login|logout|session|token|permission|password|credential|verify/i,
  events: /signal|emit|subscri|publish|listener|observer|event/i,
  cli: /command|cli|argv|argparse|option|flag|parse_args/i,
  storage: /model|query|repositor|migrat|schema|save|insert|select|table/i,
  queue: /queue|worker|job|enqueue|dequeue|consumer|producer/i,
  cache: /cache|memo|lru|ttl|evict/i,
};
const AVOID = {
  routing: /error|exception|abort|teardown|shell|template|static_file|send_file|json/i,
  auth: /test_|error|exception/i,
  events: /test_/i,
};

export function detectConcepts(code, symbolsByFile) {
  const results = [];
  for (const def of CONCEPTS) {
    let score = 0;
    let textHits = 0;
    let pathHits = 0;
    const fileScores = [];
    const symHits = [];
    for (const f of code) {
      if (!f.text) continue;
      let fs = 0;
      if (def.path.test(f.path.split('/').slice(-2).join('/'))) { fs += 6; pathHits++; }
      const syms = symbolsByFile.get(f.path) || [];
      for (const s of syms) if (def.sym.test(s.name)) { fs += 2; if (symHits.length < 200) symHits.push({ file: f.path, ...s }); }
      def.text.lastIndex = 0;
      const sample = f.text.length > 120000 ? f.text.slice(0, 120000) : f.text;
      const hits = (sample.match(def.text) || []).length;
      fs += Math.min(hits, 12);
      textHits += hits;
      if (fs > 0) fileScores.push({ path: f.path, score: fs, loc: f.loc });
      score += fs;
    }
    if (!fileScores.length) continue;
    if (textHits < (def.minText || 3) && pathHits === 0) continue;
    if (textHits === 0) continue;
    fileScores.sort((a, b) => b.score - a.score);
    const top = fileScores.slice(0, 5);
    const strong = fileScores.filter((x) => x.score >= 6).length;
    const evidenceText = top.map((t) => code.find((f) => f.path === t.path)?.text || '').join('\n').slice(0, 300000);
    const params = Object.fromEntries(Object.entries(extractParams(evidenceText)).filter(([key]) => (PARAM_FOR[def.id] || /^$/).test(key)).slice(0, 4));
    const lbl = labels(def.id, code.filter((f) => fileScores.slice(0, 25).some((t) => t.path === f.path)).map((f) => f.text).join('\n').slice(0, 600000));
    // Rank the matching functions by how much they are about this mechanism: its core words in the name
    // count most, then in the doc comment; names about something else (errors, for routing) drop.
    const core = CORE[def.id] || def.sym;
    const avoid = AVOID[def.id];
    const rel = (sym) => {
      const inName = core.test(sym.name) ? 3 : 0;
      const doc = String(sym.doc || '');
      const inDoc = Math.min(3, (doc.match(new RegExp(core.source, 'gi')) || []).length);
      const off = avoid && avoid.test(sym.name) ? 5 : 0;
      // a function in the mechanism's own folder or file (router/, cache.ts) is more likely the real thing
      const home = def.path.test(sym.file.split('/').slice(-2).join('/')) ? 2 : 0;
      // types and option bags explain less than the functions and classes that do the work
      const shape = /^(type|interface)$/.test(sym.kind) || /(Options|Type|Interface|Props)$/.test(sym.name) ? -2 : 0;
      // a deprecated function is the last thing a newcomer should learn from
      const old = /@deprecated|\bdeprecated\b/i.test(doc) ? 6 : 0;
      // a class named for the mechanism itself (RegExpRouter, LRUCache, JobQueue) is its heart
      const heart = /(Router|Cache|Queue|Parser|Lexer|Pool|Limiter|Scheduler|Emitter|EventBus|Store|Machine|Pipeline)$/.test(sym.name) ? 3 : 0;
      return inName + inDoc + home + shape + heart - off - old;
    };
    const topSyms = symHits
      .filter((s) => fileScores.slice(0, 15).some((t) => t.path === s.file))
      .filter((s) => rel(s) >= 0)
      .sort((a, b) => rel(b) - rel(a) || (b.doc ? 1 : 0) - (a.doc ? 1 : 0) || (b.end - b.line) - (a.end - a.line))
      .filter((s, i, all) => all.findIndex((x) => x.name === s.name) === i)
      .slice(0, 6)
      .map((s) => ({ file: s.file, name: s.name, kind: s.kind, line: s.line, end: s.end, doc: s.doc }));
    // Names in docs and visual examples can dominate raw text counts.
    // Require a related file or symbol and look for implementation evidence.
    if (!topSyms.some(s => def.path.test(s.file) || core.test(s.name))) continue;
    const evidence = {
      pool: /\.(?:acquire|release|checkout|borrow)\s*\(|pool_size|connectionPool/i,
      cache: /\b(?:ttl|lru|evict\w*)\b|\bcache\s*\[|\bcache\.\w+\s*\(|class\s+\w*Cache\b/i,
      middleware: /\.use\s*\(|\bnext\s*\(|\bmiddleware\s*\(/i,
    }[def.id];
    if (evidence && !topSyms.some(s => def.path.test(s.file) || evidence.test(code.find(f => f.path === s.file)?.text || ''))) continue;
    const confidence = Math.min(1, (top[0].score / 24) * 0.45 + Math.min(strong, 5) / 5 * 0.25 + Math.min(textHits, 40) / 40 * 0.3);
    results.push({ id: def.id, title: def.title, figure: def.figure, blurb: def.blurb, score, confidence: Math.round(confidence * 100) / 100, files: top.map((t) => t.path), symbols: topSyms, params, labels: lbl });
  }
  return results.filter((r) => r.confidence >= 0.35 && r.symbols.length > 0).sort((a, b) => b.confidence - a.confidence || b.score - a.score).slice(0, 7);
}
