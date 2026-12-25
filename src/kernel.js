// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// SHTF OS kernel: DOM helper, icons, window manager, dialogs, app registry, time service.
// No third-party code. No innerHTML assignment anywhere (enforced by the build linter).
const SHTF = (() => {
  const K = { version: '__VERSION__' };

  // ---------- events ----------
  const ev = new Map();
  K.on = (n, f) => { if (!ev.has(n)) ev.set(n, new Set()); ev.get(n).add(f); return () => ev.get(n).delete(f); };
  K.emit = (n, ...a) => { (ev.get(n) || []).forEach(f => { try { f(...a); } catch (e) { console.error(e); } }); };

  // ---------- DOM helper ----------
  const SVGNS = 'http://www.w3.org/2000/svg';
  const PROPS = new Set(['value', 'checked', 'disabled', 'hidden', 'draggable', 'selected', 'readOnly', 'spellcheck', 'contentEditable']);
  // ---------- interface language ----------
  // Apps keep their texts in plain English. A language module (lang-*.js) adds [English, translation] pairs, and h() below
  // swaps a text child, or a placeholder, title or aria-label, whose whole wording is in the active list. A pair with {} is a
  // pattern for a text built from parts: each {} takes any value, given back in the same order; {#} takes only a number, which
  // keeps a pattern that starts with a value ("{#} files") off texts of the user's own ("Old files"). Patterns are tried most
  // specific first: longest fixed start, then most fixed text. English needs no list, so with English chosen nothing is looked
  // up. Texts an app sets later through textContent are not swapped.
  const LANGS = { en: { name: 'English', pairs: [] } };
  let tr = null;   // { exact: Map, pats: [{ head, re, parts }] } for the active language, or null for English
  const fill = (parts, vals) => parts.map((p, i) => i < vals.length ? p + vals[i] : p).join('');
  const t = s => {
    if (!tr || typeof s !== 'string' || !s) return s;
    const x = tr.exact.get(s); if (x !== undefined) return x;
    for (const p of tr.pats) { if (!s.startsWith(p.head)) continue; const m = p.re.exec(s); if (m) return fill(p.parts, m.slice(1)); }
    return s;
  };
  K.t = t;
  K.lang = {
    current: 'en',
    list: () => Object.keys(LANGS).map(id => ({ id, name: LANGS[id].name })),
    has: id => Object.prototype.hasOwnProperty.call(LANGS, id),
    add(id, name, pairs) { LANGS[id] = { name, pairs }; if (K.lang.current === id) K.lang.set(id); },
    set(id) {
      if (!K.lang.has(id)) id = 'en';
      K.lang.current = id; tr = null;
      if (id !== 'en') {
        const exact = new Map(), pats = [], esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        for (const [en, to] of LANGS[id].pairs) {
          if (!/\{#?\}/.test(en)) { exact.set(en, to); continue; }
          const bits = en.split(/(\{#?\})/), fixed = bits.filter((b, i) => i % 2 === 0);
          const re = bits.map((b, i) => i % 2 === 0 ? esc(b) : b === '{#}' ? '([-+\u2212]?\\d[\\d.,]*)' : '([\\s\\S]+?)').join('');
          pats.push({ head: fixed[0], len: fixed.join('').length, re: new RegExp('^' + re + '$'), parts: to.split(/\{#?\}/) });
        }
        pats.sort((a, b) => b.head.length - a.head.length || b.len - a.len);
        tr = { exact, pats };
      }
      K.emit('lang', id);
    },
  };
  const TR_ATTR = new Set(['placeholder', 'title', 'aria-label']);
  const h = (tag, a, ...kids) => {
    const svg = tag.startsWith('svg:');
    const e = svg ? document.createElementNS(SVGNS, tag.slice(4)) : document.createElement(tag);
    if (a) for (const k in a) {
      const v = a[k];
      if (v == null || v === false) continue;
      if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'class') e.setAttribute('class', v);
      else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
      else if (!svg && PROPS.has(k)) e[k] = v;
      else e.setAttribute(k, v === true ? '' : TR_ATTR.has(k) ? t(v) : v);
    }
    const add = c => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else e.append(c.nodeType ? c : document.createTextNode(t(String(c))));
    };
    kids.forEach(add);
    return e;
  };
  K.h = h;
  K.clear = n => { while (n.firstChild) n.removeChild(n.firstChild); return n; };

  // ---------- icons ----------
  const IC = {
    vault: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['circle', { cx: 12, cy: 12, r: 3.5 }], ['path', { d: 'M12 8.5V7M12 17v-1.5M8.5 12H7M17 12h-1.5' }]],
    text: [['path', { d: 'M6 3h9l4 4v14H6z' }], ['path', { d: 'M14 3v5h5M9 13h7M9 17h7' }]],
    writer: [['path', { d: 'M4 20l1-4L16 5l3 3L8 19z' }], ['path', { d: 'M14 7l3 3' }]],
    mail: [['rect', { x: 3, y: 5, width: 18, height: 14, rx: 2 }], ['path', { d: 'M3 7l9 6 9-6' }]],
    clock: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 7v5l3 2' }]],
    auth: [['path', { d: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z' }], ['path', { d: 'M9 12l2 2 4-4' }]],
    system: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 8h.01M11 12h1v5h1' }]],
    power: [['path', { d: 'M12 3v9' }], ['path', { d: 'M6.4 6.4a8 8 0 1011.2 0' }]],
    host: [['rect', { x: 3, y: 4, width: 18, height: 12, rx: 2 }], ['path', { d: 'M8 20h8M12 16v4' }]],
    lock: [['rect', { x: 5, y: 11, width: 14, height: 10, rx: 2 }], ['path', { d: 'M8 11V8a4 4 0 018 0v3' }]],
    unlock: [['rect', { x: 5, y: 11, width: 14, height: 10, rx: 2 }], ['path', { d: 'M8 11V8a4 4 0 017.5-2' }]],
    plus: [['path', { d: 'M12 5v14M5 12h14' }]],
    save: [['path', { d: 'M5 3h11l3 3v15H5z' }], ['path', { d: 'M8 3v6h7V3M8 21v-7h8v7' }]],
    x: [['path', { d: 'M6 6l12 12M18 6L6 18' }]],
    min: [['path', { d: 'M6 18h12' }]],
    max: [['rect', { x: 6, y: 6, width: 12, height: 12, rx: 1 }]],
    download: [['path', { d: 'M12 4v11M7 11l5 5 5-5M5 20h14' }]],
    upload: [['path', { d: 'M12 16V5M7 9l5-5 5 5M5 20h14' }]],
    trash: [['path', { d: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13' }]],
    history: [['path', { d: 'M4 12a8 8 0 108-8 8 8 0 00-6 3M4 4v4h4M12 8v5l3 2' }]],
    open: [['path', { d: 'M3 7h6l2 2h10v10H3z' }]],
    check: [['path', { d: 'M5 13l4 4L19 7' }]],
    reply: [['path', { d: 'M10 8L4 13l6 5v-3c6 0 9 1 10 5 0-6-3-9-10-9z' }]],
    copy: [['rect', { x: 8, y: 8, width: 12, height: 12, rx: 2 }], ['path', { d: 'M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3' }]],
    terminal: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['path', { d: 'M7 9l3 3-3 3M13 15h4' }]],
    hex: [['path', { d: 'M12 3l7.5 4.3v9.4L12 21l-7.5-4.3V7.3z' }], ['path', { d: 'M9 10v4M9 12h2M11 10v4M14 14v-4h2' }]],
    sun: [['circle', { cx: 12, cy: 12, r: 4 }], ['path', { d: 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4' }]],
    moon: [['path', { d: 'M20 14.5A8.5 8.5 0 019.5 4 8.5 8.5 0 1020 14.5z' }]],
    auto: [['circle', { cx: 12, cy: 12, r: 9 }], ['path', { d: 'M12 3v18', }], ['path', { d: 'M12 3a9 9 0 010 18z', fill: 'currentColor' }]],
    grid: [['rect', { x: 4, y: 4, width: 6, height: 6, rx: 1.5 }], ['rect', { x: 14, y: 4, width: 6, height: 6, rx: 1.5 }], ['rect', { x: 4, y: 14, width: 6, height: 6, rx: 1.5 }], ['rect', { x: 14, y: 14, width: 6, height: 6, rx: 1.5 }]],
    search: [['circle', { cx: 11, cy: 11, r: 6.5 }], ['path', { d: 'M20 20l-4.2-4.2' }]],
    sliders: [['path', { d: 'M4 7h9M17 7h3M4 17h3M11 17h9' }], ['circle', { cx: 15, cy: 7, r: 2 }], ['circle', { cx: 9, cy: 17, r: 2 }]],
    plug: [['path', { d: 'M9 3v5M15 3v5M7 8h10v3a5 5 0 01-10 0zM12 16v5' }]],
    wrench: [['path', { d: 'M14.5 6.5a4 4 0 005 5L20 12l-8 8a2.1 2.1 0 01-3-3l8-8z' }], ['path', { d: 'M15 3.5a4 4 0 00-4.2 5.3' }]],
    folder: [['path', { d: 'M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z' }]],
    pen: [['path', { d: 'M4 20l1-4L16 5l3 3L8 19z' }], ['path', { d: 'M14 7l3 3' }]],
    speaker: [['path', { d: 'M4 10v4h4l5 4V6l-5 4z' }], ['path', { d: 'M16 9a4 4 0 010 6M18.5 6.5a8 8 0 010 11' }]],
    layers: [['path', { d: 'M12 3l9 5-9 5-9-5z' }], ['path', { d: 'M3 13l9 5 9-5' }]],
    eject: [['path', { d: 'M12 5l7 9H5z' }], ['path', { d: 'M5 19h14' }]],
    image: [['rect', { x: 3, y: 4, width: 18, height: 16, rx: 2 }], ['circle', { cx: 9, cy: 10, r: 1.6 }], ['path', { d: 'M21 16l-5-5-8 8' }]],
    chevron: [['path', { d: 'M6 9l6 6 6-6' }]],
    map: [['path', { d: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z' }], ['path', { d: 'M9 4v14M15 6v14' }]],
    camera: [['path', { d: 'M4 8h3l2-3h6l2 3h3v11H4z' }], ['circle', { cx: 12, cy: 13, r: 3.5 }]],
    cal: [['rect', { x: 3, y: 5, width: 18, height: 16, rx: 2 }], ['path', { d: 'M3 10h18M8 3v4M16 3v4' }]],
    user: [['circle', { cx: 12, cy: 8, r: 4 }], ['path', { d: 'M4 21c0-4 4-6 8-6s8 2 8 6' }]],
    list: [['path', { d: 'M9 6h12M9 12h12M9 18h12' }], ['path', { d: 'M3 6l1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2' }]],
    music: [['path', { d: 'M9 18V6l11-2v12' }], ['circle', { cx: 6.5, cy: 18, r: 2.5 }], ['circle', { cx: 17.5, cy: 16, r: 2.5 }]],
    radio: [['path', { d: 'M12 11a1 1 0 100 2 1 1 0 000-2zM7.8 7.8a6 6 0 000 8.4M16.2 7.8a6 6 0 010 8.4M4.9 4.9a10 10 0 000 14.2M19.1 4.9a10 10 0 010 14.2' }]],
    morse: [['circle', { cx: 5, cy: 9, r: 1.5 }], ['path', { d: 'M11 9h9M4 15h9' }], ['circle', { cx: 19, cy: 15, r: 1.5 }]],
    cloud: [['path', { d: 'M7 19a4.5 4.5 0 01-.6-8.96A6 6 0 0117.9 8.6 5.2 5.2 0 0117.5 19z' }]],
    play: [['path', { d: 'M7 4l13 8-13 8z' }]],
    pause: [['path', { d: 'M7 4v16M17 4v16' }]],
    code: [['path', { d: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16' }]],
    pin: [['path', { d: 'M12 21s-7-6.2-7-11a7 7 0 0114 0c0 4.8-7 11-7 11z' }], ['circle', { cx: 12, cy: 10, r: 2.5 }]],
    rotate: [['path', { d: 'M20 11a8 8 0 10-2.3 6M20 4v7h-7' }]],
    key: [['circle', { cx: 8, cy: 15, r: 4 }], ['path', { d: 'M11 12l9-9M16 7l3 3' }]],
  };
  K.icon = (n, s = 20) => h('svg:svg', { viewBox: '0 0 24 24', width: s, height: s, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    (IC[n] || IC.system).map(([t, a]) => h('svg:' + t, a)));

  // ---------- byte / format helpers ----------
  const U8 = new TextEncoder(), D8 = new TextDecoder();
  K.utf8 = s => U8.encode(s);
  K.unutf8 = b => D8.decode(b);
  K.hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  K.b64 = b => { b = new Uint8Array(b); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000)); return btoa(s); };
  K.unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  K.cat = (...a) => { const n = a.reduce((x, y) => x + y.length, 0), o = new Uint8Array(n); let p = 0; for (const y of a) { o.set(y, p); p += y.length; } return o; };
  K.sha256 = async b => new Uint8Array(await crypto.subtle.digest('SHA-256', b));
  K.fmtSize = n => n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(1) + ' KB' : n < 1073741824 ? (n / 1048576).toFixed(1) + ' MB' : (n / 1073741824).toFixed(2) + ' GB';
  K.fmtDate = t => t ? new Date(t).toLocaleString([], { year: 'numeric', month: 'short', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  K.grp = s => s.replace(/(.{4})/g, '$1 ').trim();
  K.download = (name, data, mime = 'application/octet-stream') => {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  K.ext = n => { const m = /\.([^./]+)$/.exec(n || ''); return m ? m[1].toLowerCase() : ''; };
  K.base = n => (n || '').split('/').pop();
  const MIME = { txt: 'text/plain', md: 'text/markdown', csv: 'text/csv', json: 'application/json', html: 'text/html', wdoc: 'text/html', eml: 'message/rfc822', mbox: 'application/mbox', pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' };
  K.mimeFor = n => MIME[K.ext(n)] || 'application/octet-stream';

  // ---------- time service (browsers cannot do NTP; see Clock app) ----------
  K.time = { offset: 0, source: 'device clock', syncedAt: 0, now() { return Date.now() + this.offset; } };

  // ---------- theme (auto follows the OS; light/dark override) ----------
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  K.theme = {
    mode: 'auto',
    effective() { return this.mode === 'auto' ? (mq && mq.matches ? 'light' : 'dark') : this.mode; },
    set(m) { this.mode = m; document.documentElement.dataset.theme = this.effective(); K.emit('theme'); },
  };
  document.documentElement.dataset.theme = K.theme.effective();
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (K.theme.mode === 'auto') K.theme.set('auto'); });

  // ---------- app registry ----------
  K.apps = new Map();
  K.registerApp = a => K.apps.set(a.id, a);
  K.openers = { txt: 'text', md: 'text', log: 'text', csv: 'text', json: 'text', xml: 'text', css: 'text', js: 'text', html: 'text', htm: 'text', wdoc: 'writer', eml: 'mail', mbox: 'mail',
    png: 'images', jpg: 'images', jpeg: 'images', gif: 'images', webp: 'images', bmp: 'images', svg: 'images', ico: 'images', avif: 'images',
    mp3: 'player', wav: 'player', ogg: 'player', oga: 'player', m4a: 'player', flac: 'player', opus: 'player', aac: 'player', bas: 'run' };
  K.assoc = {};   // the person's own "always open .ext with" choices; kept inside the vault (System/associations.json)
  K.launch = (id, args) => {
    const app = K.apps.get(id); if (!app) return null;
    if (app.single) {
      const w = [...K.windows.values()].find(x => x.appId === id);
      if (w) { w.restore(); if (w.onArgs) w.onArgs(args); return w; }
    }
    return app.open(args || {});
  };
  K.openFile = (name, vault) => {
    const e = K.ext(name), mine = K.assoc[e];
    const app = mine && K.apps.has(mine) ? mine : K.openers[e];
    vault = vault || K.mount.active();
    if (app) return K.launch(app, { name, vault });
    return K.launch('hex', { name, vault });
  };

  // ---------- window manager ----------
  K.windows = new Map();
  let zTop = 10, nextId = 1, cascade = 0;
  const layer = () => document.querySelector('.windows');
  K.openWindow = (o = {}) => {
    const id = nextId++;
    const L = layer(), dw = L.clientWidth, dh = L.clientHeight;
    const w = Math.min(o.w || 640, dw - 12), hh = Math.min(o.h || 440, dh - 12);
    const x = Math.max(6, Math.min(dw - w - 6, 130 + (cascade % 7) * 26)), y = Math.max(6, Math.min(dh - hh - 6, 24 + (cascade % 7) * 26));
    cascade++;
    const titleEl = h('span', { class: 'wt' }, o.title || '');
    const body = h('div', { class: 'wb' });
    const bMin = h('button', { class: 'wbtn', title: 'Minimise', 'aria-label': 'Minimise' }, K.icon('min', 14));
    const bMax = h('button', { class: 'wbtn', title: 'Maximise', 'aria-label': 'Maximise' }, K.icon('max', 14));
    const bX = h('button', { class: 'wbtn x', title: 'Close', 'aria-label': 'Close' }, K.icon('x', 14));
    const bar = h('div', { class: 'wbar' }, h('span', { class: 'wi' }, K.icon(o.icon || 'system', 16)), titleEl, h('span', { class: 'sp' }), bMin, bMax, bX);
    const rz = h('div', { class: 'rz' });
    const el = h('div', { class: 'win', style: { left: x + 'px', top: y + 'px', width: w + 'px', height: hh + 'px' } }, bar, body, rz);
    const win = {
      id, el, body, appId: o.appId, title: o.title || '', dirty: false, minimized: false, maximized: false, cleanups: [], beforeClose: null, onArgs: null,
      setTitle(s) { win.title = s; titleEl.textContent = (win.dirty ? '• ' : '') + t(s); K.emit('wins'); },
      setDirty(d) { win.dirty = !!d; titleEl.textContent = (win.dirty ? '• ' : '') + t(win.title); K.emit('wins'); },
      cleanup(f) { win.cleanups.push(f); },
      focus() { if (win.minimized) win.restore(); el.style.zIndex = ++zTop; K.windows.forEach(v => v.el.classList.toggle('focus', v === win)); K.emit('wins'); },
      minimize() { win.minimized = true; el.classList.add('min'); el.classList.remove('focus'); K.emit('wins'); },
      restore() { win.minimized = false; el.classList.remove('min'); win.focus(); },
      toggleMax() {
        if (!win.maximized) { win._r = { l: el.style.left, t: el.style.top, w: el.style.width, h: el.style.height }; Object.assign(el.style, { left: '0', top: '0', width: '100%', height: '100%' }); }
        else Object.assign(el.style, { left: win._r.l, top: win._r.t, width: win._r.w, height: win._r.h });
        win.maximized = !win.maximized; el.classList.toggle('max', win.maximized);
      },
      async close(force) {
        if (!force && win.beforeClose && !(await win.beforeClose())) return false;
        win.cleanups.forEach(f => { try { f(); } catch (e) { console.error(e); } });
        el.remove(); K.windows.delete(id); K.emit('wins'); return true;
      },
    };
    bMin.onclick = () => win.minimize(); bMax.onclick = () => win.toggleMax(); bX.onclick = () => win.close();
    bar.addEventListener('dblclick', e => { if (!e.target.closest('button')) win.toggleMax(); });
    el.addEventListener('pointerdown', () => { if (!el.classList.contains('focus')) win.focus(); }, true);
    // drag
    bar.addEventListener('pointerdown', e => {
      if (e.target.closest('button') || win.maximized || e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY, ox = el.offsetLeft, oy = el.offsetTop;
      bar.setPointerCapture(e.pointerId);
      const mv = ev2 => {
        const W = layer().clientWidth, H = layer().clientHeight;
        el.style.left = Math.max(-el.offsetWidth + 90, Math.min(W - 90, ox + ev2.clientX - sx)) + 'px';
        el.style.top = Math.max(0, Math.min(H - 36, oy + ev2.clientY - sy)) + 'px';
      };
      const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up);
    });
    // resize
    rz.addEventListener('pointerdown', e => {
      if (e.button !== 0) return;
      const sx = e.clientX, sy = e.clientY, ow = el.offsetWidth, oh = el.offsetHeight, mw = o.minW || 320, mh = o.minH || 200;
      rz.setPointerCapture(e.pointerId); e.preventDefault();
      const mv = ev2 => { el.style.width = Math.max(mw, ow + ev2.clientX - sx) + 'px'; el.style.height = Math.max(mh, oh + ev2.clientY - sy) + 'px'; };
      const up = () => { rz.removeEventListener('pointermove', mv); rz.removeEventListener('pointerup', up); };
      rz.addEventListener('pointermove', mv); rz.addEventListener('pointerup', up);
    });
    L.append(el); K.windows.set(id, win); win.focus();
    return win;
  };

  // ---------- dialogs ----------
  const ui = K.ui = {};
  ui.modal = ({ title, content, buttons = [{ label: 'OK', value: true, primary: true }], width = 420, cancelValue = null, api = {} }) => new Promise(res => {
    const prev = document.activeElement;
    let ove;
    const done = v => { ove.remove(); document.removeEventListener('keydown', kd, true); if (prev && prev.focus) prev.focus(); res(v); };
    api.close = done;
    const btns = buttons.map(b => h('button', {
      class: 'btn' + (b.primary ? ' pri' : '') + (b.danger ? ' dng' : ''),
      onclick: async () => { if (b.validate && !(await b.validate())) return; done(b.value); },
    }, b.label));
    const dlg = h('div', { class: 'dlg', role: 'dialog', 'aria-modal': 'true', style: { width: width + 'px' } },
      h('div', { class: 'dh' }, title), h('div', { class: 'db' }, content), h('div', { class: 'df' }, btns));
    ove = h('div', { class: 'ovl' }, dlg);
    const kd = e => {
      if (e.key === 'Escape') { e.stopPropagation(); done(cancelValue); }
      else if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && e.target.tagName !== 'BUTTON') {
        const p = buttons.findIndex(b => b.primary); if (p >= 0) { e.preventDefault(); btns[p].click(); }
      }
    };
    document.addEventListener('keydown', kd, true);
    document.body.append(ove);
    const first = dlg.querySelector('input,textarea,select') || btns[btns.length - 1];
    if (first) first.focus();
  });
  ui.confirm = (msg, { title = 'Confirm', ok = 'OK', danger = false } = {}) => ui.modal({
    title, content: h('div', null, msg), cancelValue: false,
    buttons: [{ label: 'Cancel', value: false }, { label: ok, value: true, primary: !danger, danger }],
  });
  ui.alert = (msg, title = 'Notice') => ui.modal({ title, content: h('div', { style: { whiteSpace: 'pre-wrap' } }, msg) });
  ui.prompt = async (title, label, def = '') => {
    const inp = h('input', { class: 'inp', value: def, spellcheck: false });
    const ok = await ui.modal({ title, content: h('div', null, h('div', { class: 'mut', style: { marginBottom: '6px' } }, label), inp), buttons: [{ label: 'Cancel', value: false }, { label: 'OK', value: true, primary: true }], cancelValue: false });
    return ok ? inp.value : null;
  };
  ui.passphrase = async ({ title, message, confirm = false, error = '', alt = '' }) => {
    const a = h('input', { type: 'password', class: 'inp', autocomplete: 'off', placeholder: 'Passphrase' });
    const b = confirm ? h('input', { type: 'password', class: 'inp', autocomplete: 'off', placeholder: 'Repeat passphrase', style: { marginTop: '8px' } }) : null;
    const msg = h('div', { class: 'err' }, error);
    const show = h('label', { class: 'chk' }, h('input', { type: 'checkbox', onchange: e => { const t = e.target.checked ? 'text' : 'password'; a.type = t; if (b) b.type = t; } }), 'Show passphrase');
    const r = await ui.modal({
      title, width: 440, cancelValue: false,
      content: h('div', null, h('div', { class: 'mut', style: { marginBottom: '10px' } }, message || ''), a, b, show, msg),
      buttons: [{ label: 'Cancel', value: false }, ...(alt ? [{ label: alt, value: '__alt' }] : []), {
        label: confirm ? 'Create' : 'Unlock', value: true, primary: true,
        validate: () => {
          if (!a.value) { msg.textContent = 'Enter a passphrase.'; return false; }
          if (confirm) {
            if (a.value.length < 10) { msg.textContent = 'Use at least 10 characters — four random words is good.'; return false; }
            if (a.value !== b.value) { msg.textContent = 'The two entries do not match.'; return false; }
          }
          return true;
        },
      }],
    });
    const val = r === true ? a.value : null;
    a.value = ''; if (b) b.value = '';
    if (r === '__alt') return { alt: true };
    return r ? val : null;
  };
  ui.pick = (title, items) => {
    const api = {}, box = h('div', { class: 'pick' });
    items.forEach(it => box.append(h('button', { onclick: () => api.close(it.value) }, it.label, it.sub ? h('small', null, it.sub) : null)));
    if (!items.length) box.append(h('div', { class: 'mut' }, 'Nothing to choose from.'));
    return ui.modal({ title, content: box, buttons: [{ label: 'Cancel', value: null }], api });
  };
  let toasts;
  ui.toast = (msg, kind = '') => {
    if (!toasts || !toasts.isConnected) { toasts = h('div', { class: 'toasts' }); document.body.append(toasts); }
    const t = h('div', { class: 'toast ' + kind }, msg); toasts.append(t);
    setTimeout(() => t.remove(), kind === 'bad' ? 7000 : 3800);
  };

  // ---------- boot hand-off ----------
  const starts = [], pre = [];
  K.onStart = f => starts.push(f);
  K.beforeStart = f => pre.push(f);   // async hooks that may register apps; awaited before the desktop is built
  K.start = async info => {
    K.info = info;
    await Promise.all(pre.map(f => Promise.resolve().then(f).catch(e => console.error(e))));
    document.getElementById('boot').hidden = true;
    document.getElementById('os').hidden = false;
    starts.forEach(f => f());
  };
  return K;
})();
