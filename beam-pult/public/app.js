'use strict';
// Beam Pult — telefon/planshet interfeysi.

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const MOVE_FX = [['circle', 'Aylana'], ['eight', '8 shakl'], ['sweep', 'Chapga-o\'ngga'], ['wave', 'To\'lqin'], ['ballyhoo', 'Tartibsiz'], ['fan', 'Yelpig\'ich']];
const LIGHT_FX = [['colorChase', 'Rang quvlash'], ['rainbow', 'Kamalak'], ['dimChase', 'Navbatma-navbat'], ['pulse', 'Puls'], ['strobeRandom', 'Chaqmoq']];

let ws = null;
let config = null;
let st = null;              // serverdagi holat
let scenes = [];
let frame = [];
let selection = new Set();
let saveMode = false;
let pending = {};           // yuborilishi kutilayotgan parametrlar
let pendingTimer = 0;
let dragging = false;
let lastStateAt = 0;

// ---------------- Aloqa ----------------
function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);
  ws.onopen = () => setStatus('Kompyuterga ulandi', 'ok');
  ws.onclose = () => { setStatus('Aloqa uzildi — qayta ulanmoqda…', ''); setTimeout(connect, 1200); };
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.t === 'state') onState(m);
    else if (m.t === 'frame') { frame = m.f; if (st) $('#bpm').textContent = m.bpm; }
    else if (m.t === 'ports') fillPorts(m.ports);
  };
}
function send(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }
function ids() { return [...selection].sort((a, b) => a - b); }

// Slayder/pad o'zgarishlarini ~30 marta/sek yuboramiz.
function queue(params) {
  Object.assign(pending, params);
  if (st) for (const i of selection) Object.assign(st.fixtures[i], params);
  if (!pendingTimer) pendingTimer = setTimeout(flush, 33);
}
function flush() {
  pendingTimer = 0;
  if (Object.keys(pending).length) send({ t: 'set', ids: ids(), p: pending });
  pending = {};
}

function setStatus(text, cls) {
  const el = $('#status');
  el.className = 'status ' + (cls || '');
  el.querySelector('span').textContent = text;
}

// ---------------- Holat ----------------
function onState(m) {
  const firstTime = !config;
  const fixturesChanged = !config || config.fixtures.length !== m.config.fixtures.length;
  config = m.config;
  st = m.state;
  scenes = m.scenes;
  lastStateAt = Date.now();
  if (fixturesChanged) {
    selection = new Set(config.fixtures.map((_, i) => i));
    buildFixtures();
  }
  if (firstTime || fixturesChanged) { buildColors(); buildGobos(); }
  setStatus(m.output.status, m.output.ok ? 'ok' : 'warn');
  $('#outStatus').textContent = m.output.status;
  refresh();
}

function cur() {
  const i = ids()[0];
  return st && st.fixtures[i] ? st.fixtures[i] : null;
}

function refresh() {
  if (!st) return;
  const f = cur();
  $$('#fixtures .btn').forEach(b => {
    const i = +b.dataset.i;
    b.classList.toggle('on', i < 0 ? selection.size === config.fixtures.length : selection.has(i));
  });
  if (f && !dragging) {
    $$('.fixture-slider').forEach(inp => setSlider(inp, f[inp.dataset.p]));
  }
  setSlider($('#master'), st.master);
  $$('[data-toggle]').forEach(b => b.classList.toggle('on', !!(f && f[b.dataset.toggle])));
  $$('#colors .swatch').forEach(s => s.classList.toggle('on', !!f && +s.dataset.i === f.color));
  $$('#gobos .gobo').forEach(g => g.classList.toggle('on', !!f && +g.dataset.i === f.gobo));
  $$('#moveFx .btn').forEach(b => b.classList.toggle('on', !!st.move && st.move.name === b.dataset.fx));
  $$('#lightFx .btn').forEach(b => b.classList.toggle('on', !!st.light && st.light.name === b.dataset.fx));
  if (st.move && !dragging) {
    setSlider($('#fxSpeed'), st.move.speed);
    setSlider($('#fxSize'), st.move.size);
    setSlider($('#fxSpread'), st.move.spread);
  }
  $('#bpm').textContent = st.bpm;
  $('#blackout').classList.toggle('on', st.blackout);
  $('#fine').classList.toggle('on', fine);
  $('#saveMode').classList.toggle('on', saveMode);
  buildScenes();
}

