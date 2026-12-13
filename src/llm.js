// Model providers that can write narration, story dialogue and answers.
//
// Local (nothing leaves your machine): Ollama, LM Studio, llama.cpp, vLLM, Jan, or any OpenAI-compatible
// server you point LORE_OPENAI_BASE at.
// Cloud APIs (code excerpts are sent to the provider): Anthropic, OpenAI, Google Gemini, OpenRouter, and any
// OpenAI-compatible API (Groq, Together, Mistral, DeepSeek, ...). Keys live in src/keys.js, never in a course.
import { join } from 'node:path';
import { getKey } from './keys.js';
import { readJSON, LORE_HOME } from './util.js';

const OLLAMA = process.env.OLLAMA_HOST ? process.env.OLLAMA_HOST.replace(/\/$/, '').replace(/^(?!https?:)/, 'http://') : 'http://127.0.0.1:11434';
const OPENAI_LOCAL = [
  ['LM Studio', 'http://127.0.0.1:1234/v1'],
  ['llama.cpp', 'http://127.0.0.1:8080/v1'],
  ['vLLM', 'http://127.0.0.1:8000/v1'],
  ['Jan', 'http://127.0.0.1:1337/v1'],
];

// Cloud providers. `kind` decides the wire format. Base URLs can be overridden (for proxies and tests).
export const CLOUD = {
  anthropic: { name: 'Anthropic', kind: 'anthropic', base: process.env.LORE_ANTHROPIC_BASE || 'https://api.anthropic.com', env: ['ANTHROPIC_API_KEY'], keyHint: 'starts with sk-ant-', keyUrl: 'https://console.anthropic.com/settings/keys', prefer: [/sonnet/i, /opus/i, /haiku/i] },
  openai: { name: 'OpenAI', kind: 'openai', base: process.env.LORE_OPENAI_API_BASE || 'https://api.openai.com/v1', env: ['OPENAI_API_KEY'], keyHint: 'starts with sk-', keyUrl: 'https://platform.openai.com/api-keys', prefer: [/^gpt-5(?!.*(nano|audio|realtime|search|image|codex))/i, /^gpt-4\.1(?!.*nano)/i, /^gpt-4o(?!.*(audio|realtime|search|transcribe|tts))/i, /^o\d/i] },
  gemini: { name: 'Google Gemini', kind: 'openai', base: process.env.LORE_GEMINI_BASE || 'https://generativelanguage.googleapis.com/v1beta/openai', env: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'], keyHint: 'from Google AI Studio', keyUrl: 'https://aistudio.google.com/apikey', prefer: [/gemini-[\d.]+-pro(?!.*(tts|image|audio))/i, /gemini-[\d.]+-flash(?!.*(tts|image|audio|lite))/i] },
  openrouter: { name: 'OpenRouter', kind: 'openai', base: process.env.LORE_OPENROUTER_BASE || 'https://openrouter.ai/api/v1', env: ['OPENROUTER_API_KEY'], keyHint: 'starts with sk-or-', keyUrl: 'https://openrouter.ai/keys', prefer: [/anthropic\/claude.*sonnet/i, /openai\/gpt-5/i, /google\/gemini.*pro/i, /qwen.*coder/i] },
  custom: { name: 'OpenAI-compatible API', kind: 'openai', base: process.env.LORE_API_BASE || '', env: ['LORE_API_KEY'], keyHint: 'from your provider', keyUrl: '', prefer: [] },
};
export const isCloud = (provider) => Object.hasOwn(CLOUD, provider);

async function getJSON(url, { ms = 1500, headers = {} } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers });
    if (!r.ok) return { error: r.status, body: await r.text().catch(() => '') };
    return await r.json();
  } catch (e) {
    return { error: e.name === 'AbortError' ? 'timeout' : e.message };
  } finally {
    clearTimeout(t);
  }
}

const PREFERRED = [/qwen2\.5-coder|qwen3-coder|qwen-coder/i, /qwen3|qwen2\.5/i, /llama3\.[123]|llama-3\.[123]/i, /gemma[23]/i, /mistral|mixtral/i, /phi[34]/i, /deepseek/i, /gpt-oss/i];

