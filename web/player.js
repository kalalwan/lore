import { makeScene, palette, W, H } from './scenes.js';
import { esc } from './hl.js';

const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const store = {
  get(k, d) { try { const v = localStorage.getItem('lore.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lore.' + k, JSON.stringify(v)); } catch {} },
};

function pickVoice() {
  if (!('speechSynthesis' in window)) return null;
  const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
  const saved = store.get('voice', null);
  if (saved) { const v = vs.find((x) => x.name === saved); if (v) return v; }
  const pref = [/premium/i, /enhanced/i, /^Samantha/, /^Ava/, /^Daniel/, /^Karen/, /Google US English/, /Natural/i, /^Alex$/];
  for (const re of pref) { const v = vs.find((x) => re.test(x.name)); if (v) return v; }
  return vs.find((v) => v.localService) || vs[0] || null;
}

export class Player {
  constructor(root, lesson, course, { onTime, onScene, onEnd } = {}) {
    this.root = root; this.lesson = lesson; this.course = course;
    this.onTime = onTime || (() => {}); this.onScene = onScene || (() => {}); this.onEnd = onEnd || (() => {});
    this.scenes = lesson.scenes;
    this.starts = []; let acc = 0;
    for (const s of this.scenes) { this.starts.push(acc); acc += s.dur; }
    this.total = acc;
    this.t = 0; this.playing = false; this.cur = -1; this.speed = store.get('speed', 1);
    this.voiceOn = store.get('voiceOn', true) && 'speechSynthesis' in window;
    this.captionsOn = store.get('captions', true);
    this.speechDone = true; this.utterance = null; this.wordIdx = -1;
    this.build();
    this.pal = palette();
    this.goto(0);
    this.raf = requestAnimationFrame(this.tick.bind(this));
    this.last = performance.now();
    if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = () => { this.voice = pickVoice(); };
    this.voice = pickVoice();
    this.mq = matchMedia('(prefers-color-scheme: dark)');
    this.onTheme = () => { this.pal = palette(); this.cur = -1; this.render(); };
    this.mq.addEventListener?.('change', this.onTheme);
    window.addEventListener('lore-theme', this.onTheme);
  }

