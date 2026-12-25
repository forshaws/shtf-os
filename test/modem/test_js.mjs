import { createRequire } from 'node:module'; import fs from 'node:fs';
const require = createRequire(import.meta.url); const L = require('../../src/lib-modem.js');
const v = JSON.parse(fs.readFileSync('vectors.json', 'utf8')); let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
ok(L.crc16(new TextEncoder().encode('123456789')) === v.crc.check, 'crc check value');
for (const f of v.frames) {
  const w = L.encode(f.type, f.seq, L.unhex(f.payload)); ok(L.hex(w) === f.wire, 'encode ' + f.name);
  const p = new L.Parser(), o = p.push(w); ok(o.length === 1 && o[0].type === f.type && o[0].seq === f.seq && L.hex(o[0].payload) === f.payload, 'parse ' + f.name);
  const p2 = new L.Parser(); let got = []; for (const b of w) got.push(...p2.push([b])); ok(got.length === 1, 'byte-by-byte ' + f.name);
}
// corruption: every single-byte flip must be dropped, never accepted as a different frame
const w = L.unhex(v.frames[3].wire); let accepted = 0;
for (let i = 1; i < w.length - 1; i++) { const c = Uint8Array.from(w); c[i] ^= 0x40; const p = new L.Parser(); const o = p.push(c); if (o.length) accepted++; }
ok(accepted === 0, 'bit flips rejected');
{ const p = new L.Parser(); const o = p.push(Uint8Array.from([1, 2, 3, ...w, 0xC0, 0xC0, ...w])); ok(o.length === 2 && p.bad === 1, 'garbage then two frames, bad counted'); }
{ const p = new L.Parser(); const o = p.push(new Uint8Array(2000).fill(7)); p.push([0xC0]); ok(o.length === 0 && p.push(w).length === 1, 'overlong junk then recovery'); }
for (const a of v.airtime) { const c = Object.assign({}, L.PRESETS.standard, { sf: a.sf }); const t = L.airtimeMs(c, a.len); ok(Math.abs(t - a.ms) < 0.01, 'airtime sf' + a.sf + ' ' + a.len + ' ' + t); ok(L.restMs(t, 10) === a.rest, 'rest'); }
ok(Math.abs(L.airtimeMs(Object.assign({}, L.PRESETS.standard, { sf: 7 }), 117) - 190) < 10, 'design-note SF7 0.19 s');
ok(Math.abs(L.airtimeMs(Object.assign({}, L.PRESETS.standard, { sf: 12 }), 245) - 8700) < 100, 'design-note SF12 8.7 s');
for (const c of v.configs) { const r = L.checkConfig(c.cfg); ok(r.ok === c.ok, 'config ' + c.name); if (c.ok) ok(r.cfg.duty === c.duty, 'duty ' + c.name); }
for (const k in L.PRESETS) { const { label, ...c } = L.PRESETS[k]; ok(L.checkConfig(c).ok, 'preset ' + k); }
const ack = L.readHelloAck(Uint8Array.of(1, 0, 1, 0, 1, 0, 7, 255)); ok(ack.board === 1 && ack.fw === '0.1.0' && ack.caps === 7 && ack.maxFrame === 255, 'hello ack');
const cb = L.cfgBytes(v.configs[0].cfg); { const rc = L.readCfg(cb); ok(Object.keys(v.configs[0].cfg).every(k => rc[k] === v.configs[0].cfg[k]) && rc.noDuty === false, 'cfg roundtrip');
  const o = L.readCfg(L.cfgBytes(Object.assign({}, v.configs[0].cfg, { noDuty: true }))); ok(o.noDuty === true && o.duty === v.configs[0].cfg.duty, 'override flag roundtrip (bit 15)');
  ok(L.cfgBytes(Object.assign({}, v.configs[0].cfg, { noDuty: true }))[10] & 0x80, 'flag sits in bit 15 of the duty field');
  ok(L.checkConfig(Object.assign({}, v.configs[0].cfg, { noDuty: true })).cfg.noDuty === true && L.checkConfig(Object.assign({}, v.configs[0].cfg, { noDuty: true, freqKHz: 915000 })).ok === false, 'checkConfig keeps the flag and still refuses other bands');
  ok(L.PRESETS.standard.duty === 100 && L.bandOf(L.PRESETS.standard.freqKHz, L.PRESETS.standard.bw).cap === 100, 'standard preset uses the band cap (10 percent)'); }