function rank(models, prefer = PREFERRED) {
  const score = (m) => {
    const i = prefer.findIndex((re) => re.test(m.name));
    const size = m.size || 0;
    const tooBig = size > 24e9 ? 2 : 0;
    const junk = /embed|nomic|bge|minilm|whisper|tts|transcribe|dall-e|image|audio|realtime|moderation|babbage|davinci|search|instruct$/i.test(m.name) ? 100 : 0;
    return (i < 0 ? prefer.length : i) + tooBig + junk + (m.order || 0) * 0.001;
  };
  return models.slice().sort((a, b) => score(a) - score(b));
}
const usable = (n) => !/embed|nomic|bge|minilm|whisper|tts|transcribe|dall-e|moderation|babbage|davinci|realtime/i.test(n);

function authHeaders(provider, key) {
  if (CLOUD[provider]?.kind === 'anthropic') return { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  const h = { authorization: `Bearer ${key}` };
  if (provider === 'openrouter') { h['HTTP-Referer'] = 'https://github.com/kalalwan/lore'; h['X-Title'] = 'lore'; }
  return h;
}

/** Lists a cloud provider's models with this key. Throws a plain-language error when the key or URL is wrong. */
export async function listCloudModels(provider, key, base = CLOUD[provider]?.base) {
  const p = CLOUD[provider];
  if (!p) throw new Error(`Unknown provider ${provider}.`);
  if (!base) throw new Error('This provider needs a base URL, like https://api.groq.com/openai/v1');
  const url = p.kind === 'anthropic' ? `${base.replace(/\/$/, '')}/v1/models?limit=100` : `${base.replace(/\/$/, '')}/models`;
  const j = await getJSON(url, { ms: 12000, headers: authHeaders(provider, key) });
  if (j?.error === 401 || j?.error === 403) throw new Error(`${p.name} didn't accept that key. Check it at ${p.keyUrl || 'your provider'}.`);
  if (j?.error) throw new Error(`Couldn't reach ${p.name} (${j.error}). ${j.error === 'timeout' ? 'Check your connection.' : ''}`.trim());
  const raw = Array.isArray(j?.data) ? j.data : Array.isArray(j?.models) ? j.models : [];
  const models = raw
    .filter((m) => !m.lifecycle || m.lifecycle === 'active')
    .map((m, i) => ({ name: String(m.id || m.name || '').replace(/^models\//, ''), label: m.display_name || m.name || null, order: i }))
    .filter((m) => m.name && usable(m.name));
  if (!models.length) throw new Error(`${p.name} accepted the key but listed no text models.`);
  return rank(models, p.prefer.length ? p.prefer : PREFERRED).map((m) => m.name);
}

/** Local servers that are running right now, plus cloud providers that have a key. */
export async function detectProviders({ cloud = true } = {}) {
  const out = [];
  if (process.env.LORE_PROVIDER === 'none') return out;
  const tags = await getJSON(`${OLLAMA}/api/tags`);
  if (tags?.models) {
    const models = rank(tags.models.map((m) => ({ name: m.name, size: m.size })).filter((m) => !/embed/i.test(m.name)));
    out.push({ id: 'ollama', name: 'Ollama', base: OLLAMA, models: models.map((m) => m.name), running: true, local: true });
  }
  for (const [name, base] of OPENAI_LOCAL) {
    const j = await getJSON(`${base}/models`, { ms: 900 });
    if (j?.data?.length) out.push({ id: 'openai-local', name, base, models: rank(j.data.map((m) => ({ name: m.id }))).map((m) => m.name).filter(usable), running: true, local: true });
  }
  if (process.env.LORE_OPENAI_BASE) {
    const base = process.env.LORE_OPENAI_BASE.replace(/\/$/, '');
    const j = await getJSON(`${base}/models`, { ms: 1500 });
    if (j?.data?.length) out.push({ id: 'openai-local', name: 'Custom', base, models: j.data.map((m) => m.id), running: true, local: true });
  }
  if (cloud) {
    await Promise.all(Object.entries(CLOUD).map(async ([id, p]) => {
      const k = getKey(id, p.env);
      if (!k) return;
      const base = id === 'custom' ? readCustomBase() : p.base;
      try { out.push({ id, name: p.name, base, models: await listCloudModels(id, k.key, base), running: true, local: false, keySource: k.source }); }
      catch (e) { out.push({ id, name: p.name, base, models: [], running: false, local: false, keySource: k.source, error: e.message }); }
    }));
  }
  return out;
}

// The custom provider's base URL is not a secret, so it lives in prefs next to the chosen model.
export function readCustomBase() { return process.env.LORE_API_BASE || readJSON(join(LORE_HOME, 'prefs.json'), {})?.customBase || ''; }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A chat client for the configured provider. cfg = { provider, model, base, name }.
 * Cloud keys are looked up at call time, so a course file never holds one.
 */
export function makeClient(cfg) {
  if (!cfg || !cfg.provider || cfg.provider === 'none') return null;
  const timeoutMs = cfg.timeoutMs || 180000;
  const cloud = CLOUD[cfg.provider];
  const base = (cfg.provider === 'custom' ? cfg.base || readCustomBase() : cloud ? cloud.base : cfg.base || '').replace(/\/$/, '');
  const quirks = {}; // learned per client: parameters this model refuses

  async function once(messages, { json, temperature, maxTokens }) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      if (cfg.provider === 'ollama') {
        const r = await fetch(`${cfg.base}/api/chat`, {
          method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ model: cfg.model, messages, stream: false, format: json ? 'json' : undefined, options: { temperature, num_predict: maxTokens, num_ctx: 8192 }, keep_alive: '10m' }),
        });
        if (!r.ok) throw Object.assign(new Error(`Ollama returned ${r.status}: ${(await r.text()).slice(0, 200)}`), { status: r.status });
        return (await r.json()).message?.content || '';
      }
      const key = cloud ? getKey(cfg.provider, cloud.env)?.key : 'local';
      if (cloud && !key) throw new Error(`No ${cloud.name} key found. Run lore connect.`);
      if (cloud?.kind === 'anthropic') {
        const system = messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n\n');
        const rest = messages.filter((m) => m.role !== 'system').map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }));
        const r = await fetch(`${base}/v1/messages`, {
          method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', ...authHeaders(cfg.provider, key) },
          body: JSON.stringify({ model: cfg.model, max_tokens: maxTokens, ...(quirks.noTemp ? {} : { temperature }), ...(system ? { system: json ? `${system}\nReply with one JSON object and nothing else.` : system } : {}), messages: rest }),
        });
        if (!r.ok) throw Object.assign(new Error(`Anthropic returned ${r.status}: ${(await r.text()).slice(0, 300)}`), { status: r.status, retryAfter: r.headers.get('retry-after') });
        const j = await r.json();
        return (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
      }
      const body = { model: cfg.model, messages };
      if (!quirks.noTemp) body.temperature = temperature;
      if (quirks.completionTokens) body.max_completion_tokens = maxTokens; else body.max_tokens = maxTokens;
      if (json && !quirks.noJsonMode) body.response_format = { type: 'json_object' };
      const r = await fetch(`${base}/chat/completions`, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', ...(cloud ? authHeaders(cfg.provider, key) : { authorization: 'Bearer local' }) }, body: JSON.stringify(body) });
      if (!r.ok) throw Object.assign(new Error(`${cfg.name || cloud?.name || 'Local server'} returned ${r.status}: ${(await r.text()).slice(0, 300)}`), { status: r.status, retryAfter: r.headers.get('retry-after') });
      const j = await r.json();
      return j.choices?.[0]?.message?.content || '';
    } finally {
      clearTimeout(t);
    }
  }

  async function chat(messages, { json = false, temperature = 0.3, maxTokens = 1800 } = {}) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await once(messages, { json, temperature, maxTokens });
      } catch (e) {
        const msg = String(e.message);
        // Some models refuse parameters other models need. Learn and retry once per quirk.
        if (e.status === 400 && /temperature/i.test(msg) && !quirks.noTemp) { quirks.noTemp = true; continue; }
        if (e.status === 400 && /max_tokens/i.test(msg) && /max_completion_tokens/i.test(msg) && !quirks.completionTokens) { quirks.completionTokens = true; continue; }
        if (e.status === 400 && /response_format|json_object/i.test(msg) && !quirks.noJsonMode) { quirks.noJsonMode = true; continue; }
        // Rate limits and overloads: wait and try again, a few times.
        if ([429, 500, 502, 503, 529].includes(e.status) && attempt < 3) { await sleep(Math.min(20000, (Number(e.retryAfter) || 2 ** attempt * 2) * 1000)); continue; }
        if (e.name === 'AbortError') throw new Error(`${cfg.name || cfg.provider} took too long to answer.`);
        throw e;
      }
    }
  }
  async function chatJSON(messages, opts) {
    const raw = await chat(messages, { ...opts, json: true });
    return parseJSONLoose(raw);
  }
  const where = cloud ? `${cloud.name} API` : cfg.name || cfg.provider;
  return { chat, chatJSON, label: `${where} · ${cfg.model}`, cloud: !!cloud };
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
