// Beam holati, effektlar va DMX universe'ni hisoblash.
'use strict';

const COLORS = [
  ['Oq', '#ffffff'], ['Qizil', '#ff2a2a'], ['To\'q sariq', '#ff8a1a'], ['Sariq', '#ffe21a'],
  ['Yashil', '#22e04a'], ['Och yashil', '#9cff4a'], ['Moviy', '#1ad8ff'], ['Ko\'k', '#2a5bff'],
  ['Och ko\'k', '#7fb0ff'], ['Pushti', '#ff6fd0'], ['Qirmizi', '#ff1aa8'], ['Binafsha', '#a040ff'],
  ['Iliq oq', '#ffd9a0'], ['UV', '#6a2aff'],
];

const DEFAULT_CONFIG = {
  output: { type: 'sim', port: '', host: '255.255.255.255', universe: 0 },
  fixtures: Array.from({ length: 4 }, (_, i) => ({
    name: `Beam ${i + 1}`, address: 1 + i * 16, invertPan: false, invertTilt: false,
  })),
  profile: {
    name: 'Beam 280 (16 kanal) — yo\'riqnoma bilan tekshiring',
    channels: 16,
    // Kanal raqamlari beam ichida 1 dan boshlab. 0 = bu funksiya yo'q.
    map: {
      color: 1, strobe: 2, dimmer: 3, gobo: 4, prism: 5, prismRot: 6, frost: 7, focus: 8,
      pan: 9, panFine: 10, tilt: 11, tiltFine: 12, ptSpeed: 13, control: 14,
    },
    shutter: { open: 255, strobeMin: 10, strobeMax: 250 },
    prism: { off: 0, on: 128 },
    frost: { off: 0, on: 128 },
    prismRot: { stop: 0, min: 128, max: 255 },
    control: { idle: 0, lampOn: 230, lampOff: 120, reset: 200, holdSeconds: 5 },
    panDegrees: 540,
    tiltDegrees: 270,
    colors: COLORS.map(([name, hex], i) => ({ name, hex, value: i * 9 })),
    gobos: Array.from({ length: 14 }, (_, i) => ({ name: i === 0 ? 'Ochiq' : `G${i}`, value: i * 4 })),
  },
};

// LightJockey rejimi: rasmdagi Statics va Cue nomlari. Har bir tugmaning "action"i telefondan sozlanadi.
const LJ_STATICS = ['GLOBUS', 'GLOBUS SARIQ', 'GLOBUS MALOCH', 'GLOBUS RGB', 'LUCH', 'GUL', 'GUL/RGB', 'GUL SARIQ',
  'GUL KICHKINA', 'RGB', 'STROB', 'YANGI LUCH', 'ZALIV RGB', 'OQ', 'QIZIL', 'YASHIL', "KO'K", 'RGB 1', 'RGB 2'];
const LJ_CUES = ['Cue 1', 'YASHIL', 'Cue 3', 'OQ', 'RGB SEKIN', 'Cue 6', 'Cue 7'];
const DEFAULT_LJ = {
  windowTitle: 'LightJockey',
  midiPort: '',
  buttons: [
    ...LJ_STATICS.map((name, i) => ({ id: 's' + (i + 1), group: 'static', name, action: null })),
    { id: 'release', group: 'static', role: 'releaseAll', name: 'Release All', action: null },
    ...LJ_CUES.map((name, i) => ({ id: 'c' + (i + 1), group: 'cue', name, action: null })),
  ],
};

const BASE_STATE = {
  pan: 0.5, tilt: 0.5, dimmer: 0, strobe: 0, color: 0, gobo: 0,
  prism: 0, prismRot: 0, frost: 0, focus: 0.5, ptSpeed: 0,
};

const MOVE_FX = ['circle', 'eight', 'sweep', 'wave', 'ballyhoo', 'fan'];
const LIGHT_FX = ['colorChase', 'dimChase', 'pulse', 'strobeRandom', 'rainbow'];

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const clone = o => JSON.parse(JSON.stringify(o));

class Engine {
  constructor(config) {
    this.config = config;
    this.fixtures = [];
    this.syncFixtureCount();
    this.move = null;   // {name, speed, size, spread, ids}
    this.light = null;  // {name, ids}
    this.bpm = 120;
    this.master = 1;
    this.blackout = false;
    this.controlUntil = 0;
    this.controlValue = 0;
    this.raw = {};      // absolyut DMX kanal -> qiymat (test uchun)
    this.taps = [];
    this.t0 = Date.now();
    this.last = [];
  }

