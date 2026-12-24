// Beam Pult — kompyuterda ishlaydi, telefon Wi-Fi orqali ulanadi, kompyuter DMX orqali beamlarni boshqaradi.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const { Engine, DEFAULT_CONFIG, DEFAULT_LJ } = require('./engine');
const { LJBridge } = require('./lj');
const { createOutput, listSerialPorts } = require('./dmx');

const PORT = +process.env.PORT || 8080;
const DATA_DIR = process.env.BEAM_DATA || path.join(__dirname, 'data');
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const SCENES_FILE = path.join(DATA_DIR, 'scenes.json');
const PUBLIC = path.join(__dirname, 'public');
const SCENE_SLOTS = 24;

fs.mkdirSync(DATA_DIR, { recursive: true });

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}
function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

function mergeConfig(c) {
  const d = JSON.parse(JSON.stringify({ ...DEFAULT_CONFIG, lj: DEFAULT_LJ }));
  if (!c || typeof c !== 'object') return d;
  const lj = { ...d.lj, ...(c.lj || {}) };
  if (!Array.isArray(lj.buttons)) lj.buttons = d.lj.buttons;
  return {
    lj,
    output: { ...d.output, ...(c.output || {}) },
    fixtures: Array.isArray(c.fixtures) && c.fixtures.length ? c.fixtures.slice(0, 32) : d.fixtures,
    profile: { ...d.profile, ...(c.profile || {}), map: { ...d.profile.map, ...((c.profile || {}).map || {}) } },
  };
}

let config = mergeConfig(readJson(CONFIG_FILE, null));
let scenes = readJson(SCENES_FILE, []);
if (!Array.isArray(scenes)) scenes = [];
scenes.length = SCENE_SLOTS;

const engine = new Engine(config);
let output = createOutput(config.output);
const lj = new LJBridge();
lj.configure(config.lj);

