// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// Vault app: mount several vaults, create/open/unlock/save, list, add, open, hex, download,
// history, copy between vaults, rename, delete, compact copy, drag-out, sign and check signatures.
(() => {
  const K = SHTF, { h } = K, F = K.vaultFlows;

  // ---------- signatures ("bulletins"): a detached <file>.shtfsig, signed with the Messenger identity ----------
  // A notice about water, routes or a meeting point is only worth acting on if it really comes from the person it
  // names. The signing key is the Ed25519 key of the Messenger identity, so a signature is checked against the
  // Messenger contacts whose digits were compared in person, and nobody has to manage a second key.
  //   SHTF-SIG-1 | file: <base name> | size: <bytes> | sha256: <hex> | signed: <ISO time> | by: <name> |
  //   ed25519: <base64> | x25519: <base64> | sig: <base64>          one per line, in this order, LF line ends
  // The signature (Ed25519) covers the first eight lines exactly as written, each ended by LF. x25519 is there so the
  // digits shown are the same as the signer's digits in Messenger.
  const SIG_EXT = '.shtfsig', MSG_ID = 'Messenger/identity.json', MSG_CONTACTS = 'Messenger/contacts.json';   // paths as in apps/messenger.js
  const SIG_KEYS = ['file', 'size', 'sha256', 'signed', 'by', 'ed25519', 'x25519', 'sig'];
  const jwkEd = (pk, sk) => ({ kty: 'OKP', crv: 'Ed25519', x: K.lib.msg.b64u(pk), ...(sk ? { d: K.lib.msg.b64u(sk) } : {}) });
  const sig = {
    async sign(bytes, name, me) {
      const head = ['SHTF-SIG-1', 'file: ' + K.base(name), 'size: ' + bytes.length, 'sha256: ' + K.hex(await K.sha256(bytes)), 'signed: ' + new Date(K.time.now()).toISOString(),
        'by: ' + me.name, 'ed25519: ' + K.b64(me.ed.pk), 'x25519: ' + K.b64(me.x.pk)].join('\n') + '\n';
      const key = await crypto.subtle.importKey('jwk', jwkEd(me.ed.pk, me.ed.sk), { name: 'Ed25519' }, false, ['sign']);
      return head + 'sig: ' + K.b64(new Uint8Array(await crypto.subtle.sign('Ed25519', key, K.utf8(head)))) + '\n';
    },
    // { ok, why } and, when the text could be read, the fields. ok means: this exact file, signed by this key.
    async verify(bytes, text) {
      const lines = String(text).replace(/\r\n/g, '\n').replace(/\n$/, '').split('\n'), f = {};
      if (lines.length !== 9 || lines[0] !== 'SHTF-SIG-1') return { ok: false, why: 'This is not an SHTF signature, or it is damaged.' };
      for (let i = 0; i < 8; i++) { const m = /^([a-z0-9]+): (.*)$/.exec(lines[i + 1]); if (!m || m[1] !== SIG_KEYS[i]) return { ok: false, why: 'The signature is damaged (line ' + (i + 2) + ').' }; f[m[1]] = m[2]; }
      let edPk, xPk, s;
      try { edPk = K.unb64(f.ed25519); xPk = K.unb64(f.x25519); s = K.unb64(f.sig); } catch (e) { return { ok: false, why: 'The signature is damaged.' }; }
      if (edPk.length !== 32 || xPk.length !== 32 || s.length !== 64) return { ok: false, why: 'The signature is damaged.' };
      const out = { name: f.file, by: f.by, signed: f.signed, edPk, xPk, fp: await K.lib.msg.fingerprint(edPk, xPk) };
      const key = await crypto.subtle.importKey('jwk', jwkEd(edPk), { name: 'Ed25519' }, false, ['verify']);
      if (!(await crypto.subtle.verify('Ed25519', key, s, K.utf8(lines.slice(0, 8).join('\n') + '\n')))) return { ...out, ok: false, why: 'The signature does not match its own text: it was changed or made with another key.' };
      if (String(bytes.length) !== f.size || K.hex(await K.sha256(bytes)) !== f.sha256) return { ...out, ok: false, why: 'The file was changed after it was signed, or this signature is for another file.' };
      return { ...out, ok: true };
    },
    // Trust comes from one vault only, the trust vault: the first vault unlocked in this session, or the one the user
    // makes home (shell markHome). It is never taken from a flag inside a vault, so a mounted vault received from someone
    // else cannot make itself trusted. While the trust vault is locked nothing is trusted; once it is unmounted nothing is
    // trusted until the user makes a vault home again. Other vaults' Messenger files are reported as "elsewhere".
    async keys() {
      const tv = K.sigTrust && K.vaults.includes(K.sigTrust) && K.sigTrust.state === 'open' ? K.sigTrust : null, home = tv, out = { me: null, contacts: [], home, elsewhere: [] };
      const read = async (x, into) => {
        try {
          if (into === out.contacts && x.has(MSG_ID)) { const j = JSON.parse(K.unutf8((await x.get(MSG_ID)).bytes)); out.me = { name: j.name, ed: { sk: K.unb64(j.ed.sk), pk: K.unb64(j.ed.pk) }, x: { pk: K.unb64(j.x.pk) } }; }
          if (x.has(MSG_CONTACTS)) for (const c of JSON.parse(K.unutf8((await x.get(MSG_CONTACTS)).bytes)).contacts || []) into.push({ name: c.name, edPk: K.unb64(c.edPk), fp: c.fp, verified: !!c.verified, vault: x });
        } catch (e) { /* a damaged Messenger file is skipped */ }
      };
      for (const x of K.vaults) if (x !== home && x.state === 'open') await read(x, out.elsewhere);
      if (home) await read(home, out.contacts);
      for (const x of K.vaults) if (x !== home && x.state === 'open') await read(x, out.elsewhere);
      return out;
    },
  };
  K.lib = Object.assign(K.lib || {}, { sig });
  K.sigTrust = null; let sigTrustChosen = false;
  K.on('vault', v => {
    if (!sigTrustChosen && v && v.state === 'open' && K.vaults.includes(v)) { K.sigTrust = v; sigTrustChosen = true; }   // open and mounted
    if (K.sigTrust && !K.vaults.includes(K.sigTrust)) K.sigTrust = null;   // unmounted: fail closed until a vault is made home
  });
  // untrusted names (contacts, signer) shown in a verdict: no control, line-separator or bidi characters, at most 60 characters
  const plain = t => { const x = String(t == null ? '' : t).replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u2028\u2029\u202a-\u202e\u2060-\u2069\ufeff]/g, ' ').trim(); return x.length > 60 ? x.slice(0, 59) + '…' : x; };

  // Copy / move inside one vault. Folders are just name prefixes, so a folder is every file under "dir/".
  // dest may be an existing folder (or end in "/"), in which case the file keeps its base name.
  const fops = {
    folders(V) { const s = new Set(); for (const f of V.list()) { const p = f.name.split('/'); p.pop(); let a = ''; for (const d of p) { a += d + '/'; s.add(a); } } return [...s].sort(); },
    isDir(V, n) { const d = n.replace(/\/+$/, '') + '/'; return V.list().some(f => f.name.startsWith(d)); },
    plan(V, srcs, dest, recursive) {
      const files = V.list().map(f => f.name), out = [];
      const toDir = dest.endsWith('/') || fops.isDir(V, dest) || srcs.length > 1;
      const base = dest.replace(/\/+$/, '');
      for (const s of srcs) {
        const sn = s.replace(/\/+$/, '');
        if (files.includes(sn)) out.push([sn, toDir ? (base ? base + '/' : '') + K.base(sn) : base]);
        else if (files.some(n => n.startsWith(sn + '/'))) {
          if (!recursive) throw new Error(s + ': is a folder (use -r to copy a whole folder)');
          const target = toDir && !(srcs.length === 1 && !dest.endsWith('/') && !fops.isDir(V, dest)) ? (base ? base + '/' : '') + K.base(sn) : base;
          if (target === sn || target.startsWith(sn + '/')) throw new Error(s + ': cannot go into itself');
          for (const n of files) if (n.startsWith(sn + '/')) out.push([n, target + n.slice(sn.length)]);
        } else throw new Error(s + ': no such file');
      }
      for (const [a, b] of out) { if (!b || b.endsWith('/') || b.includes('//') || b.split('/').some(x => x === '..' || x === '.' || x === '')) throw new Error('bad destination name: ' + b); if (b.length > 240) throw new Error('name too long'); }
      const seen = new Set(); for (const [, b] of out) { if (seen.has(b)) throw new Error('two files would both become ' + b); seen.add(b); }
      return out;
    },
    async run(V, plan, move, force) {
      const clash = plan.filter(([a, b]) => a !== b && V.has(b));
      if (clash.length && !force) throw new Error(clash[0][1] + ' already exists' + (clash.length > 1 ? ` (and ${clash.length - 1} more)` : '') + ' — nothing was changed');
      let n = 0;
      for (const [a, b] of plan) {
        if (a === b) continue;
        const f = await V.get(a);
        await V.put(b, f.bytes.slice(), f.meta.mime, { mtime: f.meta.mtime });
        if (move) await V.del(a);
        n++;
      }
      return n;
    },
  };
  K.lib = Object.assign(K.lib || {}, { fops });

  K.registerApp({
    id: 'files', name: 'Vault', icon: 'vault', single: true, desc: 'Encrypted file vault',
    open() {
      const win = K.openWindow({ title: 'Vault', icon: 'vault', appId: 'files', w: 800, h: 500, minW: 560, minH: 300 });
      const cur = () => K.mount.active();
      let sel = null, dragName = null;
      const blobs = new Map();
      const list = h('div', { class: 'scroll' }), status = h('div', { class: 'statusbar' }), bar = h('div', { class: 'toolbar' });
      // filter box, "inside files" toggle and view menu are created once so typing never loses focus
      let hits = null, hitTok = 0, hitTimer = 0, byContent = false; const closedDirs = new Set();
      const filt = h('input', { class: 'inp', placeholder: 'Filter by name…', spellcheck: false, style: { width: '190px', padding: '4px 8px' }, 'aria-label': 'Filter files' });
      const inside = h('label', { class: 'chk', style: { fontSize: '12px' }, title: 'Also search the text inside text-like files' }, h('input', { type: 'checkbox' }), 'inside files');
      const viewSel = h('select', { class: 'inp', style: { width: 'auto', padding: '4px 8px' }, title: 'View' }, [['details', 'Details'], ['folders', 'Folders'], ['compact', 'Compact']].map(([v, l]) => h('option', { value: v }, l)));
      const prefs = () => { K.saveSettings && K.saveSettings(); };
      const runFilter = () => {
        clearTimeout(hitTimer); hits = null; const q = filt.value.trim(), tok = ++hitTok;
        if (byContent && q.length >= 2) hitTimer = setTimeout(async () => {
          const v = cur(), r = await K.search.contents(q, 500, () => tok !== hitTok);
          if (tok === hitTok) { hits = new Map(r.filter(x => x.vault === v).map(x => [x.name, x.snippet])); render(); }
        }, 250);
        render();
      };
      filt.addEventListener('input', runFilter);
      inside.querySelector('input').addEventListener('change', e => { byContent = e.target.checked; runFilter(); });
      viewSel.addEventListener('change', () => { K.settings.fileView = viewSel.value; prefs(); render(); });
      win.body.append(bar, list, status);
      const dropHint = h('div', { class: 'mut', style: { fontSize: '12px' } }, 'Drag files or folders anywhere onto this window to encrypt them into the vault. Drag a row out to your desktop (Chrome/Edge) or use Download. In Folders view, drag a file onto a folder to move it (hold Alt to copy).');

      const revoke = () => { blobs.forEach(b => URL.revokeObjectURL(b.url)); blobs.clear(); };
      win.cleanup(revoke);
      const prepare = async name => {
        const v = cur(), key = v.id + '|' + name;
        if (blobs.has(key)) return blobs.get(key);
        const f = await v.get(name);
        if (blobs.has(key)) return blobs.get(key);
        const b = { url: URL.createObjectURL(new Blob([f.bytes], { type: f.meta.mime })), mime: f.meta.mime }; blobs.set(key, b); return b;
      };
      const btn = (label, icon, fn, o = {}) => h('button', { class: 'btn' + (o.pri ? ' pri' : '') + (o.dng ? ' dng' : ''), onclick: fn, disabled: !!o.off, title: o.title || label }, K.icon(icon, 15), label);

      async function save(v) { const r = await v.save(); if (r === 'file') K.ui.toast('Vault saved', 'ok'); else if (r === 'download') K.ui.toast('Vault downloaded — keep that file safe', 'ok'); }

      async function showHistory(v, name) {
        const rows = v.history(name).reverse(), api = {};
        const tbl = h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['When', 'Action', 'Size', ''].map(t => h('th', null, t)))),
          h('tbody', null, rows.map(r => h('tr', null, h('td', null, K.fmtDate(r.mtime)), h('td', null, r.op === 'put' ? 'saved' : 'deleted'), h('td', null, r.op === 'put' ? K.fmtSize(r.size) : ''),
            h('td', null, r.op === 'put' ? [
              h('button', { class: 'btn sm', onclick: async () => { const f = await v.get(name, r.seq); K.download(K.base(name), f.bytes, f.meta.mime); } }, 'Download'), ' ',
              h('button', { class: 'btn sm', onclick: async () => { const f = await v.get(name, r.seq); await v.put(name, f.bytes, f.meta.mime); api.close(); K.ui.toast('Restored as newest version', 'ok'); } }, 'Restore')] : '')))));
        await K.ui.modal({ title: 'History — ' + name, width: 560, content: h('div', { style: { maxHeight: '50vh', overflow: 'auto' } }, tbl), api });
      }
      async function signFile(v, name) {
        const k = await sig.keys();
        if (!k.me) return K.ui.alert('Signatures use the Messenger identity in your home vault, so your contacts can check them against the digits they already know. Open Messenger in your home vault and create your identity first.', 'No identity yet');
        if (!(await K.ui.confirm(`Sign “${plain(K.base(name))}” as ${plain(k.me.name)} (identity in the vault “${plain(K.mount.label(k.home))}”)?\n\nThis writes “${plain(K.base(name))}${SIG_EXT}” beside it. Give both files together: anyone who has you as a Messenger contact can then check that the file comes from you and was not changed. Signing again replaces the signature.`, { title: 'Sign file', ok: 'Sign' }))) return;
        await v.put(name + SIG_EXT, K.utf8(await sig.sign((await v.get(name)).bytes, name, k.me)), 'text/plain');
        K.ui.toast('Signed. Save the vault to keep the signature.', 'ok');
      }
      async function checkSig(v, name) {
        const target = name.endsWith(SIG_EXT) ? name.slice(0, -SIG_EXT.length) : name, sname = target + SIG_EXT;
        if (!v.has(sname)) return K.ui.alert(`There is no signature “${plain(K.base(sname))}” beside this file.`, 'Check signature');
        if (!v.has(target)) return K.ui.alert(`The file “${plain(K.base(target))}” that this signature is for is not in this folder. Put the signed file beside its signature, with the same name.`, 'Check signature');
        const r = await sig.verify((await v.get(target)).bytes, K.unutf8((await v.get(sname)).bytes)), lines = [];
        let cls = 'bad', title = 'Signature NOT valid';
        if (r.ok) {
          const k = await sig.keys(), c = k.contacts.find(x => K.lib.msg.eq(x.edPk, r.edPk)), mine = k.me && K.lib.msg.eq(k.me.ed.pk, r.edPk);
          const other = !mine && !c && k.elsewhere.find(x => K.lib.msg.eq(x.edPk, r.edPk));
          const tv = k.home ? ' Trusted contacts come from the vault “' + plain(K.mount.label(k.home)) + '”.' : '';
          if (mine) { cls = 'ok'; title = 'Signed by you'; lines.push('This file was signed with your own Messenger identity and has not been changed since.' + tv); }
          else if (c && c.verified) { cls = 'ok'; title = 'Signed by ' + plain(c.name); lines.push(`This file comes from your contact ${plain(c.name)}, whose digits you checked, and has not been changed since it was signed.` + tv); }
          else if (c) { cls = 'warn'; title = 'Signed by ' + plain(c.name) + ' (digits not checked)'; lines.push(`The signing key is your contact ${plain(c.name)}'s, but you have not marked their digits as checked in Messenger, so you cannot be sure the key is really theirs.`); }
          else { cls = 'warn'; title = 'Signed by a key you do not know'; lines.push(`The file has not been changed since it was signed, but the key is not one of your Messenger contacts. The name “${plain(r.by)}” in the signature is only a claim: anyone can make a key with any name. Do not act on it unless you can check these digits with the person.`); }
          if (!k.home) lines.push('No vault is trusted for signatures at the moment: unlock the vault you unlocked first, or make your own vault the home vault (desktop menu), and check again.');
          if (other) lines.push(`The vault “${plain(K.mount.label(other.vault))}” lists this key as “${plain(other.name)}”${other.verified ? ' with checked digits' : ''}. Only the contacts in the trusted vault${k.home ? ' “' + plain(K.mount.label(k.home)) + '”' : ''} count, because any vault can list any key.`);
          if (r.name !== K.base(target)) { if (cls === 'ok') { cls = 'warn'; title += ' (renamed)'; } lines.push(`It was signed under the name “${plain(r.name)}”; this file is now called “${plain(K.base(target))}”. The name may be part of what was meant: check it.`); }
        } else lines.push(r.why);
        if (r.edPk) lines.push('', 'Signed: ' + plain(r.signed) + ' (by the signer\'s clock)', 'Name in the signature: ' + plain(r.by), 'Digits: ' + r.fp);
        await K.ui.modal({ title, content: h('div', { class: cls, style: { whiteSpace: 'pre-wrap' } }, lines.join('\n')) });
      }
      async function verify(v) {
        const t = Date.now(); K.ui.toast('Verifying every record…');
        const r = await v.verify();
        K.ui.modal({ title: r.ok ? 'Vault verified ✓' : 'Vault problems found', content: h('div', null,
          h('div', null, `${r.records} records, every ciphertext authenticated (${((Date.now() - t) / 1000).toFixed(1)}s).`),
          r.errors.length ? h('pre', { class: 'bad' }, r.errors.join('\n')) : null,
          h('div', { class: 'mut', style: { marginTop: '8px' } }, 'Head fingerprint — write this down to detect rollback to an older copy:'),
          h('div', { class: 'mono warn', style: { wordBreak: 'break-all' } }, K.grp(r.head.slice(0, 32)))) });
      }
      async function compact(v) {
        const before = (await v.fileBlob()).size, r = await v.compact();
        const ok = await K.ui.confirm(`Create a compact copy of “${v.label()}”?\n\nKeeps only the newest version of each file: ${r.dropped} older record(s) dropped, ${K.fmtSize(before)} → ${K.fmtSize(r.blob.size)}. Same passphrase. The original stays untouched and keeps its full history. The copy has a NEW head fingerprint (${K.grp(r.head.slice(0, 16))}…).`, { title: 'Compact copy', ok: 'Download copy' });
        if (ok) K.download(v.label() + '-compact.shtfvault', r.blob);
      }
      async function moveFlow(v, name, move) {
        const dirs = fops.folders(v), cur = name.includes('/') ? name.slice(0, name.lastIndexOf('/') + 1) : '';
        const items = [{ label: '/  (top level)', value: '' }, ...dirs.map(d => ({ label: d, value: d })), { label: '＋ New folder…', value: '\0new' }];
        let d = await K.ui.pick((move ? 'Move “' : 'Copy “') + K.base(name) + '” to folder…', items);
        if (d == null) return;
        if (d === '\0new') { d = await K.ui.prompt('New folder', 'Folder path (use / for nested folders)', cur); if (!d) return; d = d.replace(/^\/+|\/+$/g, '') + '/'; if (d === '/') d = ''; }
        let dest = d + K.base(name);
        if (!move && dest === name) { const m = /^(.*?)(\.[^./]+)?$/.exec(K.base(name)); dest = d + m[1] + ' copy' + (m[2] || ''); }
        if (dest === name) return K.ui.toast('Already there');
        try {
          const plan = [[name, dest]];
          if (v.has(dest) && !(await K.ui.confirm(`“${dest}” already exists. Replace it? The old version stays in the vault history.`, { ok: 'Replace', danger: true }))) return;
          await fops.run(v, plan, move, true);
          sel = dest; K.ui.toast((move ? 'Moved to ' : 'Copied to ') + dest, 'ok');
        } catch (e) { K.ui.alert(e.message || String(e)); }
      }
      async function copyTo(v, name) {
        const others = K.vaults.filter(x => x !== v && x.state === 'open');
        if (!others.length) return K.ui.toast('Mount and unlock a second vault first (Open…)', 'warn');
        const dst = await K.ui.pick(`Copy “${K.base(name)}” to…`, others.map(x => ({ label: K.mount.label(x), sub: x.name, value: x })));
        if (!dst) return;
        const n = await F.copyBetween(v, dst, [name]);
        K.ui.toast(n ? `Copied to “${K.mount.label(dst)}”` : 'Already identical there', n ? 'ok' : '');
      }

      async function exportAll(v) {
        const files = v.list(); if (!files.length) return K.ui.toast('Nothing to export', 'warn');
        const total = files.reduce((a, f) => a + f.size, 0);
        if (!(await K.ui.confirm(`This writes ${files.length} file(s) (${K.fmtSize(total)}) OUT of the vault, UNENCRYPTED, to a place you choose. Only do this on a machine you trust.`, { title: 'Export all files', ok: 'Export', danger: true }))) return;
        try {
          if (window.showDirectoryPicker) {
            const dir = await window.showDirectoryPicker({ mode: 'readwrite' }); let n = 0;
            for (const f of files) {
              const parts = f.name.split('/'); let d = dir;
              for (const p of parts.slice(0, -1)) d = await d.getDirectoryHandle(p, { create: true });
              const w = await (await d.getFileHandle(parts[parts.length - 1], { create: true })).createWritable();
              await w.write((await v.get(f.name)).bytes); await w.close(); n++;
            }
            return K.ui.toast(`Exported ${n} file(s) to “${dir.name}”`, 'ok');
          }
          if (total > 300e6) return K.ui.alert('Too large to zip in memory here. Export files individually, or use Chrome/Edge to write to a folder.');
          const items = []; for (const f of files) items.push({ name: f.name, data: (await v.get(f.name)).bytes });
          K.download(v.label() + '-export.zip', K.lib.zip(items, 'application/zip'));
          K.ui.toast('Zip downloaded', 'ok');
        } catch (e) { if (!(e && e.name === 'AbortError')) K.ui.toast('Export failed: ' + e.message, 'bad'); }
      }
      function render() {
        K.clear(bar); K.clear(list); K.clear(status);
        const v = cur(), open = v.state === 'open';
        const vsel = K.vaults.length ? h('select', { class: 'inp', style: { width: 'auto', padding: '4px 8px' }, title: 'Mounted vaults', onchange: e => { sel = null; K.mount.setActive(K.vaults[+e.target.value]); } },
          K.vaults.map((x, i) => h('option', { value: i, selected: x === v }, (x.state === 'open' ? '🔓 ' : '🔒 ') + K.mount.label(x) + (x.dirty ? ' •' : '')))) : null;
        bar.append(...(vsel ? [vsel] : []), btn('New', 'plus', () => F.createFlow()), btn('Mount…', 'open', () => F.openPickFlow(), { title: 'Open a vault file and mount it alongside the others' }),
          btn('Unmount', 'eject', () => K.mount.unmount(v), { off: !K.vaults.length }), h('span', { class: 'sep' }),
          btn('Add files…', 'upload', async () => { const f = await F.pickFiles(); if (f.length) F.ingest(f, v); }, { off: !open }),
          btn('Save', 'save', () => save(v), { pri: v.dirty, off: v.state === 'none' }),
          btn('Verify', 'check', () => verify(v), { off: !open }), btn('Export all…', 'download', () => exportAll(v), { off: !open, title: 'Write every file out, decrypted, to a folder (or a zip)' }), btn('Recovery key…', 'key', () => F.recoveryCreate(v), { off: !open, title: 'Create a recovery key or Shamir shares' }), btn('Change keys…', 'rotate', () => F.rekeyFlow(v), { off: !open, title: 'Change passphrase and encryption key (writes a new vault)' }), btn('Compact', 'layers', () => compact(v), { off: !open, title: 'Download a compact copy (newest versions only)' }),
          h('span', { class: 'sp' }), btn('Lock', 'lock', () => v.lock(), { off: !open }));
        if (v.state === 'none') {
          list.append(h('div', { class: 'center' }, K.icon('vault', 54), h('h3', null, 'No vault mounted'),
            h('div', null, 'A vault is one encrypted, tamper-evident file. Mount as many as you like; keep copies anywhere — they are useless without the passphrase.'),
            h('div', { class: 'row' }, btn('Create new vault', 'plus', () => F.createFlow(), { pri: true }), btn('Open vault file…', 'open', () => F.openPickFlow())), dropHint));
          return;
        }
        if (v.state === 'locked') {
          list.append(h('div', { class: 'center' }, K.icon('lock', 54), h('h3', null, K.mount.label(v) + ' is locked'),
            h('div', null, 'Enter the passphrase to decrypt file names and contents.'), btn('Unlock', 'unlock', () => F.unlockLoop(v), { pri: true })));
          status.append(h('span', null, `${v.recs.length} records`));
          return;
        }
        const files = v.list();
        if (sel && !files.some(f => f.name === sel)) sel = null;
        const act = (label, icon, fn, o = {}) => btn(label, icon, fn, { off: !sel, ...o });
        const rowBar = h('div', { class: 'toolbar', style: { borderTop: '0' } },
          act('Open', 'open', () => K.openFile(sel, v)), act('Open with…', 'plug', () => K.openWith(sel, v), { title: 'Choose an app, and optionally always use it for this file type' }),
          ...(sel && K.ext(sel) === 'bas' ? [act('Run', 'play', () => K.launch('run', { name: sel, vault: v }))] : []), act('Hex', 'hex', () => K.launch('hex', { name: sel, vault: v })),
          act('Download', 'download', async () => { const f = await v.get(sel); K.download(K.base(sel), f.bytes, f.meta.mime); }),
          act('Sign', 'key', () => signFile(v, sel), { off: !sel || sel.endsWith(SIG_EXT), title: 'Sign with your Messenger identity, so others can check who it is from' }),
          act('Check signature', 'check', () => checkSig(v, sel), { off: !sel || !(sel.endsWith(SIG_EXT) || files.some(f => f.name === sel + SIG_EXT)), title: 'Check the .shtfsig signature of this file' }),
          act('History', 'history', () => showHistory(v, sel)), act('Copy to…', 'copy', () => copyTo(v, sel), { title: 'Copy to another mounted vault' }),
          act('Move…', 'folder', () => moveFlow(v, sel, true), { title: 'Move into a folder in this vault' }), act('Copy…', 'copy', () => moveFlow(v, sel, false), { title: 'Make a copy in a folder in this vault' }),
          act('Rename', 'text', async () => { const n = await K.ui.prompt('Rename', 'New name (use / for folders)', sel); if (n && n !== sel) await v.rename(sel, n); }),
          act('Delete', 'trash', async () => { if (await K.ui.confirm(`Delete “${sel}”? Older versions stay in the vault history.`, { ok: 'Delete', danger: true })) await v.del(sel); }, { dng: true }));
        viewSel.value = K.settings.fileView;
        const q = filt.value.trim().toLowerCase(), words = q.split(/\s+/).filter(Boolean);
        const shown = files.filter(f => !words.length || words.every(w => f.name.toLowerCase().includes(w)) || (hits && hits.has(f.name)));
        const nameCmp = (x, y) => x.name.localeCompare(y.name, undefined, { numeric: true, sensitivity: 'base' });
        const cmp = (x, y) => {
          const k = K.settings.fileSort;
          const r = k === 'size' ? x.size - y.size : k === 'mtime' ? (x.mtime || 0) - (y.mtime || 0) : k === 'type' ? (K.ext(x.name).localeCompare(K.ext(y.name)) || nameCmp(x, y)) : nameCmp(x, y);
          return r * K.settings.fileDir;
        };
        const sorted = [...shown].sort(cmp);
        const view = K.settings.fileView;
        const mkRow = (f, label, depth) => {
          const tr = h('tr', { class: f.name === sel ? 'sel' : '', draggable: true, title: f.name + ' — double-click to open · drag out to save a decrypted copy' },
            h('td', { style: depth ? { paddingLeft: (10 + depth * 16) + 'px' } : null }, label, hits && hits.has(f.name) ? h('div', { class: 'mut', style: { fontSize: '11px' } }, hits.get(f.name)) : null),
            h('td', null, K.fmtSize(f.size)), ...(view === 'compact' ? [] : [h('td', null, K.fmtDate(f.mtime)), h('td', null, f.versions > 1 ? f.versions + ' versions' : '')]));
          tr.addEventListener('click', () => { sel = f.name; render(); if (f.size < 64e6) prepare(f.name).catch(() => {}); });
          tr.addEventListener('dblclick', () => K.openFile(f.name, v));
          tr.addEventListener('pointerenter', () => { if (f.size < 64e6) prepare(f.name).catch(() => {}); });
          tr.addEventListener('dragstart', e => {
            dragName = f.name; e.dataTransfer.setData('text/plain', f.name); e.dataTransfer.effectAllowed = 'copyMove';
            const b = blobs.get(v.id + '|' + f.name);
            if (b) e.dataTransfer.setData('DownloadURL', `${b.mime}:${K.base(f.name).replace(/:/g, '_')}:${b.url}`);
            else if (f.size < 64e6) prepare(f.name).catch(() => {});
          });
          tr.addEventListener('dragend', () => { dragName = null; });
          return tr;
        };
        const tbody = h('tbody');
        if (view === 'folders') {
          const root = { dirs: new Map(), files: [] };
          for (const f of sorted) { const parts = f.name.split('/'); let n = root; for (const d of parts.slice(0, -1)) { if (!n.dirs.has(d)) n.dirs.set(d, { dirs: new Map(), files: [] }); n = n.dirs.get(d); } n.files.push(f); }
          const stats = n => { let size = 0, mt = 0, c = 0; n.files.forEach(f => { size += f.size; mt = Math.max(mt, f.mtime || 0); c++; }); n.dirs.forEach(d => { const t = stats(d); size += t.size; mt = Math.max(mt, t.mt); c += t.c; }); n.size = size; n.mt = mt; n.c = c; return n; };
          stats(root);
          const walkTree = (n, path, depth) => {
            const dirs = [...n.dirs].sort((x, y) => { const r = K.settings.fileSort === 'size' ? x[1].size - y[1].size : K.settings.fileSort === 'mtime' ? x[1].mt - y[1].mt : x[0].localeCompare(y[0], undefined, { numeric: true, sensitivity: 'base' }); return r * K.settings.fileDir; });
            for (const [d, sub] of dirs) {
              const key = path + d + '/', open = words.length || !closedDirs.has(key);
              const tr = h('tr', { class: 'dir' }, h('td', { style: { paddingLeft: (10 + depth * 16) + 'px' } }, (open ? '▾ ' : '▸ ') + d + '/'), h('td', null, K.fmtSize(sub.size)), ...(view === 'compact' ? [] : [h('td', null, K.fmtDate(sub.mt)), h('td', null, sub.c + ' file' + (sub.c === 1 ? '' : 's'))]));
              tr.addEventListener('click', () => { if (closedDirs.has(key)) closedDirs.delete(key); else closedDirs.add(key); render(); });
              tr.addEventListener('dragover', e => { if (dragName) { e.preventDefault(); tr.classList.add('sel'); } });
              tr.addEventListener('dragleave', () => tr.classList.remove('sel'));
              tr.addEventListener('drop', async e => {
                tr.classList.remove('sel'); if (!dragName) return; e.preventDefault(); e.stopPropagation();
                const from = dragName, dest = key + K.base(from); dragName = null;
                if (dest === from) return;
                try { if (v.has(dest) && !(await K.ui.confirm(`“${dest}” already exists. Replace it? The old version stays in the vault history.`, { ok: 'Replace', danger: true }))) return; await fops.run(v, [[from, dest]], !e.altKey, true); sel = dest; K.ui.toast((e.altKey ? 'Copied to ' : 'Moved to ') + dest, 'ok'); } catch (er) { K.ui.alert(er.message || String(er)); }
              });
              tbody.append(tr); if (open) walkTree(sub, key, depth + 1);
            }
            n.files.forEach(f => tbody.append(mkRow(f, K.base(f.name), depth)));
          };
          walkTree(root, '', 0);
        } else sorted.forEach(f => tbody.append(mkRow(f, f.name, 0)));
        const th = (label, key) => h('th', { class: 'sortable', title: 'Sort by ' + label.toLowerCase(), onclick: () => { if (K.settings.fileSort === key) K.settings.fileDir *= -1; else { K.settings.fileSort = key; K.settings.fileDir = 1; } prefs(); render(); } },
          label + (K.settings.fileSort === key ? (K.settings.fileDir === 1 ? ' ▲' : ' ▼') : ''));
        const head = view === 'compact' ? [th('Name', 'name'), th('Size', 'size')] : [th('Name', 'name'), th('Size', 'size'), th('Modified', 'mtime'), h('th', null, '')];
        const filterBar = h('div', { class: 'toolbar', style: { borderTop: '0', paddingTop: '0' } }, filt, inside, h('span', { class: 'sp' }), h('span', { class: 'mut', style: { fontSize: '12px' } }, 'View'), viewSel,
          h('span', { class: 'mut', style: { fontSize: '12px' } }, K.settings.fileSort === 'type' ? '' : ''), h('button', { class: 'btn sm', title: 'Sort by file type', onclick: () => { if (K.settings.fileSort === 'type') K.settings.fileDir *= -1; else { K.settings.fileSort = 'type'; K.settings.fileDir = 1; } prefs(); render(); } }, 'Type' + (K.settings.fileSort === 'type' ? (K.settings.fileDir === 1 ? ' ▲' : ' ▼') : '')));
        list.append(rowBar, filterBar, shown.length ? h('table', { class: 'tbl' + (view === 'compact' ? ' compact' : '') }, h('thead', null, h('tr', null, head)), tbody)
          : files.length ? h('div', { class: 'center' }, h('h3', null, 'No files match'), h('div', { class: 'mut' }, byContent ? 'Nothing found in names or text.' : 'Try “inside files” to search the text too.'))
          : h('div', { class: 'center' }, h('h3', null, 'Vault is empty'), dropHint));
        status.append(h('span', null, v.name), h('span', null, shown.length === files.length ? `${files.length} file${files.length === 1 ? '' : 's'}` : `${shown.length} of ${files.length} files`),
          h('span', { class: v.dirty ? 'warn' : '' }, v.dirty ? 'UNSAVED CHANGES — click Save' : 'saved'),
          h('span', { class: 'mono', title: 'Head of the hash chain: record this to detect rollback' }, 'head ' + v.head().slice(0, 12)),
          ...(K.vaults.length > 1 ? [h('span', null, K.vaults.length + ' vaults mounted')] : []));
      }
      win.cleanup(K.on('vault', () => { revoke(); render(); }));
      render();
      return win;
    },
  });
})();
