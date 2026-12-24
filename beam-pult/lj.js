// LightJockey ko'prigi: telefondagi tugma -> kompyuterda LightJockey'ga buyruq.
// Uch usul: ekrandagi tugmani bosish (click), klaviatura (key), MIDI.
'use strict';
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const IS_WIN = process.platform === 'win32';

// ---------- Windows yordamchisi (PowerShell: sichqoncha va klaviatura) ----------
const PS_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Threading;
public static class BP {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public static string Pos() { P p; GetCursorPos(out p); return p.X + " " + p.Y; }
  public static void Click(int x, int y) {
    P o; GetCursorPos(out o);
    SetCursorPos(x, y); Thread.Sleep(20);
    mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(20); mouse_event(4, 0, 0, 0, UIntPtr.Zero);
    Thread.Sleep(20); SetCursorPos(o.X, o.Y);
  }
}
"@
try { [BP]::SetProcessDPIAware() | Out-Null } catch {}
Add-Type -AssemblyName System.Windows.Forms
$ws = New-Object -ComObject WScript.Shell
function W($s) { [Console]::Out.WriteLine($s); [Console]::Out.Flush() }
W 'ready'
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($line -eq $null) { break }
  $p = $line.Split(' ', 2)
  try {
    switch ($p[0]) {
      'pos'   { W ('pos ' + [BP]::Pos()) }
      'click' { $a = $p[1].Split(' '); [BP]::Click([int]$a[0], [int]$a[1]); W 'ok' }
      'keys'  { $a = $p[1].Split([char]1, 2); if ($a[0]) { $ws.AppActivate($a[0]) | Out-Null; Start-Sleep -Milliseconds 80 }; [System.Windows.Forms.SendKeys]::SendWait($a[1]); W 'ok' }
      default { W 'err nomalum buyruq' }
    }
  } catch { W ('err ' + $_.Exception.Message) }
}
`;

class WinHelper {
  constructor() {
    this.ok = false;
    this.status = IS_WIN ? 'Windows yordamchisi ishga tushmoqda…' : "Click/klaviatura faqat Windows kompyuterda ishlaydi";
    this.waiters = [];
    if (IS_WIN) this.start();
  }
  start() {
    const file = path.join(os.tmpdir(), 'beam-pult-helper.ps1');
    fs.writeFileSync(file, PS_SCRIPT, 'utf8');
    this.proc = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', file], { windowsHide: true });
    let buf = '';
    this.proc.stdout.setEncoding('utf8');
    this.proc.stdout.on('data', d => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        if (!line) continue;
        if (line === 'ready') { this.ok = true; this.status = 'Windows yordamchisi tayyor ✓'; continue; }
        const w = this.waiters.shift();
        if (w) w(line);
      }
    });
    this.proc.stderr.on('data', d => { this.status = 'Yordamchi xato: ' + String(d).trim().slice(0, 200); });
    this.proc.on('exit', () => {
      this.ok = false;
      this.status = 'Windows yordamchisi to\'xtadi, qayta ishga tushirilmoqda…';
      this.waiters.splice(0).forEach(w => w('err yordamchi to\'xtadi'));
      setTimeout(() => this.start(), 2000);
    });
  }
  cmd(line) {
    return new Promise(res => {
      if (!this.ok) return res('err ' + this.status);
      const timer = setTimeout(() => res('err javob kelmadi'), 3000);
      this.waiters.push(r => { clearTimeout(timer); res(r); });
      this.proc.stdin.write(line.replace(/[\r\n]/g, ' ') + '\n');
    });
  }
  async pos() {
    const r = await this.cmd('pos');
    const m = /^pos (-?\d+) (-?\d+)/.exec(r);
    if (!m) throw new Error(r.replace(/^err /, ''));
    return { x: +m[1], y: +m[2] };
  }
  async click(x, y) { return this.cmd(`click ${x | 0} ${y | 0}`); }
  async keys(title, keys) { return this.cmd(`keys ${title || ''}\u0001${keys}`); }
}

// ---------- MIDI (virtual port, masalan loopMIDI) ----------
function loadMidi() {
  try { return require('@julusian/midi'); } catch { return null; }
}
class Midi {
  constructor() { this.mod = loadMidi(); this.out = null; this.name = ''; this.status = this.mod ? 'MIDI port tanlanmagan' : "MIDI moduli o'rnatilmagan"; }
  ports() {
    if (!this.mod) return [];
    let o;
    try { o = new this.mod.Output(); } catch (e) { this.status = 'MIDI ishlamayapti: ' + e.message; return []; }
    const list = Array.from({ length: o.getPortCount() }, (_, i) => o.getPortName(i));
    try { o.closePort(); } catch {}
    return list;
  }
  open(name) {
    if (!this.mod || !name) return;
    if (this.out && this.name === name) return;
    this.close();
    let o;
    try { o = new this.mod.Output(); } catch (e) { this.status = 'MIDI ishlamayapti: ' + e.message; return; }
    for (let i = 0; i < o.getPortCount(); i++) {
      if (o.getPortName(i).toLowerCase().includes(name.toLowerCase())) {
        o.openPort(i);
        this.out = o; this.name = name;
        this.status = `MIDI: ${o.getPortName(i)} ✓`;
        return;
      }
    }
    this.status = `MIDI port topilmadi: ${name}`;
  }
  close() { if (this.out) { try { this.out.closePort(); } catch {} } this.out = null; this.name = ''; }
  send(m) {
    if (!this.out) throw new Error(this.status);
    const ch = Math.min(16, Math.max(1, m.ch | 0 || 1)) - 1;
    const num = Math.min(127, Math.max(0, m.num | 0));
    const val = Math.min(127, Math.max(0, m.vel === undefined ? 127 : m.vel | 0));
    if (m.kind === 'cc') this.out.sendMessage([0xb0 | ch, num, val]);
    else if (m.kind === 'pc') this.out.sendMessage([0xc0 | ch, num]);
    else {
      this.out.sendMessage([0x90 | ch, num, val || 127]);
      setTimeout(() => { try { this.out && this.out.sendMessage([0x80 | ch, num, 0]); } catch {} }, 120);
    }
  }
}

// ---------- Ko'prik ----------
class LJBridge {
  constructor() {
    this.win = new WinHelper();
    this.midi = new Midi();
    this.on = new Set();     // yoqilgan Statics (taxminiy: biz bosgan holat)
    this.lastCue = null;
    this.log = [];
  }
  configure(lj) { this.cfg = lj; if (lj.midiPort) this.midi.open(lj.midiPort); else { this.midi.close(); this.midi.status = this.midi.mod ? 'MIDI port tanlanmagan' : "MIDI moduli o'rnatilmagan"; } }

  async perform(a) {
    if (!a || !a.type) throw new Error('Bu tugma hali sozlanmagan');
    if (a.type === 'click') {
      if (!Number.isFinite(a.x) || !Number.isFinite(a.y)) throw new Error("Tugma joyi o'rgatilmagan");
      const r = await this.win.click(a.x, a.y);
      if (r !== 'ok') throw new Error(r.replace(/^err /, ''));
    } else if (a.type === 'key') {
      if (!a.keys) throw new Error('Klavish yozilmagan');
      const r = await this.win.keys(a.title || this.cfg.windowTitle, a.keys);
      if (r !== 'ok') throw new Error(r.replace(/^err /, ''));
    } else if (a.type === 'midi') {
      this.midi.send(a.midi || {});
    } else throw new Error("Noma'lum usul");
  }

  async trigger(btn) {
    await this.perform(btn.action);
    if (btn.role === 'releaseAll') this.on.clear();
    else if (btn.group === 'static') this.on.has(btn.id) ? this.on.delete(btn.id) : this.on.add(btn.id);
    else if (btn.group === 'cue') this.lastCue = btn.id;
  }

  state() {
    return {
      on: [...this.on], lastCue: this.lastCue, windows: IS_WIN,
      helper: { ok: this.win.ok, status: this.win.status },
      midi: { ok: !!this.midi.out, status: this.midi.status },
    };
  }
}

module.exports = { LJBridge };