function setSlider(inp, v) {
  if (typeof v !== 'number' || document.activeElement === inp) return;
  inp.value = v;
  paintSlider(inp);
}
function paintSlider(inp) {
  const v = +inp.value, max = +inp.max || 1;
  inp.style.setProperty('--fill', (v / max * 100) + '%');
  const em = inp.parentElement.querySelector('em');
  if (em) em.textContent = max > 1 ? v : Math.round(v * 100) + '%';
}

// ---------------- Beam tanlash ----------------
function buildFixtures() {
  const nav = $('#fixtures');
  nav.innerHTML = '';
  const all = document.createElement('button');
  all.className = 'btn'; all.textContent = 'Hammasi'; all.dataset.i = -1;
  all.onclick = () => { selection = new Set(config.fixtures.map((_, i) => i)); refresh(); };
  nav.append(all);
  config.fixtures.forEach((fx, i) => {
    const b = document.createElement('button');
    b.className = 'btn'; b.textContent = fx.name || `Beam ${i + 1}`; b.dataset.i = i;
    b.onclick = () => {
      if (selection.size === config.fixtures.length) selection = new Set([i]);
      else if (selection.has(i) && selection.size > 1) selection.delete(i);
      else selection.add(i);
      refresh();
    };
    nav.append(b);
  });
}

// ---------------- Rang va gobo ----------------
function buildColors() {
  const box = $('#colors');
  box.innerHTML = '';
  config.profile.colors.forEach((c, i) => {
    const s = document.createElement('div');
    s.className = 'swatch'; s.dataset.i = i;
    s.style.background = c.hex; s.style.setProperty('--c', c.hex);
    s.innerHTML = `<span>${esc(c.name)}</span>`;
    s.onclick = () => { queue({ color: i }); flush(); refresh(); };
    box.append(s);
  });
}

function goboSvg(i) {
  if (i === 0) return '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="#fff"/></svg>';
  const n = 3 + (i % 6);
  const kind = i % 4;
  let p = '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#000"/>';
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2;
    const x = 20 + Math.cos(a) * 10, y = 20 + Math.sin(a) * 10;
    if (kind === 0) p += `<circle cx="${x}" cy="${y}" r="3.2" fill="#fff"/>`;
    else if (kind === 1) p += `<line x1="20" y1="20" x2="${20 + Math.cos(a) * 17}" y2="${20 + Math.sin(a) * 17}" stroke="#fff" stroke-width="2.4"/>`;
    else if (kind === 2) p += `<ellipse cx="${x}" cy="${y}" rx="5" ry="2" transform="rotate(${a * 180 / Math.PI} ${x} ${y})" fill="#fff"/>`;
    else p += `<rect x="${x - 2.5}" y="${y - 2.5}" width="5" height="5" fill="#fff" transform="rotate(45 ${x} ${y})"/>`;
  }
  if (i % 3 === 0) p += '<circle cx="20" cy="20" r="3" fill="#fff"/>';
  return p + '</svg>';
}
function buildGobos() {
  const box = $('#gobos');
  box.innerHTML = '';
  config.profile.gobos.forEach((g, i) => {
    const d = document.createElement('div');
    d.className = 'gobo'; d.dataset.i = i; d.title = g.name;
    d.innerHTML = goboSvg(i);
    d.onclick = () => { queue({ gobo: i }); flush(); refresh(); };
    box.append(d);
  });
}