  syncFixtureCount() {
    const n = this.config.fixtures.length;
    while (this.fixtures.length < n) this.fixtures.push({ ...BASE_STATE });
    this.fixtures.length = n;
  }

  setConfig(config) {
    this.config = config;
    this.syncFixtureCount();
  }

  validIds(ids) {
    const n = this.fixtures.length;
    if (!Array.isArray(ids)) return [...Array(n).keys()];
    return ids.filter(i => Number.isInteger(i) && i >= 0 && i < n);
  }

  set(ids, params) {
    for (const i of this.validIds(ids)) {
      const f = this.fixtures[i];
      for (const [k, v] of Object.entries(params || {})) {
        if (!(k in BASE_STATE) || typeof v !== 'number' || !isFinite(v)) continue;
        f[k] = (k === 'color' || k === 'gobo') ? Math.max(0, Math.round(v)) : clamp(v);
      }
    }
  }

  // Nisbiy siljitish (jog g'ildiraklari va aniq rejim uchun).
  nudge(ids, deltas) {
    for (const i of this.validIds(ids)) {
      const f = this.fixtures[i];
      for (const k of ['pan', 'tilt', 'dimmer', 'focus']) {
        const d = deltas && deltas[k];
        if (typeof d === 'number' && isFinite(d)) f[k] = clamp(f[k] + d);
      }
    }
  }

  setEffects({ move, light }, ids) {
    const sel = this.validIds(ids);
    if (move !== undefined) {
      this.move = move && MOVE_FX.includes(move.name)
        ? { name: move.name, speed: clamp(+move.speed || 0.3), size: clamp(+move.size || 0.4), spread: clamp(+move.spread || 0), ids: sel }
        : null;
    }
    if (light !== undefined) {
      this.light = light && LIGHT_FX.includes(light.name) ? { name: light.name, ids: sel } : null;
    }
  }

  tweakEffects(p) {
    if (!this.move) return;
    for (const k of ['speed', 'size', 'spread']) if (typeof p[k] === 'number') this.move[k] = clamp(p[k]);
  }

  tap() {
    const now = Date.now();
    this.taps = this.taps.filter(t => now - t < 3000);
    this.taps.push(now);
    if (this.taps.length >= 2) {
      const d = (this.taps[this.taps.length - 1] - this.taps[0]) / (this.taps.length - 1);
      this.bpm = Math.round(clamp(60000 / d, 40, 240));
    }
  }

  lamp(cmd) {
    const c = this.config.profile.control;
    const v = { on: c.lampOn, off: c.lampOff, reset: c.reset }[cmd];
    if (v === undefined) return;
    this.controlValue = v;
    this.controlUntil = Date.now() + (c.holdSeconds || 5) * 1000;
  }

  snapshot() {
    return { fixtures: clone(this.fixtures), move: clone(this.move), light: clone(this.light), bpm: this.bpm };
  }

  restore(s) {
    if (!s) return;
    s.fixtures.forEach((f, i) => { if (this.fixtures[i]) this.fixtures[i] = { ...BASE_STATE, ...f }; });
    this.move = s.move;
    this.light = s.light;
    if (s.bpm) this.bpm = s.bpm;
  }

