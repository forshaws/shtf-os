// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// Encrypted, append-only, hash-chained vault.  One file: <name>.shtfvault
//
//   "SHTFVLT1" | u32 hlen | header JSON | { u32 rlen | record }*
//   header : { v, kdf:"PBKDF2-SHA256", iter, salt, created, id, check:{iv,ct} }
//   record : u32 seq | 32B prev | 12B ivM | u32 mlen | metaCt | 12B ivD | dataCt
//            prev(0)=SHA256(header bytes); prev(n)=SHA256(record n-1)
//   AES-256-GCM; AAD = seq|prev|role ('M' meta, 'D' data)
//   Nothing is ever rewritten: edits and deletes are new records (full version history).
//
//   Repair data: every save made while the vault is unlocked ends the file with one more record, shaped like any other
//   (so older builds open the file and see a deleted file ".shtf-repair-data"), whose data field holds, in the clear,
//   Reed-Solomon parity of all the bytes before it in 512-byte sectors, plus a CRC-32 of every sector. When sectors are
//   lost (zeroed by a disk-imaging tool, or changed), load() rebuilds them before reading the file and drops the record.
//   The parity is computed from ciphertext only, so it tells nobody anything the file does not already show, and a
//   rebuilt file is still checked by the hash chain and the AES-GCM tags like any other.
//     data field: ivD = "SHTF-PARITY1" | desc | crcs | zero pad to a sector | parity sectors | crcs | desc
//     desc (36 B): "SHTFPAR1" | u32 file length | u32 P (bytes protected) | u16 G | u16 m | u32 crcs A | u32 parity | u32 crcs B | u32 CRC-32 of the first 32 bytes
//     N = ceil(P / 512) sectors, sector i in group i mod G; each group has m parity sectors (parity j of group g is
//     sector j*G + g of the parity area), so a run of up to G*m lost sectors is still repairable.
// Several vaults can be MOUNTED at once (K.vaults). One is "active" (default target of new windows).
(() => {
  const K = SHTF, { h, cat, sha256, hex, utf8, unutf8, b64, unb64 } = K;
  const MAGIC = utf8('SHTFVLT1');
  const ITER = 600000;
  // Download fallback only (browsers that cannot write back to the opened file): strip repeats such as
  // ".shtfvault-9.shtfvault-2", " copy", " (3)" and old time stamps, then add a fresh time stamp so copies sort by date.
  K.downloadName = n => {
    let b = String(n || 'vault'), p;
    do { p = b; b = b.replace(/\.shtfvault(-\d+)*/gi, '').replace(/-\d{4}-\d{2}-\d{2}-\d{4}$/, '').replace(/ copy( \d+)?$/i, '').replace(/ \(\d+\)$/, '').trim(); } while (b !== p);
    if (!b) b = 'vault';
    const d = new Date(K.time.now()), z = x => String(x).padStart(2, '0');
    return `${b}-${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.shtfvault`;
  };
  const u32 = n => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return b; };
  const rd32 = (b, o) => new DataView(b.buffer, b.byteOffset + o, 4).getUint32(0);
  const eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const aad = (seq, prev, role) => cat(u32(seq), prev, Uint8Array.of(role));
  const hexToB64 = hx => b64(Uint8Array.from(hx.match(/../g), x => parseInt(x, 16)));

  const RUNBOOK = `RECOVERY RUNBOOK  (edit me, keep it current)
==========================================

1. STOP THE SPREAD
   - Disconnect affected machines from network and Wi-Fi. Do not wipe or reinstall yet.
   - Power off anything showing a ransom note or encrypting files.
   - Do NOT log in to important accounts from an infected machine.

2. PRESERVE EVIDENCE
   - Photograph screens / ransom notes. Note the time (see the Clock app).
   - Keep affected disks untouched if you can.

3. TELL THE RIGHT PEOPLE
   - Insurer / legal: ______________________
   - IT provider / MSP: ____________________
   - Bank (if payment details exposed): _____
   - UK: report to Action Fraud (cyber) and the NCSC. If personal data is involved the
     ICO must usually be told within 72 hours of becoming aware.

4. RESTORE ORDER
   1) Identity / email  2) Finance  3) Customer data  4) Everything else
   - Backups: where ______________  last known good: ______________
   - Passwords / keys: held in this vault, hardware key, paper copy at: ______________

5. CONTACTS
   Name / role / phone
   ---------------------------------

Tip: keep a second copy of this vault + this OS file on media that is not always connected.
`;

  async function deriveRaw(pass, salt, iter) {
    const km = await crypto.subtle.importKey('raw', utf8(pass.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
    return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, km, 256));
  }
  const keyFromRaw = raw => crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const derive = async (pass, salt, iter) => { const raw = await deriveRaw(pass, salt, iter); try { return await keyFromRaw(raw); } finally { raw.fill(0); } };
  const seal = async (key, pt, ad) => { const iv = rnd(12); return { iv, ct: new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: ad }, key, pt)) }; };
  const unseal = async (key, iv, ct, ad) => new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: ad }, key, ct));
  // Damage the format can detect (framing, order, chain, authentication). Such a file can still be
  // opened as a recovered copy: see salvage() and recoverCopy().
  const damaged = msg => Object.assign(new Error(msg), { damaged: true });
  function readHeader(bytes) {
    if (bytes.length < 16 || !eq(bytes.subarray(0, 8), MAGIC)) throw new Error('Not an SHTF vault file.');
    const hlen = rd32(bytes, 8), hdrBytes = bytes.slice(12, 12 + hlen), hdr = JSON.parse(unutf8(hdrBytes));
    if (hdr.v !== 1) throw new Error('Unsupported vault version ' + hdr.v);
    if (!Number.isInteger(hdr.iter) || hdr.iter < 100000 || hdr.iter > 20000000) throw new Error('Vault header has an unsafe key-derivation setting (' + hdr.iter + ').');
    if (hdr.kdf !== 'PBKDF2-SHA256' || !hdr.salt || !hdr.check || !hdr.check.iv || !hdr.check.ct) throw new Error('Vault header is incomplete or damaged.');
    return { hdr, hdrBytes, start: 12 + hlen };
  }
  // ---------- repair data: Reed-Solomon erasure code over GF(2^8) (polynomial 0x11d), Cauchy matrix ----------
  const SECTOR = 512, DESC = 36, PAR_IV = utf8('SHTF-PARITY1'), PAR_MAGIC = utf8('SHTFPAR1');
  const GEXP = new Uint8Array(512), GLOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { GEXP[i] = GEXP[i + 255] = x; GLOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; }
  const gmul = (a, b) => a && b ? GEXP[GLOG[a] + GLOG[b]] : 0;
  const ginv = a => GEXP[255 - GLOG[a]];
  // parity row j, data column c: 1 / (x_j + y_c) with x_j = 255 - j, y_c = c; all x and y differ while k + m <= 256, so
  // every square block of the matrix is invertible and any m lost sectors of a group can be rebuilt
  const cauchy = (j, c) => ginv((255 - j) ^ c);
  const mac = (dst, src, c) => { const t = GEXP.subarray(GLOG[c]); for (let i = 0; i < src.length; i++) if (src[i]) dst[i] ^= t[GLOG[src[i]]]; };   // dst += c * src
  // about 8 % extra: groups of at most 200 sectors, one parity sector per 12 data sectors, at least 2
  const parLayout = P => { const n = Math.ceil(P / SECTOR), g = Math.max(1, Math.ceil(n / 200)); return { n, g, m: Math.max(2, Math.ceil(Math.ceil(n / g) / 12)) }; };
  const sector = (b, P, i) => b.subarray(i * SECTOR, Math.min(P, (i + 1) * SECTOR));
  function encodeParity(b, P) {
    const { n, g, m } = parLayout(P), par = new Uint8Array(g * m * SECTOR);
    for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) mac(par.subarray((j * g + i % g) * SECTOR, (j * g + i % g + 1) * SECTOR), sector(b, P, i), cauchy(j, Math.floor(i / g)));
    return { n, g, m, par };
  }
  const readDesc = (b, o) => {
    if (o < 0 || o + DESC > b.length || !eq(b.subarray(o, o + 8), PAR_MAGIC) || K.lib.crc32(b.subarray(o, o + 32)) !== rd32(b, o + 32)) return null;
    const dv = new DataView(b.buffer, b.byteOffset + o, DESC);
    return { total: dv.getUint32(8), P: dv.getUint32(12), g: dv.getUint16(16), m: dv.getUint16(18), crcA: dv.getUint32(20), par: dv.getUint32(24), crcB: dv.getUint32(28) };
  };
  // Returns { bytes } to read: the file without its repair record, with lost sectors rebuilt when possible.
  // fixed: sectors rebuilt; note: why repair was impossible (bytes is then the file as it was).
  function repairBytes(b) {
    let d = readDesc(b, b.length - DESC);
    for (let o = b.length - DESC - 1; (!d || d.total !== b.length) && o >= 0; o--) if (b[o] === 0x53 && b[o + 1] === 0x48) d = readDesc(b, o);   // last sector lost: find the first copy
    if (!d || d.total !== b.length) return { bytes: b, fixed: 0 };                     // no repair data, or it belongs to an older, longer file
    const { n, g, m } = parLayout(d.P), T = n + g * m;
    // the descriptor is not authenticated: every offset in it must lie inside the file and in its own place
    if (g !== d.g || m !== d.m || d.P < 16 || d.P + 104 > d.crcA || d.crcA + 4 * T > d.par || d.par + g * m * SECTOR + 4 * T > b.length || d.crcB < d.par || d.crcB + 4 * T + DESC > b.length) return { bytes: b, fixed: 0 };
    const sum = (i, blk) => { const c = K.lib.crc32(blk); return c === rd32(b, d.crcA + 4 * i) || c === rd32(b, d.crcB + 4 * i); };
    const parSec = k => b.subarray(d.par + k * SECTOR, d.par + (k + 1) * SECTOR);
    const lost = []; for (let i = 0; i < n; i++) if (!sum(i, sector(b, d.P, i))) lost.push(i);
    if (!lost.length) return { bytes: b.subarray(0, d.P), fixed: 0 };
    const out = b.slice(0, d.P), full = i => { const s = new Uint8Array(SECTOR); s.set(sector(out, d.P, i)); return s; };
    for (let grp = 0; grp < g; grp++) {
      const E = lost.filter(i => i % g === grp); if (!E.length) continue;
      const rows = []; for (let j = 0; j < m && rows.length < E.length; j++) if (sum(n + j * g + grp, parSec(j * g + grp))) rows.push(j);
      if (rows.length < E.length) return { bytes: b, fixed: 0, note: `The repair data cannot fix this file: ${lost.length} damaged sector(s), ${E.length} in one group, which can lose at most ${rows.length} with the parity that survives.` };
      const cols = E.map(i => Math.floor(i / g)), e = E.length;
      // syndromes: parity minus the intact sectors' share, leaving A * lost = s with A[r][c] = cauchy(rows[r], cols[c])
      const syn = rows.map(j => { const s = parSec(j * g + grp).slice(); for (let i = grp; i < n; i += g) if (!E.includes(i)) mac(s, full(i), cauchy(j, Math.floor(i / g))); return s; });
      const A = rows.map(j => cols.map(c => cauchy(j, c))), inv = rows.map((_, r) => cols.map((_, c) => r === c ? 1 : 0));
      for (let c = 0; c < e; c++) {                                                // Gauss-Jordan; a Cauchy block is never singular
        const p = ginv(A[c][c]); for (let k = 0; k < e; k++) { A[c][k] = gmul(A[c][k], p); inv[c][k] = gmul(inv[c][k], p); }
        for (let r = 0; r < e; r++) if (r !== c && A[r][c]) { const f = A[r][c]; for (let k = 0; k < e; k++) { A[r][k] ^= gmul(f, A[c][k]); inv[r][k] ^= gmul(f, inv[c][k]); } }
      }
      E.forEach((i, c) => {
        const s = new Uint8Array(SECTOR); for (let r = 0; r < e; r++) if (inv[c][r]) mac(s, syn[r], inv[c][r]);
        const len = Math.min(SECTOR, d.P - i * SECTOR); out.set(s.subarray(0, len), i * SECTOR);
      });
      if (!E.every(i => sum(i, sector(out, d.P, i)))) return { bytes: b, fixed: 0, note: 'The repair data did not rebuild the damaged sectors correctly.' };
    }
    return { bytes: out, fixed: lost.length };
  }

  const isRepairMeta = m => !!m && m.op === 'del' && m.name === '.shtf-repair-data';
  function parseRec(r) {
    const seq = rd32(r, 0), prev = r.subarray(4, 36), ivM = r.subarray(36, 48), mlen = rd32(r, 48);
    return { seq, prev, ivM, metaCt: r.subarray(52, 52 + mlen), ivD: r.subarray(52 + mlen, 64 + mlen), dataCt: r.subarray(64 + mlen) };
  }

  // Keep every record of a damaged file that still authenticates. Each record's AES-GCM tags cover
  // its own seq and prev, so a record that passes is byte for byte what was written, whatever the
  // damage around it. Where a record does not pass (or its length field is damaged), scan forward
  // for the next record that does. Returns the good records in order and what was lost.
  async function salvage(bytes, start, key) {
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), good = [], lost = [], unlinked = [];
    const MAX_META = 65536, MAX_MISSES = 4096;   // metadata is a short JSON; a crafted file must not make the scan copy or decrypt megabytes per offset
    let off = start, next = 0, misses = 0, tried = 0;
    let lastHash = await sha256(bytes.subarray(12, start)), lastSeq = -1;   // the header hash, as the first record's prev
    const metaAt = async o => {
      if (o + 56 > bytes.length) return null;   // length, seq and the metadata length must be readable
      const rl = dv.getUint32(o), seq = dv.getUint32(o + 4), mlen = dv.getUint32(o + 4 + 48);
      if (rl < 64 || o + 4 + rl > bytes.length || seq < next || mlen > rl - 64 || mlen > MAX_META) return null;   // cheap checks before any copy
      if (++tried % 256 === 0) await new Promise(r => setTimeout(r, 0));   // keep the page responsive during a long scan
      const rb = bytes.subarray(o + 4, o + 4 + rl), p = parseRec(rb);
      try { return { p, rb, end: o + 4 + rl, meta: JSON.parse(unutf8(await unseal(key, p.ivM, p.metaCt, aad(p.seq, p.prev, 77)))) }; } catch { misses++; return null; }
    };
    while (off + 4 <= bytes.length) {
      let r = await metaAt(off);
      if (!r) {
        let o = off + 1;
        for (; o + 68 <= bytes.length && misses < MAX_MISSES; o++) {
          const s = dv.getUint32(o + 4);
          if (s >= next && s - next < 0x10000 && (r = await metaAt(o))) break;
        }
        lost.push({ from: off, to: r ? o : bytes.length, seqs: r ? [next, r.p.seq - 1] : [next, null] });
        if (!r) { off = bytes.length; break; }
      } else if (r.p.seq > next) lost.push({ from: off, to: off, seqs: [next, r.p.seq - 1] });
      const { p, meta } = r;
      // a record right after the last one kept must name that record's hash; otherwise it comes from another copy of the vault
      if (p.seq === lastSeq + 1 && !eq(p.prev, lastHash)) unlinked.push(p.seq);
      lastSeq = p.seq; lastHash = await sha256(r.rb);
      if (isRepairMeta(meta)) { next = p.seq + 1; off = r.end; continue; }   // repair data, not a file
      let data = null;
      try { data = await unseal(key, p.ivD, p.dataCt, aad(p.seq, p.prev, 68)); } catch { /* reported below */ }
      if (data && (meta.op !== 'put' || hex(await sha256(data)) === meta.sha)) good.push({ seq: p.seq, meta, data });
      else lost.push({ from: off, to: r.end, seqs: [p.seq, p.seq], name: meta.name });
      next = p.seq + 1; off = r.end;
    }
    if (off < bytes.length) lost.push({ from: off, to: bytes.length, seqs: [next, null] });
    for (const x of lost) if (x.name != null) x.superseded = good.some(g => g.seq > x.seqs[0] && g.meta.name === x.name);
    return { good, lost, unlinked };
  }

  // ====================================================================== one vault
  function makeVault() {
    const V = { id: hex(rnd(4)), state: 'none', name: null, handle: null, dirty: false, hdr: null, hdrBytes: null, recs: [], key: null, _q: Promise.resolve(), _hdrHash: '' };
    const emit = () => K.emit('vault', V);
    const serial = fn => { const p = V._q.then(fn); V._q = p.catch(() => {}); return p; };
    const decMeta = async rec => { const p = parseRec(rec.bytes); rec.meta = JSON.parse(unutf8(await unseal(V.key, p.ivM, p.metaCt, aad(p.seq, p.prev, 77)))); };
    const decData = async rec => { const p = parseRec(rec.bytes); return unseal(V.key, p.ivD, p.dataCt, aad(p.seq, p.prev, 68)); };

    V.head = () => V.recs.length ? hex(V.recs[V.recs.length - 1].hash) : V._hdrHash;
    V.label = () => (V.name || 'vault').replace(/\.shtfvault$/i, '');

    V.create = async (pass, name, opts = {}) => {
      const salt = rnd(16), key = await derive(pass, salt, ITER);
      const chk = await seal(key, utf8('SHTF-VAULT-OK'), utf8('hdr'));
      const hdr = { v: 1, kdf: 'PBKDF2-SHA256', iter: ITER, salt: b64(salt), created: new Date(K.time.now()).toISOString(), id: hex(rnd(8)), check: { iv: b64(chk.iv), ct: b64(chk.ct) } };
      V.hdr = hdr; V.hdrBytes = utf8(JSON.stringify(hdr)); V._hdrHash = hex(await sha256(V.hdrBytes));
      V.recs = []; V.key = key; V.state = 'open'; V.name = name || 'vault.shtfvault'; V.handle = null; V.dirty = true;
      if (opts.seed !== false) await V.put('README - Recovery runbook.txt', utf8(RUNBOOK), 'text/plain');
      emit();
    };

    V.load = async (bytes, name, handle) => {
      const u = new Uint8Array(bytes); let rp;
      try { rp = repairBytes(u); } catch (e) { rp = { bytes: u, fixed: 0 }; }   // unusable repair data: read the file as it is
      try { await parseFile(rp.bytes, name, rp.fixed ? null : handle); } catch (e) { if (rp.note) e.message += '\n\n' + rp.note; throw e; }
      // a repaired file is still damaged on disk: Save then asks where to write (or downloads) instead of overwriting it
      V.repaired = rp.fixed; if (rp.fixed) V.dirty = true;
      emit();
    };
    const parseFile = async (bytes, name, handle) => {
      const { hdr, hdrBytes, start } = readHeader(bytes);
      let off = start, expected = await sha256(hdrBytes);
      const hdrHash = hex(expected), recs = [];
      while (off < bytes.length) {
        if (off + 4 > bytes.length) throw damaged('Vault is truncated (partial record header).');
        const rl = rd32(bytes, off); off += 4;
        if (rl < 64 || off + rl > bytes.length) throw damaged('Vault is truncated or damaged at record ' + recs.length + '.');
        const rb = bytes.slice(off, off + rl); off += rl;
        const seq = rd32(rb, 0);
        if (seq !== recs.length) throw damaged('Record order is wrong at ' + recs.length + '.');
        if (!eq(rb.subarray(4, 36), expected)) throw damaged('Hash chain broken at record ' + seq + ' — vault was modified.');
        expected = await sha256(rb);
        recs.push({ bytes: rb, seq, prev: rb.subarray(4, 36), hash: expected, meta: null });
      }
      Object.assign(V, { hdr, hdrBytes, _hdrHash: hdrHash, recs, key: null, state: 'locked', name: name || 'vault.shtfvault', handle: handle || null, dirty: false });
    };
    // A damaged file opened as a new, unsaved vault: unlocking it keeps the records that authenticate
    // and re-chains them. It has no file handle, so Save can never write over the damaged original.
    V.loadDamaged = async (bytes, name) => {
      bytes = new Uint8Array(bytes);
      const { hdr, hdrBytes, start } = readHeader(bytes);
      Object.assign(V, { hdr, hdrBytes, _hdrHash: hex(await sha256(hdrBytes)), recs: [], key: null, state: 'locked', handle: null, dirty: false,
        name: String(name || 'vault').replace(/\.shtfvault$/i, '') + '-recovered.shtfvault', _salvage: { bytes, start } });
      emit();
    };
    const useKey = async key => {
      V.key = key;
      if (V._salvage) {
        const { bytes, start } = V._salvage, r = await salvage(bytes, start, key);
        V.state = 'open';
        for (const g of r.good) await append(g.meta, g.data);
        V._salvage = null; V.recovery = { kept: r.good.length, lost: r.lost, unlinked: r.unlinked };
        emit(); return;
      }
      for (const r of V.recs) {
        try { await decMeta(r); } catch { V.key = null; V.recs.forEach(x => { x.meta = null; }); throw damaged('Record ' + r.seq + ' is damaged: it does not pass its authentication check.'); }
      }
      V.state = 'open'; emit();
    };

    V.unlock = async pass => {
      const key = await derive(pass, unb64(V.hdr.salt), V.hdr.iter);
      try { await unseal(key, unb64(V.hdr.check.iv), unb64(V.hdr.check.ct), utf8('hdr')); } catch { throw new Error('Wrong passphrase.'); }
      await useKey(key);
    };
    const checkKey = async key => { try { await unseal(key, unb64(V.hdr.check.iv), unb64(V.hdr.check.ct), utf8('hdr')); return true; } catch { return false; } };
    // open with the raw 256-bit key (from a recovery key / Shamir shares) instead of the passphrase
    V.unlockWithKey = async raw => {
      const key = await keyFromRaw(raw);
      if (!(await checkKey(key))) throw new Error('That recovery key does not belong to this vault.');
      await useKey(key);
    };
    // re-derive the raw key from the passphrase (never kept in memory) so it can be printed as a recovery key
    V.rawKey = async pass => {
      const raw = await deriveRaw(pass, unb64(V.hdr.salt), V.hdr.iter);
      if (!(await checkKey(await keyFromRaw(raw)))) throw new Error('Wrong passphrase.');
      return raw;
    };
    V.lock = () => { V.key = null; if (V.state !== 'open') return; V.recs.forEach(r => { r.meta = null; }); V.state = 'locked'; emit(); };

    const index = () => { const m = new Map(); for (const r of V.recs) { const n = r.meta.name; if (!m.has(n)) m.set(n, []); m.get(n).push(r); } return m; };
    V.list = () => {
      if (V.state !== 'open') return [];
      const out = [];
      for (const [name, vs] of index()) {
        const last = vs[vs.length - 1]; if (last.meta.op === 'del') continue;
        out.push({ name, sha: last.meta.sha, size: last.meta.size, mime: last.meta.mime, mtime: last.meta.mtime, seq: last.seq, versions: vs.filter(v => v.meta.op === 'put').length });
      }
      return out.sort((a, b) => a.name.localeCompare(b.name));
    };
    V.has = name => V.list().some(f => f.name === name);
    V.history = name => V.recs.filter(r => r.meta && r.meta.name === name).map(r => ({ seq: r.seq, op: r.meta.op, size: r.meta.size, mtime: r.meta.mtime }));
    V.get = async (name, seq) => {
      if (V.state !== 'open') throw new Error('Vault is not unlocked.');
      const vs = index().get(name);
      const rec = seq != null ? V.recs[seq] : vs && vs[vs.length - 1];
      if (!rec || rec.meta.op === 'del' || (seq != null && rec.meta.name !== name)) throw new Error('No such file: ' + name);
      return { meta: rec.meta, bytes: await decData(rec) };
    };

    async function append(meta, data) {
      return serial(async () => {
        if (V.state !== 'open') throw new Error('Vault is not unlocked.');
        const seq = V.recs.length, prev = seq ? V.recs[seq - 1].hash : unb64(hexToB64(V._hdrHash));
        const eM = await seal(V.key, utf8(JSON.stringify(meta)), aad(seq, prev, 77));
        const eD = await seal(V.key, data, aad(seq, prev, 68));
        const rec = cat(u32(seq), prev, eM.iv, u32(eM.ct.length), eM.ct, eD.iv, eD.ct);
        V.recs.push({ bytes: rec, seq, prev, hash: await sha256(rec), meta });
        V.dirty = true; emit();
      });
    }
    V._append = append; V._data = decData;
    V.put = async (name, bytes, mime, opts = {}) => {
      bytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
      name = String(name).replace(/\\/g, '/').replace(/^\/+/, '').replace(/\/{2,}/g, '/');
      if (!name || name.endsWith('/') || name.split('/').some(s => s === '.' || s === '..' || !s.trim() || /[\u0000-\u001f]/.test(s))) throw new Error('Invalid file name: ' + JSON.stringify(name));
      const sum = hex(await sha256(bytes));
      const vs = V.state === 'open' && index().get(name);
      if (vs) { const last = vs[vs.length - 1]; if (last.meta.op === 'put' && last.meta.sha === sum) return { unchanged: true }; }
      await append({ op: 'put', name, mime: mime || K.mimeFor(name), size: bytes.length, mtime: opts.mtime || K.time.now(), sha: sum }, bytes);
      return { unchanged: false };
    };
    V.del = name => append({ op: 'del', name, mtime: K.time.now() }, new Uint8Array(0));
    V.rename = async (from, to) => { const f = await V.get(from); await V.put(to, f.bytes, f.meta.mime, { mtime: f.meta.mtime }); await V.del(from); };

    V.toBlob = () => {
      const parts = [MAGIC, u32(V.hdrBytes.length), V.hdrBytes];
      for (const r of V.recs) parts.push(u32(r.bytes.length), r.bytes);
      return new Blob(parts, { type: 'application/octet-stream' });
    };
    // The file as saved: the records, then the repair record (needs the key for its metadata, so a locked vault is
    // written without one; the next save while unlocked adds it again).
    V.fileBlob = async () => {
      const blob = V.toBlob(); if (!V.key) return blob;
      const b = new Uint8Array(await blob.arrayBuffer()), P = b.length, seq = V.recs.length;
      const prev = seq ? V.recs[seq - 1].hash : unb64(hexToB64(V._hdrHash));
      const eM = await seal(V.key, utf8(JSON.stringify({ op: 'del', name: '.shtf-repair-data', mtime: K.time.now() })), aad(seq, prev, 77));
      const { n, g, m, par } = encodeParity(b, P), T = n + g * m, crcs = new Uint8Array(4 * T), dv = new DataView(crcs.buffer);
      for (let i = 0; i < n; i++) dv.setUint32(4 * i, K.lib.crc32(sector(b, P, i)));
      for (let k = 0; k < g * m; k++) dv.setUint32(4 * (n + k), K.lib.crc32(par.subarray(k * SECTOR, (k + 1) * SECTOR)));
      const start = P + 4 + 64 + eM.ct.length, crcA = start + DESC, parAt = Math.ceil((crcA + 4 * T) / SECTOR) * SECTOR, crcB = parAt + par.length, total = crcB + 4 * T + DESC;
      const desc = new Uint8Array(DESC), dd = new DataView(desc.buffer);
      desc.set(PAR_MAGIC); dd.setUint32(8, total); dd.setUint32(12, P); dd.setUint16(16, g); dd.setUint16(18, m); dd.setUint32(20, crcA); dd.setUint32(24, parAt); dd.setUint32(28, crcB); dd.setUint32(32, K.lib.crc32(desc.subarray(0, 32)));
      const rec = cat(u32(seq), prev, eM.iv, u32(eM.ct.length), eM.ct, PAR_IV, desc, crcs, new Uint8Array(parAt - crcA - 4 * T), par, crcs, desc);
      return new Blob([b, u32(rec.length), rec], { type: 'application/octet-stream' });
    };
    // A fresh vault file (same passphrase) holding only the newest version of each file.
    V.compact = async () => {
      const nv = makeVault();
      Object.assign(nv, { hdr: V.hdr, hdrBytes: V.hdrBytes, _hdrHash: V._hdrHash, key: V.key, state: 'open', recs: [], name: V.name });
      for (const f of V.list()) { const d = await V.get(f.name); await nv.put(f.name, d.bytes, f.mime, { mtime: f.mtime }); }
      return { blob: await nv.fileBlob(), kept: nv.recs.length, dropped: V.recs.length - nv.recs.length, head: nv.head() };
    };
    V.save = async (o = {}) => {
      const blob = await V.fileBlob(), fname = V.name || 'vault.shtfvault';
      try {
        if (V.handle) {
          let ok = (await V.handle.queryPermission({ mode: 'readwrite' })) === 'granted';
          if (!ok && o.silent) return null;
          if (!ok) ok = (await V.handle.requestPermission({ mode: 'readwrite' })) === 'granted';
          if (ok) { const w = await V.handle.createWritable(); await w.write(blob); await w.close(); V.dirty = false; V.savedAt = Date.now(); emit(); return 'file'; }
          if (o.silent) return null;
        } else if (o.silent) { return null;
        } else if (window.showSaveFilePicker) {
          const hd = await window.showSaveFilePicker({ suggestedName: fname, types: [{ description: 'SHTF vault', accept: { 'application/octet-stream': ['.shtfvault'] } }] });
          const w = await hd.createWritable(); await w.write(blob); await w.close();
          V.handle = hd; V.name = hd.name; V.dirty = false; emit(); return 'file';
        }
      } catch (e) { if (o.silent) return null; if (e && e.name === 'AbortError') return null; console.warn('direct save failed, falling back to download', e); }
      K.download(K.downloadName(fname), blob);
      V.dirty = false; emit(); return 'download';
    };
    V.verify = async () => {
      const errs = []; let expected = await sha256(V.hdrBytes);
      for (const r of V.recs) {
        if (!eq(r.prev, expected)) errs.push('chain break at ' + r.seq);
        expected = await sha256(r.bytes);
        // a repair record left inside the chain (an older build added records after it) holds parity, not ciphertext;
        // it is recognised by its authenticated metadata, never by the ivD bytes, which no tag covers
        try { await decMeta(r); if (!isRepairMeta(r.meta)) await decData(r); } catch { errs.push('authentication failed at record ' + r.seq); }
      }
      return { ok: !errs.length, records: V.recs.length, errors: errs, head: V.head() };
    };
    return V;
  }

  // ====================================================================== mounts
  K.vaults = [];
  let active = null;
  const nullVault = {
    state: 'none', name: null, handle: null, dirty: false, recs: [], id: 'none', label: () => '', head: () => '',
    list: () => [], has: () => false, history: () => [], lock() {},
    get: () => Promise.reject(new Error('No vault open.')), put: () => Promise.reject(new Error('No vault open.')),
    del: () => Promise.reject(new Error('No vault open.')), save: () => Promise.resolve(null),
    verify: () => Promise.reject(new Error('No vault open.')), compact: () => Promise.reject(new Error('No vault open.')),
  };
  K.mount = {
    list: () => K.vaults, active: () => active || nullVault,
    add(v) { if (!K.vaults.includes(v)) K.vaults.push(v); active = v; K.emit('vault', v); },
    setActive(v) { if (K.vaults.includes(v)) { active = v; K.emit('vault', v); } },
    async unmount(v) {
      if (v.dirty && !(await K.ui.confirm(`“${v.label()}” has unsaved changes. Unmount without saving?`, { ok: 'Discard', danger: true }))) return false;
      K.vaults.splice(K.vaults.indexOf(v), 1);
      if (active === v) active = K.vaults[K.vaults.length - 1] || null;
      K.emit('vault', v); return true;
    },
    lockAll() { K.vaults.forEach(v => v.lock()); },
    anyDirty: () => K.vaults.some(v => v.dirty),
    label(v) { const same = K.vaults.filter(x => x.label() === v.label()); return same.length > 1 ? v.label() + ' #' + (same.indexOf(v) + 1) : v.label(); },
  };

  // ====================================================================== flows
  const hasPicker = () => typeof window.showOpenFilePicker === 'function';
  async function pickFile(accept) {
    if (hasPicker()) {
      try {
        const [hd] = await window.showOpenFilePicker({ multiple: false, ...(accept ? { types: [{ description: 'Vault', accept: { 'application/octet-stream': accept } }] } : {}) });
        return { file: await hd.getFile(), handle: hd };
      } catch (e) { if (e && e.name === 'AbortError') return null; }
    }
    return new Promise(res => {
      const inp = h('input', { type: 'file', style: { display: 'none' } });
      inp.addEventListener('change', () => { res(inp.files[0] ? { file: inp.files[0], handle: null } : null); inp.remove(); });
      inp.addEventListener('cancel', () => { res(null); inp.remove(); });
      document.body.append(inp); inp.click();
    });
  }
  const pickFiles = () => new Promise(res => {
    const inp = h('input', { type: 'file', multiple: true, style: { display: 'none' } });
    inp.addEventListener('change', () => { res([...inp.files].map(f => ({ path: f.name, file: f }))); inp.remove(); });
    inp.addEventListener('cancel', () => { res([]); inp.remove(); });
    document.body.append(inp); inp.click();
  });
  // ---- recovery key flows ----
  async function recoveryUnlock(v) {
    const ta = h('textarea', { class: 'inp mono', rows: 6, spellcheck: false, placeholder: 'SHTF-RK1-…   (or paste your SHTF-SH1-… shares, one per line)', style: { width: '100%', resize: 'vertical' } });
    const err = h('div', { class: 'err' });
    let dmg = null;
    const raw = await K.ui.modal({
      title: 'Unlock with recovery key', width: 520, cancelValue: null,
      content: h('div', null, h('div', { class: 'mut', style: { marginBottom: '8px' } }, 'Paste the recovery key, or enough shares to rebuild it (2 or more, one per line).'), ta, err),
      buttons: [{ label: 'Cancel', value: null }, { label: 'Unlock', value: true, primary: true, validate: async () => {
        try { ta._raw = await K.recovery.parseAny(ta.value); await v.unlockWithKey(ta._raw); return true; } catch (e) { if (e.damaged) { dmg = e; return true; } err.textContent = e.message; return false; } finally { if (ta._raw) ta._raw.fill(0); ta._raw = null; }
      } }],
    });
    if (dmg) return dmg;     // the key is right but the file is damaged: unlockLoop offers a recovered copy
    if (raw) K.ui.toast('Unlocked with recovery key', 'ok');
    return !!raw;
  }
  async function recoveryCreate(v, knownPass) {
    if (!v || v.state !== 'open') return K.ui.alert('Unlock the vault first.');
    const pass = knownPass || await K.ui.passphrase({ title: 'Confirm passphrase', message: 'Re-enter the passphrase for “' + K.mount.label(v) + '” to create its recovery key.' });
    if (pass == null) return;
    let raw; try { raw = await v.rawKey(pass); } catch (e) { return K.ui.alert(e.message); }
    const mode = h('select', { class: 'inp' }, h('option', { value: 'one' }, 'One recovery key (keep it on paper, somewhere safe)'), h('option', { value: '2of3' }, 'Split: 3 shares, any 2 recover the vault'), h('option', { value: '3of5' }, 'Split: 5 shares, any 3 recover the vault'));
    const out = h('textarea', { class: 'inp mono', rows: 8, readonly: true, style: { width: '100%', marginTop: '8px' } });
    const fill = async () => {
      const m = mode.value, id = (v.hdr.id || '').slice(0, 8);
      let lines; if (m === 'one') lines = [await K.recovery.encodeKey(raw)]; else { const [t, n] = m === '2of3' ? [2, 3] : [3, 5]; lines = await K.recovery.split(raw, t, n); }
      out.value = lines.join('\n'); out._text = `SHTF vault recovery ${m === 'one' ? 'key' : 'shares'}\nVault: ${K.mount.label(v)}  (id ${id})\nCreated: ${new Date(K.time.now()).toISOString()}\n\n` +
        (m === 'one' ? lines[0] : lines.map((l, i) => `Share ${i + 1} of ${lines.length}:\n${l}`).join('\n\n')) +
        '\n\nAnyone holding this key (or enough shares) can open the vault WITHOUT the passphrase. Store on paper. Do not keep it in the vault itself.\n';
    };
    mode.addEventListener('change', fill); await fill();
    const act = (label, fn) => h('button', { class: 'btn', onclick: fn }, label);
    await K.ui.modal({
      title: 'Recovery key', width: 560,
      content: h('div', null,
        h('div', { class: 'warn', style: { marginBottom: '10px' } }, 'This code opens the vault without the passphrase. Anyone who holds it — or enough shares — can read everything. Print it and keep it on paper; never store it inside the vault.'),
        mode, out,
        h('div', { class: 'row', style: { marginTop: '8px' } }, act('Copy', () => { navigator.clipboard && navigator.clipboard.writeText(out.value).then(() => K.ui.toast('Copied — clear your clipboard afterwards', 'ok')); }),
          act('Download .txt', () => K.download('recovery-' + K.mount.label(v) + '.txt', out._text, 'text/plain')),
          act('Print', () => {
            const pr = document.getElementById('printroot'); K.clear(pr); pr.append(h('pre', { style: { whiteSpace: 'pre-wrap', fontFamily: 'monospace', fontSize: '12pt' } }, out._text));
            document.body.classList.add('printing'); const done = () => { document.body.classList.remove('printing'); K.clear(pr); window.removeEventListener('afterprint', done); };
            window.addEventListener('afterprint', done); setTimeout(() => window.print(), 100);
          }))),
      buttons: [{ label: 'Done', value: true, primary: true }],
    });
    raw.fill(0); out.value = '';
  }
  // ---- change passphrase / re-key: writes a NEW vault (new salt, new key); the old one is left untouched ----
  async function rekeyFlow(v) {
    if (!v || v.state !== 'open') return K.ui.alert('Unlock the vault first.');
    const mk = (ph, id) => h('input', { type: 'password', class: 'inp', autocomplete: 'off', placeholder: ph, id });
    const oldP = mk('Current passphrase'), n1 = mk('New passphrase (10+ characters)'), n2 = mk('Repeat new passphrase');
    const hist = h('select', { class: 'inp' }, h('option', { value: 'keep' }, 'Keep the full version history'), h('option', { value: 'compact' }, 'Newest version of each file only (smaller)'));
    const rk = h('input', { type: 'checkbox', checked: true });
    const err = h('div', { class: 'err' });
    const lab = t => h('div', { class: 'mut', style: { fontSize: '12px', margin: '10px 0 4px' } }, t);
    const ok = await K.ui.modal({
      title: 'Change passphrase & keys', width: 500, cancelValue: false,
      content: h('div', null,
        h('div', { class: 'mut' }, `Creates a NEW copy of “${K.mount.label(v)}” with a new passphrase and a brand-new encryption key. The current vault is not changed or deleted.`),
        lab('Current passphrase'), oldP, lab('New passphrase'), n1, n2, lab('What to carry over'), hist,
        h('label', { class: 'chk', style: { marginTop: '10px' } }, rk, 'Create a new recovery key / shares afterwards'), err),
      buttons: [{ label: 'Cancel', value: false }, { label: 'Create new vault', value: true, primary: true, validate: async () => {
        if (n1.value.length < 10) { err.textContent = 'Use at least 10 characters — four random words is good.'; return false; }
        if (n1.value !== n2.value) { err.textContent = 'The two new passphrases do not match.'; return false; }
        if (n1.value === oldP.value) { err.textContent = 'The new passphrase is the same as the current one.'; return false; }
        try { err.textContent = 'Checking…'; (await v.rawKey(oldP.value)).fill(0); } catch (e) { err.textContent = 'Current passphrase is wrong.'; return false; }
        err.textContent = ''; return true;
      } }],
    });
    if (!ok) return null;
    const newPass = n1.value, keepHistory = hist.value === 'keep', wantRk = rk.checked;
    K.ui.toast('Re-encrypting…');
    const nv = makeVault();
    try {
      await nv.create(newPass, v.label() + '-rekeyed.shtfvault', { seed: false });
      if (keepHistory) { for (const r of v.recs) await nv._append({ ...r.meta }, await v._data(r)); }
      else for (const f of v.list()) { const d = await v.get(f.name); await nv.put(f.name, d.bytes, f.mime, { mtime: f.mtime }); }
    } catch (e) { return K.ui.alert('Re-key failed: ' + e.message + '\nThe original vault is unchanged.'); }
    // check the copy against the original before presenting it
    const probs = []; const nl = new Map(nv.list().map(f => [f.name, f]));
    for (const f of v.list()) { const g = nl.get(f.name); if (!g || g.size !== f.size || g.sha !== f.sha) probs.push(f.name); }
    if (nl.size !== v.list().length) probs.push('(file count differs)');
    const vr = await nv.verify();
    K.mount.add(nv);
    const saved = await nv.save();
    const lines = [
      `New vault: ${nv.name}${saved ? '' : '  (NOT saved yet — use Save)'}`,
      `${v.list().length} file(s), ${nv.recs.length} record(s), ${keepHistory ? 'history kept' : 'newest versions only'}.`,
      probs.length || !vr.ok ? `PROBLEM: ${probs.slice(0, 5).join(', ')} ${vr.ok ? '' : '(integrity check failed)'} — do not rely on the new copy.` : 'Verified: every file matches the original and the new vault’s integrity check passes.',
      '',
      `To finish:`,
      `  1. Open the new vault once with the NEW passphrase to confirm it works.`,
      `  2. Delete or destroy the OLD vault file(s): “${v.name}” and every backup or copy of it.`,
      `     Old copies can still be opened with the old passphrase and old recovery key.`,
      `  3. Re-print your recovery key / shares from the new vault; old ones no longer work for it.`];
    await K.ui.modal({ title: probs.length || !vr.ok ? 'Re-key finished with problems' : 'New vault ready', width: 520, content: h('div', { style: { whiteSpace: 'pre-wrap' } }, lines.join('\n')), buttons: [{ label: 'OK', value: true, primary: true }] });
    if (wantRk && !probs.length && vr.ok) await recoveryCreate(nv, newPass);
    return nv;
  }
  async function unlockLoop(v) {
    let err = '';
    for (;;) {
      const p = await K.ui.passphrase({ title: 'Unlock vault', message: v.label(), error: err, alt: 'Use recovery key…' });
      if (p == null) return false;
      let dmg = null;
      if (typeof p === 'object') { const r = await recoveryUnlock(v); if (r === true) return true; if (!r) continue; dmg = r; }
      else try { await v.unlock(p); return true; } catch (e) { if (!e.damaged) { err = e.message; continue; } dmg = e; }
      if (await offerRecovery(v.label(), dmg)) await recoverCopy(new Uint8Array(await v.toBlob().arrayBuffer()), v.name);
      return false;
    }
  }
  // ---- damaged vault files ----
  const offerRecovery = (label, e) => K.ui.modal({
    title: 'This vault file is damaged', width: 520, cancelValue: false,
    content: h('div', { style: { whiteSpace: 'pre-wrap' } }, [
      `“${label}”: ${e.message}`, '',
      'A recovered copy can be opened instead. It keeps every record that still passes its authentication check, in order, and leaves out the damaged parts. You will see exactly what was lost.', '',
      'The damaged file is not changed. The copy is new and unsaved.'].join('\n')),
    buttons: [{ label: 'Cancel', value: false }, { label: 'Open a recovered copy…', value: true, primary: true }],
  });
  async function recoverCopy(bytes, name) {
    const v = makeVault();
    await v.loadDamaged(bytes, name);
    K.mount.add(v);
    if (!(await unlockLoop(v))) { await K.mount.unmount(v); return null; }
    const r = v.recovery, files = new Set(v.list().map(f => f.name)), lines = [];
    const bytesTxt = x => x.to > x.from ? ` (bytes ${x.from}–${x.to - 1})` : '';
    for (const x of r.lost) {
      const [a, b] = x.seqs;
      if (x.name != null) lines.push(`• Record ${a}, “${x.name}”: contents damaged. ` + (x.superseded ? 'A newer version is intact.' : files.has(x.name) ? 'An older version is shown.' : 'Not in the recovered copy.'));
      else if (b == null) lines.push(`• Everything from record ${a} to the end of the file could not be read${bytesTxt(x)}.`);
      else if (b >= a) lines.push(`• Record${b > a ? 's ' + a + '–' + b : ' ' + a} could not be read${bytesTxt(x)}.`);
      else lines.push(`• Unreadable bytes skipped${bytesTxt(x)}; no record is missing there.`);
    }
    const unknown = r.lost.some(x => x.name == null && (x.seqs[1] == null || x.seqs[1] >= x.seqs[0]));
    await K.ui.modal({
      title: r.lost.length || r.unlinked.length ? 'Recovered copy opened, with losses' : 'Recovered copy opened', width: 560,
      content: h('div', { style: { whiteSpace: 'pre-wrap' } }, [
        `“${K.mount.label(v)}” holds ${r.kept} record${r.kept === 1 ? '' : 's'} that passed the authentication check, and ${files.size} file${files.size === 1 ? '' : 's'}.`,
        ...(lines.length ? ['', 'Lost:', ...lines] : []),
        ...(r.unlinked.length ? ['', 'Not linked to the record before:', ...r.unlinked.map(n => `• Record ${n} does not follow record ${n - 1}: it may come from another copy of this vault. It is kept; check that file.`)] : []),
        ...(unknown ? ['', 'A record that could not be read may have held a newer version of a file (you now see an older one) or a deletion (the file is back).'] : []),
        '', 'The damaged file was not changed. Save this copy to a NEW file, check it, and then write down its chain head:', v.head()].join('\n')),
      buttons: [{ label: 'OK', value: true, primary: true }],
    });
    return v;
  }
  const nextName = () => { let n = 1, nm = 'vault.shtfvault'; while (K.vaults.some(v => v.name === nm)) nm = `vault${++n}.shtfvault`; return nm; };
  async function createFlow() {
    const p = await K.ui.passphrase({
      title: 'Create a new vault', confirm: true,
      message: 'Choose a strong passphrase. There is no recovery: if it is lost, the vault cannot be opened by anyone.',
    });
    if (p == null) return null;
    const v = makeVault(); await v.create(p, nextName()); K.mount.add(v);
    K.ui.toast('Vault created and mounted. Remember to Save it.', 'ok'); return v;
  }
  async function openFlow(file, handle) {
    const v = makeVault();
    const bytes = new Uint8Array(await file.arrayBuffer());
    try { await v.load(bytes, file.name, handle); } catch (e) {
      if (e.damaged && await offerRecovery(file.name, e)) return recoverCopy(bytes, file.name);
      if (!e.damaged) K.ui.alert(e.message, 'Cannot open vault');
      return null;
    }
    const dup = K.vaults.find(x => x.hdr && x.hdr.id === v.hdr.id && x.recs.length === v.recs.length);
    if (dup) { K.mount.setActive(dup); K.ui.toast('That vault is already mounted'); return dup; }
    K.mount.add(v);
    if (v.repaired) await K.ui.alert(`${v.repaired} damaged sector${v.repaired === 1 ? ' was' : 's were'} rebuilt from the repair data saved in this vault. The file on the disk is still damaged, so Save writes a new file instead of overwriting it. Save to good media as soon as the vault is unlocked.`, 'Vault repaired');
    if (!(await unlockLoop(v))) return v;     // stays mounted but locked
    K.ui.toast(`Mounted “${K.mount.label(v)}”`, 'ok'); return v;
  }
  const openPickFlow = async () => { const r = await pickFile(['.shtfvault']); return r ? openFlow(r.file, r.handle) : null; };
  // returns an OPEN vault (asking the user if needed) or null
  async function ensureVault() {
    const a = active;
    if (a && a.state === 'open') return a;
    if (a && a.state === 'locked') return (await unlockLoop(a)) ? a : null;
    const choice = await K.ui.modal({
      title: 'No vault open', cancelValue: null,
      content: h('div', null, 'Files are stored in an encrypted vault. Create a new one or open an existing vault file.'),
      buttons: [{ label: 'Cancel', value: null }, { label: 'Open vault file…', value: 'open' }, { label: 'Create new vault', value: 'new', primary: true }],
    });
    const v = choice === 'new' ? await createFlow() : choice === 'open' ? await openPickFlow() : null;
    return v && v.state === 'open' ? v : null;
  }
  K.ensureVault = ensureVault;
  async function ingest(items, v) {
    v = v || (await ensureVault()); if (!v || v.state !== 'open') return 0;
    let n = 0, same = 0;
    const big = items.filter(it => it.file.size > 64e6);
    if (big.length && !(await K.ui.confirm(`${big.length} file(s) are over 64 MB (${big.slice(0, 3).map(b => b.path).join(', ')}). Files are held in memory while encrypting; very large files may be slow or fail. Continue?`, { ok: 'Continue' }))) return 0;
    for (const it of items) {
      const buf = new Uint8Array(await it.file.arrayBuffer());
      const r = await v.put(it.path, buf, it.file.type || K.mimeFor(it.path));
      r.unchanged ? same++ : n++;
    }
    K.ui.toast(`Added ${n} file${n === 1 ? '' : 's'} to “${K.mount.label(v)}”` + (same ? ` (${same} unchanged)` : '') + '. Save to keep them.', 'ok');
    return n;
  }
  async function copyBetween(src, dst, names) {
    let n = 0;
    for (const name of names) { const f = await src.get(name); const r = await dst.put(name, f.bytes, f.meta.mime, { mtime: f.meta.mtime }); if (!r.unchanged) n++; }
    return n;
  }
  K.vaultFlows = { rekeyFlow, recoveryCreate, recoveryUnlock, pickFile, pickFiles, unlockLoop, createFlow, openFlow, openPickFlow, ensureVault, ingest, copyBetween, makeVault };

  // ====================================================================== facades
  // K.vault      -> follows the ACTIVE vault (used by shell/system code)
  // K.vaultFor() -> bound to one vault for the life of a window (so saves never jump vaults)
  const common = {
    pickFile, pickFiles, createFlow, openFlow, openPickFlow,
    create: async (pass, name) => { const v = makeVault(); await v.create(pass, name || nextName()); K.mount.add(v); return v; },
    load: async (bytes, name, handle) => { const v = makeVault(); await v.load(bytes, name || nextName(), handle); K.mount.add(v); return v; },
  };
  K.vault = new Proxy({}, {
    get: (_, p) => {
      if (p in common) return common[p];
      if (p === 'ensure') return async () => !!(await ensureVault());
      if (p === 'ingest') return items => ingest(items);
      if (p === 'unlockFlow') return async () => { const a = active; return a && a.state === 'locked' ? unlockLoop(a) : !!(a && a.state === 'open'); };
      return (active || nullVault)[p];
    },
  });
  K.vaultFor = (args = {}) => {
    const holder = { v: args.vault || null };
    const target = () => holder.v ? (K.vaults.includes(holder.v) ? holder.v : nullVault) : (active || nullVault);
    return new Proxy({}, {
      get: (_, p) => {
        if (p in common) return common[p];
        if (p === '__holder') return holder;
        if (p === 'ensure') return async () => {
          const t = target();
          if (t.state === 'open') { holder.v = t; return true; }
          if (t.state === 'locked') return unlockLoop(t);
          const v = await ensureVault(); if (v) holder.v = v; return !!v;
        };
        if (p === 'ingest') return items => ingest(items, target());
        if (p === 'unlockFlow') return () => { const t = target(); return t.state === 'locked' ? unlockLoop(t) : Promise.resolve(t.state === 'open'); };
        return target()[p];
      },
    });
  };
})();