const rx = L.readRx(Uint8Array.of(0xFF, 0x6A, 0xF4, 9, 8)); ok(rx.rssi === -15 && rx.snr === -3 && rx.frame.length === 2, 'rx parse');
// ---- RNode firmware path: host bytes must equal what Reticulum's RNodeInterface writes (rnode_vectors.json, from rnode_vectors.py)
const rv = JSON.parse(fs.readFileSync('rnode_vectors.json', 'utf8'));
ok(L.RN.MIN_FW.join('.') === rv.min_fw.join('.'), 'rnode minimum firmware is the one Reticulum requires');
for (const c of rv.cases) {
  const cfg = Object.assign({}, L.PRESETS.standard, c.cfg), r = L.checkConfig(cfg);
  ok(r.ok && r.cfg.duty === c.cfg.duty, 'rnode case is a legal config with its band cap ' + c.name);
  ok(L.rnSetup(r.cfg).map(s => L.hex(L.rnFrame(s.cmd, s.data))).join('') === c.setup, 'rnode setup bytes equal Reticulum ' + c.name);
  ok(L.hex(L.rnDetect()) === c.detect, 'rnode detect bytes equal Reticulum ' + c.name);
  ok(L.hex(L.rnFrame(L.RN.CMD.LEAVE, [0xFF])) === c.leave, 'rnode leave bytes equal Reticulum ' + c.name);
}
ok(L.hex(L.rnFrame(L.RN.CMD.DATA, L.unhex(rv.data.payload))) === rv.data.wire, 'rnode data frame equals Reticulum process_outgoing');
ok(rv.cases.find(c => c.name === 'escapes').setup.startsWith('c00133dbdcdbdd08c0'), 'frequency with C0 and DB inside is escaped');
{ // parser: answers shaped as the firmware writes them (kiss_indicate_*), including noise before the first FEND
  const std = L.rnSetup(L.checkConfig(L.PRESETS.standard).cfg), echo = std.map(s => [...L.rnFrame(s.cmd, s.data)]).flat();
  const data = L.unhex(rv.data.wire), stream = Uint8Array.from([0x41, 0x42, ...echo, 0xC0, 0x23, 0x60, 0xC0, 0xC0, 0x24, 0xF4, 0xC0, ...data]);
  const p = new L.RnParser(), o = p.push(stream);
  ok(o.length === std.length + 3 && p.bad === 0, 'rnode parser: noise ignored, every frame found ' + o.length);
  ok(std.every((s, i) => o[i].cmd === s.cmd && L.rnEchoOk(s, o[i].data)), 'rnode parser: every echo accepted');
  const last = o[o.length - 1]; ok(last.cmd === 0 && L.hex(last.data) === rv.data.payload, 'rnode parser: data frame unescaped');
  const p2 = new L.RnParser(); let got = []; for (const b of stream) got.push(...p2.push([b])); ok(got.length === o.length, 'rnode parser: byte by byte');
  const p3 = new L.RnParser(); ok(p3.push(Uint8Array.from([0xC0, 0, ...new Array(600).fill(7), 0xC0, ...data])).length === 1 && p3.bad === 1, 'rnode parser: frame over the MTU dropped and counted, next one read');
  const p4 = new L.RnParser(); ok(p4.push(Uint8Array.from([0xC0, 0, 1, 0xDB, 0x55, 2, 0xC0, ...data])).length === 1 && p4.bad === 1, 'rnode parser: bad escape dropped');
}
{ // echo checks
  const [fq, bw, tp, , , st, lt] = L.rnSetup(L.checkConfig(L.PRESETS.standard).cfg), f = n => Uint8Array.of((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  ok(L.rnEchoOk(fq, f(869525100)) && L.rnEchoOk(fq, f(869524900)) && !L.rnEchoOk(fq, f(869525101)), 'rnode frequency echo within 100 Hz, as Reticulum checks');
  ok(!L.rnEchoOk(bw, f(125001)) && !L.rnEchoOk(tp, Uint8Array.of(13)) && !L.rnEchoOk(tp, Uint8Array.of(14, 0)), 'rnode bandwidth and power echoes must be exact');
  ok(L.rnEchoOk(lt, Uint8Array.of(0x03, 0xE7)) && !L.rnEchoOk(lt, Uint8Array.of(0x03, 0xE5)) && L.rnEchoOk(st, Uint8Array.of(0, 0)), 'rnode airtime lock echo within one unit');
  ok(L.hex(lt.data) === '03e8', 'standard preset: one-hour lock at 10 percent (1000 hundredths)');
}
{ // air time as the RNode sends it
  const std = L.checkConfig(L.PRESETS.standard).cfg, at = (o, n) => L.rnAirtimeMs(Object.assign({}, std, o), n);
  ok(L.rnPreamble(std) === 18 && L.rnPreamble(Object.assign({}, std, { sf: 7, bw: 3 })) === 94, 'rnode preamble: 18 symbols, or 24 ms when symbols are short');
  ok(Math.abs(at({}, 117) - L.airtimeMs(Object.assign({}, std, { preamble: 18 }), 118)) < 1e-9, 'rnode adds one header byte');
  ok(Math.abs(at({}, 300) - at({}, 254) - L.airtimeMs(Object.assign({}, std, { preamble: 18 }), 47)) < 1e-9 && at({}, 255) > 2 * at({}, 1), 'rnode splits over 254 bytes into two packets');
  ok(at({ sf: 11 }, 117) < L.airtimeMs(Object.assign({}, std, { sf: 11, preamble: 18 }), 118) && Math.abs(at({ sf: 12 }, 117) - L.airtimeMs(Object.assign({}, std, { sf: 12, preamble: 18 }), 118)) < 1e-9, 'rnode low data rate optimisation only above 16 ms symbols');
  // RNode_Firmware add_airtime() (SX1262, SF7+) counts a packet like this. SHTF OS must never count less, so the RNode's own lock never sees more than SHTF OS allowed for.
  const fwMs = (c, n) => { const ts = Math.pow(2, c.sf) / L.BW_KHZ[c.bw], ldr = Math.floor(Math.pow(2, c.sf) / L.BW_KHZ[c.bw]) > 16 ? 1 : 0;
    return ((8 * n + 16 - 4 * c.sf + 8 + 20) / (4 * (c.sf - 2 * ldr)) * c.cr + L.rnPreamble(c) + 0.25 + 8) * ts; };
  let worst = 0;
  for (const sf of [7, 8, 9, 10, 11, 12]) for (const bw of [0, 1, 2, 3]) for (const cr of [5, 8]) for (const n of [100, 117, 181, 245, 254]) {
    const c = Object.assign({}, std, { sf, bw, cr }); worst = Math.max(worst, fwMs(c, n + 1) / L.rnAirtimeMs(c, n)); }
  ok(worst <= 1, 'rnode: SHTF OS air time is never below the firmware\'s own count (worst ratio ' + worst.toFixed(4) + ')');
}
ok(L.rnLongtermPct(Uint8Array.of(0, 5, 0x03, 0xE8, 0, 0, 0, 0, 1, 2, 255)) === 10 && L.rnLongtermPct(Uint8Array.of(1)) === null, 'rnode one-hour air time readout');


// ---- region: 915 MHz (North America) build
{ const us = Object.assign({}, L.PRESETS_US.standard); delete us.label;
  ok(L.checkConfig(us, 'us').ok && L.checkConfig(us, 'us').cfg.duty === 1000, 'US standard preset is accepted in the US band, no duty cap');
  ok(!L.checkConfig(us).ok && !L.checkConfig(us, 'eu').ok, 'US preset is refused by the 868 MHz rules');
  const eu = Object.assign({}, L.PRESETS.standard); delete eu.label;
  ok(!L.checkConfig(eu, 'us').ok, '868 MHz preset is refused by the 915 MHz rules');
  for (const k in L.PRESETS_US) { const { label, ...c } = L.PRESETS_US[k]; ok(L.checkConfig(c, 'us').ok, 'US preset ' + k); }
  ok(L.checkConfig(Object.assign({}, us, { freqKHz: 902100 }), 'us').ok === false && L.checkConfig(Object.assign({}, us, { freqKHz: 902250 }), 'us').ok === true, '500 kHz channel must fit inside 902-928 MHz (edge check)');
  ok(L.checkConfig(Object.assign({}, us, { freqKHz: 927800 }), 'us').ok === false && L.checkConfig(Object.assign({}, us, { freqKHz: 927750 }), 'us').ok === true, 'upper edge');
  ok(!L.checkConfig(Object.assign({}, us, { power: 15 }), 'us').ok, 'power ceiling is still 14 dBm in the US build');
  ok(L.regionOf(0x0D) === 'eu' && L.regionOf(0x1D) === 'us' && L.regionOf(0) === 'eu', 'region from the caps bit; old firmware counts as 868');
  ok(L.presetsFor('us') === L.PRESETS_US && L.presetsFor('eu') === L.PRESETS && L.presetsFor() === L.PRESETS, 'presetsFor');
  const a = Math.round(L.airtimeMs(Object.assign({ cr: 5 }, us, { sf: 10 }), 117)), b = Math.round(L.airtimeMs(Object.assign({ cr: 5 }, us, { sf: 11 }), 245));
  ok(a >= 280 && a <= 300 && b >= 1000 && b <= 1020, 'airtime numbers from the issue: SF10 117 B about 0.29 s, SF11 245 B about 1.01 s (' + a + ', ' + b + ')'); }
console.log(bad ? bad + ' FAILED of ' + n : n + ' checks passed'); process.exit(bad ? 1 : 0);