// ---------------- Effektlar ----------------
function fxParams() {
  return { speed: +$('#fxSpeed').value, size: +$('#fxSize').value, spread: +$('#fxSpread').value };
}
function buildFx() {
  const mk = (list, box, kind) => {
    const off = document.createElement('button');
    off.className = 'btn'; off.textContent = 'O\'chiq';
    off.onclick = () => send({ t: 'fx', ids: ids(), [kind]: null });
    list.forEach(([key, label]) => {
      const b = document.createElement('button');
      b.className = 'btn'; b.textContent = label; b.dataset.fx = key;
      b.onclick = () => {
        const active = st && st[kind] && st[kind].name === key;
        send({ t: 'fx', ids: ids(), [kind]: active ? null : { name: key, ...fxParams() } });
      };
      box.append(b);
    });
    box.append(off);
  };
  mk(MOVE_FX, $('#moveFx'), 'move');
  mk(LIGHT_FX, $('#lightFx'), 'light');
  for (const id of ['#fxSpeed', '#fxSize', '#fxSpread']) {
    const inp = $(id);
    paintSlider(inp);
    inp.addEventListener('input', () => { paintSlider(inp); send({ t: 'fxTweak', p: fxParams() }); });
  }
  $('#tap').onclick = () => send({ t: 'tap' });
  $('#bpmUp').onclick = () => st && send({ t: 'bpm', v: st.bpm + 1 });
  $('#bpmDown').onclick = () => st && send({ t: 'bpm', v: st.bpm - 1 });
}

// ---------------- Sahnalar ----------------
let pressTimer = 0, longPressed = false;
function buildScenes() {
  const box = $('#scenes');
  box.classList.toggle('saving', saveMode);
  const html = scenes.map((s, i) => s
    ? `<div class="scene filled" data-i="${i}" style="--c:${esc(s.hex)}">${esc(s.name)}</div>`
    : `<div class="scene empty" data-i="${i}">+</div>`).join('');
  if (box.dataset.html !== html) { box.innerHTML = html; box.dataset.html = html; }
}
function sceneEvents() {
  const box = $('#scenes');
  box.addEventListener('pointerdown', e => {
    const el = e.target.closest('.scene'); if (!el) return;
    longPressed = false;
    pressTimer = setTimeout(() => {
      longPressed = true;
      const i = +el.dataset.i;
      if (scenes[i] && confirm(`"${scenes[i].name}" sahnasini o'chirasizmi?`)) send({ t: 'scene', action: 'delete', slot: i });
    }, 700);
  });
  const cancel = () => clearTimeout(pressTimer);
  box.addEventListener('pointerup', cancel);
  box.addEventListener('pointerleave', cancel);
  box.addEventListener('click', e => {
    const el = e.target.closest('.scene'); if (!el || longPressed) return;
    const i = +el.dataset.i;
    if (saveMode || !scenes[i]) {
      const name = prompt('Sahna nomi:', scenes[i] ? scenes[i].name : `Sahna ${i + 1}`);
      if (name === null) return;
      flush();
      send({ t: 'scene', action: 'save', slot: i, name });
      saveMode = false;
    } else {
      send({ t: 'scene', action: 'load', slot: i });
    }
    el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 200);
  });
  $('#saveMode').onclick = () => { saveMode = !saveMode; refresh(); };
}

// ---------------- Pan/Tilt pad ----------------
let fine = false;
const pad = $('#pad');
const pctx = pad.getContext('2d');
let padStart = null;