  build() {
    const chapters = this.scenes.map((s, i) => `<button class="chap" style="left:${(this.starts[i] / this.total) * 100}%;width:${(s.dur / this.total) * 100}%" data-i="${i}" title="${esc(s.title || s.kind)}"><span></span></button>`).join('');
    this.root.innerHTML = `
      <div class="stage" tabindex="0" aria-label="Lesson video">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img">
          <defs><pattern id="dots" width="32" height="32" patternUnits="userSpaceOnUse"><circle cx="1.5" cy="1.5" r="1.5" class="dot-grid"/></pattern></defs>
          <rect width="${W}" height="${H}" class="stage-bg"/><rect width="${W}" height="${H}" fill="url(#dots)"/>
          <g class="dyn-under"></g><g class="static"></g><g class="dyn"></g>
          <g class="titleblock"><text x="1208" y="48" text-anchor="end" class="tb"></text></g>
        </svg>
        <div class="caption" aria-live="polite"></div>
        <button class="bigplay" aria-label="Play"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z"/></svg></button>
      </div>
      <div class="controls">
        <button class="ctl play" aria-label="Play"><svg viewBox="0 0 24 24" class="i-play"><path d="M8 5.5v13l11-6.5z"/></svg><svg viewBox="0 0 24 24" class="i-pause"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg></button>
        <span class="time"><span class="now">0:00</span> / ${fmtT(this.total)}</span>
        <div class="scrub" role="slider" aria-label="Seek" tabindex="0"><div class="track">${chapters}</div><div class="fill"></div><div class="knob"></div></div>
        <button class="ctl speed" aria-label="Playback speed">${this.speed}×</button>
        <button class="ctl voice" aria-pressed="${this.voiceOn}" aria-label="Narration voice" title="Narration voice (on-device)"><svg viewBox="0 0 24 24"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path class="w" d="M15.5 8.5a5 5 0 0 1 0 7M18 6a8.5 8.5 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg></button>
        <button class="ctl cc" aria-pressed="${this.captionsOn}" aria-label="Captions">CC</button>
        <button class="ctl fs" aria-label="Full screen"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button>
      </div>`;
    const $ = (s) => this.root.querySelector(s);
    this.el = { stage: $('.stage'), stat: $('.static'), dyn: $('.dyn'), under: $('.dyn-under'), tb: $('.tb'), cap: $('.caption'), big: $('.bigplay'), play: $('.play'), now: $('.now'), scrub: $('.scrub'), fill: $('.fill'), knob: $('.knob'), speed: $('.speed'), voice: $('.voice'), cc: $('.cc'), fs: $('.fs') };
    this.el.cap.hidden = !this.captionsOn;
    this.el.big.onclick = () => this.toggle();
    this.el.play.onclick = () => this.toggle();
    this.el.stage.addEventListener('click', (e) => { if (e.target.closest('.bigplay')) return; this.toggle(); });
    this.el.speed.onclick = () => {
      const opts = [1, 1.25, 1.5, 0.85];
      this.speed = opts[(opts.indexOf(this.speed) + 1) % opts.length];
      store.set('speed', this.speed);
      this.el.speed.textContent = `${this.speed}×`;
      if (this.playing && this.voiceOn) this.speak(true);
    };
    this.el.voice.onclick = () => {
      if (!('speechSynthesis' in window)) return;
      this.voiceOn = !this.voiceOn; store.set('voiceOn', this.voiceOn);
      this.el.voice.setAttribute('aria-pressed', this.voiceOn);
      if (!this.voiceOn) { speechSynthesis.cancel(); this.speechDone = true; } else if (this.playing) this.speak(true);
    };
    this.el.cc.onclick = () => { this.captionsOn = !this.captionsOn; store.set('captions', this.captionsOn); this.el.cc.setAttribute('aria-pressed', this.captionsOn); this.el.cap.hidden = !this.captionsOn; };
    this.el.fs.onclick = () => { const r = this.root; if (document.fullscreenElement) document.exitFullscreen(); else r.requestFullscreen?.(); };
    const seekFrom = (e) => { const r = this.el.scrub.getBoundingClientRect(); this.seek(((e.clientX - r.left) / r.width) * this.total); };
    this.el.scrub.addEventListener('pointerdown', (e) => { this.el.scrub.setPointerCapture(e.pointerId); this.scrubbing = true; seekFrom(e); });
    this.el.scrub.addEventListener('pointermove', (e) => { if (this.scrubbing) seekFrom(e); });
    this.el.scrub.addEventListener('pointerup', () => { this.scrubbing = false; if (this.playing && this.voiceOn) this.speak(true); });
    this.el.scrub.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') this.seek(this.t + 5); if (e.key === 'ArrowLeft') this.seek(this.t - 5); });
    this.keys = (e) => {
      if (e.target.closest('input, textarea, [contenteditable]')) return;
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

  sceneAt(t) { let i = 0; for (let j = 0; j < this.starts.length; j++) if (t >= this.starts[j]) i = j; return i; }
  sceneJump(d) { const i = Math.max(0, Math.min(this.scenes.length - 1, this.cur + d)); this.seek(this.starts[i] + 0.01); if (this.playing && this.voiceOn) this.speak(true); }

  goto(i) {
    this.cur = i;
    const sc = this.scenes[i];
    this.ctx = { pal: this.pal || palette(), course: this.course, dur: sc.dur };
    try { this.r = makeScene(sc, this.ctx); } catch (e) { console.error(e); this.r = { static: `<text x="72" y="140" class="st-h2">${esc(sc.title || '')}</text>`, frame: () => '' }; }
    this.el.stat.innerHTML = this.r.static;
    this.el.tb.textContent = `${this.lesson.title} · ${i + 1} / ${this.scenes.length}`;
    this.el.cap.innerHTML = `<span>${esc(sc.narration)}</span>`;
    this.words = null;
    this.onScene(i, sc);
  }

  render() {
    const i = this.sceneAt(this.t);
    if (i !== this.cur) this.goto(i);
    const lt = this.t - this.starts[i];
    let out = '';
    try { out = this.r.frame(lt); } catch (e) { console.error(e); }
    if (this.r.under) { this.el.under.innerHTML = out; this.el.dyn.innerHTML = ''; } else { this.el.dyn.innerHTML = out; this.el.under.innerHTML = ''; }
    const k = this.t / this.total;
    this.el.fill.style.width = `${k * 100}%`;
    this.el.knob.style.left = `${k * 100}%`;
    this.el.now.textContent = fmtT(this.t);
    this.el.scrub.setAttribute('aria-valuenow', Math.round(this.t));
    this.captionProgress(lt, this.scenes[i]);
    this.onTime(this.t, i);
  }

  captionProgress(lt, sc) {
    if (!this.captionsOn) return;
    if (!this.words) {
      this.words = sc.narration.split(/(\s+)/);
      let sent = 0;
      this.wordSent = [];
      this.el.cap.innerHTML = this.words.map((w, j) => {
        if (/^\s+$/.test(w)) return w;
        const html = `<span data-s="${sent}">${esc(w)}</span>`;
        this.wordSent.push(sent);
        if (/[.!?]["')]?$/.test(w)) sent++;
        return html;
      }).join('');
      this.wordEls = [...this.el.cap.querySelectorAll('span')];
      this.curSent = -1;
    }
    let n;
    if (this.voiceOn && this.playing && this.charIdx != null && this.speakingScene === this.cur) {
      let acc = this.speakOffset || 0; n = 0;
      for (const w of this.words) { acc += w.length; if (!/^\s+$/.test(w)) n++; if (acc > this.charIdx) break; }
    } else n = Math.floor(this.wordEls.length * Math.min(1, lt / (sc.dur * 0.92)));
    if (n !== this.wordIdx) {
      this.wordIdx = n;
      const cs = this.wordSent[Math.min(this.wordSent.length - 1, Math.max(0, n - 1))] ?? 0;
      this.wordEls.forEach((el, j) => { el.classList.toggle('said', j < n); el.hidden = this.wordSent[j] !== cs; });
    }
  }

  speak(fromHere = false) {
    if (!this.voiceOn || !('speechSynthesis' in window)) { this.speechDone = true; return; }
    speechSynthesis.cancel();
    const sc = this.scenes[this.cur];
    let text = sc.narration;
    let offset = 0;
    if (fromHere) {
      const frac = (this.t - this.starts[this.cur]) / sc.dur;
      if (frac > 0.04) {
        const words = text.split(' ');
        const skip = Math.floor(words.length * Math.min(0.95, frac));
        offset = words.slice(0, skip).join(' ').length + (skip ? 1 : 0);
        text = words.slice(skip).join(' ');
      }
    }
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.rate = Math.min(2, 1.02 * this.speed);
    u.pitch = 1;
    this.speechDone = false;
    this.speakingScene = this.cur;
    this.speakOffset = offset;
    this.charIdx = 0;
    u.onboundary = (e) => { if (this.utterance === u) this.charIdx = offset + e.charIndex; };
    u.onend = u.onerror = () => { if (this.utterance === u) { this.speechDone = true; this.charIdx = null; } };
    this.utterance = u;
    speechSynthesis.speak(u);
  }

  tick(now) {
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.playing && !this.scrubbing) {
      const before = this.cur;
      const end = this.starts[before] + this.scenes[before].dur;
      let nt = this.t + dt * this.speed;
      const holding = this.voiceOn && !this.speechDone && this.speakingScene === before;
      if (nt >= end - 0.02 && holding) {
        this.holdTime = (this.holdTime || 0) + dt;
        if (this.holdTime > 8) { this.speechDone = true; this.holdTime = 0; }
        else nt = end - 0.02;
      } else this.holdTime = 0;
      this.t = Math.min(this.total, nt);
      if (this.t >= this.total) { this.pause(); this.t = this.total; this.render(); this.onEnd(); }
      else {
        this.render();
        if (this.cur !== before) this.speak(false);
      }
    }
    this.raf = requestAnimationFrame(this.tick.bind(this));
  }

  play() {
    if (this.t >= this.total - 0.05) this.seek(0);
    this.playing = true;
    this.root.classList.add('playing');
    this.speak(true);
  }
  pause() {
    this.playing = false;
    this.root.classList.remove('playing');
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    this.speechDone = true;
  }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) {
    this.t = Math.max(0, Math.min(this.total - 0.01, t));
    const was = this.cur;
    this.render();
    if (this.playing && (this.cur !== was || !this.scrubbing)) this.speak(true);
  }
  seekScene(i) { this.seek(this.starts[i] + 0.01); }
  destroy() {
    cancelAnimationFrame(this.raf);
    document.removeEventListener('keydown', this.keys);
    this.mq.removeEventListener?.('change', this.onTheme);
    window.removeEventListener('lore-theme', this.onTheme);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }
}

export { store };
