// Simulated RNode (RNode_Firmware serial handler, host mode) with a Web Serial port, for browser tests. Needs window.__D (src/lib-modem.js) first.
// Behaviour taken from RNode_Firmware.ino serial_callback(): every setting is echoed back under its command byte, power is clamped to the
// chip's maximum, the radio stays off until frequency, bandwidth, power and SF are all set, and data is only sent while the radio is on.
(() => {
  const D = window.__D, C = D.RN.CMD;
  const sim = window.__sim = { fw: [1, 0x56], platform: 0x80, mcu: 0x81, board: 0x3B, maxPower: 22, ignoreDetect: 0, echoOverride: {},
    freq: 0, bw: 0, txp: 0xFF, sf: 0, cr: 5, st: 0, lt: 0, on: false, onAt: [], left: 0, frames: [], tx: [], held: [],
    queue: [], waiting: null, closed: false, opened: 0, signals: null, parser: new D.RnParser() };
  const be = (n, k) => Array.from({ length: k }, (_, i) => (n >>> (8 * (k - 1 - i))) & 255);
  const num = d => d.reduce((a, x) => a * 256 + x, 0);
  function push(bytes) { if (sim.waiting) { const w = sim.waiting; sim.waiting = null; w({ done: false, value: bytes }); } else sim.queue.push(bytes); }
  function out(cmd, data) { const o = sim.echoOverride[cmd]; push(D.rnFrame(cmd, o !== undefined ? o : data)); }
  const ready = () => sim.freq !== 0 && sim.bw !== 0 && sim.txp !== 0xFF && sim.sf !== 0;
  function handle(f) {
    const d = f.data; sim.frames.push({ cmd: f.cmd, data: Array.from(d), on: sim.on });
    switch (f.cmd) {
      case C.DETECT: if (d[0] === D.RN.DETECT_REQ) { if (sim.ignoreDetect > 0) { sim.ignoreDetect--; sim.deaf = true; return; } sim.deaf = false; out(C.DETECT, [D.RN.DETECT_RESP]); } return;
      case C.FW_VERSION: if (!sim.deaf) out(C.FW_VERSION, sim.fw); return;   // a board still starting misses the whole detect block
      case C.PLATFORM: if (!sim.deaf) out(C.PLATFORM, [sim.platform]); return;
      case C.MCU: if (!sim.deaf) out(C.MCU, [sim.mcu]); return;
      case C.BOARD: out(C.BOARD, [sim.board]); return;
      case C.FREQUENCY: if (d.length === 4) { const v = num(d); if (v) sim.freq = v; out(C.FREQUENCY, be(sim.freq, 4)); } return;
      case C.BANDWIDTH: if (d.length === 4) { const v = num(d); if (v) sim.bw = v; out(C.BANDWIDTH, be(sim.bw, 4)); } return;
      case C.TXPOWER: if (d[0] !== 0xFF) sim.txp = Math.min(d[0], sim.maxPower); out(C.TXPOWER, [sim.txp]); return;
      case C.SF: if (d[0] !== 0xFF) sim.sf = Math.max(5, Math.min(12, d[0])); out(C.SF, [sim.sf]); return;
      case C.CR: if (d[0] !== 0xFF) sim.cr = Math.max(5, Math.min(8, d[0])); out(C.CR, [sim.cr]); return;
      case C.ST_ALOCK: if (d.length === 2) { sim.st = num(d); out(C.ST_ALOCK, be(sim.st, 2)); } return;
      case C.LT_ALOCK: if (d.length === 2) { sim.lt = num(d); out(C.LT_ALOCK, be(sim.lt, 2)); } return;
      case C.RADIO_STATE:
        if (d[0] === 0) sim.on = false;
        else if (d[0] === 1 && ready()) { sim.on = true; sim.onAt.push({ freq: sim.freq, bw: sim.bw, txp: sim.txp, sf: sim.sf }); if (sim.held.length) { sim.tx.push(...sim.held); sim.held = []; } }
        out(C.RADIO_STATE, [sim.on ? 1 : 0]); return;
      case C.LEAVE: if (d[0] === 0xFF) sim.left++; return;
      case C.DATA: if (sim.on) sim.tx.push(Array.from(d)); else sim.held.push(Array.from(d)); return;   // queued while the radio is off, as the firmware does
      default: return;   // the firmware ignores what it does not know
    }
  }
  sim.rx = (bytes, rssi = -90, snr = 5) => { if (!sim.on) return; push(D.rnFrame(0x23, [rssi + 157])); push(D.rnFrame(0x24, [Math.round(snr * 4) & 255])); push(D.rnFrame(C.DATA, bytes)); };
  sim.chtm = ltPct => push(D.rnFrame(C.STAT_CHTM, [0, 12, ...be(Math.round(ltPct * 100), 2), 0, 0, 0, 0, 60, 50, 255]));
  sim.error = code => push(D.rnFrame(C.ERROR, [code]));
  sim.unplug = () => { sim.closed = true; if (sim.waiting) { const w = sim.waiting; sim.waiting = null; w({ done: true }); } };
  sim.takeTx = () => { const t = sim.tx; sim.tx = []; return t; };
  const port = {
    async open() { sim.opened++; sim.closed = false; }, async setSignals(s) { sim.signals = s; }, async close() {},
    readable: { getReader() { return { read() { if (sim.queue.length) return Promise.resolve({ done: false, value: sim.queue.shift() }); if (sim.closed) return Promise.resolve({ done: true }); return new Promise(r => { sim.waiting = r; }); }, async cancel() { sim.closed = true; if (sim.waiting) { const w = sim.waiting; sim.waiting = null; w({ done: true }); } }, releaseLock() {} }; } },
    writable: { getWriter() { return { async write(b) { for (const f of sim.parser.push(b)) handle(f); }, releaseLock() {} }; } },
  };
  Object.defineProperty(navigator, 'serial', { value: { requestPort: async () => port, addEventListener() {}, removeEventListener() {} }, configurable: true });
})();