function padSize() {
  const r = pad.getBoundingClientRect();
  const dpr = devicePixelRatio || 1;
  if (pad.width !== Math.round(r.width * dpr)) { pad.width = Math.round(r.width * dpr); pad.height = Math.round(r.height * dpr); }
  return { r, dpr };
}
function drawPad() {
  const { dpr } = padSize();
  const w = pad.width, h = pad.height;
  pctx.clearRect(0, 0, w, h);
  pctx.strokeStyle = '#1f2635'; pctx.lineWidth = 1 * dpr;
  for (let k = 1; k < 8; k++) {
    const x = (w * k) / 8, y = (h * k) / 8;
    pctx.beginPath(); pctx.moveTo(x, 0); pctx.lineTo(x, h); pctx.stroke();
    pctx.beginPath(); pctx.moveTo(0, y); pctx.lineTo(w, y); pctx.stroke();
  }
  pctx.strokeStyle = '#33405a';
  pctx.beginPath(); pctx.moveTo(w / 2, 0); pctx.lineTo(w / 2, h); pctx.moveTo(0, h / 2); pctx.lineTo(w, h / 2); pctx.stroke();
  pctx.fillStyle = '#56607a'; pctx.font = `${11 * dpr}px system-ui`;
  pctx.fillText('PAN ↔', 8 * dpr, h - 8 * dpr);
  pctx.save(); pctx.translate(w - 8 * dpr, 8 * dpr); pctx.rotate(Math.PI / 2); pctx.fillText('TILT ↕', 0, 0); pctx.restore();
  if (!st) return;
  // Haqiqiy (effektli) holat — kichik nuqtalar; tanlanganlarning asosiy holati — katta doira.
  frame.forEach((o, i) => {
    pctx.fillStyle = o.c; pctx.globalAlpha = 0.35 + 0.65 * o.d;
    pctx.beginPath(); pctx.arc(o.p * w, o.t * h, 5 * dpr, 0, Math.PI * 2); pctx.fill();
  });
  pctx.globalAlpha = 1;
  st.fixtures.forEach((f, i) => {
    const on = selection.has(i);
    pctx.strokeStyle = on ? '#fff' : '#4b546a'; pctx.lineWidth = (on ? 2.5 : 1.5) * dpr;
    pctx.beginPath(); pctx.arc(f.pan * w, f.tilt * h, 13 * dpr, 0, Math.PI * 2); pctx.stroke();
    pctx.fillStyle = on ? '#fff' : '#6b7590'; pctx.font = `bold ${11 * dpr}px system-ui`; pctx.textAlign = 'center';
    pctx.fillText(String(i + 1), f.pan * w, f.tilt * h + 4 * dpr);
    pctx.textAlign = 'left';
  });
}
function padPos(e) {
  const r = pad.getBoundingClientRect();
  return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
}
const clamp01 = v => Math.min(1, Math.max(0, v));
pad.addEventListener('pointerdown', e => {
  pad.setPointerCapture(e.pointerId);
  dragging = true;
  const f = cur();
  padStart = { p: padPos(e), offs: ids().map(i => ({ i, pan: st.fixtures[i].pan, tilt: st.fixtures[i].tilt })), f: f ? { ...f } : null };
  if (!fine) movePad(e);
});
pad.addEventListener('pointermove', e => { if (padStart) movePad(e); });
const endPad = () => { padStart = null; dragging = false; flush(); };
pad.addEventListener('pointerup', endPad);
pad.addEventListener('pointercancel', endPad);
function movePad(e) {
  const p = padPos(e);
  if (fine) {
    const dx = (p.x - padStart.p.x) * 0.12, dy = (p.y - padStart.p.y) * 0.12;
    // Aniq rejim: har bir beam o'z joyidan ozgina siljiydi.
    for (const o of padStart.offs) send({ t: 'set', ids: [o.i], p: { pan: clamp01(o.pan + dx), tilt: clamp01(o.tilt + dy) } });
    for (const o of padStart.offs) { st.fixtures[o.i].pan = clamp01(o.pan + dx); st.fixtures[o.i].tilt = clamp01(o.tilt + dy); }
  } else {
    queue({ pan: clamp01(p.x), tilt: clamp01(p.y) });
  }
}

