// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
// SHTF radio modem protocol (v1): framing, messages, frequency and duty-cycle rules, airtime. Also the RNode firmware protocol.
// The Messenger talks to a USB LoRa board (the "modem") with this. The board only sends and receives packets;
// all cryptography stays in SHTF OS. Runs inside SHTF OS (as SHTF.lib.modem) and in Node for the test vectors.
// Must match test/modem/shtf_modem.py and tools/heltec-modem/src/modem_core.cpp byte for byte.
(() => {
  'use strict';
  const PROTO = 1, MAX_PAYLOAD = 256, MAX_RADIO_FRAME = 255;
  const END = 0xC0, ESC = 0xDB, ESC_END = 0xDC, ESC_ESC = 0xDD;
  // host -> modem
  const C = { HELLO: 0x01, CONFIG: 0x02, TX: 0x03, STATUS: 0x04, RX_ON: 0x05 };
  // modem -> host
  const R = { OK: 0x80, HELLO_ACK: 0x81, CONFIG_OK: 0x82, TX_DONE: 0x83, TX_REFUSED: 0x84, STATUS: 0x85, ERROR: 0x8F, RX: 0x90, TEST: 0x91 };
  const ERR = { UNKNOWN: 1, LENGTH: 2, RADIO: 3, FREQ: 4, RANGE: 5, SYNC: 6 };
  const REFUSED = { DUTY: 1, SIZE: 2, NOT_CONFIGURED: 3, BUSY: 4 };
  const BW_KHZ = [62.5, 125, 250, 500];
  const MAX_POWER_DBM = 14, MIN_POWER_DBM = 2;
  // Licence-exempt sub-bands the modem will use (UK IR 2030 / EU 868 MHz): kHz range and the duty-cycle cap in permille.
  const BANDS_EU = [
    { name: '868.0-868.6 MHz', lo: 868000, hi: 868600, cap: 10 },    // 1 %
    { name: '868.7-869.2 MHz', lo: 868700, hi: 869200, cap: 1 },     // 0.1 %
    { name: '869.4-869.65 MHz', lo: 869400, hi: 869650, cap: 100 },  // 10 %
  ];
  // North America: 902-928 MHz (US 47 CFR 15.247, Canada RSS-247), no duty-cycle limit (cap 1000 = 100 %). Needs the 915 MHz modem firmware.
  const BANDS_US = [{ name: '902-928 MHz', lo: 902000, hi: 928000, cap: 1000 }];
  const BANDS = BANDS_EU;
  const RESERVED_SYNC = [0x12, 0x34, 0x2B];   // private LoRa, LoRaWAN public and Meshtastic: kept apart on purpose

  class ModemError extends Error { constructor(m, code) { super(m); this.code = code; } }

  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  const unhex = s => { const o = new Uint8Array(s.length >> 1); for (let i = 0; i < o.length; i++) o[i] = parseInt(s.substr(i * 2, 2), 16); return o; };

  function crc16(b) {   // CRC-16/CCITT-FALSE
    let c = 0xFFFF;
    for (let i = 0; i < b.length; i++) { c ^= b[i] << 8; for (let k = 0; k < 8; k++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF; }
    return c;
  }
  function encode(type, seq, payload) {
    payload = payload || new Uint8Array(0);
    if (payload.length > MAX_PAYLOAD) throw new ModemError('payload too long');
    const body = new Uint8Array(payload.length + 4); body[0] = type; body[1] = seq; body.set(payload, 2);
    const c = crc16(body.subarray(0, payload.length + 2)); body[payload.length + 2] = c >> 8; body[payload.length + 3] = c & 255;
    const out = [END];
    for (const x of body) { if (x === END) out.push(ESC, ESC_END); else if (x === ESC) out.push(ESC, ESC_ESC); else out.push(x); }
    out.push(END);
    return Uint8Array.from(out);
  }
  class Parser {   // push(bytes) -> [{type, seq, payload}], bad frames are counted and dropped
    constructor() { this.buf = []; this.esc = false; this.bad = 0; this.over = false; }
    push(bytes) {
      const out = [];
      for (const x of bytes) {
        if (x === END) { const f = this._end(); if (f) out.push(f); this.buf = []; this.esc = false; this.over = false; continue; }
        if (this.over) continue;
        let v = x;
        if (this.esc) { this.esc = false; if (x === ESC_END) v = END; else if (x === ESC_ESC) v = ESC; else { this.over = true; this.bad++; continue; } }
        else if (x === ESC) { this.esc = true; continue; }
        if (this.buf.length > MAX_PAYLOAD + 4) { this.over = true; this.bad++; continue; }
        this.buf.push(v);
      }
      return out;
    }
    _end() {
      const b = this.buf; if (this.over || (!b.length && !this.esc)) return null;
      if (this.esc || b.length < 4) { this.bad++; return null; }
      const c = crc16(Uint8Array.from(b.slice(0, b.length - 2)));
      if ((c >> 8) !== b[b.length - 2] || (c & 255) !== b[b.length - 1]) { this.bad++; return null; }
      return { type: b[0], seq: b[1], payload: Uint8Array.from(b.slice(2, b.length - 2)) };
    }
  }

  const u16 = (b, o) => (b[o] << 8) | b[o + 1];
  const u32 = (b, o) => ((b[o] * 16777216) + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3]) >>> 0;
  const i8 = (b, o) => (b[o] << 24) >> 24;
  const i16 = (b, o) => (u16(b, o) << 16) >> 16;
  const w32 = n => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const w16 = n => [(n >> 8) & 255, n & 255];

  // ---- message payloads
  const hello = () => Uint8Array.of(PROTO);
  function readHelloAck(p) {
    if (p.length !== 8) throw new ModemError('bad HELLO_ACK');
    return { proto: p[0], fw: p[1] + '.' + p[2] + '.' + p[3], board: p[4], caps: u16(p, 5), maxFrame: p[7] };
  }
  const CAP = { BUTTON_TEST: 1, DISPLAY: 2, DUTY: 4, NO_DUTY: 8, REGION_US: 16 };   // NO_DUTY: the board accepts the 'no rest' flag (bit 15 of the duty field), for testing
  const BOARDS = { 1: 'Heltec WiFi LoRa 32 V3' };
  const cfgBytes = c => Uint8Array.from([...w32(c.freqKHz), c.bw, c.sf, c.cr, c.power & 255, c.sync, c.preamble, ...w16((c.duty & 0x7FFF) | (c.noDuty ? 0x8000 : 0))]);
  function readCfg(p) {
    if (p.length !== 12) throw new ModemError('bad CONFIG');
    return { freqKHz: u32(p, 0), bw: p[4], sf: p[5], cr: p[6], power: i8(p, 7), sync: p[8], preamble: p[9], duty: u16(p, 10) & 0x7FFF, noDuty: (u16(p, 10) & 0x8000) !== 0 };
  }
  const txBytes = f => Uint8Array.from(f);
  const readTxDone = p => { if (p.length !== 8) throw new ModemError('bad TX_DONE'); return { airtimeMs: u32(p, 0), waitMs: u32(p, 4) }; };
  const readRefused = p => { if (p.length !== 5) throw new ModemError('bad TX_REFUSED'); return { reason: p[0], waitMs: u32(p, 1) }; };
  function readStatus(p) {
    if (p.length !== 22) throw new ModemError('bad STATUS');
    return { configured: !!p[0], rxOn: !!p[1], txCount: u32(p, 2), rxCount: u32(p, 6), rxBad: u32(p, 10), airMs: u32(p, 14), waitMs: u32(p, 18) };
  }
  function readRx(p) { if (p.length < 4) throw new ModemError('bad RX'); return { rssi: i16(p, 0) / 10, snr: i8(p, 2) / 4, frame: p.subarray(3) }; }
  function readTest(p) { if (p.length < 5) throw new ModemError('bad TEST'); return { kind: p[0], rssi: i16(p, 1) / 10, snr: i8(p, 3) / 4, text: new TextDecoder().decode(p.subarray(4)) }; }
  const readError = p => ({ code: p[0], cmd: p[1] });

  // ---- radio settings
  const bandsFor = region => region === 'us' ? BANDS_US : BANDS_EU;
  function bandOf(freqKHz, bwIdx, region) {
    const half = BW_KHZ[bwIdx] / 2;
    for (const b of bandsFor(region)) if (freqKHz - half >= b.lo && freqKHz + half <= b.hi) return b;
    return null;
  }
  // Returns {ok:true, cfg} with the duty cycle clamped to the band's cap, or {ok:false, code, error}.
  function checkConfig(c, region) {
    const bad = (code, error) => ({ ok: false, code, error });
    const ints = ['freqKHz', 'bw', 'sf', 'cr', 'power', 'sync', 'preamble', 'duty'];
    for (const k of ints) if (!Number.isInteger(c[k])) return bad(ERR.RANGE, k + ' must be a whole number');
    if (c.bw < 0 || c.bw >= BW_KHZ.length) return bad(ERR.RANGE, 'bandwidth must be 62.5, 125, 250 or 500 kHz');
    const band = bandOf(c.freqKHz, c.bw, region); if (!band) return bad(ERR.FREQ, region === 'us' ? 'frequency and bandwidth must sit inside 902-928 MHz' : 'frequency and bandwidth must sit inside 868.0-868.6, 868.7-869.2 or 869.4-869.65 MHz');
    if (c.sf < 7 || c.sf > 12) return bad(ERR.RANGE, 'spreading factor must be 7 to 12');
    if (c.cr < 5 || c.cr > 8) return bad(ERR.RANGE, 'coding rate must be 5 to 8 (4/5 to 4/8)');
    if (c.power < MIN_POWER_DBM || c.power > MAX_POWER_DBM) return bad(ERR.RANGE, 'power must be ' + MIN_POWER_DBM + ' to ' + MAX_POWER_DBM + ' dBm');
    if (c.sync < 0 || c.sync > 255) return bad(ERR.RANGE, 'sync word must be 0 to 255');
    if (RESERVED_SYNC.includes(c.sync)) return bad(ERR.SYNC, 'that sync word belongs to LoRaWAN or another network');
    if (c.preamble < 6 || c.preamble > 32) return bad(ERR.RANGE, 'preamble must be 6 to 32');
    if (c.duty < 1 || c.duty > 1000) return bad(ERR.RANGE, 'duty cycle must be 0.1 to 100 percent');
    return { ok: true, cfg: Object.assign({}, c, { duty: Math.min(c.duty, band.cap), noDuty: !!c.noDuty }), band };
  }
  // Time on air in milliseconds (Semtech formula, explicit header, CRC on, 8 preamble symbols unless set). c.ldro, when given, sets low data rate optimisation.
  function airtimeMs(c, len) {
    const bw = BW_KHZ[c.bw] * 1000, tsym = Math.pow(2, c.sf) / bw * 1000;
    const de = c.ldro !== undefined ? c.ldro : (c.sf >= 11 && BW_KHZ[c.bw] <= 125) ? 1 : 0, cr = c.cr - 4;
    const n = 8 + Math.max(Math.ceil((8 * len - 4 * c.sf + 28 + 16) / (4 * (c.sf - 2 * de))) * (cr + 4), 0);
    return (c.preamble + 4.25 + n) * tsym;
  }
  // Rest needed after a transmission so that the duty cycle holds, in ms.
  const restMs = (airMs, duty) => Math.ceil(airMs * (1000 - duty) / duty);

  const PRESETS = {
    standard: { label: 'Standard: SF9, 125 kHz, about 1.2 s per message', freqKHz: 869525, bw: 1, sf: 9, cr: 5, power: 14, sync: 0x5A, preamble: 8, duty: 100 },
    far: { label: 'Long range: SF11, 125 kHz, about 4 s per message', freqKHz: 869525, bw: 1, sf: 11, cr: 5, power: 14, sync: 0x5A, preamble: 8, duty: 100 },
    fast: { label: 'Short range, fast: SF7, 125 kHz, about 0.4 s per message', freqKHz: 869525, bw: 1, sf: 7, cr: 5, power: 14, sync: 0x5A, preamble: 8, duty: 100 },
  };
  // North America (915 MHz firmware): one 500 kHz channel, 14 dBm, no duty-cycle limit. Same names as above so a saved choice carries over.
  const PRESETS_US = {
    standard: { label: 'Standard: SF10, 500 kHz, about 0.3 s per message', freqKHz: 915000, bw: 3, sf: 10, cr: 5, power: 14, sync: 0x5A, preamble: 8, duty: 1000 },
    far: { label: 'Long range: SF11, 500 kHz, about 0.5 s per message', freqKHz: 915000, bw: 3, sf: 11, cr: 5, power: 14, sync: 0x5A, preamble: 8, duty: 1000 },
    fast: { label: 'Short range, fast: SF8, 500 kHz, about 0.1 s per message', freqKHz: 915000, bw: 3, sf: 8, cr: 5, power: 14, sync: 0x5A, preamble: 8, duty: 1000 },
  };
  // 'us' when the connected modem reports the 915 MHz build (caps bit REGION_US), otherwise 'eu'. Old firmware has no bit and counts as 868 MHz.
  const regionOf = caps => (caps & CAP.REGION_US) ? 'us' : 'eu';
  const presetsFor = region => region === 'us' ? PRESETS_US : PRESETS;

  // ---- RNode firmware (github.com/markqvist/RNode_Firmware), the radio firmware used by Reticulum. Same KISS byte stuffing as above,
  // but one command byte per frame, no sequence number and no CRC. Byte layout and order follow Reticulum's RNodeInterface.py.
  // The RNode applies any frequency and power it is sent, so checkConfig above is the only band and power check on this path.
  const RN = {
    CMD: { DATA: 0x00, FREQUENCY: 0x01, BANDWIDTH: 0x02, TXPOWER: 0x03, SF: 0x04, CR: 0x05, RADIO_STATE: 0x06, DETECT: 0x08, LEAVE: 0x0A, ST_ALOCK: 0x0B, LT_ALOCK: 0x0C,
      STAT_CHTM: 0x25, BOARD: 0x47, PLATFORM: 0x48, MCU: 0x49, FW_VERSION: 0x50, ERROR: 0x90 },
    DETECT_REQ: 0x73, DETECT_RESP: 0x46,
    MTU: 508,             // firmware MTU: a packet over 254 bytes goes out as two LoRa packets
    MIN_FW: [1, 52],      // the oldest firmware Reticulum accepts; it has the airtime locks used below
    PLATFORMS: { 0x70: 'nRF52', 0x80: 'ESP32', 0x90: 'AVR' },
    BOARDS: { 0x33: 'LilyGO T-Beam', 0x3A: 'Heltec WiFi LoRa 32 V3', 0x3B: 'LilyGO T-Deck', 0x3C: 'Heltec T114', 0x3D: 'LilyGO T-Beam Supreme', 0x3F: 'Heltec WiFi LoRa 32 V4', 0x42: 'LilyGO T3-S3', 0x44: 'LilyGO T-Echo', 0x51: 'RAK4631' },
    ERRORS: { 1: 'the radio did not start', 2: 'sending failed', 3: 'settings memory locked', 4: 'send queue full', 5: 'out of memory', 6: 'the radio chip timed out' },
  };
  function rnFrame(cmd, data) {
    const out = [END, cmd];
    for (const x of data || []) { if (x === END) out.push(ESC, ESC_END); else if (x === ESC) out.push(ESC, ESC_ESC); else out.push(x); }
    out.push(END);
    return Uint8Array.from(out);
  }
  // Same bytes as RNodeInterface.detect(): detect request, then firmware version, platform and MCU queries.
  const rnDetect = () => Uint8Array.of(END, RN.CMD.DETECT, RN.DETECT_REQ, END, RN.CMD.FW_VERSION, 0, END, RN.CMD.PLATFORM, 0, END, RN.CMD.MCU, 0, END);
  // The settings, in RNodeInterface.initRadio() order. The RNode answers each with the value it now holds, under the same command byte.
  // Short-term lock off: the per-packet rest kept by SHTF OS is stricter than any 15 s average. Long-term lock (one hour, the
  // period the 868 MHz duty rule is measured over) at the band's cap, in hundredths of a percent, so the RNode itself holds packets back
  // if the host ever sends too much. The radio is switched on last, as the firmware will not start it before the four radio values are set.
  function rnSetup(c) {
    return [[RN.CMD.FREQUENCY, w32(c.freqKHz * 1000)], [RN.CMD.BANDWIDTH, w32(BW_KHZ[c.bw] * 1000)], [RN.CMD.TXPOWER, [c.power]], [RN.CMD.SF, [c.sf]], [RN.CMD.CR, [c.cr]],
      [RN.CMD.ST_ALOCK, w16(0)], [RN.CMD.LT_ALOCK, w16(c.duty * 10)], [RN.CMD.RADIO_STATE, [1]]].map(([cmd, data]) => ({ cmd, data: Uint8Array.from(data) }));
  }
  // Is the RNode's answer the value that was sent? Frequency within 100 Hz and the rest exact, as RNodeInterface.validateRadioState() checks.
  // The airtime locks come back through a float in the firmware, so one unit either way is accepted.
  function rnEchoOk(step, data) {
    if (data.length !== step.data.length) return false;
    if (step.cmd === RN.CMD.FREQUENCY) return Math.abs(u32(data, 0) - u32(step.data, 0)) <= 100;
    if (step.cmd === RN.CMD.ST_ALOCK || step.cmd === RN.CMD.LT_ALOCK) return Math.abs(u16(data, 0) - u16(step.data, 0)) <= 1;
    return data.every((x, i) => x === step.data[i]);
  }
  class RnParser {   // push(bytes) -> [{cmd, data}]; frames longer than the firmware MTU are dropped and counted
    constructor() { this.buf = null; this.esc = false; this.bad = 0; }
    push(bytes) {
      const out = [];
      for (const x of bytes) {
        if (x === END) { if (this.buf && this.buf.length) out.push({ cmd: this.buf[0], data: Uint8Array.from(this.buf.slice(1)) }); this.buf = []; this.esc = false; continue; }
        if (!this.buf) continue;   // bytes before the first FEND
        let v = x;
        if (this.esc) { this.esc = false; if (x === ESC_END) v = END; else if (x === ESC_ESC) v = ESC; else { this.buf = null; this.bad++; continue; } }
        else if (x === ESC) { this.esc = true; continue; }
        if (this.buf.length > RN.MTU) { this.buf = null; this.bad++; continue; }
        this.buf.push(v);
      }
      return out;
    }
  }
  const rnLongtermPct = d => d.length >= 4 ? u16(d, 2) / 100 : null;   // STAT_CHTM: the RNode's own airtime over the last hour, percent
  // Preamble the firmware picks: 24 ms, at least 18 symbols. Its 30 kbit/s "fast" shortcut never applies inside checkConfig's limits (SF7 at 500 kHz is 21.9 kbit/s).
  const rnPreamble = c => Math.max(18, Math.ceil(24 / (Math.pow(2, c.sf) / BW_KHZ[c.bw])));
  // Time on air of one host packet: one header byte per LoRa packet, split in two above 254 bytes. The firmware switches low data rate
  // optimisation on only when a whole symbol lasts over 16 ms (SF12 at 125 kHz, SF11 and SF12 at 62.5 kHz), not at SF11 125 kHz.
  function rnAirtimeMs(c, len) {
    const cc = Object.assign({}, c, { preamble: rnPreamble(c), ldro: Math.floor(Math.pow(2, c.sf) / BW_KHZ[c.bw]) > 16 ? 1 : 0 });
    return len <= 254 ? airtimeMs(cc, len + 1) : airtimeMs(cc, 255) + airtimeMs(cc, len - 254 + 1);
  }

  const api = { PROTO, MAX_PAYLOAD, MAX_RADIO_FRAME, C, R, ERR, REFUSED, CAP, BOARDS, BW_KHZ, BANDS, BANDS_EU, BANDS_US, RESERVED_SYNC, PRESETS, PRESETS_US, regionOf, presetsFor, MAX_POWER_DBM, ModemError, hex, unhex, crc16, encode, Parser,
    hello, readHelloAck, cfgBytes, readCfg, txBytes, readTxDone, readRefused, readStatus, readRx, readTest, readError, bandOf, checkConfig, airtimeMs, restMs ,
    RN, rnFrame, rnDetect, rnSetup, rnEchoOk, RnParser, rnLongtermPct, rnPreamble, rnAirtimeMs };

  if (typeof SHTF !== 'undefined') { SHTF.lib = SHTF.lib || {}; SHTF.lib.modem = api; }
  if (typeof module === 'object' && module.exports) module.exports = api;
})();
