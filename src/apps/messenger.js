// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// Messenger: end-to-end encrypted short messages (160 characters) between SHTF OS users.
// Keys, contacts and messages live in the vault. The message format is in K.lib.msg (src/lib-msg.js, spec in test/messenger/README.md).
// Two transports: "hand it over yourself" (a text code, a .shtfmsg file or a QR code) and a direct browser-to-browser link (WebRTC data channel)
// set up by swapping two codes, with no server in between, and a USB LoRa modem (Web Serial, src/lib-modem.js, firmware in tools/heltec-modem).
//   Messenger/identity.json      my name and keys
//   Messenger/contacts.json      people I can message
//   Messenger/settings.json      optional STUN server for direct links, radio settings
//   Messenger/m/<contact>/<time>-<o|i>-<counter>-<message id>.json     one file per message
(() => {
  const K = SHTF, { h } = K, M = K.lib.msg, Q = K.lib.qr, D = K.lib.modem;
  const DIR = 'Messenger/', IDF = DIR + 'identity.json', CONF = DIR + 'contacts.json', SETF = DIR + 'settings.json', MDIR = DIR + 'm/';
  const ID_PRE = 'SHTFID1:', MSG_PRE = 'SHTFMSG1:', OFFER_PRE = 'SHTFOFFER1:', ANSWER_PRE = 'SHTFANSWER1:', MAXC = 500, STUN_RE = /^stuns?:[A-Za-z0-9.-]+(:\d{1,5})?$/;
  const idCode = b => ID_PRE + M.b64u(b), msgCode = w => MSG_PRE + M.b64u(w);
  const NAME_RE = /^(\d{13})-([oi])-([0-9a-f]{8})-([0-9a-f]{16})\.json$/;
  const rnd = n => crypto.getRandomValues(new Uint8Array(n));
  const hex8 = n => n.toString(16).padStart(8, '0');
  const jb = o => K.utf8(JSON.stringify(o));

  function scan(text) {
    const out = [];
    for (const m of String(text).matchAll(/SHTF(ID|MSG|OFFER|ANSWER)1:([A-Za-z0-9_-]+)/g)) {
      try { out.push({ kind: m[1] === 'ID' ? 'id' : m[1] === 'OFFER' ? 'offer' : m[1] === 'ANSWER' ? 'answer' : 'msg', bytes: M.unb64u(m[2]) }); } catch (e) { out.push({ kind: 'bad' }); }
    }
    return out;
  }

  // signalling codes are small JSON, deflated; reading is capped so a tiny hostile code cannot expand without limit
  const zip = async b => new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());
  async function unzip(b, max) {
    const rd = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = []; let n = 0;
    for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; if (n > max) { rd.cancel(); throw new Error('code too large'); } parts.push(value); }
    return K.cat(...parts);
  }

  K.registerApp({
    id: 'messenger', name: 'Messenger', icon: 'mail', single: true, desc: 'Encrypted 160-character messages',
    open(args = {}) {
      const V = K.vaultFor(args);
      const win = K.openWindow({ title: 'Messenger', icon: 'mail', appId: 'messenger', w: 860, h: 600, minW: 560, minH: 380 });
      let me = null, contacts = [], sel = null, index = new Map(), busy = Promise.resolve(), settings = { stun: '', radio: { preset: 'standard' } };
      const links = new Map();   // contact id -> direct link
      const side = h('div', { class: 'mg-side' }), main = h('div', { class: 'mg-main' });
      win.body.append(h('div', { class: 'mg-split' }, side, main));
      const btn = (l, fn, pri) => h('button', { class: 'btn sm' + (pri ? ' pri' : ''), onclick: fn }, l);
      const ready = () => { if (V.state !== 'open') { K.ui.toast('The vault is locked. Unlock it first.', 'bad'); return false; } return true; };
      const serial = fn => (busy = busy.then(fn, fn));   // vault writes one after another
      const put = (name, obj) => V.put(name, jb(obj), 'application/json');

      // ---------------------------------------------------------------- storage
      async function loadIdentity() {
        if (!V.has(IDF)) return null;
        const j = JSON.parse(K.unutf8((await V.get(IDF)).bytes));
        const d = s => K.unb64(s);
        return { name: j.name, ed: { sk: d(j.ed.sk), pk: d(j.ed.pk) }, x: { sk: d(j.x.sk), pk: d(j.x.pk) } };
      }
      async function createIdentity(name) {
        const k = await M.newIdentity(), e = s => K.b64(s);
        await put(IDF, { v: 1, name, created: K.time.now(), ed: { sk: e(k.ed.sk), pk: e(k.ed.pk) }, x: { sk: e(k.x.sk), pk: e(k.x.pk) } });
        me = { name, ed: k.ed, x: k.x };
      }
      const myBundle = () => M.makeBundle(me.ed, me.x.pk, me.name);
      const cView = c => ({ id: c.id, name: c.name, edPk: K.b64(c.edPk), xPk: K.b64(c.xPk), fp: c.fp, verified: c.verified, added: c.added });
      const saveContacts = () => serial(() => put(CONF, { v: 1, contacts: contacts.map(cView) }).catch(e => K.ui.toast('Contacts not saved: ' + e.message, 'bad')));
      async function loadContacts() {
        contacts = [];
        if (!V.has(CONF)) return;
        const j = JSON.parse(K.unutf8((await V.get(CONF)).bytes));
        for (const c of (j.contacts || []).slice(0, MAXC)) contacts.push({ id: c.id, name: c.name, edPk: K.unb64(c.edPk), xPk: K.unb64(c.xPk), fp: c.fp, verified: !!c.verified, added: c.added });
      }
      function loadIndex() {
        index = new Map();
        for (const f of V.list()) {
          if (!f.name.startsWith(MDIR)) continue;
          const p = f.name.slice(MDIR.length).split('/'); if (p.length !== 2) continue;
          const m = NAME_RE.exec(p[1]); if (!m) continue;
          if (!index.has(p[0])) index.set(p[0], []);
          index.get(p[0]).push({ name: f.name, ts: +m[1], dir: m[2], ctr: parseInt(m[3], 16), id: m[4] });
        }
        for (const l of index.values()) l.sort((a, b) => a.ts - b.ts || a.ctr - b.ctr);
      }
      const nameFor = (cid, ts, dir, ctr, id) => MDIR + cid + '/' + String(ts).padStart(13, '0') + '-' + dir + '-' + hex8(ctr) + '-' + id + '.json';
      const readRec = async e => JSON.parse(K.unutf8((await V.get(e.name)).bytes));
      const nextCtr = cid => (index.get(cid) || []).filter(e => e.dir === 'o').reduce((m, e) => Math.max(m, e.ctr), 0) + 1;
      const convOf = c => M.convId(me.ed.pk, c.edPk);

      // ---------------------------------------------------------------- sealing
      const sealText = async (c, rec) => M.seal({ sender: me.x, recipientPk: c.xPk, type: M.T_TEXT, msgId: M.unhex(rec.id), convId: await convOf(c), counter: rec.ctr, text: rec.text });
      const sealAck = async (c, id) => M.seal({ sender: me.x, recipientPk: c.xPk, type: M.T_ACK, msgId: M.unhex(id), convId: await convOf(c), counter: 0, text: '' });

      // ---------------------------------------------------------------- hand-over dialog (text, file, QR)
      async function handOver(c, items, title) {
        // items: [{label, wire, onDone}]
        if (!items.length) { K.ui.toast('Nothing to hand over'); return; }
        const codes = items.map(i => msgCode(i.wire)), text = codes.join('\n');
        const ta = h('textarea', { class: 'inp mono', rows: Math.min(8, items.length + 2), readOnly: true, spellcheck: false, style: { fontSize: '11px' } }, text);
        const qrBox = h('div', { class: 'mg-qr' }); let qi = 0;
        const drawQr = () => { K.clear(qrBox); try { qrBox.append(Q.svg(Q.encode(codes[qi], 'M'), 3)); } catch (e) { qrBox.append(h('div', { class: 'mut' }, 'Too long for a QR code. Use the text or the file.')); } };
        const qsel = items.length > 1 ? h('select', { class: 'inp', style: { width: 'auto' }, onchange: e => { qi = +e.target.value; drawQr(); } }, items.map((it, i) => h('option', { value: i }, it.label))) : null;
        drawQr();
        const done = await K.ui.modal({
          title, width: 560, cancelValue: false,
          content: h('div', null,
            h('div', { class: 'mut', style: { marginBottom: '8px' } }, 'Give ' + c.name + ' ' + (items.length > 1 ? 'these codes' : 'this code') + ' any way you like: paste into a chat or email, save the file, or show the QR code. Only ' + c.name + ' can read ' + (items.length > 1 ? 'them' : 'it') + '.'),
            ta, h('div', { class: 'row', style: { margin: '8px 0' } },
              btn('Copy', async () => { try { await navigator.clipboard.writeText(text); K.ui.toast('Copied', 'ok'); } catch (e) { ta.select(); K.ui.toast('Select the text and copy it by hand', 'warn'); } }),
              btn('Save file', () => K.download('messages-for-' + c.name.replace(/[^\w.-]+/g, '_') + '.shtfmsg', text + '\n', 'text/plain'))),
            qsel, qrBox),
          buttons: [{ label: 'Not yet', value: false }, { label: 'Done: handed over', value: true, primary: true }],
        });
        if (done) { for (const i of items) if (i.onDone) await i.onDone(); loadIndex(); drawSide(); drawMain(); }
      }

      // ---------------------------------------------------------------- send / receive
      async function send(c, text) {
        if (!ready()) return false;
        const rec = { id: M.hex(rnd(8)), dir: 'o', ctr: nextCtr(c.id), text, ts: K.time.now(), state: 'queued' };
        let wire;
        try { wire = await sealText(c, rec); } catch (e) { K.ui.toast(e.message, 'bad'); return false; }
        const name = nameFor(c.id, rec.ts, 'o', rec.ctr, rec.id), l = links.get(c.id);
        let live = false;
        if (l && l.state === 'live') { try { l.dc.send(wire); rec.state = 'sent'; live = true; } catch (e) { /* falls back to hand-over */ } }
        let kept = false;
        if (!live && radio.state === 'ready') {
          const r = await radioTx(wire);
          if (r.ok) { rec.state = 'sent'; live = true; K.ui.toast('Sent by radio. Waiting for ' + c.name + '\'s receipt.', 'ok'); }
          else if (r.why === 'rest') { kept = true; K.ui.toast(restText(r.waitMs) + ' The message is kept in the Outbox.', 'warn'); }
          else K.ui.toast('Radio: ' + (r.msg || 'not ready') + '. Use a code instead.', 'warn');
        }
        await serial(() => put(name, rec));
        loadIndex(); drawMain();
        if (live || kept) return true;
        handOver(c, [{ label: 'message', wire, onDone: () => setState(c.id, rec.id, 'sent', 'queued') }], 'Message for ' + c.name);
        return true;
      }
      async function setState(cid, id, state, onlyFrom) {
        const e = (index.get(cid) || []).find(x => x.id === id && x.dir === 'o'); if (!e) return;
        const r = await readRec(e); if (onlyFrom && r.state !== onlyFrom) return;
        if (r.state === 'delivered') return;
        r.state = state; await serial(() => put(e.name, r));
      }
      async function outbox(c) {
        const items = [];
        for (const e of index.get(c.id) || []) {
          const r = await readRec(e);
          if (e.dir === 'o' && r.state === 'queued') items.push({ label: 'message: ' + r.text.slice(0, 20), wire: await sealText(c, r), onDone: () => setState(c.id, r.id, 'sent', 'queued') });
          if (e.dir === 'i' && !r.acked) items.push({ label: 'receipt for: ' + r.text.slice(0, 20), wire: await sealAck(c, r.id), onDone: async () => { r.acked = true; await serial(() => put(e.name, r)); } });
        }
        return items;
      }
      async function addBundle(bytes) {
        let b; try { b = await M.readBundle(bytes); } catch (e) { return 'That identity code is damaged or has a bad signature.'; }
        if (M.eq(b.edPk, me.ed.pk)) return 'That is your own identity code.';
        const fp = await M.fingerprint(b.edPk, b.xPk);
        const same = contacts.find(c => M.eq(c.edPk, b.edPk));
        if (same) { if (!M.eq(same.xPk, b.xPk)) return 'This person is already a contact, but with a different encryption key. Ask them to send a fresh code.'; return b.name + ' is already in your contacts.'; }
        const byName = contacts.find(c => c.name.toLowerCase() === b.name.toLowerCase());
        const chk = h('input', { type: 'checkbox' });
        const warn = byName ? h('div', { class: 'mg-warn' }, h('b', null, 'Warning: you already have a contact called “' + byName.name + '” with different keys. '), 'Their old digits were ' + byName.fp + '. If this person did not tell you they changed devices or keys, do not trust this code.') : null;
        const r = await K.ui.modal({
          title: 'Add contact', width: 480, cancelValue: 'cancel',
          content: h('div', null, h('div', { style: { fontSize: '16px', fontWeight: 600 } }, b.name), h('div', { class: 'mono mg-fp' }, fp), warn,
            h('div', { class: 'mut', style: { margin: '8px 0' } }, 'Check these digits with ' + b.name + ' in person, or on a call or channel you already trust. If they match, nobody has swapped the code on the way.'),
            h('label', { class: 'chk' }, chk, 'The digits match. I have checked them.')),
          buttons: [{ label: 'Cancel', value: 'cancel' }, ...(byName ? [{ label: 'Replace the old keys', value: 'replace', danger: true }] : []), { label: byName ? 'Add as a separate contact' : 'Add contact', value: 'add', primary: !byName }],
        });
        if (r === 'cancel') return null;
        if (r === 'replace') { byName.edPk = b.edPk; byName.xPk = b.xPk; byName.fp = fp; byName.verified = chk.checked; sel = byName.id; await saveContacts(); return b.name + ': keys replaced. Earlier messages stay in the history.'; }
        const c = { id: M.hex(rnd(8)), name: b.name, edPk: b.edPk, xPk: b.xPk, fp, verified: chk.checked, added: K.time.now() };
        contacts.push(c); sel = c.id; await saveContacts(); return b.name + ' added.';
      }

      async function handle(bytes, report, link, quiet) {
        let wire = bytes;
        if (wire.length < 100 || wire[0] !== M.VERSION) return report.bad.push('A code was not a valid message.');
        if (!M.eq(wire.subarray(1, 5), await M.recipientHint(me.x.pk))) return report.bad.push('A message is for someone else, not for this identity.');
        let r; try { r = await M.open(wire, me.x, contacts.map(c => c.xPk)); } catch (e) { return report.bad.push('A code is damaged: ' + e.message); }
        if (!r) return report.bad.push('A message is addressed to you but is not from anyone in your contacts, or it was changed on the way. Add the sender first.');
        const c = contacts.find(x => M.eq(x.xPk, r.senderPk));
        if (!M.eq(r.convId, await convOf(c))) return report.bad.push('A message from ' + c.name + ' belongs to a different conversation and was ignored.');
        const id = M.hex(r.msgId);
        if (link && link.c !== c) return report.bad.push('A message on the link to ' + link.c.name + ' was from someone else and was ignored.');
        if (r.type === M.T_BIND) { if (!link) return report.bad.push('A connection check arrived outside a direct link and was ignored.'); return link.gotBind(r.text); }
        if (r.type === M.T_ACK) {
          const e = (index.get(c.id) || []).find(x => x.dir === 'o' && x.id === id);
          if (!e) return report.bad.push('A receipt from ' + c.name + ' matched no message of yours.');
          await setState(c.id, id, 'delivered'); return report.good.push('Receipt from ' + c.name + ': delivered.');
        }
        if (r.type !== M.T_TEXT) return report.bad.push('A message from ' + c.name + ' is of a kind this version cannot show.');
        if ((index.get(c.id) || []).some(x => x.dir === 'i' && x.id === id)) return report.good.push('Message from ' + c.name + ' was already received.');
        const rec = { id, dir: 'i', ctr: r.counter, text: r.text, ts: K.time.now(), acked: false };
        if (link && link.state === 'live') { try { link.dc.send(await sealAck(c, id)); rec.acked = true; } catch (e) { /* receipt stays in the Outbox */ } }
        await serial(() => put(nameFor(c.id, rec.ts, 'i', rec.ctr, id), rec));
        loadIndex(); if (!link && !quiet) sel = c.id; report.good.push('New message from ' + c.name + '.'); return c;
      }
      async function receive(text) {
        if (!ready()) return;
        const found = scan(text), report = { good: [], bad: [] };
        if (!found.length) { K.ui.toast('No SHTF codes found in that text', 'warn'); return; }
        for (const f of found) {
          if (f.kind === 'bad') report.bad.push('A code could not be read (check that it was copied completely).');
          else if (f.kind === 'offer' || f.kind === 'answer') await signalIn(f.bytes, report, f.kind);
          else if (f.kind === 'id') { const m = await addBundle(f.bytes); if (m) (/ added\.$|keys replaced| already in your contacts/.test(m) ? report.good : report.bad).push(m); }
          else await handle(f.bytes, report);
        }
        loadIndex(); drawSide(); drawMain();
        if (report.bad.length) K.ui.alert([...report.bad, ...report.good].join('\n'), 'Received');
        else if (report.good.length) K.ui.toast(report.good.join(' '), 'ok');
      }
      async function receiveDialog() {
        const ta = h('textarea', { class: 'inp mono', rows: 6, spellcheck: false, placeholder: 'Paste codes here (SHTFMSG1:…, SHTFID1:… or a connection code)', style: { fontSize: '11px' } });
        const files = btn('Open files…', async () => { const fs = await V.pickFiles(); for (const f of fs || []) { if (f.file.size > 2e6) continue; ta.value += (ta.value ? '\n' : '') + K.unutf8(new Uint8Array(await f.file.arrayBuffer())); } });
        const ok = await K.ui.modal({ title: 'Receive', width: 520, cancelValue: false, content: h('div', null, h('div', { class: 'mut', style: { marginBottom: '8px' } }, 'Paste the codes you were given, or open .shtfmsg and .shtfid files. Several codes at once are fine. Connection codes (SHTFOFFER1:… and SHTFANSWER1:…) are accepted here too.'), ta, h('div', { style: { marginTop: '8px' } }, files)),
          buttons: [{ label: 'Cancel', value: false }, { label: 'Process', value: true, primary: true }] });
        if (ok) await receive(ta.value);
      }

      // ---------------------------------------------------------------- direct link (WebRTC data channel)
      // Signalling is two pasted codes (offer, answer). The channel is then checked: each side seals a "binding" message
      // holding a hash of both DTLS fingerprints, so a code swapped on the way is caught. Messages themselves are always sealed.
      const refresh = () => { drawSide(); if (sel && contacts.some(x => x.id === sel)) drawMain(); };
      const hintOf = async pk => M.b64u(await M.recipientHint(pk));
      const gathered = pc => new Promise(res => {
        if (pc.iceGatheringState === 'complete') return res();
        let t; const ch = () => { if (pc.iceGatheringState === 'complete') done(); }, done = () => { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', ch); res(); };
        t = setTimeout(done, settings.stun ? 8000 : 4000); pc.addEventListener('icegatheringstatechange', ch);
      });
      function closeLink(l, why) {
        if (l.closed) return; l.closed = true; const was = l.state; l.state = 'closed';
        try { if (l.dc) l.dc.close(); } catch (e) { /* already closed */ } try { l.pc.close(); } catch (e) { /* already closed */ }
        if (links.get(l.c.id) === l) links.delete(l.c.id);
        if (why) K.ui.alert(why, 'Direct link'); else if (was === 'live') K.ui.toast('Direct link to ' + l.c.name + ' closed'); else if (was === 'checking') K.ui.toast('The link to ' + l.c.name + ' closed before it could be verified. Nothing was sent over it.', 'warn');
        refresh();
      }
      function newLink(c, role) {
        const old = links.get(c.id); if (old) closeLink(old);
        const pc = new RTCPeerConnection({ iceServers: settings.stun ? [{ urls: settings.stun }] : [] });
        const l = { c, pc, role, dc: null, state: 'connecting', bind: null, peerBind: null, sentBind: false, peerOk: false, closed: false };
        const check = () => {
          if (!l.bind || l.peerBind == null || l.peerOk) return;
          if (l.peerBind !== l.bind) return closeLink(l, 'This link to ' + c.name + ' could not be verified. Someone may be sitting in the middle, so it has been closed. Nothing was sent over it.');
          l.peerOk = true; maybeLive();
        };
        const maybeLive = () => { if (l.sentBind && l.peerOk && l.state !== 'live') { l.state = 'live'; K.ui.toast('Direct link to ' + c.name + ' is live and verified', 'ok'); flush(l); refresh(); } };
        l.gotBind = t => { l.peerBind = t; check(); };
        l.onOpen = async () => {
          const fp = s => ((/a=fingerprint:sha-256 ([0-9A-Fa-f:]+)/i.exec(s) || [])[1] || '').toUpperCase();
          const a = fp(pc.localDescription.sdp), b = fp(pc.remoteDescription.sdp);
          if (!a || !b) return closeLink(l, 'The other side did not offer a channel that can be verified.');
          l.bind = K.hex(await K.sha256(K.utf8([a, b].sort().join('|')))); l.state = 'checking';
          try { l.dc.send(await M.seal({ sender: me.x, recipientPk: c.xPk, type: M.T_BIND, msgId: rnd(8), convId: await convOf(c), counter: 0, text: l.bind })); } catch (e) { return closeLink(l); }
          l.sentBind = true; check(); maybeLive(); refresh();
        };
        pc.addEventListener('connectionstatechange', () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) closeLink(l, l.state === 'connecting' ? 'The direct link to ' + c.name + ' could not be set up. This often means the two networks cannot reach each other without a STUN server (see Network).' : ''); });
        links.set(c.id, l); return l;
      }
      function wireChannel(l, dc) {
        l.dc = dc; dc.binaryType = 'arraybuffer';
        dc.onopen = () => l.onOpen(); dc.onclose = () => closeLink(l);
        dc.onmessage = async e => {
          if (!(e.data instanceof ArrayBuffer) || e.data.byteLength > 512) return;
          const rep = { good: [], bad: [] }; await handle(new Uint8Array(e.data), rep, l);
          loadIndex(); drawSide(); if (sel === l.c.id) drawMain();
          if (rep.bad.length) K.ui.toast(rep.bad[0], 'warn'); else if (sel !== l.c.id && rep.good.length) K.ui.toast(rep.good[0], 'ok');
        };
      }
      async function flush(l) {   // everything that was waiting for a link goes now
        try { for (const it of await outbox(l.c)) { l.dc.send(it.wire); await it.onDone(); } } catch (e) { /* the rest stays in the Outbox */ }
        loadIndex(); refresh();
      }
      async function pack(t, l) {
        const o = { v: 1, t, s: await hintOf(me.x.pk), r: await hintOf(l.c.xPk), sdp: l.pc.localDescription.sdp };
        return (t === 'offer' ? OFFER_PRE : ANSWER_PRE) + M.b64u(await zip(K.utf8(JSON.stringify(o))));
      }
      async function readSignal(bytes) {
        let o; try { o = JSON.parse(K.unutf8(await unzip(bytes, 20000))); } catch (e) { throw new Error('That connection code is damaged.'); }
        if (!o || o.v !== 1 || (o.t !== 'offer' && o.t !== 'answer') || typeof o.sdp !== 'string' || o.sdp.length > 16000 || typeof o.s !== 'string' || typeof o.r !== 'string') throw new Error('That connection code is not valid.');
        const mine = await hintOf(me.x.pk);
        if (o.s === mine) throw new Error('That code was made on this computer. Send it to the other person, then paste the code they send back.');
        if (o.r !== mine) throw new Error('That connection code is for someone else.');
        let c = null; for (const x of contacts) if (await hintOf(x.xPk) === o.s) { c = x; break; }
        if (!c) throw new Error('That connection code is not from anyone in your contacts.');
        return { o, c };
      }
      async function applyAnswer(o, c) {
        const l = links.get(c.id);
        if (!l || l.role !== 'offer' || l.pc.signalingState !== 'have-local-offer') throw new Error('No connection to ' + c.name + ' is waiting for an answer. Start again with Connect.');
        await l.pc.setRemoteDescription({ type: 'answer', sdp: o.sdp }); K.ui.toast('Connecting to ' + c.name + '…');
      }
      async function codeDialog(c, code, title, intro, extra, buttons) {
        const ta = h('textarea', { class: 'inp mono', rows: 4, readOnly: true, spellcheck: false, style: { fontSize: '11px' } }, code);
        return K.ui.modal({ title, width: 540, cancelValue: false, content: h('div', null, h('div', { class: 'mut', style: { marginBottom: '8px' } }, intro), ta,
          h('div', { class: 'row', style: { margin: '8px 0' } }, btn('Copy', async () => { try { await navigator.clipboard.writeText(code); K.ui.toast('Copied', 'ok'); } catch (e) { ta.select(); } }),
            btn('Save file', () => K.download('connect-' + c.name.replace(/[^\w.-]+/g, '_') + '.shtfmsg', code + '\n', 'text/plain'))), extra), buttons });
      }
      function reportOut(report) { if (report.bad.length) K.ui.alert(report.bad.join('\n'), 'Direct link'); else if (report.good.length) K.ui.toast(report.good.join(' '), 'ok'); }
      async function connectChoice(c) {
        const v = await K.ui.modal({ title: 'Direct link with ' + c.name, width: 500, cancelValue: null, content: h('div', null,
          h('div', { style: { marginBottom: '8px' } }, 'A direct link lets you message live, browser to browser. It takes two codes, one each way, and only one of you starts.'),
          h('div', { class: 'mut', style: { marginBottom: '4px' } }, '1. The starter makes the OFFER code and sends it to the other person.'),
          h('div', { class: 'mut', style: { marginBottom: '4px' } }, '2. The other person presses “I was sent a code”, pastes the offer, and sends back the ANSWER code.'),
          h('div', { class: 'mut' }, '3. The starter pastes the answer. Both windows then show “Direct link, verified”.')),
          buttons: [{ label: 'Cancel', value: null }, { label: 'I was sent a code', value: 'answer' }, { label: 'I’m starting it', value: 'start', primary: true }] });
        if (v === 'start') await connectDialog(c); else if (v === 'answer') await answerDialog(c);
      }
      async function answerDialog(c) {
        const ta = h('textarea', { class: 'inp mono', rows: 5, spellcheck: false, placeholder: 'Paste the code ' + c.name + ' sent you here (it starts with SHTFOFFER1:)', style: { fontSize: '11px' } });
        const ok = await K.ui.modal({ title: 'Answer ' + c.name + '’s connection code', width: 540, cancelValue: false, content: h('div', null, h('div', { class: 'mut', style: { marginBottom: '8px' } }, 'Paste the OFFER code ' + c.name + ' sent you. You will then get an ANSWER code to send back.'), ta), buttons: [{ label: 'Cancel', value: false }, { label: 'Next', value: true, primary: true }] });
        if (!ok) return;
        const found = scan(ta.value), report = { good: [], bad: [] }, f = found.find(x => x.kind === 'offer');
        if (!f) { report.bad.push(found.some(x => x.kind === 'answer') ? 'That is an ANSWER code. Here you need the OFFER code (SHTFOFFER1:…) that ' + c.name + ' sent first. If you started the connection, paste their answer into the window where your own offer code is shown.' : 'No connection code found. It starts with SHTFOFFER1:.'); return reportOut(report); }
        await signalIn(f.bytes, report, 'offer'); reportOut(report);
      }
      async function connectDialog(c) {
        K.ui.toast('Preparing a connection code…');
        const l = newLink(c, 'offer'); wireChannel(l, l.pc.createDataChannel('shtf', { ordered: true }));
        let code; try { await l.pc.setLocalDescription(await l.pc.createOffer()); await gathered(l.pc); code = await pack('offer', l); } catch (e) { closeLink(l); K.ui.toast('Could not prepare a connection: ' + e.message, 'bad'); return; }
        const ans = h('textarea', { class: 'inp mono', rows: 4, spellcheck: false, placeholder: 'Paste ' + c.name + '’s ANSWER code here (it starts with SHTFANSWER1:)', style: { fontSize: '11px' } });
        const ok = await codeDialog(c, code, 'Connect directly to ' + c.name,
          'Step 1: send ' + c.name + ' this OFFER code, any way you like. They paste it in Messenger (Connect, then “I was sent a code”) and send you back an ANSWER code. Connecting directly shows your network address to ' + c.name + '.',
          h('div', null, h('div', { style: { margin: '6px 0' } }, 'Step 2: paste ' + c.name + '’s ANSWER code here, then press Connect.'), ans),
          [{ label: 'Cancel', value: false }, { label: 'Connect', value: true, primary: true }]);
        if (!ok) { closeLink(l); return; }
        try {
          const all = scan(ans.value), f = all.find(x => x.kind === 'answer');
          if (!f) throw new Error(all.some(x => x.kind === 'offer') ? 'That is an OFFER code, like the one you sent. This box needs the ANSWER code (SHTFANSWER1:…) that ' + c.name + ' sends back.' : 'Paste the ANSWER code ' + c.name + ' sent back. It starts with SHTFANSWER1:.');
          const { o, c: from } = await readSignal(f.bytes); if (from !== c || o.t !== 'answer') throw new Error('That is not the answer from ' + c.name + '.'); await applyAnswer(o, c);
        } catch (e) { closeLink(l); K.ui.alert(e.message, 'Direct link'); }
        refresh();
      }
      async function signalIn(bytes, report, kind) {
        let r; try { r = await readSignal(bytes); } catch (e) { return report.bad.push(e.message); }
        const { o, c } = r;
        if (kind && (kind === 'offer') !== (o.t === 'offer')) return report.bad.push('That connection code is damaged.');
        if (o.t === 'answer') { try { await applyAnswer(o, c); report.good.push('Answer from ' + c.name + ' accepted.'); } catch (e) { report.bad.push(e.message); } return; }
        if (!(await K.ui.confirm(c.name + ' wants to connect directly. This shows your network address to ' + c.name + '. Connect?', { title: 'Direct link', ok: 'Connect' }))) return;
        const l = newLink(c, 'answer'); l.pc.addEventListener('datachannel', e => wireChannel(l, e.channel));
        let code; try { await l.pc.setRemoteDescription({ type: 'offer', sdp: o.sdp }); await l.pc.setLocalDescription(await l.pc.createAnswer()); await gathered(l.pc); code = await pack('answer', l); } catch (e) { closeLink(l); return report.bad.push('Could not answer: ' + e.message); }
        sel = c.id; refresh();
        const done = await codeDialog(c, code, 'Answer for ' + c.name, 'Last step: send ' + c.name + ' this ANSWER code. They paste it in the window where their OFFER code is shown, and the link starts.', null, [{ label: 'Cancel the link', value: false }, { label: 'Done', value: true, primary: true }]);
        if (!done) closeLink(l);
      }
      // ---------------------------------------------------------------- radio: a USB LoRa board (Web Serial), see src/lib-modem.js
      // kind 'shtf': the SHTF modem firmware, which keeps the duty-cycle rest itself. kind 'rnode': RNode firmware, which sends whatever
      // it is given, so SHTF OS checks the band and power and keeps the rest (radio.restUntil) itself.
      const radio = { noDuty: false, state: 'off', kind: null, port: null, reader: null, writer: null, parser: null, rn: null, rnWait: null, rnLt: null, seq: 0, wait: new Map(), chain: Promise.resolve(), info: null, cfg: null, status: null, heard: 0, other: 0, notes: [], restUntil: 0, onChange: null, rxq: Promise.resolve(), poll: null };
      const radioChanged = () => { drawSide(); drawMain(); if (radio.onChange) radio.onChange(); };
      const region = () => D.regionOf(radio.info ? radio.info.caps : 0);   // 'us' only when the connected modem is the 915 MHz build
      const presetCfg = p => { const P = D.presetsFor(region()), c = Object.assign({}, P[p] || P.standard); delete c.label; return c; };
      const wantedCfg = () => settings.radio.preset === 'custom' && settings.radio.cfg && D.checkConfig(settings.radio.cfg, region()).ok ? settings.radio.cfg : presetCfg(settings.radio.preset === 'custom' ? 'standard' : settings.radio.preset);
      const saveSettings = () => serial(() => put(SETF, { v: 1, stun: settings.stun, radio: settings.radio }));
      function rcmd(type, payload, ms) {
        const run = () => new Promise((res, rej) => {
          if (radio.state === 'off' || !radio.writer) return rej(new Error('The radio is not connected'));
          if (radio.kind === 'rnode') return rej(new Error('That command is for the SHTF modem only'));   // an RNode would read it as a radio setting
          const seq = radio.seq = (radio.seq + 1) & 255;
          const t = setTimeout(() => { radio.wait.delete(seq); rej(new Error('The radio did not answer')); }, ms || 2500);
          radio.wait.set(seq, { res, rej, t });
          radio.writer.write(D.encode(type, seq, payload)).catch(e => { clearTimeout(t); radio.wait.delete(seq); rej(e); });
        });
        const p = radio.chain.then(run, run); radio.chain = p.catch(() => {}); return p;
      }
      function onFrame(f) {
        if (f.type === D.R.RX) { radio.rxq = radio.rxq.then(() => radioIn(D.readRx(f.payload).frame)).catch(() => {}); return; }
        if (f.type === D.R.TEST) {
          try { const t = D.readTest(f.payload); radio.notes.push({ ts: Date.now(), text: t.text }); radio.notes = radio.notes.slice(-5); K.ui.toast('Radio board test: ' + t.text + ' (from the board, not over the air)', 'ok'); } catch (e) { /* ignore */ }
          radioChanged(); drawMain(); return;
        }
        const w = radio.wait.get(f.seq); if (w) { clearTimeout(w.t); radio.wait.delete(f.seq); w.res(f); }
      }
      // Sends bytes to an RNode and waits until it has answered every command in cmds (it answers under the same command byte).
      function rnAsk(bytes, cmds, ms) {
        const run = () => new Promise((res, rej) => {
          if (radio.state === 'off' || !radio.writer) return rej(new Error('The radio is not connected'));
          const w = radio.rnWait = { need: new Set(cmds), got: {}, res, rej, t: setTimeout(() => { if (radio.rnWait === w) radio.rnWait = null; rej(new Error('The radio did not answer')); }, ms) };
          radio.writer.write(bytes).catch(e => { clearTimeout(w.t); if (radio.rnWait === w) radio.rnWait = null; rej(e); });
        });
        const p = radio.chain.then(run, run); radio.chain = p.catch(() => {}); return p;
      }
      function onRn(f) {
        const C = D.RN.CMD;
        if (f.cmd === C.DATA) { if (radio.kind === 'rnode') radio.rxq = radio.rxq.then(() => radioIn(f.data)).catch(() => {}); return; }
        if (f.cmd === C.STAT_CHTM) { radio.rnLt = D.rnLongtermPct(f.data); if (radio.onChange) radio.onChange(); return; }
        if (f.cmd === C.ERROR && radio.kind === 'rnode') { K.ui.toast('Radio: ' + (D.RN.ERRORS[f.data[0]] || 'error ' + f.data[0]), 'warn'); return; }
        const w = radio.rnWait; if (!w || !w.need.has(f.cmd)) return;
        w.got[f.cmd] = f.data; w.need.delete(f.cmd);
        if (!w.need.size) { clearTimeout(w.t); radio.rnWait = null; w.res(w.got); }
      }
      async function readLoop(port) {
        const rd = radio.reader = port.readable.getReader();
        try {
          for (;;) {
            const { done, value } = await rd.read(); if (done) break;
            if (radio.kind !== 'rnode') for (const f of radio.parser.push(value)) onFrame(f);   // until the board is known, both parsers listen
            if (radio.kind !== 'shtf') for (const f of radio.rn.push(value)) onRn(f);
          }
        } catch (e) { /* unplugged */ }
        try { rd.releaseLock(); } catch (e) { /* already released */ }
        if (radio.port === port) { await radioClose(); K.ui.toast('The radio was disconnected', 'warn'); }
      }
      async function radioClose() {
        // An RNode is switched off and told the host has left, as Reticulum does on detach: its radio stops, so nothing still queued in it goes out.
        if (radio.kind === 'rnode' && radio.writer) { try { await radio.writer.write(Uint8Array.from([...D.rnFrame(D.RN.CMD.RADIO_STATE, [0]), ...D.rnFrame(D.RN.CMD.LEAVE, [0xFF])])); } catch (e) { /* unplugged */ } }
        const p = radio.port; radio.port = null; radio.state = 'off'; radio.kind = null; radio.rnLt = null; clearInterval(radio.poll); radio.poll = null; radio.cfg = null; radio.info = null; radio.status = null; radio.noDuty = false;
        for (const w of radio.wait.values()) { clearTimeout(w.t); w.rej(new Error('The radio is not connected')); } radio.wait.clear();
        if (radio.rnWait) { clearTimeout(radio.rnWait.t); radio.rnWait.rej(new Error('The radio is not connected')); radio.rnWait = null; }
        try { if (radio.reader) await radio.reader.cancel(); } catch (e) { /* closing */ }
        try { if (radio.writer) radio.writer.releaseLock(); } catch (e) { /* closing */ }
        radio.reader = radio.writer = null;
        try { if (p) await p.close(); } catch (e) { /* closing */ }
        radioChanged(); drawMain();
      }
      async function radioConnect() {
        if (!navigator.serial) { K.ui.toast('This browser cannot use a USB radio. Use Chrome or Edge.', 'bad'); return false; }
        if (radio.state !== 'off') return true;
        let port; try { port = await navigator.serial.requestPort(); } catch (e) { return false; }
        try { await port.open({ baudRate: 115200 }); } catch (e) { K.ui.toast('Could not open the radio: ' + e.message, 'bad'); return false; }
        try { await port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch (e) { /* not all adapters */ }
        radio.port = port; radio.writer = port.writable.getWriter(); radio.parser = new D.Parser(); radio.rn = new D.RnParser(); radio.kind = null; radio.state = 'connecting'; radioChanged();
        readLoop(port);
        // Each try asks "RNode?" first, then "SHTF modem?". The SHTF modem drops the RNode bytes (bad CRC). The other way round an RNode would
        // take the HELLO as a frequency, so it is only sent after the RNode question went unanswered; if an RNode was still starting and
        // takes it, the settings sent below replace it before the radio is switched on.
        const RC = D.RN.CMD; let ack = null, rn = null;
        for (let i = 0; i < 8 && !ack && !rn && radio.port === port; i++) {
          try { rn = await rnAsk(D.rnDetect(), [RC.DETECT, RC.FW_VERSION, RC.PLATFORM], 500); break; } catch (e) { /* not an RNode, or still starting */ }
          if (radio.port !== port) break;
          try { const f = await rcmd(D.C.HELLO, D.hello(), 900); if (f.type === D.R.HELLO_ACK) ack = D.readHelloAck(f.payload); } catch (e) { /* the board may still be starting */ }
        }
        if (radio.port !== port) return false;
        if (rn) return rnStart(rn);
        if (!ack || ack.proto !== D.PROTO) { await radioClose(); K.ui.toast('That device did not answer as an SHTF radio modem or an RNode. Is the modem firmware or RNode firmware on the board?', 'bad'); return false; }
        radio.kind = 'shtf'; radio.info = ack; radio.state = 'ready';
        radio.poll = setInterval(async () => {   // keeps the board's screen showing "linked" and the counters fresh
          try { const f = await rcmd(D.C.STATUS, new Uint8Array(0), 4000); if (f.type === D.R.STATUS) { radio.status = D.readStatus(f.payload); if (radio.onChange) radio.onChange(); } } catch (e) { /* the read loop notices an unplugged board */ }
        }, 5000);
        const ok = await radioApply(); radioChanged(); return ok;
      }
      async function rnStart(rn) {
        const RC = D.RN.CMD, fw = rn[RC.FW_VERSION], min = D.RN.MIN_FW;
        const old = fw.length !== 2 || fw[0] < min[0] || (fw[0] === min[0] && fw[1] < min[1]);
        if (rn[RC.DETECT][0] !== D.RN.DETECT_RESP || old) {
          await radioClose(); K.ui.toast(old ? 'This RNode firmware is older than ' + min.join('.') + '. Update it with rnodeconf first.' : 'That device did not answer as an RNode.', 'bad'); return false;
        }
        let board = null;
        try { board = (await rnAsk(D.rnFrame(RC.BOARD, [0]), [RC.BOARD], 800))[RC.BOARD][0]; } catch (e) { /* firmware that does not report its board */ }
        radio.kind = 'rnode'; radio.info = { fw: fw[0] + '.' + fw[1], platform: rn[RC.PLATFORM][0], board, caps: 0 }; radio.state = 'ready';
        const ok = await radioApply(); radioChanged(); return ok;
      }
      async function radioApply() {
        const chk = D.checkConfig(Object.assign({}, wantedCfg(), { noDuty: !!radio.noDuty && !!radio.info && !!(radio.info.caps & D.CAP.NO_DUTY) }), region()); if (!chk.ok) { K.ui.toast('Radio settings: ' + chk.error, 'bad'); return false; }
        if (radio.kind === 'rnode') {   // each value must come back as sent; until all have, radio.cfg stays empty and nothing is sent
          radio.cfg = null;
          try {
            for (const st of D.rnSetup(chk.cfg)) {
              const got = await rnAsk(D.rnFrame(st.cmd, st.data), [st.cmd], 1500);
              if (!D.rnEchoOk(st, got[st.cmd])) { K.ui.toast('The RNode did not take the radio settings (command ' + st.cmd + ')', 'bad'); return false; }
            }
          } catch (e) { K.ui.toast('Radio: ' + e.message, 'bad'); return false; }
          radio.cfg = chk.cfg; radioChanged(); return true;
        }
        try {
          const f = await rcmd(D.C.CONFIG, D.cfgBytes(chk.cfg), 3000);
          if (f.type !== D.R.CONFIG_OK) { K.ui.toast('The radio refused those settings (code ' + (f.payload[0] || '?') + ')', 'bad'); radio.cfg = null; return false; }
          radio.cfg = D.readCfg(f.payload); radioChanged(); return true;
        } catch (e) { K.ui.toast('Radio: ' + e.message, 'bad'); return false; }
      }
      async function radioTx(wire) {
        if (radio.state !== 'ready' || !radio.cfg) return { ok: false, why: 'off' };
        if (radio.kind === 'rnode') return rnTx(wire);
        let f; try { f = await rcmd(D.C.TX, wire, 25000); } catch (e) { return { ok: false, why: 'fail', msg: e.message }; }
        if (f.type === D.R.TX_DONE) { const d = D.readTxDone(f.payload); radio.restUntil = Date.now() + d.waitMs; return { ok: true, airtimeMs: d.airtimeMs, waitMs: d.waitMs }; }
        if (f.type === D.R.TX_REFUSED) { const d = D.readRefused(f.payload); return d.reason === D.REFUSED.DUTY ? { ok: false, why: 'rest', waitMs: d.waitMs } : { ok: false, why: 'fail', msg: 'the radio refused to send (reason ' + d.reason + ')' }; }
        return { ok: false, why: 'fail', msg: 'the radio reported an error (' + (f.payload[0] || '?') + ')' };
      }
      // The rest after each packet, as the SHTF modem keeps it: air time x (1000 - duty) / duty, with the air time worked out the way the
      // RNode sends it. It starts when the packet is handed over; the RNode's own one-hour lock (set in rnSetup) is the second guard.
      async function rnTx(wire) {
        if (wire.length > D.RN.MTU) return { ok: false, why: 'fail', msg: 'the packet is too long for the radio' };
        const now = Date.now(); if (now < radio.restUntil) return { ok: false, why: 'rest', waitMs: radio.restUntil - now };
        const air = Math.ceil(D.rnAirtimeMs(radio.cfg, wire.length)), rest = D.restMs(air, radio.cfg.duty);
        radio.restUntil = now + air + rest;   // set before the write, so a second packet cannot start during it
        try { await radio.writer.write(D.rnFrame(D.RN.CMD.DATA, wire)); } catch (e) { return { ok: false, why: 'fail', msg: e.message }; }
        return { ok: true, airtimeMs: air, waitMs: rest };
      }
      const restText = ms => 'The radio is resting for ' + Math.ceil(ms / 1000) + ' s to stay within its duty-cycle limit.';
      async function radioIn(wire) {
        if (!me) return;
        radio.heard++;
        if (wire.length < 100 || wire[0] !== M.VERSION || !M.eq(wire.subarray(1, 5), await M.recipientHint(me.x.pk))) { radio.other++; radioChanged(); return; }
        const rep = { good: [], bad: [] }, c = await handle(wire, rep, null, true);
        loadIndex(); drawSide(); drawMain(); radioChanged();
        if (rep.bad.length) K.ui.toast(rep.bad[0], 'warn'); else if (rep.good.length) K.ui.toast(rep.good[0] + ' (by radio)', 'ok');
        if (c && radio.state === 'ready') await radioFlush(c);
      }
      async function radioFlush(c) {   // receipts and queued messages for this contact go out, one at a time
        try {
          for (const it of await outbox(c)) {
            const r = await radioTx(it.wire);
            if (!r.ok) { if (r.why === 'rest') K.ui.toast(restText(r.waitMs) + ' The rest stays in the Outbox.', 'warn'); break; }
            await it.onDone();
            if (r.waitMs > 0) break;   // one packet per rest period
          }
        } catch (e) { /* the rest stays in the Outbox */ }
        loadIndex(); drawMain();
      }
      async function radioDialog() {
        const body = h('div'), msg = h('div', { class: 'err' });
        const num = (v, w) => h('input', { class: 'inp mono', value: v, style: { width: w || '90px' } });
        const draw = () => {
          K.clear(body);
          const st = radio.state, info = radio.info;
          const rnode = st === 'ready' && radio.kind === 'rnode';
          body.append(h('div', { style: { marginBottom: '8px' } }, st === 'ready' ? [h('b', { class: 'ok' }, '● Connected'), rnode ? ' ' + (D.RN.BOARDS[info.board] || 'RNode') + ', RNode firmware ' + info.fw + ' (' + (D.RN.PLATFORMS[info.platform] || 'unknown chip') + ')' : ' ' + (D.BOARDS[info.board] || 'radio modem') + ', firmware ' + info.fw] : st === 'connecting' ? '… connecting' : 'No radio connected.'),
            h('div', { class: 'row', style: { marginBottom: '8px' } }, st === 'off' ? btn('Connect radio', async () => { await radioConnect(); draw(); }, true) : btn('Disconnect', async () => { await radioClose(); draw(); }),
              st === 'ready' && !rnode ? btn('Refresh status', async () => { try { const f = await rcmd(D.C.STATUS, new Uint8Array(0), 2000); if (f.type === D.R.STATUS) radio.status = D.readStatus(f.payload); } catch (e) { /* shown below */ } draw(); }) : null),
            h('div', { class: 'mut', style: { fontSize: '12px', marginBottom: '8px' } }, 'Needs Chrome or Edge, and either the SHTF modem firmware on a Heltec WiFi LoRa 32 V3 (see tools/heltec-modem/README.md) or RNode firmware ' + D.RN.MIN_FW.join('.') + ' or newer on any board it supports. The board only moves sealed packets. Keys never leave this computer. An RNode only talks to other RNodes, not to boards with the SHTF modem firmware.'));
          const w = wantedCfg(), pre = h('select', { class: 'inp', style: { width: 'auto' }, onchange: e => { settings.radio.preset = e.target.value; if (e.target.value === 'custom') settings.radio.cfg = settings.radio.cfg || presetCfg('standard'); draw(); } },
            [...Object.keys(D.presetsFor(region())).map(k => h('option', { value: k, selected: settings.radio.preset === k }, D.presetsFor(region())[k].label)), h('option', { value: 'custom', selected: settings.radio.preset === 'custom' }, 'Custom (advanced)')]);
          body.append(h('label', { class: 'mut', style: { fontSize: '12px' } }, 'Radio settings. Both ends must use the same.'), h('div', null, pre));
          let f = null;
          if (settings.radio.preset === 'custom') {
            const fr = num((w.freqKHz / 1000).toFixed(3)), bw = h('select', { class: 'inp', style: { width: 'auto' } }, D.BW_KHZ.map((k, i) => h('option', { value: i, selected: w.bw === i }, k + ' kHz'))),
              sf = num(w.sf, '50px'), cr = num(w.cr, '50px'), pw = num(w.power, '50px'), sy = num('0x' + w.sync.toString(16), '70px'), pa = num(w.preamble, '50px'), du = num(w.duty / 10, '60px');
            f = () => ({ freqKHz: Math.round(parseFloat(fr.value) * 1000), bw: +bw.value, sf: parseInt(sf.value, 10), cr: parseInt(cr.value, 10), power: parseInt(pw.value, 10), sync: parseInt(sy.value, 16 * /^0x/i.test(sy.value) || 10), preamble: parseInt(pa.value, 10), duty: Math.round(parseFloat(du.value) * 10) });
            body.append(h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px', marginTop: '6px', alignItems: 'center' } }, 'MHz', fr, bw, 'SF', sf, 'CR 4/', cr, 'dBm', pw, 'sync', sy, 'preamble', pa, 'duty %', du));
          }
          const air = rnode ? D.rnAirtimeMs : D.airtimeMs, t117 = air(w, 117), t245 = air(w, 245);
          body.append(h('div', { class: 'mut', style: { fontSize: '12px', margin: '6px 0' } }, 'About ' + (t117 / 1000).toFixed(1) + ' to ' + (t245 / 1000).toFixed(1) + ' s on air per message. ' + (w.duty >= 1000 ? 'There is no rest between messages on this band.' : 'After each message the radio waits up to ' + Math.round(1000 / w.duty) + ' times the air time before it sends the next (the duty-cycle limit, ' + (rnode ? 'kept by SHTF OS, with the RNode\'s own one-hour limit set to the same share' : 'enforced inside the radio') + ').')),
            h('div', { class: 'mut', style: { fontSize: '12px', marginBottom: '6px' } }, region() === 'us' ? 'Sealed messages only go on the licence-free 902-928 MHz band (FCC Part 15 / Canada RSS-247 rules; you are responsible for meeting them). Never use amateur-radio frequencies or privileges for them: the 33 cm amateur band overlaps this range.' : 'Sealed messages only go on licence-exempt 868 MHz channels. Never put them on amateur-radio frequencies: that is not allowed under the UK licence.'));
          if (st === 'ready' && info && (info.caps & D.CAP.NO_DUTY) && region() === 'eu') {
            const ov = h('input', { type: 'checkbox', checked: !!radio.noDuty, onchange: async e => { radio.noDuty = e.target.checked; if (radio.noDuty) K.ui.toast('Duty-cycle rest is OFF until you disconnect. For bench testing only.', 'warn'); await radioApply(); draw(); } });
            body.append(h('label', { class: 'row', style: { fontSize: '12px', margin: '6px 0', gap: '6px', alignItems: 'flex-start' } }, ov, h('span', null, h('b', null, 'Switch the rest between messages off (testing only). '), 'The 868 MHz duty-cycle limit is a legal limit: with this on, you are responsible for keeping to it. It switches itself off when you disconnect or unplug the board.')));
          }
          body.append(btn('Save and apply', async () => {
            if (f) { const c = f(), r = D.checkConfig(c, region()); if (!r.ok) { msg.textContent = r.error; return; } settings.radio.cfg = c; }
            msg.textContent = ''; await saveSettings(); if (radio.state === 'ready') await radioApply(); K.ui.toast('Radio settings saved', 'ok'); draw();
          }, true), msg);
          if (st === 'ready') {
            const s = radio.status, ec = radio.cfg;
            const left = radio.restUntil - Date.now();
            body.append(h('div', { class: 'mut', style: { fontSize: '12px', marginTop: '8px' } }, ec ? 'In use: ' + (ec.freqKHz / 1000).toFixed(3) + ' MHz, SF' + ec.sf + ', ' + D.BW_KHZ[ec.bw] + ' kHz, ' + ec.power + ' dBm, duty ' + (ec.noDuty ? 'limit OFF (testing)' : ec.duty / 10 + ' %') + (rnode ? '. Sync word and preamble are set by the RNode firmware.' : '') : 'Not configured yet.'),
              h('div', { class: 'mut', style: { fontSize: '12px' } }, 'Heard ' + radio.heard + ' packets, ' + radio.other + ' not for you (counted, not stored).' + (s ? ' Board: sent ' + s.txCount + ', received ' + s.rxCount + ', damaged ' + s.rxBad + (s.waitMs ? ', resting ' + Math.ceil(s.waitMs / 1000) + ' s' : '') + '.' : '')
                + (rnode ? (radio.rnLt !== null ? ' The RNode counts ' + radio.rnLt.toFixed(2) + ' % air time over the last hour.' : '') + (left > 0 ? ' Resting ' + Math.ceil(left / 1000) + ' s.' : '') : '')));
            if (!rnode) body.append(h('div', { class: 'mut', style: { fontSize: '12px', marginTop: '6px' } }, 'Test: hold the PRG button on the board for about 1.5 seconds. A test message appears here and in your chat. It comes from the board itself, not over the air.'));
          }
          radio.notes.slice(-3).forEach(n => body.append(h('div', { style: { fontSize: '12px', marginTop: '4px' } }, '▸ ' + new Date(n.ts).toLocaleTimeString() + ' board test: ' + n.text)));
        };
        draw(); radio.onChange = draw;
        await K.ui.modal({ title: 'Radio', width: 560, cancelValue: false, content: body, buttons: [{ label: 'Close', value: true, primary: true }] });
        radio.onChange = null;
      }

      async function networkDialog() {
        const inp = h('input', { class: 'inp mono', value: settings.stun, placeholder: 'none (recommended)  e.g. stun:stun.example.org:3478', spellcheck: false }), err = h('div', { class: 'err' });
        const ok = await K.ui.modal({ title: 'Network', width: 520, cancelValue: false, content: h('div', null,
          h('div', { style: { marginBottom: '8px' } }, 'A STUN server helps a direct link get through home routers between different networks, but its operator sees your public network address when you connect.'),
          h('div', { class: 'mut', style: { marginBottom: '8px' } }, 'With none set, direct links work on the same network, and across the internet only where the networks allow it. Hand-over codes always work. Messages are sealed either way.'),
          h('div', { class: 'mut', style: { marginBottom: '8px', fontSize: '12px' } }, 'Form: stun:name:3478. Run your own with tools/stun-server.py (Python 3) on a Raspberry Pi or any Linux machine, with UDP port 3478 forwarded to it from the router. Everyone in a link can use the same server.'),
          h('label', { class: 'mut', style: { fontSize: '12px' } }, 'STUN server (optional)'), inp, err),
          buttons: [{ label: 'Cancel', value: false }, { label: 'Save', value: true, primary: true, validate: () => { const v = inp.value.trim(); if (v && !STUN_RE.test(v)) { err.textContent = 'Use the form stun:host or stun:host:port.'; return false; } return true; } }] });
        if (!ok) return; settings.stun = inp.value.trim(); await saveSettings(); K.ui.toast(settings.stun ? 'STUN server saved' : 'No STUN server will be used', 'ok');
      }

      // ---------------------------------------------------------------- my identity
      async function showMine() {
        const bundle = await myBundle(), code = idCode(bundle), fp = await M.fingerprint(me.ed.pk, me.x.pk);
        const ta = h('textarea', { class: 'inp mono', rows: 4, readOnly: true, spellcheck: false, style: { fontSize: '11px' } }, code);
        await K.ui.modal({ title: 'My identity', width: 520, content: h('div', null,
          h('div', { style: { fontSize: '16px', fontWeight: 600 } }, me.name), h('div', { class: 'mono mg-fp' }, fp),
          h('div', { class: 'mut', style: { margin: '8px 0' } }, 'Give this code to the people you want to message. They should check the digits above with you. The code holds only public keys; your private keys never leave the vault.'),
          ta, h('div', { class: 'row', style: { margin: '8px 0' } }, btn('Copy', async () => { try { await navigator.clipboard.writeText(code); K.ui.toast('Copied', 'ok'); } catch (e) { ta.select(); } }),
            btn('Save file', () => K.download(me.name.replace(/[^\w.-]+/g, '_') + '.shtfid', code + '\n', 'text/plain'))),
          h('div', { class: 'mg-qr' }, Q.svg(Q.encode(code, 'M'), 4)),
          h('div', { class: 'mut', style: { fontSize: '12px' } }, 'If this vault is lost, so is this identity. Keep a backup of the vault.')) });
      }

      // ---------------------------------------------------------------- drawing
      function drawSide() {
        K.clear(side);
        if (!me) return;
        side.append(h('div', { class: 'mg-me', onclick: showMine, title: 'Show my identity code' }, h('b', null, me.name), h('small', null, 'My identity code')),
          h('div', { class: 'row', style: { padding: '6px 8px', flexWrap: 'wrap' } }, btn('Add contact', addDialog, true), btn('Receive', receiveDialog), btn('Network', networkDialog), btn(radio.state === 'ready' ? 'Radio ●' : 'Radio', radioDialog)));
        const list = h('div', { class: 'mg-list' });
        [...contacts].sort((a, b) => a.name.localeCompare(b.name)).forEach(c => {
          const n = (index.get(c.id) || []).length, lk = links.get(c.id);
          list.append(h('div', { class: 'pi' + (c.id === sel ? ' on' : ''), style: { cursor: 'pointer' }, onclick: () => { sel = c.id; drawSide(); drawMain(); } },
            (c.verified ? '✓ ' : '? ') + c.name + (lk && lk.state === 'live' ? ' ●' : ''), h('small', null, n ? n + ' message' + (n === 1 ? '' : 's') : 'no messages')));
        });
        if (!contacts.length) list.append(h('div', { class: 'mut', style: { padding: '10px', fontSize: '12px' } }, 'No contacts yet. Add one with their identity code.'));
        side.append(list);
      }
      async function addDialog() {
        const ta = h('textarea', { class: 'inp mono', rows: 4, spellcheck: false, placeholder: 'Paste an identity code (SHTFID1:…)', style: { fontSize: '11px' } });
        const files = btn('Open file…', async () => { const fs = await V.pickFiles(); for (const f of fs || []) { if (f.file.size > 20000) continue; ta.value = K.unutf8(new Uint8Array(await f.file.arrayBuffer())); } });
        const ok = await K.ui.modal({ title: 'Add contact', width: 500, cancelValue: false, content: h('div', null, h('div', { class: 'mut', style: { marginBottom: '8px' } }, 'Paste the identity code your contact gave you, or open their .shtfid file.'), ta, h('div', { style: { marginTop: '8px' } }, files)),
          buttons: [{ label: 'Cancel', value: false }, { label: 'Next', value: true, primary: true }] });
        if (ok) await receive(ta.value);
      }
      async function drawMain() {
        const stamp = ++drawMain.n; K.clear(main);
        if (!me) return;
        const c = contacts.find(x => x.id === sel);
        if (!c) { main.append(h('div', { class: 'center' }, h('h3', null, 'Messenger'), h('div', null, 'Choose a contact, or add one to start.'), h('div', { class: 'mut', style: { maxWidth: '380px', fontSize: '12px' } }, 'Messages are sealed so that only the person you write to can read them. In this version you pass the sealed codes on yourself: paste them, save a file or show a QR code.'))); return; }
        const log = h('div', { class: 'mg-log' });
        const ta = h('textarea', { class: 'inp', rows: 2, placeholder: 'Message (up to 160 characters)', spellcheck: true, style: { resize: 'none' } });
        const lk = links.get(c.id), live = (!!lk && lk.state === 'live') || radio.state === 'ready';
        const cnt = h('span', { class: 'mut', style: { fontSize: '12px' } }), sendB = btn(live ? 'Send' : 'Seal', async () => { const t = ta.value.trim(); if (t && (await send(c, t))) { ta.value = ''; upd(); } }, true);
        const upd = () => { const t = ta.value.trim(), ch = Array.from(t).length, by = K.utf8(t).length, over = ch > M.MAX_CHARS || by > M.MAX_TEXT_BYTES; cnt.textContent = ch + ' / ' + M.MAX_CHARS + (by > ch ? ' (' + by + ' bytes; limit ' + M.MAX_TEXT_BYTES + ')' : ''); cnt.className = over ? 'bad' : 'mut'; sendB.disabled = !t || over; };
        ta.addEventListener('input', upd); ta.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!sendB.disabled) sendB.click(); } });
        const verB = btn(c.verified ? 'Digits checked ✓' : 'Mark digits as checked', async () => { c.verified = !c.verified; await saveContacts(); drawSide(); drawMain(); });
        const ob = btn('Outbox', async () => { const it = await outbox(c); if (!it.length) K.ui.toast('Nothing waiting for ' + c.name); else handOver(c, it, 'Waiting for ' + c.name); });
        const head = h('div', { class: 'mg-head' }, h('div', null, h('b', null, c.name), h('div', { class: 'mono mg-fp' }, c.fp), !c.verified ? h('div', { class: 'warn', style: { fontSize: '12px' } }, 'Not checked. Compare these digits with ' + c.name + ' before you trust this person.') : null),
          h('span', { class: 'sp' }),
          lk ? [h('span', { class: live ? 'ok' : 'mut', style: { alignSelf: 'center', fontSize: '12px' } }, live ? '● Direct link, verified' : '… connecting'), btn(live ? 'Disconnect' : 'Cancel', () => closeLink(lk))] : btn('Connect', () => connectChoice(c)),
          ob, verB, btn('Remove', async () => { if (await K.ui.confirm('Remove “' + c.name + '” from your contacts? Their messages stay in the vault.', { ok: 'Remove', danger: true })) { contacts = contacts.filter(x => x !== c); sel = null; await saveContacts(); drawSide(); drawMain(); } }));
        main.append(head, log, h('div', { class: 'mg-compose' }, ta, h('div', { class: 'row', style: { justifyContent: 'space-between', marginTop: '6px' } }, cnt, sendB)));
        upd();
        const es = index.get(c.id) || [], recs = [];
        for (const e of es.slice(-300)) { try { recs.push({ e, r: await readRec(e) }); } catch (x) { recs.push({ e, r: { dir: e.dir, text: '(unreadable record)', ts: e.ts } }); } }
        if (stamp !== drawMain.n) return;
        const states = { queued: 'not handed over yet', sent: 'handed over', delivered: 'delivered ✓' };
        recs.forEach(({ e, r }) => {
          const out = e.dir === 'o';
          log.append(h('div', { class: 'mg-b ' + (out ? 'o' : 'i') }, h('div', { style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word' } }, r.text),
            h('small', null, K.fmtDate(r.ts) + (out ? ' · ' + (states[r.state] || r.state) : ''), out && r.state !== 'delivered' ? [' · ', h('a', { href: '#', onclick: async ev => { ev.preventDefault(); handOver(c, [{ label: 'message', wire: await sealText(c, r), onDone: () => setState(c.id, r.id, 'sent', 'queued') }], 'Message for ' + c.name); } }, 'show code'), radio.state === 'ready' ? [' · ', h('a', { href: '#', onclick: async ev => { ev.preventDefault(); const t = await radioTx(await sealText(c, r)); if (t.ok) { await setState(c.id, r.id, 'sent', 'queued'); loadIndex(); drawMain(); K.ui.toast('Sent by radio', 'ok'); } else K.ui.toast(t.why === 'rest' ? restText(t.waitMs) : 'Radio: ' + (t.msg || 'not ready'), 'warn'); } }, 'send by radio')] : null] : null)));
        });
        radio.notes.filter(n => Date.now() - n.ts < 300000).forEach(n => log.append(h('div', { class: 'mut', style: { alignSelf: 'center', fontSize: '12px', padding: '4px 8px' } }, '▸ Radio board test (' + new Date(n.ts).toLocaleTimeString() + '): ' + n.text + ' (from the board, not over the air)')));
        if (!recs.length && !radio.notes.length) log.append(h('div', { class: 'mut', style: { padding: '12px', fontSize: '12px' } }, 'No messages yet.'));
        log.scrollTop = log.scrollHeight;
      }
      drawMain.n = 0;

      function setup() {
        K.clear(side); K.clear(main);
        const nm = h('input', { class: 'inp', maxlength: 32, placeholder: 'Your name as others will see it', spellcheck: false });
        const err = h('div', { class: 'err' });
        const go = async () => {
          const v = nm.value.trim(); if (!v) { err.textContent = 'Enter a name.'; return; } if (K.utf8(v).length > 32) { err.textContent = 'Use a shorter name (32 bytes at most).'; return; }
          if (!ready()) return;
          try { await createIdentity(v); await serial(() => Promise.resolve()); } catch (e) { err.textContent = e.message; return; }
          await start();
        };
        nm.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
        main.append(h('div', { class: 'center' }, h('h3', null, 'Set up Messenger'),
          h('div', { style: { maxWidth: '420px' } }, 'This creates your messaging keys. They are stored inside this vault, encrypted like everything else in it. Anyone you message will need your identity code from this app.'),
          h('div', { style: { width: '300px' } }, nm, err), btn('Create my identity', go, true)));
        nm.focus();
      }

      async function start() {
        try {
          me = await loadIdentity();
          if (!me) { setup(); return; }
          settings = { stun: '', radio: { preset: 'standard' } };
          if (V.has(SETF)) { try { const j = JSON.parse(K.unutf8((await V.get(SETF)).bytes)); if (typeof j.stun === 'string' && (!j.stun || STUN_RE.test(j.stun))) settings.stun = j.stun;
            const r = j.radio; if (r && (r.preset === 'custom' ? r.cfg && (D.checkConfig(r.cfg, 'eu').ok || D.checkConfig(r.cfg, 'us').ok) : D.PRESETS[r.preset])) settings.radio = { preset: r.preset, cfg: r.preset === 'custom' ? r.cfg : undefined }; } catch (e) { /* defaults */ } }
          await loadContacts(); loadIndex();
          win.setTitle('Messenger — ' + me.name);
          drawSide(); drawMain();
        } catch (e) { K.ui.toast('Messenger could not read its data: ' + e.message, 'bad'); }
      }
      win.cleanup(() => { radioClose(); [...links.values()].forEach(l => closeLink(l)); me = null; contacts = []; index = new Map(); });
      (async () => { if (!(await V.ensure())) { win.close(); return; } await start(); })();
      return win;
    },
  });
})();
