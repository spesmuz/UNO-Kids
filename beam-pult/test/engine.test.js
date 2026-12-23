'use strict';
const assert = require('assert');
const dgram = require('dgram');
const { Engine, DEFAULT_CONFIG } = require('../engine');
const { createOutput } = require('../dmx');

const cfg = JSON.parse(JSON.stringify(DEFAULT_CONFIG));
const e = new Engine(cfg);

// 2-beam: pan to'liq o'ngga, dimmer 50%, 3-rang, prizma.
e.set([1], { pan: 1, tilt: 0.25, dimmer: 0.5, color: 3, prism: 1 });
let b = e.render();
const base = 16; // 2-beam manzili 17
assert.strictEqual(b[base + 8], 255, 'pan coarse');
assert.strictEqual(b[base + 9], 255, 'pan fine');
assert.strictEqual(b[base + 10], 64, 'tilt coarse');
assert.strictEqual(b[base + 2], 128, 'dimmer');
assert.strictEqual(b[base + 0], cfg.profile.colors[3].value, 'rang');
assert.strictEqual(b[base + 4], cfg.profile.prism.on, 'prizma');
assert.strictEqual(b[1], cfg.profile.shutter.open, 'strob yo\'q = shutter ochiq');
assert.strictEqual(b[2], 0, '1-beam dimmer 0');

// Teskari pan.
cfg.fixtures[1].invertPan = true;
b = e.render();
assert.strictEqual(b[base + 8], 0, 'invert pan');
cfg.fixtures[1].invertPan = false;

// Blackout va master.
e.master = 0.5; b = e.render(); assert.strictEqual(b[base + 2], 64, 'master 50%');
e.blackout = true; b = e.render(); assert.strictEqual(b[base + 2], 0, 'blackout');
e.blackout = false; e.master = 1;

// Harakat effekti pan'ni o'zgartiradi, chegaradan chiqmaydi.
e.set(null, { pan: 0.5, tilt: 0.5 });
e.setEffects({ move: { name: 'circle', speed: 0.5, size: 1, spread: 1 } }, null);
const seen = new Set();
for (let t = 0; t < 4000; t += 97) {
  const o = e.compute(e.t0 + t);
  o.forEach(f => { assert(f.pan >= 0 && f.pan <= 1 && f.tilt >= 0 && f.tilt <= 1); seen.add(f.pan.toFixed(2)); });
}
assert(seen.size > 10, 'aylana effekti harakatlanadi');

// Rang quvlash.
e.setEffects({ move: null, light: { name: 'rainbow' } }, null);
const c0 = e.compute(e.t0)[0].color, c1 = e.compute(e.t0 + 60000 / e.bpm)[0].color;
assert.notStrictEqual(c0, c1, 'kamalak rangni almashtiradi');

// Lampa buyrug'i control kanaliga yoziladi.
e.lamp('on'); b = e.render(); assert.strictEqual(b[13], cfg.profile.control.lampOn, 'lampa yoqish');

// Sahna saqlash/yuklash.
const snap = e.snapshot();
e.set(null, { dimmer: 0 });
e.restore(snap);
assert.strictEqual(e.fixtures[1].dimmer, 0.5, 'sahna tiklandi');

// Nisbiy siljitish chegaradan chiqmaydi.
e.set([0], { pan: 0.98 }); e.nudge([0], { pan: 0.1, tilt: -0.05 });
assert.strictEqual(e.fixtures[0].pan, 1, 'nudge chegara');
assert(Math.abs(e.fixtures[0].tilt - 0.45) < 1e-9, 'nudge tilt');

// Raw test override.
e.raw[100] = 77; b = e.render(); assert.strictEqual(b[99], 77, 'raw kanal');

// Art-Net paketi haqiqatan yuboriladi.
const rx = dgram.createSocket('udp4');
rx.on('message', msg => {
  assert.strictEqual(msg.toString('latin1', 0, 7), 'Art-Net');
  assert.strictEqual(msg.readUInt16LE(8), 0x5000);
  assert.strictEqual(msg.length, 18 + 512);
  assert.strictEqual(msg[18 + 99], 77);
  console.log('Hamma testlar o\'tdi ✓ (Art-Net paketi ham qabul qilindi)');
  rx.close(); out.close(); process.exit(0);
});
let out;
rx.bind(6454, '127.0.0.1', () => {
  out = createOutput({ type: 'artnet', host: '127.0.0.1', universe: 0 });
  const iv = setInterval(() => out.send(e.render()), 30);
  setTimeout(() => { clearInterval(iv); console.error('Art-Net paketi kelmadi'); process.exit(1); }, 3000);
});
