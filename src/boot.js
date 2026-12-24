// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
(async function () {
  'use strict';
  // Boot verifier. Checks the signed manifest and the hash of every module BEFORE
  // any module is executed. NOTE: this code is itself part of the file, so the real
  // trust anchor is the fingerprint shown below, compared against a copy you hold elsewhere.
  const PUB = '__PUBKEY__';
  const PACK_ESC = [0, 13, 60];   // NUL, CR and '<' cannot travel raw inside a script element
  const me = document.currentScript;
  const root = document.getElementById('boot');
  const enc = new TextEncoder();
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const sha = async s => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  const grp = s => s.replace(/(.{4})/g, '$1 ').trim();
  const el = (t, c, txt) => { const e = document.createElement(t); if (c) e.className = c; if (txt != null) e.textContent = txt; return e; };

  const card = el('div', 'bootcard');
  card.append(el('div', 'bootlogo', 'SHTF OS'), el('div', 'bootsub', 'Integrity check'), el('div', 'bootcopy', '__COPYRIGHT__'));
  const log = el('div', 'bootlog'); card.append(log); root.append(card);
  const line = (txt, cls) => { const d = el('div', cls || '', txt); log.append(d); return d; };
  const fail = why => {
    line('✗ ' + why, 'bad');
    const b = el('div', 'bootfail', 'DO NOT USE THIS COPY. Its contents do not match what was signed. Fetch a clean copy and compare the fingerprint.');
    card.append(b);
  };

  try {
    if (document.readyState === 'loading') await new Promise(r => document.addEventListener('DOMContentLoaded', r, { once: true }));
    if (!window.isSecureContext || !crypto || !crypto.subtle) return fail('Browser has no WebCrypto / secure context.');
    line('✓ browser crypto available', 'ok');

    const mText = document.getElementById('manifest').textContent;
    const sigB64 = document.getElementById('manifest-sig').textContent.trim();
    const m = JSON.parse(mText);
    const fp = await sha(mText);

    // signature (Ed25519 via WebCrypto; older browsers may lack it)
    let sigState = 'unsupported';
    try {
      const pub = Uint8Array.from(atob(PUB), c => c.charCodeAt(0));
      const key = await crypto.subtle.importKey('raw', pub, { name: 'Ed25519' }, false, ['verify']);
      const sig = Uint8Array.from(atob(sigB64), c => c.charCodeAt(0));
      sigState = (await crypto.subtle.verify({ name: 'Ed25519' }, key, sig, enc.encode(mText))) ? 'valid' : 'INVALID';
    } catch (e) { sigState = 'unsupported'; }
    if (sigState === 'valid') line('✓ manifest signature valid', 'ok');
    else if (sigState === 'INVALID') return fail('manifest signature INVALID');
    else line('! this browser cannot verify Ed25519 — module hashes still checked; compare the fingerprint by hand', 'warn');

    // packed build: the css and every module travel as one gzip stream in 7-bit text;
    // each piece is still checked against its signed hash below before anything runs
    let packed = null;
    const pk = document.getElementById('pack');
    if (pk) {
      try {
        const s = pk.textContent, raw = new Uint8Array(+pk.dataset.n);
        let acc = 0, bits = 0, o = 0;
        const put = v => { acc = ((acc << 7) | v) & 0x7fff; bits += 7; if (bits >= 8) { bits -= 8; if (o < raw.length) raw[o++] = acc >> bits; } };
        for (let i = 0; i < s.length; i++) {
          const c = s.charCodeAt(i);
          if (c < 128) put(c);
          else { const x = c - 256; if (x < 0 || x > 386) throw new Error('bad character'); if (x < 384) { put(PACK_ESC[x >> 7]); put(x & 127); } else put(PACK_ESC[x - 384]); }
        }
        if (o !== raw.length) throw new Error('length');
        const all = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
          .catch(() => { throw new Error('gzip data damaged'); });   // browsers report a bad stream as a fetch or type error
        packed = {}; let p = 0;
        for (const [id, n] of JSON.parse(pk.dataset.len)) { packed[id] = all.slice(p, p + n); p += n; }
        if (p !== all.length) throw new Error('length');
      } catch (e) { return fail('packed modules damaged (' + (e && e.message || e) + ')'); }
      line('✓ unpacked ' + Object.keys(packed).length + ' parts', 'ok dim');
    }

    // module hashes
    const texts = {};
    const check = async (id, text) => {
      const got = await sha(text);
      if (got !== m.hashes[id]) { fail(`module "${id}" hash mismatch`); return false; }
      line(`✓ ${id.padEnd(12)} ${got.slice(0, 16)}…`, 'ok dim'); return true;
    };
    if (!(await check('boot', me.textContent))) return;
    const cssNode = document.getElementById('css');
    if (!(await check('css', packed ? packed.css : cssNode.textContent))) return;
    if (packed) cssNode.textContent = packed.css;
    for (const id of m.order) {
      if (packed) texts[id] = packed[id];
      else { const node = document.querySelector(`script[data-mod="${id}"]`); texts[id] = node && node.textContent; }
      if (texts[id] == null) return fail(`module "${id}" missing`);
      if (!(await check(id, texts[id]))) return;
    }
    const meta = document.querySelector('meta[http-equiv="Content-Security-Policy"]');
    if (!meta || await sha(meta.getAttribute('content')) !== m.csp) return fail('Content-Security-Policy missing or altered');
    line('✓ ' + 'csp'.padEnd(12) + ' policy matches signed manifest', 'ok dim');
    const extra = [...document.querySelectorAll('script')].filter(s => (packed || !s.dataset.mod) && s.id !== 'manifest' && s.id !== 'manifest-sig' && s.id !== 'bootjs' && s.id !== 'pack');
    if (extra.length) return fail('unexpected extra script element in page');

    const pubFp = (await sha(PUB)).slice(0, 16);
    const box = el('div', 'fpbox');
    box.append(el('div', 'fplabel', 'Bundle fingerprint — compare with your record'),
      el('div', 'fp', grp(fp.slice(0, 32))), el('div', 'fplabel', 'Publisher key  ' + grp(pubFp) + '  ·  v' + m.version + '  ·  built ' + m.built));
    card.append(box);
    const btn = el('button', 'btn pri big', 'Boot');
    card.append(btn);
    const go = () => {
      btn.disabled = true;
      for (const id of m.order) {            // execute exactly the text that was hashed
        const s = document.createElement('script');
        s.textContent = texts[id];
        document.head.append(s);
      }
      SHTF.start({ manifest: m, fingerprint: fp, sig: sigState, pubFp, hashes: m.hashes });
    };
    btn.addEventListener('click', go);
    btn.focus();
  } catch (e) {
    fail('boot error: ' + (e && e.message || e));
  }
})();
