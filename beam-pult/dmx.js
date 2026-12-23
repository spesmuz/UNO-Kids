// DMX chiqishlari: simulyator, Art-Net (Wi-Fi/LAN), ENTTEC DMX USB Pro, Open DMX (FTDI).
'use strict';
const dgram = require('dgram');

function loadSerial() {
  try { return require('serialport'); } catch { return null; }
}

async function listSerialPorts() {
  const sp = loadSerial();
  if (!sp) return [];
  const ports = await sp.SerialPort.list();
  return ports.map(p => ({
    path: p.path,
    label: [p.path, p.manufacturer, p.serialNumber].filter(Boolean).join(' · '),
  }));
}

class SimOutput {
  constructor() { this.status = "Simulyator: DMX chiqish yo'q"; this.ok = true; }
  send() {}
  close() {}
}

class ArtNetOutput {
  constructor(o) {
    this.host = o.host || '255.255.255.255';
    this.universe = o.universe | 0;
    this.seq = 0;
    this.ready = false;
    this.ok = true;
    this.status = `Art-Net → ${this.host}, universe ${this.universe}`;
    this.sock = dgram.createSocket('udp4');
    this.sock.on('error', e => { this.ok = false; this.status = 'Art-Net xato: ' + e.message; });
    this.sock.bind(() => {
      try { this.sock.setBroadcast(true); } catch {}
      this.ready = true;
    });
  }
  send(buf) {
    if (!this.ready) return;
    const h = Buffer.alloc(18);
    h.write('Art-Net\0', 0, 'latin1');
    h.writeUInt16LE(0x5000, 8);          // OpDmx
    h.writeUInt16BE(14, 10);             // protokol versiyasi
    this.seq = (this.seq % 255) + 1;
    h[12] = this.seq;
    h[13] = 0;
    h.writeUInt16LE(this.universe & 0x7fff, 14);
    h.writeUInt16BE(512, 16);
    this.sock.send(Buffer.concat([h, buf]), 6454, this.host);
  }
  close() { try { this.sock.close(); } catch {} }
}

class SerialBase {
  constructor(o, opts, name) {
    const sp = loadSerial();
    if (!sp) throw new Error("serialport moduli o'rnatilmagan (npm install)");
    if (!o.port) throw new Error('USB port tanlanmagan');
    this.busy = false;
    this.ok = false;
    this.status = `${name}: ${o.port} ochilmoqda…`;
    this.port = new sp.SerialPort({ path: o.port, autoOpen: true, ...opts });
    this.port.on('open', () => { this.ok = true; this.status = `${name}: ${o.port} ✓`; });
    this.port.on('error', e => { this.ok = false; this.status = `${name} xato: ${e.message}`; });
    this.port.on('close', () => { this.ok = false; this.status = `${name}: port yopildi`; });
  }
  close() { try { this.port.close(); } catch {} }
}

// ENTTEC DMX USB Pro va unga mos adapterlar ("Label 6" paketi).
class EnttecProOutput extends SerialBase {
  constructor(o) { super(o, { baudRate: 57600 }, 'DMX USB Pro'); }
  send(buf) {
    if (!this.port.isOpen || this.busy) return;
    const len = 513;
    const pkt = Buffer.alloc(len + 5);
    pkt[0] = 0x7e; pkt[1] = 6; pkt[2] = len & 255; pkt[3] = len >> 8;
    pkt[4] = 0;                      // start code
    buf.copy(pkt, 5);
    pkt[len + 4] = 0xe7;
    this.busy = true;
    this.port.write(pkt, () => { this.busy = false; });
  }
}

// Arzon FTDI "Open DMX USB" adapterlari: BREAK + 250 kbit/s ni o'zimiz yasaymiz.
class OpenDmxOutput extends SerialBase {
  constructor(o) { super(o, { baudRate: 250000, dataBits: 8, stopBits: 2, parity: 'none' }, 'Open DMX'); }
  send(buf) {
    if (!this.port.isOpen || this.busy) return;
    this.busy = true;
    const done = () => { this.busy = false; };
    this.port.set({ brk: true }, () => {
      this.port.set({ brk: false }, () => {
        this.port.write(Buffer.concat([Buffer.from([0]), buf]), () => this.port.drain(done));
      });
    });
  }
}

function createOutput(cfg) {
  try {
    switch (cfg.type) {
      case 'artnet': return new ArtNetOutput(cfg);
      case 'enttec-pro': return new EnttecProOutput(cfg);
      case 'open-dmx': return new OpenDmxOutput(cfg);
      default: return new SimOutput();
    }
  } catch (e) {
    const s = new SimOutput();
    s.ok = false;
    s.status = 'Chiqish ochilmadi: ' + e.message;
    return s;
  }
}

module.exports = { createOutput, listSerialPorts };
