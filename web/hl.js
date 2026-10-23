// A small language-agnostic highlighter: good enough for every language, exact for none.
const KW = new Set(`abstract and as assert async await break case catch class const continue def default defer del delete do elif else enum except export extends final finally fn for from func function go goto if impl implements import in instanceof interface is lambda let loop match mod module mut new nil none not null of or package pass private protected pub public raise readonly return select self static struct super switch this throw throws trait true false try type typeof unless until use using val var void when where while with yield None True False end begin rescue ensure elsif require include namespace template typename virtual override sealed internal suspend data object companion chan map range defer interface unsafe crate extern ref move dyn where fun val var then fi done esac local echo`.split(/\s+/));

const RULES = [
  ['com', /^(\/\/[^\n]*|#(?![\[!{])[^\n]*|--(?!-)[^\n]*|\/\*[\s\S]*?\*\/|;;[^\n]*)/],
  ['str', /^("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)/],
  ['num', /^(0x[\da-fA-F_]+|\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?)\b/],
  ['dec', /^@[\w.]+/],
  ['word', /^[A-Za-z_$][\w$]*[!?]?/],
  ['pun', /^[{}()[\];,.:<>=+\-*/%&|^!~?]+/],
  ['ws', /^\s+/],
  ['other', /^./],
];

export function tokenizeLine(line, family = '') {
  const out = [];
  let s = line;
  let guard = 0;
  while (s.length && guard++ < 2000) {
    for (const [type, re] of RULES) {
      const m = s.match(re);
      if (!m) continue;
      let t = type;
      const v = m[0];
      if (type === 'com' && v.startsWith('#') && !/^(py|rb|sh|ex|other|)$/.test(family) && family) { continue; }
      if (type === 'com' && v.startsWith('--') && family !== 'sql' && family !== 'lua' && family !== 'ml') { continue; }
      if (type === 'word') {
        const rest = s.slice(v.length);
        if (KW.has(v)) t = 'kw';
        else if (/^\s*\(/.test(rest)) t = 'fn';
        else if (/^[A-Z][a-z]/.test(v)) t = 'ty';
        else t = 'id';
      }
      out.push([t, v]);
      s = s.slice(v.length);
      break;
    }
  }
  return out;
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (ch) => ESC[ch]);

export function lineHTML(line, family) {
  return tokenizeLine(line, family).map(([t, v]) => (t === 'ws' || t === 'id' || t === 'other' ? esc(v) : `<span class="t-${t}">${esc(v)}</span>`)).join('');
}

export function familyOf(lang) {
  const m = { Python: 'py', Ruby: 'rb', Shell: 'sh', Elixir: 'ex', SQL: 'sql', Lua: 'lua', Haskell: 'ml', OCaml: 'ml', YAML: 'sh', TOML: 'sh', Makefile: 'sh', Dockerfile: 'sh', Perl: 'sh', R: 'sh', Nim: 'py', Crystal: 'rb' };
  return m[lang] || 'c';
}
