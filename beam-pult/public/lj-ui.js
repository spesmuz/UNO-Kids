'use strict';
// LightJockey ko'rinishi: telefondagi tugmalar -> kompyuterdagi LightJockey.
{
  let ljCfg = null;
  let ljSt = { on: [], lastCue: null, helper: {}, midi: {} };
  let editing = false;
  let editId = null;
  let reqSeq = 0;
  const waiting = new Map();

  function request(payload) {
    const req = ++reqSeq;
    return new Promise(res => {
      waiting.set(req, res);
      setTimeout(() => { if (waiting.delete(req)) res({ ok: false, error: 'Kompyuterdan javob kelmadi' }); }, 15000);
      send({ t: 'lj', req, ...payload });
    });
  }
  window.ljOnReply = m => { const r = waiting.get(m.req); if (r) { waiting.delete(m.req); r(m); } };

  window.ljOnState = m => {
    ljCfg = m.config.lj;
    if (m.lj) ljSt = m.lj;
    render();
  };

  // ---------- Ko'rinish (LightJockey / DMX) ----------
  function setView(v) {
    document.body.classList.toggle('view-lj', v === 'lj');
    document.body.classList.toggle('view-dmx', v === 'dmx');
    $$('#tabs .tab').forEach(t => t.classList.toggle('on', t.dataset.view === v));
    try { localStorage.setItem('beam-view', v); } catch {}
  }
  let startView = 'lj';
  try { startView = localStorage.getItem('beam-view') || 'lj'; } catch {}
  setView(startView === 'dmx' ? 'dmx' : 'lj');
  $$('#tabs .tab').forEach(t => t.onclick = () => setView(t.dataset.view));

  // ---------- Tugmalar ----------
  function btnHtml(b) {
    const on = b.group === 'static' ? ljSt.on.includes(b.id) : ljSt.lastCue === b.id;
    const cls = ['ljb', b.group, on ? 'on' : '', b.role === 'releaseAll' ? 'release' : '', b.action ? '' : 'unset'].join(' ');
    return `<button class="${cls}" data-id="${esc(b.id)}">${esc(b.name)}</button>`;
  }
  function render() {
    if (!ljCfg) return;
    const html = g => ljCfg.buttons.filter(b => b.group === g).map(btnHtml).join('');
    const s = html('static'), c = html('cue');
    const S = $('#ljStatics'), C = $('#ljCues');
    if (S.dataset.h !== s) { S.innerHTML = s; S.dataset.h = s; }
    if (C.dataset.h !== c) { C.innerHTML = c; C.dataset.h = c; }
    const chip = (o, label) => `<span class="${o && o.ok ? 'ok' : ''}">${esc(label)}: ${esc((o && o.status) || '—')}</span>`;
    $('#ljStatus').innerHTML = chip(ljSt.helper, 'Kompyuter') + chip(ljSt.midi, 'MIDI');
    $('#ljView').classList.toggle('editing', editing);
    $('#ljEditMode').classList.toggle('on', editing);
  }

  function toast(text, good) {
    const t = document.createElement('div');
    t.className = 'toast' + (good ? ' good' : '');
    t.textContent = text;
    document.body.append(t);
    setTimeout(() => t.remove(), 3200);
  }

  async function press(el) {
    const id = el.dataset.id;
    if (editing) return openEdit(id);
    const b = ljCfg.buttons.find(x => x.id === id);
    if (b && !b.action && !demo) { toast(`"${b.name}" hali sozlanmagan. "Tahrirlash" orqali o'rgating.`); return; }
    el.classList.add('busy');
    const r = await request({ action: 'trigger', id });
    el.classList.remove('busy');
    if (!r.ok) { el.classList.add('fail'); setTimeout(() => el.classList.remove('fail'), 400); toast(r.error || 'Xato'); }
  }
  for (const box of ['#ljStatics', '#ljCues']) {
    $(box).addEventListener('click', e => { const el = e.target.closest('.ljb'); if (el) press(el); });
  }
  $('#ljEditMode').onclick = () => { editing = !editing; render(); };

  // ---------- Tahrirlash oynasi ----------
  const dlg = $('#ljEdit');
  function showType(t) { dlg.dataset.type = t; }
  $('#ljeType').onchange = () => showType($('#ljeType').value);

  function openEdit(id) {
    const b = id ? ljCfg.buttons.find(x => x.id === id) : { id: null, group: 'static', name: '', action: null };
    if (!b) return;
    editId = id;
    const a = b.action || { type: 'click' };
    $('#ljeName').value = b.name;
    $('#ljeGroup').value = b.group;
    $('#ljeGroup').disabled = b.role === 'releaseAll';
    $('#ljeType').value = a.type;
    $('#ljeX').value = Number.isFinite(a.x) ? a.x : '';
    $('#ljeY').value = Number.isFinite(a.y) ? a.y : '';
    $('#ljeKeys').value = a.keys || '';
    const mi = a.midi || {};
    $('#ljeMidiKind').value = mi.kind || 'note';
    $('#ljeMidiCh').value = mi.ch || 1;
    $('#ljeMidiNum').value = Number.isFinite(mi.num) ? mi.num : 60;
    $('#ljeDelete').hidden = !id;
    $('#ljeMsg').textContent = '';
    showType(a.type);
    dlg.showModal();
  }

  function readAction() {
    const type = $('#ljeType').value;
    if (type === 'click') {
      const x = parseInt($('#ljeX').value, 10), y = parseInt($('#ljeY').value, 10);
      return Number.isFinite(x) && Number.isFinite(y) ? { type, x, y } : null;
    }
    if (type === 'key') {
      const keys = $('#ljeKeys').value;
      return keys ? { type, keys } : null;
    }
    return { type, midi: { kind: $('#ljeMidiKind').value, ch: +$('#ljeMidiCh').value || 1, num: +$('#ljeMidiNum').value || 0 } };
  }

  async function saveButtons(buttons) {
    const r = await request({ action: 'save', lj: { buttons } });
    if (!r.ok) toast(r.error || 'Saqlanmadi');
    return r.ok;
  }

  $('#ljeLearn').onclick = async () => {
    const btn = $('#ljeLearn');
    btn.disabled = true;
    let n = 3;
    btn.textContent = `Sichqonchani tugma ustiga qo'ying… ${n}`;
    const tick = setInterval(() => { n--; if (n > 0) btn.textContent = `Sichqonchani tugma ustiga qo'ying… ${n}`; }, 1000);
    const r = await request({ action: 'pos', delay: 3 });
    clearInterval(tick);
    btn.disabled = false;
    btn.textContent = "Joyni o'rgatish (3 soniya)";
    if (r.ok) {
      $('#ljeX').value = r.pos.x; $('#ljeY').value = r.pos.y;
      $('#ljeMsg').textContent = '';
      toast(`Joy yozib olindi: ${r.pos.x}, ${r.pos.y}`, true);
    } else $('#ljeMsg').textContent = r.error;
  };

  $('#ljeTest').onclick = async () => {
    const a = readAction();
    if (!a) { $('#ljeMsg').textContent = "Avval usulni to'liq sozlang"; return; }
    const r = await request({ action: 'test', btnAction: a });
    $('#ljeMsg').textContent = r.ok ? '' : r.error;
    if (r.ok) toast("Yuborildi — LightJockey'da natijani tekshiring", true);
  };

  $('#ljeSave').onclick = async () => {
    const name = $('#ljeName').value.trim() || 'Tugma';
    const list = ljCfg.buttons.map(b => ({ ...b }));
    const action = readAction();
    if (editId) {
      const b = list.find(x => x.id === editId);
      b.name = name;
      if (b.role !== 'releaseAll') b.group = $('#ljeGroup').value;
      b.action = action;
    } else {
      list.push({ id: 'u' + Date.now().toString(36), group: $('#ljeGroup').value, name, action });
    }
    if (await saveButtons(list)) dlg.close();
  };

  $('#ljeDelete').onclick = async () => {
    const b = ljCfg.buttons.find(x => x.id === editId);
    dlg.close();
    const ok = await ask(`"${b.name}" tugmasini o'chirasizmi?`);
    if (ok !== null) saveButtons(ljCfg.buttons.filter(x => x.id !== editId));
  };

  $('#ljAdd').onclick = () => openEdit(null);
  $('#ljResetState').onclick = () => request({ action: 'clearState' });

  // ---------- Ulanish ----------
  async function loadMidiPorts() {
    const r = await request({ action: 'midiPorts' });
    const cur = (ljCfg && ljCfg.midiPort) || '';
    const ports = (r.ok && r.ports) || [];
    const opts = [['', "— MIDI ishlatilmaydi —"], ...ports.map(p => [p, p])];
    if (cur && !ports.includes(cur)) opts.push([cur, cur + ' (topilmadi)']);
    $('#ljMidiPort').innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
    $('#ljMidiPort').value = cur;
  }
  $('#ljEditMode').addEventListener('click', () => {
    if (!editing) return;
    $('#ljTitle').value = (ljCfg && ljCfg.windowTitle) || '';
    loadMidiPorts();
  });
  $('#ljMidiRefresh').onclick = loadMidiPorts;
  $('#ljSaveConn').onclick = async () => {
    const r = await request({ action: 'save', lj: { windowTitle: $('#ljTitle').value.trim() || 'LightJockey', midiPort: $('#ljMidiPort').value } });
    if (r.ok) toast('Saqlandi', true); else toast(r.error || 'Saqlanmadi');
  };
}
if (window.lastStateMsg) window.ljOnState(window.lastStateMsg);