  // Har bir beam uchun hozirgi yakuniy qiymatlar (effektlar qo'shilgan).
  compute(now = Date.now()) {
    const t = (now - this.t0) / 1000;
    const beat = t * this.bpm / 60;
    const prof = this.config.profile;
    const nCol = prof.colors.length || 1;
    return this.fixtures.map((base, i) => {
      const o = { ...base };
      const mv = this.move;
      if (mv && mv.ids.includes(i)) {
        const k = mv.ids.indexOf(i);
        const n = mv.ids.length;
        const rate = 0.05 + mv.speed * 1.2;                    // aylanish/sek
        const ph = 2 * Math.PI * (t * rate + (n > 1 ? (k / n) * mv.spread : 0));
        const a = mv.size * 0.25;
        let dp = 0, dt = 0;
        switch (mv.name) {
          case 'circle': dp = Math.cos(ph); dt = Math.sin(ph); break;
          case 'eight': dp = Math.sin(ph); dt = Math.sin(2 * ph) / 2; break;
          case 'sweep': dp = Math.sin(ph); break;
          case 'wave': dt = Math.sin(ph); break;
          case 'ballyhoo': dp = (Math.sin(ph) + Math.sin(1.7 * ph + 1)) / 2; dt = Math.sin(1.3 * ph + 2); break;
          case 'fan': dp = (n > 1 ? (k / (n - 1)) * 2 - 1 : 0) * (0.5 + 0.5 * Math.sin(ph)); break;
        }
        o.pan = clamp(base.pan + dp * a);
        o.tilt = clamp(base.tilt + dt * a);
      }
      const lt = this.light;
      let dimMul = 1;
      if (lt && lt.ids.includes(i)) {
        const k = lt.ids.indexOf(i);
        const n = lt.ids.length;
        const step = Math.floor(beat);
        switch (lt.name) {
          case 'colorChase': o.color = (base.color + step + k) % nCol; break;
          case 'rainbow': o.color = (step + k) % nCol; break;
          case 'dimChase': dimMul = (step % n) === k ? 1 : 0; break;
          case 'pulse': dimMul = 0.5 + 0.5 * Math.cos(2 * Math.PI * (beat + k / Math.max(n, 1) / 2)); break;
          case 'strobeRandom': {
            const r = Math.sin((Math.floor(beat * 4) + 1) * 12.9898 + k * 78.233) * 43758.5453;
            dimMul = (r - Math.floor(r)) > 0.6 ? 1 : 0;
            break;
          }
        }
      }
      o.dimmer = this.blackout ? 0 : clamp(base.dimmer * dimMul * this.master);
      return o;
    });
  }

  // 512 baytli DMX universe.
  render(now = Date.now()) {
    const buf = Buffer.alloc(512);
    const prof = this.config.profile;
    const m = prof.map;
    const out = this.compute(now);
    this.last = out;
    const controlActive = now < this.controlUntil;
    out.forEach((s, i) => {
      const fx = this.config.fixtures[i];
      const base = (fx.address | 0) - 1;
      const put = (ch, v) => {
        if (!ch) return;
        const a = base + ch - 1;
        if (a >= 0 && a < 512) buf[a] = clamp(Math.round(v), 0, 255);
      };
      const pan = Math.round((fx.invertPan ? 1 - s.pan : s.pan) * 65535);
      const tilt = Math.round((fx.invertTilt ? 1 - s.tilt : s.tilt) * 65535);
      put(m.pan, pan >> 8); put(m.panFine, pan & 255);
      put(m.tilt, tilt >> 8); put(m.tiltFine, tilt & 255);
      put(m.dimmer, s.dimmer * 255);
      const sh = prof.shutter;
      put(m.strobe, s.strobe > 0 ? sh.strobeMin + s.strobe * (sh.strobeMax - sh.strobeMin) : sh.open);
      const col = prof.colors[s.color % (prof.colors.length || 1)];
      put(m.color, col ? col.value : 0);
      const gobo = prof.gobos[s.gobo % (prof.gobos.length || 1)];
      put(m.gobo, gobo ? gobo.value : 0);
      put(m.prism, s.prism ? prof.prism.on : prof.prism.off);
      const pr = prof.prismRot;
      put(m.prismRot, s.prismRot > 0 ? pr.min + s.prismRot * (pr.max - pr.min) : pr.stop);
      put(m.frost, s.frost ? prof.frost.on : prof.frost.off);
      put(m.focus, s.focus * 255);
      put(m.ptSpeed, s.ptSpeed * 255);
      put(m.control, controlActive ? this.controlValue : prof.control.idle);
    });
    for (const [addr, v] of Object.entries(this.raw)) {
      const a = (+addr) - 1;
      if (a >= 0 && a < 512) buf[a] = clamp(v | 0, 0, 255);
    }
    return buf;
  }

  // Telefondagi simulyator uchun qisqa kadr.
  frame() {
    const cols = this.config.profile.colors;
    return this.last.map(s => ({
      p: +s.pan.toFixed(4), t: +s.tilt.toFixed(4), d: +s.dimmer.toFixed(3),
      s: +s.strobe.toFixed(2), c: (cols[s.color % (cols.length || 1)] || {}).hex || '#fff',
      g: s.gobo, pr: s.prism,
    }));
  }

  publicState() {
    return {
      fixtures: this.fixtures, move: this.move, light: this.light, bpm: this.bpm,
      master: this.master, blackout: this.blackout, raw: this.raw,
    };
  }
}

module.exports = { Engine, DEFAULT_CONFIG, DEFAULT_LJ, BASE_STATE, MOVE_FX, LIGHT_FX };
