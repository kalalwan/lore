import { makeScene, STAGE, STAGE_DEFS, backdrop, W, H } from './scenes.js';
import { esc } from './hl.js';
import { ease, clamp } from './figures.js';
import { ensureAudio, startMusic, stopMusic, duck, whoosh, chime } from './sound.js';

const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const XF = 0.55;
export const store = {
  get(k, d) { try { const v = localStorage.getItem('lore.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lore.' + k, JSON.stringify(v)); } catch {} },
};

function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
  const pref = [/premium/i, /enhanced/i, /^Samantha/, /^Ava/, /^Daniel/, /Google US English/, /Natural/i];
  for (const re of pref) { const v = vs.find((x) => re.test(x.name)); if (v) return v; }
  return vs.find((v) => v.localService) || vs[0] || null;
}

function sentencesOf(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  const out = [];
  let start = 0, m;
  const re = /[.!?]+["')\]]?(?=\s+["'(\[]?[A-Z]|$)/g;
  while ((m = re.exec(t))) { if (/\b(e\.g|i\.e|vs|etc)\.$/i.test(t.slice(Math.max(0, m.index - 4), m.index + 1))) continue; out.push(t.slice(start, m.index + m[0].length).trim()); start = m.index + m[0].length; }
  if (start < t.length) out.push(t.slice(start).trim());
  return out.filter(Boolean);
}

export class Player {
  constructor(root, lesson, course, { onTime, onScene, onEnd } = {}) {
    window.__lorePlayer = this;
    this.root = root; this.lesson = lesson; this.course = course;
    this.onTime = onTime || (() => {}); this.onScene = onScene || (() => {}); this.onEnd = onEnd || (() => {});
    this.scenes = lesson.scenes;
    this.starts = []; let acc = 0;
    for (const s of this.scenes) { this.starts.push(acc); acc += s.dur; }
    this.total = acc;
    this.hasAudio = this.scenes.some((s) => s.audio?.file);
    this.audioBase = `/api/projects/${course.id}/audio/`;
    this.t = 0; this.playing = false; this.cur = -1; this.prev = null;
    this.speed = store.get('speed', 1);
    this.voiceOn = store.get('voiceOn', true);
    this.musicOn = store.get('musicOn', true);
    this.captionsOn = store.get('captions', true);
    this.audios = new Map();
    this.build();
    this.goto(0);
    this.render();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick.bind(this));
    this.voice = pickVoice();
    if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { this.voice = pickVoice(); };
  }

  build() {
    const chapters = this.scenes.map((s, i) => `<button class="chap" style="left:${(this.starts[i] / this.total) * 100}%;width:${(s.dur / this.total) * 100}%" data-i="${i}" title="${esc(s.title || s.kind)}"><span></span></button>`).join('');
    this.root.innerHTML = `
      <div class="stage" tabindex="0" aria-label="Lesson video">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" class="stage-svg">
          <defs>${STAGE_DEFS}</defs>
          <g class="bg"></g><g class="prev"></g><g class="cur"></g>
          <rect width="${W}" height="${H}" fill="url(#vignette)" pointer-events="none"/>
          <g class="ticks"></g>
        </svg>
        <div class="caption" aria-live="polite"><div class="cap-line"></div></div>
        <button class="bigplay" aria-label="Play"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg><span>${this.hasAudio ? 'Play with narration' : 'Play'}</span></button>
      </div>
      <div class="controls">
        <button class="ctl play" aria-label="Play"><svg viewBox="0 0 24 24" class="i-play"><path d="M8 5.5v13l11-6.5z"/></svg><svg viewBox="0 0 24 24" class="i-pause"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg></button>
        <span class="time"><span class="now">0:00</span> / ${fmtT(this.total)}</span>
        <div class="scrub" role="slider" aria-label="Seek" tabindex="0"><div class="track">${chapters}</div><div class="fill"></div><div class="knob"></div><div class="hover-tip" hidden></div></div>
        <button class="ctl speed" aria-label="Playback speed">${this.speed}×</button>
        <button class="ctl voice" aria-pressed="${this.voiceOn}" aria-label="Narration" title="Narration"><svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="w" d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
        <button class="ctl music" aria-pressed="${this.musicOn}" aria-label="Music" title="Background score"><svg viewBox="0 0 24 24"><path d="M9 17.5V6l10-2v11.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="6.5" cy="17.5" r="2.5"/><circle cx="16.5" cy="15.5" r="2.5"/></svg></button>
        <button class="ctl cc" aria-pressed="${this.captionsOn}" aria-label="Captions">CC</button>
        <button class="ctl fs" aria-label="Full screen"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
      </div>`;
    const $ = (s) => this.root.querySelector(s);
    this.el = { stage: $('.stage'), bg: $('.bg'), prev: $('.prev'), cur: $('.cur'), ticks: $('.ticks'), cap: $('.cap-line'), capBox: $('.caption'), big: $('.bigplay'), play: $('.play'), now: $('.now'), scrub: $('.scrub'), fill: $('.fill'), knob: $('.knob'), tip: $('.hover-tip'), speed: $('.speed'), voice: $('.voice'), music: $('.music'), cc: $('.cc'), fs: $('.fs') };
    this.el.capBox.hidden = !this.captionsOn;
    this.el.big.onclick = (e) => { e.stopPropagation(); this.toggle(); };
    this.el.play.onclick = () => this.toggle();
    this.el.stage.addEventListener('click', () => this.toggle());
    this.el.speed.onclick = () => {
      const opts = [1, 1.25, 1.5, 0.85];
      this.speed = opts[(opts.indexOf(this.speed) + 1) % opts.length];
      store.set('speed', this.speed);
      this.el.speed.textContent = `${this.speed}×`;
      for (const a of this.audios.values()) a.playbackRate = this.speed;
    };
    this.el.voice.onclick = () => {
      this.voiceOn = !this.voiceOn; store.set('voiceOn', this.voiceOn);
      this.el.voice.setAttribute('aria-pressed', this.voiceOn);
      for (const a of this.audios.values()) a.muted = !this.voiceOn;
      if (!this.voiceOn && 'speechSynthesis' in window) speechSynthesis.cancel();
    };
    this.el.music.onclick = () => {
      this.musicOn = !this.musicOn; store.set('musicOn', this.musicOn);
      this.el.music.setAttribute('aria-pressed', this.musicOn);
      if (this.musicOn && this.playing) startMusic(); else stopMusic();
    };
    this.el.cc.onclick = () => { this.captionsOn = !this.captionsOn; store.set('captions', this.captionsOn); this.el.cc.setAttribute('aria-pressed', this.captionsOn); this.el.capBox.hidden = !this.captionsOn; };
    this.el.fs.onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else this.root.requestFullscreen?.(); };
    const at = (e) => { const r = this.el.scrub.getBoundingClientRect(); return clamp(((e.clientX - r.left) / r.width) * this.total, 0, this.total); };
    this.el.scrub.addEventListener('pointerdown', (e) => { this.el.scrub.setPointerCapture(e.pointerId); this.scrubbing = true; this.seek(at(e)); });
    this.el.scrub.addEventListener('pointermove', (e) => {
      const t = at(e);
      if (this.scrubbing) this.seek(t);
      const i = this.sceneAt(t);
      this.el.tip.hidden = false;
      this.el.tip.textContent = `${fmtT(t)} · ${this.scenes[i].title || this.scenes[i].kind}`;
      this.el.tip.style.left = `${(t / this.total) * 100}%`;
    });
    this.el.scrub.addEventListener('pointerleave', () => { this.el.tip.hidden = true; });
    this.el.scrub.addEventListener('pointerup', () => { this.scrubbing = false; });
    this.el.scrub.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') this.seek(this.t + 5); if (e.key === 'ArrowLeft') this.seek(this.t - 5); });
    this.keys = (e) => {
      if (e.target.closest('input, textarea, [contenteditable]') || e.metaKey || e.ctrlKey) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); this.toggle(); }
      else if (e.key === 'ArrowRight' && !e.target.closest('.scrub')) this.seek(this.t + 5);
      else if (e.key === 'ArrowLeft' && !e.target.closest('.scrub')) this.seek(this.t - 5);
      else if (e.key === ']' || e.key === 'n') this.sceneJump(1);
      else if (e.key === '[' || e.key === 'p') this.sceneJump(-1);
      else if (e.key === 'f') this.el.fs.click();
      else if (e.key === 'c') this.el.cc.click();
      else if (e.key === 'm') this.el.voice.click();
    };
    document.addEventListener('keydown', this.keys);
  }

  audioFor(i) {
    const s = this.scenes[i];
    if (!s?.audio?.file) return null;
    if (!this.audios.has(i)) {
      const a = new Audio(this.audioBase + encodeURIComponent(s.audio.file));
      a.preload = 'auto';
      a.playbackRate = this.speed;
      a.muted = !this.voiceOn;
      a.onplay = () => duck(true);
      a.onpause = a.onended = () => { a._pending = false; duck(false); };
      a.onerror = () => { a._bad = true; a._pending = false; };
      this.audios.set(i, a);
    }
    return this.audios.get(i);
  }

  sceneAt(t) { let i = 0; for (let j = 0; j < this.starts.length; j++) if (t >= this.starts[j]) i = j; return i; }
  sceneJump(d) { this.seekScene(clamp(this.cur + d, 0, this.scenes.length - 1)); }

  goto(i) {
    if (this.cur >= 0 && this.cur !== i) {
      this.prev = { i: this.cur, r: this.r };
      const a = this.audios.get(this.cur);
      if (a) a.pause();
      if ('speechSynthesis' in window) speechSynthesis.cancel();
      if (this.playing) whoosh();
    }
    this.cur = i;
    const sc = this.scenes[i];
    try { this.r = makeScene(sc, { pal: STAGE, course: this.course, dur: sc.dur }); } catch (e) { console.error(e); this.r = { static: '', frame: () => `<text x="72" y="140" class="sx-h2">${esc(sc.title || '')}</text>` }; }
    this.el.ticks.innerHTML = this.scenes.map((_, j) => `<rect x="${W - 72 - (this.scenes.length - j) * 26}" y="40" width="20" height="4" rx="2" fill="${j === i ? STAGE.hl : j < i ? 'rgba(247,192,74,.45)' : 'rgba(150,180,240,.25)'}"/>`).join('');
    this.caption = null;
    this.audioFor(i);
    this.audioFor(i + 1);
    this.spoke = false;
    this.onScene(i, sc);
  }

  captionAt(sc, lt) {
    const lead = sc.lead || 0;
    let sents = sc.audio?.sentences;
    if (!sents?.length) {
      const parts = sentencesOf(sc.narration);
      const total = parts.reduce((x, p) => x + p.length, 0) || 1;
      const span = Math.max(1, sc.dur - lead - 0.6);
      let acc = 0;
      sents = parts.map((p) => { const s = { text: p, start: (acc / total) * span }; acc += p.length; s.end = (acc / total) * span; return s; });
    }
    const la = lt - lead;
    let idx = sents.findIndex((s, i) => la < (sents[i + 1]?.start ?? Infinity));
    if (idx < 0) idx = sents.length - 1;
    const s = sents[Math.max(0, idx)];
    const words = s.text.split(/\s+/);
    const k = clamp((la - s.start) / Math.max(0.3, s.end - s.start), 0, 1);
    return { idx, words, said: la < 0 ? 0 : Math.ceil(k * words.length) };
  }

  render() {
    const i = this.sceneAt(this.t);
    if (i !== this.cur) this.goto(i);
    const sc = this.scenes[i];
    const lt = this.t - this.starts[i];
    this.el.bg.innerHTML = backdrop(this.t);
    const p = clamp(lt / sc.dur, 0, 1);
    const cam = `translate(640 360) scale(${(1 + 0.022 * ease(p)).toFixed(4)}) translate(${(-640 + Math.sin(this.t * 0.11) * 6).toFixed(1)} ${(-360 + Math.cos(this.t * 0.09) * 4).toFixed(1)})`;
    const fade = ease(clamp(lt / XF, 0, 1));
    let body = '';
    try { body = this.r.static + this.r.frame(lt); } catch (e) { console.error(e); }
    this.el.cur.setAttribute('transform', cam);
    this.el.cur.setAttribute('opacity', fade.toFixed(3));
    this.el.cur.innerHTML = body;
    if (this.prev && lt < XF && this.prev.i !== i) {
      const ps = this.scenes[this.prev.i];
      let pb = '';
      try { pb = this.prev.r.static + this.prev.r.frame(ps.dur); } catch {}
      this.el.prev.setAttribute('opacity', (1 - fade).toFixed(3));
      this.el.prev.setAttribute('transform', `translate(640 360) scale(${(1.022 + 0.05 * fade).toFixed(4)}) translate(-640 -360)`);
      this.el.prev.innerHTML = pb;
    } else if (this.el.prev.innerHTML) { this.el.prev.innerHTML = ''; }
    const k = this.t / this.total;
    this.el.fill.style.width = `${k * 100}%`;
    this.el.knob.style.left = `${k * 100}%`;
    this.el.now.textContent = fmtT(this.t);
    if (this.captionsOn) {
      const c = this.captionAt(sc, lt);
      const key = `${i}:${c.idx}`;
      if (this.caption !== key) { this.caption = key; this.el.cap.innerHTML = c.words.map((w) => `<span>${esc(w)}</span>`).join(' '); this.capEls = [...this.el.cap.children]; this.el.cap.classList.remove('in'); void this.el.cap.offsetWidth; this.el.cap.classList.add('in'); }
      if (this.capSaid !== `${key}:${c.said}`) { this.capSaid = `${key}:${c.said}`; this.capEls.forEach((el, j) => { el.classList.toggle('said', j < c.said); el.classList.toggle('now', j === c.said - 1); }); }
    }
    this.onTime(this.t, i);
  }

  tick(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.playing && !this.scrubbing) {
      const i = this.cur;
      const sc = this.scenes[i];
      const lt = this.t - this.starts[i];
      const a0 = this.audios.get(i);
      const a = a0 && !a0._bad ? a0 : null;
      const lead = sc.lead || 0;
      if (a && this.voiceOn) {
        if (lt >= lead && !a.ended && a.paused && !a._pending && lt - lead < (sc.audio.dur || 0) - 0.05) {
          try { a.currentTime = Math.max(0, lt - lead); } catch {}
          a._pending = true;
          a.play().then(() => { a._pending = false; }).catch(() => { a._pending = false; a._bad = a._bad || !!a.error; });
        }
        if (!a.paused && !a.ended && a.currentTime > 0) this.t = Math.max(this.t, this.starts[i] + lead + a.currentTime);
        else this.t += dt * this.speed;
      } else {
        if (!a && this.voiceOn && !this.spoke && lt >= 0.3 && 'speechSynthesis' in window) this.speak(sc);
        const end = this.starts[i] + sc.dur;
        let nt = this.t + dt * this.speed;
        if (this.speaking && nt >= end - 0.05) { this.hold = (this.hold || 0) + dt; if (this.hold < 8) nt = end - 0.05; } else this.hold = 0;
        this.t = nt;
      }
      if (this.t >= this.total) { this.t = this.total - 0.001; this.pause(); this.render(); this.onEnd(); }
      else this.render();
    }
    this.raf = requestAnimationFrame(this.tick.bind(this));
  }

  speak(sc) {
    this.spoke = true;
    const u = new SpeechSynthesisUtterance(sc.narration);
    if (this.voice) u.voice = this.voice;
    u.rate = Math.min(2, 1.02 * this.speed);
    this.speaking = true;
    u.onend = u.onerror = () => { this.speaking = false; };
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  play() {
    if (this.t >= this.total - 0.05) this.seek(0);
    ensureAudio();
    if (this.musicOn) startMusic();
    this.playing = true;
    this.root.classList.add('playing', 'started');
    chime(this.cur === 0 ? 72 : 76);
  }
  pause() {
    this.playing = false;
    this.root.classList.remove('playing');
    for (const a of this.audios.values()) a.pause();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.speaking = false; this.spoke = false;
    stopMusic();
  }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) {
    for (const a of this.audios.values()) a.pause();
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.speaking = false; this.spoke = false;
    this.t = clamp(t, 0, this.total - 0.01);
    this.prev = null;
    this.render();
  }
  seekScene(i) { this.seek(this.starts[i] + 0.01); }
  destroy() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('keydown', this.keys);
    for (const a of this.audios.values()) { a.pause(); a.src = ''; }
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    stopMusic();
  }
}
