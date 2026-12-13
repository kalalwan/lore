import { wrap, H } from './scenes.js';
import { esc } from './hl.js';
import { clamp } from './figures.js';
import { LiveScore, audioContext } from './audio/live.js';
import { Film } from './film.js';
import { captionAt } from './gl/captions.js';

const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const XF = 0.55;
export const store = {
  get(k, d) { try { const v = localStorage.getItem('lore.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('lore.' + k, JSON.stringify(v)); } catch {} },
};

export class Player {
  constructor(root, lesson, course, { onTime, onScene, onEnd, onAnswer, scenes, cast, answers } = {}) {
    window.__lorePlayer = this;
    this.root = root; this.lesson = lesson; this.course = course;
    this.onTime = onTime || (() => {}); this.onScene = onScene || (() => {}); this.onEnd = onEnd || (() => {}); this.onAnswer = onAnswer || (() => {});
    this.scenes = scenes || lesson.scenes;
    this.cast = cast || null;
    this.answers = answers || {};
    this.starts = []; let acc = 0;
    for (const s of this.scenes) { this.starts.push(acc); acc += s.dur; }
    this.total = acc;
    this.hasAudio = this.scenes.some((s) => s.audio?.file);
    // an exported site reads recordings from its data folder; the local server serves them from the repo
    this.audioBase = window.LORE_STATIC ? `${window.LORE_STATIC.data}${course.id}/audio/` : `api/projects/${course.id}/audio/`;
    this.t = 0; this.playing = false; this.cur = -1; this.prev = null;
    this.speed = store.get('speed', 1);
    this.voiceOn = store.get('voiceOn', true);
    this.musicOn = store.get('musicOn', true);
    this.captionsOn = store.get('captions', true);
    this.audios = new Map();
    this.score = new LiveScore(this.scenes, this.total);
    this.build();
    this.goto(0);
    this.render();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick.bind(this));
  }

  build() {
    const chapters = this.scenes.map((s, i) => `<button class="chap" style="left:${(this.starts[i] / this.total) * 100}%;width:${(s.dur / this.total) * 100}%" data-i="${i}" title="${esc(s.title || s.kind)}"><span></span></button>`).join('');
    this.root.innerHTML = `
      <div class="stage" tabindex="0" aria-label="Lesson video">
        <canvas class="stage-gl" role="img" aria-label="${esc(this.lesson.title || 'Lesson')}"></canvas>
        <div class="sr-caption" aria-live="polite"></div>
        <div class="check-ui" hidden></div>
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
    this.el = { canvas: $('.stage-gl'), srCap: $('.sr-caption'), checkUI: $('.check-ui'), stage: $('.stage'), big: $('.bigplay'), play: $('.play'), now: $('.now'), scrub: $('.scrub'), fill: $('.fill'), knob: $('.knob'), tip: $('.hover-tip'), speed: $('.speed'), voice: $('.voice'), music: $('.music'), cc: $('.cc'), fs: $('.fs') };
    this.makeStage();
    this.el.big.onclick = (e) => { e.stopPropagation(); this.toggle(); };
    this.el.play.onclick = () => this.toggle();
    this.el.stage.addEventListener('click', (e) => { if (!e.target.closest('.check-ui')) this.toggle(); });
    this.el.speed.onclick = () => {
      const opts = [1, 1.25, 1.5, 0.85];
      this.speed = opts[(opts.indexOf(this.speed) + 1) % opts.length];
      store.set('speed', this.speed);
      this.el.speed.textContent = `${this.speed}×`;
      for (const a of this.audios.values()) a.playbackRate = this.speed;
      if (this.playing && this.musicOn) this.score.play(this.t, this.speed);
    };
    if (!this.hasAudio) {
      this.el.voice.disabled = true;
      this.el.voice.title = 'This lesson has captions only';
      this.el.voice.setAttribute('aria-pressed',false);
    }
    this.el.voice.onclick = () => {
      this.voiceOn = !this.voiceOn; store.set('voiceOn', this.voiceOn);
      this.el.voice.setAttribute('aria-pressed', this.voiceOn);
      for (const a of this.audios.values()) a.muted = !this.voiceOn;
    };
    this.el.music.onclick = () => {
      this.musicOn = !this.musicOn; store.set('musicOn', this.musicOn);
      this.el.music.setAttribute('aria-pressed', this.musicOn);
      if (this.musicOn && this.playing) this.score.play(this.t, this.speed); else this.score.stop();
    };
    this.el.cc.onclick = () => { this.captionsOn = !this.captionsOn; store.set('captions', this.captionsOn); this.el.cc.setAttribute('aria-pressed', this.captionsOn); this.render(); };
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
      if (e.target.closest('input, textarea, select, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
      if ((e.key === ' ' || e.key === 'Enter') && e.target.closest('button, a, [role=slider]')) return;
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
      const a = new Audio(window.LORE_AUDIO?.[s.audio.file] || this.audioBase + encodeURIComponent(s.audio.file));
      a.preload = 'auto';
      a.playbackRate = this.speed;
      a.muted = !this.voiceOn;
      a.onpause = a.onended = () => { a._pending = false; };
      a.onerror = () => { a._bad = true; a._pending = false; };
      this.audios.set(i, a);
    }
    return this.audios.get(i);
  }

  sceneAt(t) { let i = 0; for (let j = 0; j < this.starts.length; j++) if (t >= this.starts[j]) i = j; return i; }
  sceneJump(d) { this.seekScene(clamp(this.cur + d, 0, this.scenes.length - 1)); }

  goto(i) {
    if (this.cur >= 0 && this.cur !== i) {
      const a = this.audios.get(this.cur);
      if (a) a.pause();
    }
    this.cur = i;
    const sc = this.scenes[i];
    this.caption = null;
    this.audioFor(i);
    this.audioFor(i + 1);
    this.checkFor = null;
    this.showCheck(false);
    this.root.classList.toggle('paper', sc.kind === 'machine');
    this.onScene(i, sc);
  }

  // The film canvas: built once per player, sized to the element, at most 1920×1080.
  makeStage() {
    try {
      this.stage = new Film(this.el.canvas, { width: 1280, height: 720, base: '' });
    } catch (e) {
      this.el.stage.classList.add('no-gl');
      this.el.stage.insertAdjacentHTML('beforeend', `<p class="gl-missing">${esc(e.message)}</p>`);
      this.stage = null;
      return;
    }
    this.stage.load(this.scenes, this.course, { interactive: true });
    const fit = () => {
      const r = this.el.stage.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.min(1920, Math.max(320, Math.round(r.width * dpr)));
      const h = Math.round((w * 9) / 16);
      if (this.stage && (w !== this.stage.canvas.width || h !== this.stage.canvas.height)) { this.stage.resize(w, h); this.render(); }
    };
    this.ro = new ResizeObserver(fit);
    this.ro.observe(this.el.stage);
    this.stage.init().then(() => { this.stageReady = true; fit(); this.render(); });
  }

  render() {
    const i = this.sceneAt(this.t);
    if (i !== this.cur) this.goto(i);
    const sc = this.scenes[i];
    const lt = this.t - this.starts[i];
    const cap = captionAt(sc, lt);
    if (this.stage && this.stageReady) {
      try { this.stage.frame(this.t, { frame: Math.floor(this.t * 60), caption: this.captionsOn && !this.root.classList.contains('checking') ? cap : null, live: true }); } catch (e) { console.error(e); }
    }
    const key = cap ? `${i}:${cap.idx}` : '';
    if (cap && this.caption !== key) { this.caption = key; this.el.srCap.textContent = cap.words.join(' '); }
    const k = this.t / this.total;
    this.el.fill.style.width = `${k * 100}%`;
    this.el.knob.style.left = `${k * 100}%`;
    this.el.now.textContent = fmtT(this.t);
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
        // no recording for this scene: captions carry it (lore never falls back to the browser's robotic voice)
        const end = this.starts[i] + sc.dur;
        let nt = this.t + dt * this.speed;
        this.t = nt;
      }
      const sc2 = this.scenes[this.cur];
      if (sc2.kind === 'check' && !this.isAnswered(this.cur)) {
        const end = this.starts[this.cur] + sc2.dur - 0.05;
        if (this.t >= end) { this.t = end; this.showCheck(true); }
      }
      // keep the score in step with the lesson clock: hold it while a check waits, re-sync if it drifts
      const waiting = this.root.classList.contains('checking') && this.el.checkUI.classList.contains('waiting');
      if (this.musicOn && this.score.buffer) {
        if (waiting) this.score.stop();
        else if (!this.score.playing || Math.abs(this.score.position() - this.t) > 0.35) this.score.play(this.t, this.speed);
      }
      if (this.t >= this.total) { this.t = this.total - 0.001; this.pause(); this.render(); this.onEnd(); }
      else this.render();
    }
    this.raf = requestAnimationFrame(this.tick.bind(this));
  }

  isAnswered(i) { const q = this.scenes[i]?.data?.quiz; return q != null && this.answers[q] != null; }
  // The check waits for an answer. Options are real buttons over the stage, so they work in full screen and from the keyboard.
  showCheck(waiting = false) {
    const sc = this.scenes[this.cur];
    this.root.classList.toggle('checking', sc?.kind === 'check');
    if (sc?.kind !== 'check') { this.el.checkUI.hidden = true; this.el.checkUI.innerHTML = ''; this.checkFor = null; return; }
    const d = sc.data;
    const a = this.answers[d.quiz];
    const key = `${this.cur}:${a ?? ''}:${waiting}`;
    if (this.checkFor === key) return;
    this.checkFor = key;
    // Over the picture on wide screens; under it on phones, where the stage is too small to hold the options.
    const narrow = window.matchMedia('(max-width: 700px)').matches;
    if (narrow && this.el.checkUI.parentElement === this.el.stage) this.el.stage.after(this.el.checkUI);
    else if (!narrow && this.el.checkUI.parentElement !== this.el.stage) this.el.stage.append(this.el.checkUI);
    this.el.checkUI.hidden = false;
    this.el.checkUI.classList.toggle('waiting', waiting && a == null);
    this.el.checkUI.classList.toggle('answered', a != null);
    // sit just under the question drawn on the stage (same wrapping as the check scene)
    const qLines = Math.min(3, wrap(d.q, 36).length);
    this.el.checkUI.style.top = `${(((170 + (qLines - 1) * 58 + 34) / H) * 100).toFixed(1)}%`;
    this.el.checkUI.innerHTML = `<div class="ck-opts" role="group" aria-label="${esc(d.q)}">${d.options.map((o, j) => `<button class="ck-opt ${a == null ? '' : j === d.answer ? 'is-answer' : j === a ? 'is-picked' : ''}" data-o="${j}" ${a != null ? 'disabled' : ''}><b>${String.fromCharCode(65 + j)}</b><span>${esc(o)}</span></button>`).join('')}</div>${a != null ? `<div class="ck-foot"><p class="ck-explain"><b>${a === d.answer ? 'Right.' : 'Not quite.'}</b> ${esc(d.explain || '')}</p><button class="ck-go">Continue</button></div>` : waiting ? '<p class="ck-hint">Pick an answer to continue</p>' : ''}`;
    this.el.checkUI.querySelectorAll('.ck-opt').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); this.answers[d.quiz] = Number(b.dataset.o); this.onAnswer(d.quiz, Number(b.dataset.o)); this.checkFor = null; this.showCheck(); }));
    const go = this.el.checkUI.querySelector('.ck-go');
    if (go) { go.onclick = (e) => { e.stopPropagation(); this.el.checkUI.hidden = true; this.root.classList.remove('checking'); if (!this.playing) this.play(); }; if (waiting) go.focus({ preventScroll: true }); }
    if (waiting && a == null) this.el.checkUI.querySelector('.ck-opt')?.focus({ preventScroll: true });
  }

  play() {
    if (this.t >= this.total - 0.05) this.seek(0);
    audioContext();
    this.playing = true;
    this.root.classList.add('playing', 'started');
    if (this.musicOn) { if (this.score.buffer) this.score.play(this.t, this.speed); else this.score.ready.then(() => { if (this.playing && this.musicOn) this.score.play(this.t, this.speed); }); }
  }
  pause() {
    this.playing = false;
    this.root.classList.remove('playing');
    for (const a of this.audios.values()) a.pause();
    this.score.stop();
  }
  toggle() { this.playing ? this.pause() : this.play(); }
  seek(t) {
    for (const a of this.audios.values()) a.pause();
    this.t = clamp(t, 0, this.total - 0.01);
    this.root.classList.toggle("started", this.t > 0 || this.playing);

    if (this.playing && this.musicOn) this.score.play(this.t, this.speed);
    this.render();
  }
  seekScene(i) { this.seek(this.starts[i] + 0.01); }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    if (this.stage) { this.stage.dispose(); this.stage = null; }
    document.removeEventListener('keydown', this.keys);
    for (const a of this.audios.values()) { a.pause(); a.src = ''; }
    this.score.stop();
  }
}