// ---------- HTTP (telefon uchun sahifa) ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0]);
  if (p === '/') p = '/index.html';
  // engine.js brauzerda ham ishlaydi (kompyutersiz demo rejimi uchun).
  const file = p === '/engine.js' ? path.join(__dirname, 'engine.js') : path.normalize(path.join(PUBLIC, p));
  if (file !== path.join(__dirname, 'engine.js') && !file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Topilmadi'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

// ---------- WebSocket ----------
const wss = new WebSocketServer({ server });

function sceneList() {
  return Array.from({ length: SCENE_SLOTS }, (_, i) => scenes[i] ? { name: scenes[i].name, hex: scenes[i].hex } : null);
}
function fullState() {
  return { t: 'state', state: engine.publicState(), config, scenes: sceneList(), output: { status: output.status, ok: output.ok }, lj: lj.state() };
}
function broadcast(msg) {
  const s = JSON.stringify(msg);
  for (const c of wss.clients) if (c.readyState === 1) c.send(s);
}
let stateTimer = null;
function pushState() {
  if (stateTimer) return;
  stateTimer = setTimeout(() => { stateTimer = null; broadcast(fullState()); }, 60);
}

wss.on('connection', ws => {
  ws.send(JSON.stringify(fullState()));
  ws.on('message', async data => {
    let m;
    try { m = JSON.parse(data); } catch { return; }
    switch (m.t) {
      case 'set': engine.set(m.ids, m.p); break;
      case 'nudge': engine.nudge(m.ids, m.p); break;
      case 'fx': engine.setEffects(m, m.ids); break;
      case 'fxTweak': engine.tweakEffects(m.p || {}); break;
      case 'tap': engine.tap(); break;
      case 'bpm': if (+m.v >= 40 && +m.v <= 240) engine.bpm = Math.round(+m.v); break;
      case 'master': engine.master = Math.min(1, Math.max(0, +m.v || 0)); break;
      case 'blackout': engine.blackout = !!m.on; break;
      case 'lamp': engine.lamp(m.cmd); break;
      case 'raw':
        if (m.clear) engine.raw = {};
        else if (+m.addr >= 1 && +m.addr <= 512) engine.raw[+m.addr] = Math.min(255, Math.max(0, m.v | 0));
        break;
      case 'rawRelease': delete engine.raw[+m.addr]; break;
      case 'scene': {
        const i = m.slot | 0;
        if (i < 0 || i >= SCENE_SLOTS) break;
        if (m.action === 'save') {
          const f = engine.fixtures[0];
          const col = config.profile.colors[f ? f.color : 0];
          scenes[i] = { name: String(m.name || `Sahna ${i + 1}`).slice(0, 24), hex: col ? col.hex : '#888', data: engine.snapshot() };
        } else if (m.action === 'load') engine.restore(scenes[i] && scenes[i].data);
        else if (m.action === 'delete') scenes[i] = null;
        writeJson(SCENES_FILE, scenes);
        break;
      }
      case 'lj': {
        const reply = o => ws.send(JSON.stringify({ t: 'ljReply', req: m.req, ...o }));
        try {
          if (m.action === 'trigger') {
            const b = config.lj.buttons.find(x => x.id === m.id);
            if (!b) throw new Error('Tugma topilmadi');
            await lj.trigger(b);
            reply({ ok: true });
          } else if (m.action === 'test') {
            await lj.perform(m.btnAction);
            reply({ ok: true });
          } else if (m.action === 'pos') {
            if (m.delay) await new Promise(r => setTimeout(r, Math.min(10, +m.delay) * 1000));
            reply({ ok: true, pos: await lj.win.pos() });
          } else if (m.action === 'midiPorts') {
            reply({ ok: true, ports: lj.midi.ports() });
          } else if (m.action === 'save') {
            config.lj = { ...config.lj, ...m.lj };
            if (!Array.isArray(config.lj.buttons)) config.lj.buttons = DEFAULT_LJ.buttons;
            config.lj.buttons = config.lj.buttons.slice(0, 120);
            writeJson(CONFIG_FILE, config);
            lj.configure(config.lj);
            reply({ ok: true });
          } else if (m.action === 'clearState') {
            lj.on.clear(); lj.lastCue = null; reply({ ok: true });
          }
        } catch (e) { reply({ ok: false, error: e.message }); }
        break;
      }
      case 'ports':
        ws.send(JSON.stringify({ t: 'ports', ports: await listSerialPorts().catch(() => []) }));
        return;
      case 'config': {
        config = mergeConfig({ ...m.config, lj: config.lj });
        writeJson(CONFIG_FILE, config);
        engine.setConfig(config);
        output.close();
        output = createOutput(config.output);
        setTimeout(pushState, 800);  // port ochilgach holatni yangilash
        break;
      }
      default: return;
    }
    pushState();
  });
});

// ---------- DMX sikli ----------
let lastStatus = '';
setInterval(() => {
  const buf = engine.render();
  try { output.send(buf); } catch (e) { output.ok = false; output.status = 'Yuborish xatosi: ' + e.message; }
  const st = output.status + '|' + lj.win.status + '|' + lj.midi.status;
  if (st !== lastStatus) { lastStatus = st; pushState(); }
}, 25);

setInterval(() => {
  if (wss.clients.size) broadcast({ t: 'frame', f: engine.frame(), bpm: engine.bpm });
}, 50);

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat()
    .filter(a => a && a.family === 'IPv4' && !a.internal).map(a => a.address);
}

// Port band bo'lsa, keyingi bo'sh portni sinaymiz (8080, 8081, … 8099).
let port = PORT;
wss.on('error', () => {});  // xatolar quyidagi server 'error' da ko'riladi
server.on('error', e => {
  if (e.code === 'EADDRINUSE' && port < PORT + 19) {
    console.log(`  ${port}-port band, ${port + 1}-portni sinab ko'ryapman…`);
    port += 1;
    setTimeout(() => server.listen(port, '0.0.0.0'), 200);
  } else {
    console.error('\n  Server ishga tushmadi: ' + e.message);
    console.error("  Ehtimol Beam Pult allaqachon ochiq. Boshqa qora oynani yopib, qayta urinib ko'ring.\n");
    process.exit(1);
  }
});
server.on('listening', () => {
  console.log('\n  BEAM PULT ishga tushdi\n');
  console.log(`  Shu kompyuterda:   http://localhost:${port}`);
  for (const ip of lanAddresses()) console.log(`  Telefondan oching: http://${ip}:${port}`);
  console.log(`\n  DMX chiqish: ${output.status}`);
  console.log("  LightJockey: " + lj.win.status);
  console.log("  Telefon va kompyuter bitta Wi-Fi tarmog'ida bo'lishi kerak. Bu oynani yopmang.\n");
});
server.listen(port, '0.0.0.0');

module.exports = { server, engine };
