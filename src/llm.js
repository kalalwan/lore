// Local model providers only: Ollama, LM Studio, llama.cpp / any OpenAI-compatible server on localhost.
const OLLAMA = process.env.OLLAMA_HOST ? process.env.OLLAMA_HOST.replace(/\/$/, '').replace(/^(?!https?:)/, 'http://') : 'http://127.0.0.1:11434';
const OPENAI_LOCAL = [
  ['LM Studio', 'http://127.0.0.1:1234/v1'],
  ['llama.cpp', 'http://127.0.0.1:8080/v1'],
  ['vLLM', 'http://127.0.0.1:8000/v1'],
  ['Jan', 'http://127.0.0.1:1337/v1'],
];

async function getJSON(url, ms = 1500) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const PREFERRED = [/qwen2\.5-coder|qwen3-coder|qwen-coder/i, /qwen3|qwen2\.5/i, /llama3\.[123]|llama-3\.[123]/i, /gemma[23]/i, /mistral|mixtral/i, /phi[34]/i, /deepseek/i, /gpt-oss/i];

function rank(models) {
  const score = (m) => {
    const i = PREFERRED.findIndex((re) => re.test(m.name));
    const size = m.size || 0;
    const tooBig = size > 24e9 ? 2 : 0;
    const embed = /embed|nomic|bge|minilm/i.test(m.name) ? 100 : 0;
    return (i < 0 ? PREFERRED.length : i) + tooBig + embed;
  };
  return models.slice().sort((a, b) => score(a) - score(b));
}

export async function detectProviders() {
  const out = [];
  if (process.env.LORE_PROVIDER === 'none') return out;
  const tags = await getJSON(`${OLLAMA}/api/tags`);
  if (tags?.models) {
    const models = rank(tags.models.map((m) => ({ name: m.name, size: m.size })).filter((m) => !/embed/i.test(m.name)));
    out.push({ id: 'ollama', name: 'Ollama', base: OLLAMA, models: models.map((m) => m.name), running: true });
  }
  for (const [name, base] of OPENAI_LOCAL) {
    const j = await getJSON(`${base}/models`, 900);
    if (j?.data?.length) out.push({ id: 'openai-local', name, base, models: rank(j.data.map((m) => ({ name: m.id }))).map((m) => m.name).filter((n) => !/embed/i.test(n)), running: true });
  }
  if (process.env.LORE_OPENAI_BASE) {
    const base = process.env.LORE_OPENAI_BASE.replace(/\/$/, '');
    const j = await getJSON(`${base}/models`, 1500);
    if (j?.data?.length) out.push({ id: 'openai-local', name: 'Custom', base, models: j.data.map((m) => m.id), running: true });
  }
  return out;
}

export function makeClient(cfg) {
  if (!cfg || !cfg.provider || cfg.provider === 'none') return null;
  const timeoutMs = cfg.timeoutMs || 180000;
  async function chat(messages, { json = false, temperature = 0.3, maxTokens = 1800 } = {}) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      if (cfg.provider === 'ollama') {
        const r = await fetch(`${cfg.base}/api/chat`, {
          method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: cfg.model, messages, stream: false, format: json ? 'json' : undefined, options: { temperature, num_predict: maxTokens, num_ctx: 8192 }, keep_alive: '10m' }),
        });
        if (!r.ok) throw new Error(`Ollama returned ${r.status}: ${(await r.text()).slice(0, 200)}`);
        const j = await r.json();
        return j.message?.content || '';
      }
      const r = await fetch(`${cfg.base}/chat/completions`, {
        method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer local' },
        body: JSON.stringify({ model: cfg.model, messages, temperature, max_tokens: maxTokens, ...(json ? { response_format: { type: 'json_object' } } : {}) }),
      });
      if (!r.ok) throw new Error(`${cfg.name || 'Local server'} returned ${r.status}`);
      const j = await r.json();
      return j.choices?.[0]?.message?.content || '';
    } finally {
      clearTimeout(t);
    }
  }
  async function chatJSON(messages, opts) {
    const raw = await chat(messages, { ...opts, json: true });
    return parseJSONLoose(raw);
  }
  return { chat, chatJSON, label: `${cfg.name || cfg.provider} · ${cfg.model}` };
}

export function parseJSONLoose(raw) {
  if (!raw) return null;
  let s = raw.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(s); } catch {}
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a >= 0 && b > a) {
    try { return JSON.parse(s.slice(a, b + 1)); } catch {}
  }
  return null;
}