// ---------------- Simulyator ----------------
const sim = $('#sim');
const sctx = sim.getContext('2d');
function drawSim(now) {
  const dpr = devicePixelRatio || 1;
  const r = sim.getBoundingClientRect();
  if (sim.width !== Math.round(r.width * dpr)) { sim.width = Math.round(r.width * dpr); sim.height = Math.round(r.height * dpr); }
  const w = sim.width, h = sim.height;
  sctx.fillStyle = '#06070b'; sctx.fillRect(0, 0, w, h);
  sctx.fillStyle = '#10131c'; sctx.fillRect(0, h * 0.86, w, h * 0.14);
  const n = frame.length || 1;
  sctx.globalCompositeOperation = 'lighter';
  frame.forEach((o, i) => {
    const x = w * (i + 0.5) / n, y = h * 0.08;
    let a = o.d;
    if (o.s > 0) a *= (Math.floor(now / (220 - o.s * 190)) % 2) ? 1 : 0;
    if (a <= 0.01) return;
    const ang = (o.p - 0.5) * Math.PI * 1.4;
    const len = h * (0.45 + 0.6 * o.t);
    const ex = x + Math.sin(ang) * len, ey = y + Math.cos(ang) * len * (0.3 + 0.7 * o.t);
    const width = (o.pr ? 22 : 6) * dpr;
    const g = sctx.createLinearGradient(x, y, ex, ey);
    g.addColorStop(0, hexA(o.c, 0.95 * a)); g.addColorStop(1, hexA(o.c, 0.05 * a));
    sctx.fillStyle = g;
    const nx = -(ey - y), ny = ex - x, nl = Math.hypot(nx, ny) || 1;
    sctx.beginPath();
    sctx.moveTo(x, y);
    sctx.lineTo(ex + (nx / nl) * width, ey + (ny / nl) * width);
    sctx.lineTo(ex - (nx / nl) * width, ey - (ny / nl) * width);
    sctx.closePath(); sctx.fill();
    sctx.fillStyle = hexA(o.c, 0.35 * a);
    sctx.beginPath(); sctx.ellipse(ex, Math.min(ey, h * 0.92), width * 1.6, width * 0.5, 0, 0, Math.PI * 2); sctx.fill();
  });
  sctx.globalCompositeOperation = 'source-over';
  frame.forEach((o, i) => {
    const x = w * (i + 0.5) / n;
    sctx.fillStyle = '#2a3142'; sctx.fillRect(x - 10 * dpr, 0, 20 * dpr, h * 0.08);
    sctx.fillStyle = '#8a93a8'; sctx.font = `${10 * dpr}px system-ui`; sctx.textAlign = 'center';
    sctx.fillText(String(i + 1), x, h * 0.06);
  });
}
function hexA(hex, a) {
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${v >> 16 & 255},${v >> 8 & 255},${v & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}
function loop(now) { drawPad(); drawSim(now); requestAnimationFrame(loop); }

// ---------------- Boshqaruv tugmalari ----------------
function wireControls() {
  $$('.fixture-slider').forEach(inp => {
    paintSlider(inp);
    inp.addEventListener('input', () => { paintSlider(inp); queue({ [inp.dataset.p]: +inp.value }); });
    inp.addEventListener('change', () => { flush(); inp.blur(); });
  });
  const master = $('#master');
  master.addEventListener('input', () => { paintSlider(master); send({ t: 'master', v: +master.value }); });
  master.addEventListener('change', () => master.blur());
  $$('[data-toggle]').forEach(b => b.onclick = () => {
    const f = cur(); const k = b.dataset.toggle;
    queue({ [k]: f && f[k] ? 0 : 1 }); flush(); refresh();
  });
  $('#blackout').onclick = () => st && send({ t: 'blackout', on: !st.blackout });
  $('#center').onclick = () => { queue({ pan: 0.5, tilt: 0.5 }); flush(); };
  $('#tiltUp').onclick = () => { queue({ tilt: 0.2 }); flush(); };
  $('#tiltDown').onclick = () => { queue({ tilt: 0.8 }); flush(); };
  $('#fullOn').onclick = () => { queue({ dimmer: 1, strobe: 0 }); flush(); send({ t: 'master', v: 1 }); send({ t: 'blackout', on: false }); refresh(); };
  $('#fine').onclick = () => { fine = !fine; refresh(); };
}

// ---------------- Sozlamalar ----------------
const dlg = $('#settings');
function openSettings() {
  if (!config) return;
  const o = config.output;
  $('#outType').value = o.type;
  $('#outHost').value = o.host || '';
  $('#outUniverse').value = o.universe || 0;
  $('.settings').dataset.out = o.type;
  $('#fxCount').value = config.fixtures.length;
  $('#fxStart').value = config.fixtures[0] ? config.fixtures[0].address : 1;
  $('#fxChannels').value = config.profile.channels;
  renderFxList(config.fixtures);
  const { channels, ...rest } = config.profile;
  $('#profile').value = JSON.stringify({ channels, ...rest }, null, 2);
  $('#cfgError').textContent = '';
  fillPorts([{ path: o.port, label: o.port || '— port tanlanmagan —' }]);
  send({ t: 'ports' });
  dlg.showModal();
}
function renderFxList(list) {
  $('#fxList').innerHTML = list.map((f, i) => `
    <div class="fx-item" data-i="${i}">
      <input class="fx-name" value="${esc(f.name || `Beam ${i + 1}`)}">
      <input class="fx-addr" type="number" min="1" max="512" value="${f.address}">
      <label><input type="checkbox" class="fx-ip" ${f.invertPan ? 'checked' : ''}>Pan ⇄</label>
      <label><input type="checkbox" class="fx-it" ${f.invertTilt ? 'checked' : ''}>Tilt ⇅</label>
    </div>`).join('');
}
function readFxList() {
  return $$('#fxList .fx-item').map(el => ({
    name: el.querySelector('.fx-name').value.trim(),
    address: Math.max(1, Math.min(512, +el.querySelector('.fx-addr').value || 1)),
    invertPan: el.querySelector('.fx-ip').checked,
    invertTilt: el.querySelector('.fx-it').checked,
  }));
}
function autoAddresses() {
  const n = Math.max(1, Math.min(32, +$('#fxCount').value || 1));
  const start = Math.max(1, +$('#fxStart').value || 1);
  const step = Math.max(1, +$('#fxChannels').value || 16);
  const old = readFxList();
  renderFxList(Array.from({ length: n }, (_, i) => ({ ...(old[i] || { name: `Beam ${i + 1}` }), address: start + i * step })));
}
function fillPorts(ports) {
  const sel = $('#outPort');
  const curPort = (config && config.output.port) || '';
  const list = ports.slice();
  if (curPort && !list.some(p => p.path === curPort)) list.unshift({ path: curPort, label: curPort + ' (ulanmagan)' });
  if (!list.length) list.push({ path: '', label: 'USB-DMX adapter topilmadi' });
  sel.innerHTML = list.map(p => `<option value="${esc(p.path)}">${esc(p.label)}</option>`).join('');
  sel.value = curPort;
  if (!sel.value && list[0]) sel.value = list[0].path;
}
function saveSettings() {
  let profile;
  try { profile = JSON.parse($('#profile').value); }
  catch (e) { $('#cfgError').textContent = 'Profil JSON xato: ' + e.message; return; }
  profile.channels = Math.max(1, +$('#fxChannels').value || profile.channels || 16);
  if (readFxList().length !== (+$('#fxCount').value || 1)) autoAddresses();
  const next = {
    output: { type: $('#outType').value, port: $('#outPort').value, host: $('#outHost').value.trim() || '255.255.255.255', universe: +$('#outUniverse').value || 0 },
    fixtures: readFxList(),
    profile,
  };
  send({ t: 'config', config: next });
  dlg.close();
}
function wireSettings() {
  $('#openSettings').onclick = openSettings;
  $('#outType').onchange = () => { $('.settings').dataset.out = $('#outType').value; };
  $('#refreshPorts').onclick = () => send({ t: 'ports' });
  $('#autoAddr').onclick = autoAddresses;
  $('#fxCount').onchange = autoAddresses;
  $('#saveCfg').onclick = saveSettings;
  $$('[data-lamp]').forEach(b => b.onclick = () => send({ t: 'lamp', cmd: b.dataset.lamp }));
  const rs = $('#rawSlider');
  rs.addEventListener('input', () => { $('#rawVal').textContent = rs.value; send({ t: 'raw', addr: +$('#rawAddr').value, v: +rs.value }); });
  $('#rawAddr').addEventListener('change', () => { rs.value = 0; $('#rawVal').textContent = 0; });
  $('#rawClear').onclick = () => { send({ t: 'raw', clear: true }); rs.value = 0; $('#rawVal').textContent = 0; };
  dlg.addEventListener('close', () => send({ t: 'raw', clear: true }));
}

function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// Ekran o'chib qolmasin (pult ishlayotganda).
async function keepAwake() { try { await navigator.wakeLock.request('screen'); } catch {} }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') keepAwake(); });

buildFx();
sceneEvents();
wireControls();
wireSettings();
connect();
keepAwake();
requestAnimationFrame(loop);
