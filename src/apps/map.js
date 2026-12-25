// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// Map: an empty, offline chart you build yourself — waypoints, routes, breadcrumb tracks, your own map images
// placed by coordinates, and distance / bearing tools. Nothing is fetched from the network. Everything is stored
// encrypted in the vault under Maps/<name>/. Flat local projection: accurate for areas up to a few hundred km.
(() => {
  const K = SHTF, { h } = K, L = K.locator;
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  const R = 6371008.8, MPD = R * Math.PI / 180;   // metres per degree of latitude
  const okLL = (a, b) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a) <= 90 && Math.abs(b) <= 180;
  const MAXW = 5000, MAXR = 500, MAXT = 100, MAXTP = 50000, MAXTILES = 60, MAXPX = 40e6;
  const IMG = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
  const SYMS = [['dot', ''], ['home', 'H'], ['water', 'W'], ['camp', 'C'], ['fuel', 'F'], ['danger', '!'], ['meet', 'M'], ['radio', 'R'], ['aid', '+']];
  const uid = () => Math.random().toString(36).slice(2, 10);
  const safe = n => String(n).replace(/[\/\\:*?"<>|]/g, '-').trim().slice(0, 60) || 'Map';

  // ------------------------------------------------------------ geodesy
  const geo = {
    dist(a, b) { const p1 = rad(a.lat), p2 = rad(b.lat), dp = p2 - p1, dl = rad(b.lon - a.lon); const q = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2; return 2 * R * Math.asin(Math.min(1, Math.sqrt(q))); },
    bearing(a, b) { const p1 = rad(a.lat), p2 = rad(b.lat), dl = rad(b.lon - a.lon); return (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360; },
    dest(p, brg, d) { const dd = d / R, t = rad(brg), p1 = rad(p.lat), l1 = rad(p.lon); const p2 = Math.asin(Math.sin(p1) * Math.cos(dd) + Math.cos(p1) * Math.sin(dd) * Math.cos(t)); const l2 = l1 + Math.atan2(Math.sin(t) * Math.sin(dd) * Math.cos(p1), Math.cos(dd) - Math.sin(p1) * Math.sin(p2)); return { lat: deg(p2), lon: ((deg(l2) + 540) % 360) - 180 }; },
  };
  // text -> {lat,lon}: "54.28, -0.4" | "54.28 N 0.4 W" | "N54 16.8 W0 24.2" | "54 16 48 N 0 24 W" | "IO94hm"
  //                    | grid references: "38T MK 58590 47971" (MGRS) | "38T 458590 4447971" (UTM) | "X 4449842 Y 8458679" (SK-42)
  function parseCoord(t) {
    t = String(t == null ? '' : t).trim(); if (!t) throw new Error('Enter a position');
    if (/^[A-Ra-r]{2}\d{2}([A-Xa-x]{2}(\d{2}([A-Xa-x]{2})?)?)?$/.test(t)) { const m = L.fromLoc(t); return { lat: m.lat, lon: m.lon }; }
    const g = L.parseGrid(t); if (g) return g;
    const s = t.replace(/[°'"′″,;]/g, ' ');
    if (!/[NSEW]/i.test(s)) {
      const n = s.trim().split(/\s+/).map(Number);
      if (n.length === 2 && n.every(Number.isFinite) && okLL(n[0], n[1])) return { lat: n[0], lon: n[1] };
      throw new Error('Use “54.28, -0.40”, “54 16.8 N 0 24.2 W”, a locator such as IO94hm or a grid reference (MGRS, UTM, SK-42 X Y)');
    }
    const parts = s.match(/[NSEW]\s*\d+(?:\.\d+)?(?:\s+\d+(?:\.\d+)?){0,2}|\d+(?:\.\d+)?(?:\s+\d+(?:\.\d+)?){0,2}\s*[NSEW]/gi) || [];
    if (parts.length !== 2) throw new Error('Could not read that position');
    let lat = null, lon = null;
    for (const p of parts) {
      const hm = /[NSEW]/i.exec(p)[0].toUpperCase(), nums = p.replace(/[NSEW]/gi, ' ').trim().split(/\s+/).map(Number);
      let v = nums[0] + (nums[1] || 0) / 60 + (nums[2] || 0) / 3600; if (hm === 'S' || hm === 'W') v = -v;
      if (hm === 'N' || hm === 'S') lat = v; else lon = v;
    }
    if (lat == null || lon == null || !okLL(lat, lon)) throw new Error('Could not read that position');
    return { lat, lon };
  }
  const fmtLL = (p, mode) => {
    if (mode === 'loc') return L.toLoc(p.lat, p.lon, 3);
    if (mode === 'mgrs') return L.toMGRS(p.lat, p.lon) || L.toLoc(p.lat, p.lon, 3);
    if (mode === 'dm') { const f = (v, pos, neg, w) => { const tm = Math.round(Math.abs(v) * 60000), d = Math.floor(tm / 60000), m = (tm % 60000) / 1000; return String(d).padStart(w, '0') + '°' + m.toFixed(3).padStart(6, '0') + '′' + (v >= 0 ? pos : neg); }; return f(p.lat, 'N', 'S', 2) + ' ' + f(p.lon, 'E', 'W', 3); }
    return p.lat.toFixed(6) + ', ' + p.lon.toFixed(6);
  };
  const UNITS = { km: 1000, mi: 1609.344, nm: 1852 };
  const fmtDist = (m, u) => {
    if (!Number.isFinite(m)) return '—';
    if (u === 'mi') return m < 160.9344 ? Math.round(m * 3.28084) + ' ft' : (m / 1609.344).toFixed(m < 16093 ? 2 : 1) + ' mi';
    if (u === 'nm') return m < 185.2 ? Math.round(m) + ' m' : (m / 1852).toFixed(m < 18520 ? 2 : 1) + ' nm';
    return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 10000 ? 2 : 1) + ' km';
  };
  const fmtBrg = b => String(Math.round(b) % 360).padStart(3, '0') + '°';
  const niceUp = x => { const e = Math.pow(10, Math.floor(Math.log10(x))), f = x / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * e; };
  const nice = x => { const e = Math.pow(10, Math.floor(Math.log10(x))), f = x / e; return (f >= 5 ? 5 : f >= 2 ? 2 : 1) * e; };

  // ------------------------------------------------------------ import / export
  const xe = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
  function parseGpx(text) {
    if (text.length > 25e6) throw new Error('GPX file is too large');
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Not a valid GPX file');
    const q = (el, n) => { const e = [...el.children].find(c => c.localName === n); return e ? e.textContent.trim() : ''; };
    const pt = e => { const lat = parseFloat(e.getAttribute('lat')), lon = parseFloat(e.getAttribute('lon')); return okLL(lat, lon) ? { lat, lon, name: q(e, 'name'), note: q(e, 'desc') || q(e, 'cmt'), t: Date.parse(q(e, 'time')) || 0 } : null; };
    const all = (el, n) => [...el.getElementsByTagNameNS('*', n)];
    return {
      wps: all(doc, 'wpt').map(pt).filter(Boolean),
      routes: all(doc, 'rte').map(r => ({ name: q(r, 'name') || 'Route', pts: all(r, 'rtept').map(pt).filter(Boolean) })).filter(r => r.pts.length > 1),
      tracks: all(doc, 'trk').map(t => ({ name: q(t, 'name') || 'Track', pts: all(t, 'trkpt').map(pt).filter(Boolean) })).filter(t => t.pts.length > 1),
    };
  }
  function parseCsv(text) {
    if (text.length > 25e6) throw new Error('File is too large');
    const first = text.slice(0, 2000).split('\n')[0], delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length && rows.length < 100000; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true; else if (c === delim) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
      else cell += c;
    }
    row.push(cell); if (row.some(x => x.trim())) rows.push(row);
    if (!rows.length) return { pts: [], hasTime: false, hasName: false };
    const isNum = s => s.trim() !== '' && Number.isFinite(Number(s));
    const header = !rows[0].some(isNum); let ci = { lat: -1, lon: -1, name: -1, note: -1, time: -1 };
    if (header) {
      rows[0].forEach((c, i) => { c = c.trim().toLowerCase(); if (ci.lat < 0 && /^lat/.test(c)) ci.lat = i; else if (ci.lon < 0 && /^(lon|lng|long)/.test(c)) ci.lon = i; else if (ci.name < 0 && /^(name|label|title|wpt|waypoint)/.test(c)) ci.name = i; else if (ci.note < 0 && /^(desc|note|comment|cmt)/.test(c)) ci.note = i; else if (ci.time < 0 && /(time|date|utc)/.test(c)) ci.time = i; });
      if (ci.lat < 0 || ci.lon < 0) throw new Error('No latitude/longitude columns found');
    }
    const pts = []; let hasName = false;
    for (const r of header ? rows.slice(1) : rows) {
      let lat, lon, name = '', note = '', t = 0;
      if (header) { lat = Number(r[ci.lat]); lon = Number(r[ci.lon]); name = ci.name >= 0 ? (r[ci.name] || '').trim() : ''; note = ci.note >= 0 ? (r[ci.note] || '').trim() : ''; t = ci.time >= 0 ? Date.parse(r[ci.time]) || 0 : 0; }
      else { const i = r.findIndex((c, k) => isNum(c) && isNum(r[k + 1] || '') && Math.abs(Number(c)) <= 90 && Math.abs(Number(r[k + 1])) <= 180); if (i < 0) continue; lat = Number(r[i]); lon = Number(r[i + 1]); name = (r.find(c => c.trim() && !isNum(c)) || '').trim(); }
      if (!okLL(lat, lon)) continue; if (name) hasName = true; pts.push({ lat, lon, name: name.slice(0, 80), note: note.slice(0, 500), t });
    }
    return { pts, hasTime: header ? ci.time >= 0 : false, hasName };
  }
  function toGpx(c) {
    const o = ['<?xml version="1.0" encoding="UTF-8"?>', '<gpx version="1.1" creator="SHTF OS" xmlns="http://www.topografix.com/GPX/1/1">', `<metadata><name>${xe(c.name)}</name></metadata>`];
    for (const w of c.wps) o.push(`<wpt lat="${w.lat.toFixed(7)}" lon="${w.lon.toFixed(7)}"><name>${xe(w.name)}</name>${w.note ? `<desc>${xe(w.note)}</desc>` : ''}${w.t ? `<time>${new Date(w.t).toISOString()}</time>` : ''}</wpt>`);
    for (const r of c.routes) { o.push(`<rte><name>${xe(r.name)}</name>`); for (const p of r.pts) o.push(`<rtept lat="${p[0].toFixed(7)}" lon="${p[1].toFixed(7)}">${p[2] ? `<name>${xe(p[2])}</name>` : ''}</rtept>`); o.push('</rte>'); }
    for (const t of c.tracks) { o.push(`<trk><name>${xe(t.name)}</name><trkseg>`); for (const p of t.pts) o.push(`<trkpt lat="${p[0].toFixed(7)}" lon="${p[1].toFixed(7)}">${p[2] ? `<time>${new Date(p[2]).toISOString()}</time>` : ''}</trkpt>`); o.push('</trkseg></trk>'); }
    o.push('</gpx>'); return o.join('\n') + '\n';
  }
  const csvq = s => /[",\n\r;]/.test(s) ? '"' + String(s).replace(/"/g, '""') + '"' : String(s);
  const toCsv = c => 'name,lat,lon,symbol,note,time_utc\n' + c.wps.map(w => [csvq(w.name), w.lat.toFixed(7), w.lon.toFixed(7), w.sym || 'dot', csvq(w.note || ''), w.t ? new Date(w.t).toISOString() : ''].join(',')).join('\n') + '\n';
  K.map = { parseCoord, fmtLL, geo, parseGpx, parseCsv, toGpx, toCsv, fmtDist };

  // ------------------------------------------------------------ chart data (validated on load)
  const num = (v, d = 0) => Number.isFinite(v) ? v : d;
  const cleanWp = o => o && okLL(o.lat, o.lon) ? { id: String(o.id || uid()).slice(0, 20), name: String(o.name || 'WPT').slice(0, 80), lat: o.lat, lon: o.lon, note: String(o.note || '').slice(0, 1000), sym: SYMS.some(s => s[0] === o.sym) ? o.sym : 'dot', t: num(o.t) } : null;
  const cleanPts = (a, max) => (Array.isArray(a) ? a : []).slice(0, max).filter(p => Array.isArray(p) && okLL(p[0], p[1])).map(p => [p[0], p[1], p[2] == null ? 0 : (typeof p[2] === 'string' ? p[2].slice(0, 80) : num(p[2]))]);
  const newChart = name => ({ v: 1, name, view: { lat: 54, lon: -2, mpp: 1500 }, units: 'km', fmt: 'dd', labels: true, grid: true, spacing: 10, wps: [], routes: [], tracks: [], tiles: [] });
  function cleanChart(j, name) {
    const c = newChart(name); if (!j || typeof j !== 'object') return c;
    if (j.view && okLL(j.view.lat, j.view.lon) && j.view.mpp > 0.01 && j.view.mpp < 5000) c.view = { lat: j.view.lat, lon: j.view.lon, mpp: j.view.mpp };
    if (UNITS[j.units]) c.units = j.units; if (['dd', 'dm', 'loc', 'mgrs'].includes(j.fmt)) c.fmt = j.fmt; c.labels = j.labels !== false; c.grid = j.grid !== false; c.spacing = [5, 10, 25, 50, 100].includes(j.spacing) ? j.spacing : 10;
    c.wps = (Array.isArray(j.wps) ? j.wps : []).slice(0, MAXW).map(cleanWp).filter(Boolean);
    c.routes = (Array.isArray(j.routes) ? j.routes : []).slice(0, MAXR).map(r => ({ id: String(r && r.id || uid()).slice(0, 20), name: String(r && r.name || 'Route').slice(0, 80), pts: cleanPts(r && r.pts, 5000) })).filter(r => r.pts.length);
    c.tracks = (Array.isArray(j.tracks) ? j.tracks : []).slice(0, MAXT).map(t => ({ id: String(t && t.id || uid()).replace(/[^a-z0-9]/gi, '').slice(0, 20) || uid(), name: String(t && t.name || 'Track').slice(0, 80), t0: num(t && t.t0), pts: [] }));
    c.tiles = (Array.isArray(j.tiles) ? j.tiles : []).slice(0, MAXTILES).filter(t => t && typeof t.file === 'string' && okLL(t.n, t.w) && okLL(t.s, t.e) && t.n > t.s && t.e > t.w).map(t => ({ id: String(t.id || uid()).slice(0, 20), name: String(t.name || 'Tile').slice(0, 80), file: t.file.slice(0, 200), n: t.n, s: t.s, e: t.e, w: t.w, on: t.on !== false }));
    return c;
  }
  const chartFile = n => `Maps/${n}/map.json`, trackFile = (n, id) => `Maps/${n}/tracks/${id}.json`;

  K.registerApp({
    id: 'map', name: 'Map', icon: 'map', single: true, desc: 'Offline map: waypoints, routes, tracks, your own map images',
    open(args = {}) {
      const V = K.vaultFor(args);
      const win = K.openWindow({ title: 'Map', icon: 'map', appId: 'map', w: 980, h: 660, minW: 600, minH: 360 });
      let C = null, names = [], busy = false;            // C = current chart
      let sel = null, target = null, mode = 'none', path = [], my = null, myAcc = 0, myManual = false, watchId = 0, locOn = false, recOn = false, rec = null, recSaved = 0, lastRecT = 0;
      let panel = 'wps', showPanel = true, cursor = null, fmtOverride = null, dirty = 0, viewDirty = false;
      const bitmaps = new Map(); let saveT = 0, saving = null;

      // ---------------- layout
      const toolbar = h('div', { class: 'toolbar', style: { flexWrap: 'wrap' } });
      const info = h('div', { class: 'toolbar', style: { borderTop: '0', minHeight: '30px', fontSize: '13px' } });
      const canvas = h('canvas', { tabindex: 0, style: { display: 'block', width: '100%', height: '100%', touchAction: 'none', outline: 'none', cursor: 'crosshair' }, 'aria-label': 'Map' });
      const modeBar = h('div', { style: { position: 'absolute', top: '8px', left: '8px', right: '8px', display: 'none', gap: '6px', alignItems: 'center', background: 'var(--panel, #222)', border: '1px solid var(--bd)', borderRadius: '8px', padding: '4px 8px', fontSize: '13px', flexWrap: 'wrap' } });
      const stage = h('div', { style: { position: 'relative', flex: 1, minWidth: 0, minHeight: 0 } }, canvas, modeBar);
      const side = h('div', { style: { width: '250px', borderLeft: '1px solid var(--bd)', display: 'flex', flexDirection: 'column', minHeight: 0 } });
      const status = h('div', { class: 'statusbar' });
      const cursorEl = h('span', { class: 'mono', style: { cursor: 'pointer' }, title: 'Click to change the coordinate format' });
      const myEl = h('span', { class: 'mono' }), scaleEl = h('span', null);
      status.append(cursorEl, myEl, h('span', { class: 'sp' }), scaleEl);
      cursorEl.addEventListener('click', () => { const o = ['dd', 'dm', 'loc', 'mgrs'], f = fmtOverride || (C && C.fmt) || 'dd'; fmtOverride = o[(o.indexOf(f) + 1) % o.length]; if (C) { C.fmt = fmtOverride; fmtOverride = null; touch(); } hud(); drawInfo(); });
      win.body.append(h('div', { style: { display: 'flex', flexDirection: 'column', height: '100%' } }, toolbar, info, h('div', { style: { display: 'flex', flex: 1, minHeight: 0 } }, stage, side), status));

      // ---------------- persistence
      const chain = fn => { saving = (saving || Promise.resolve()).then(fn).catch(e => K.ui.toast('Map not saved: ' + e.message, 'bad')); return saving; };
      const chartJson = () => JSON.stringify({ ...C, tracks: C.tracks.map(t => ({ id: t.id, name: t.name, t0: t.t0, n: t.pts.length })) });
      const saveChart = () => { if (!C) return; const n = C.name, data = K.utf8(chartJson()); viewDirty = false; return chain(() => V.put(chartFile(n), data, 'application/json')); };
      const touch = () => { viewDirty = true; clearTimeout(saveT); saveT = setTimeout(saveChart, 600); };
      const saveTrack = t => { const n = C.name, data = K.utf8(JSON.stringify({ v: 1, pts: t.pts })); return chain(() => V.put(trackFile(n, t.id), data, 'application/json')); };
      async function loadChart(name) {
        const j = JSON.parse(K.unutf8((await V.get(chartFile(name))).bytes)); C = cleanChart(j, name);
        let total = 0;
        for (const t of C.tracks) { try { const f = trackFile(name, t.id); if (V.has(f) && total < 300000) { const tj = JSON.parse(K.unutf8((await V.get(f)).bytes)); t.pts = cleanPts(tj.pts, MAXTP); total += t.pts.length; } } catch (e) { /* skip */ } }
        bitmaps.forEach(b => b.close && b.close()); bitmaps.clear(); sel = null; target = null; path = []; mode = 'none';
        for (const t of C.tiles) loadTile(t);
        rebuild();
      }
      const listMaps = () => { const s = new Set(); for (const f of V.list()) { const m = /^Maps\/([^/]+)\/map\.json$/.exec(f.name); if (m) s.add(m[1]); } return [...s].sort(); };
      async function openMap(name) {
        if (C && C.name !== name) { await flush(); }
        if (!V.has(chartFile(name))) { C = newChart(name); await saveChart(); }
        await loadChart(name); names = listMaps();
      }
      async function flush() { clearTimeout(saveT); if (C) { if (viewDirty) await saveChart(); if (rec) await saveTrack(rec); } if (saving) await saving; }

      // ---------------- projection
      const P = { w: 300, h: 300, dpr: 1 };
      const toXY = p => { const v = C.view; return { x: P.w / 2 + (p.lon - v.lon) * Math.cos(rad(v.lat)) * MPD / v.mpp, y: P.h / 2 - (p.lat - v.lat) * MPD / v.mpp }; };
      const fromXY = (x, y) => { const v = C.view; return { lat: v.lat - (y - P.h / 2) * v.mpp / MPD, lon: v.lon + (x - P.w / 2) * v.mpp / (MPD * Math.cos(rad(v.lat))) }; };
      const setView = (lat, lon, mpp) => { const v = C.view; v.lat = Math.max(-85, Math.min(85, lat)); v.lon = Math.max(-180, Math.min(180, lon)); if (mpp) v.mpp = Math.max(0.05, Math.min(2000, mpp)); viewDirty = true; clearTimeout(saveT); saveT = setTimeout(saveChart, 20000); draw(); };
      const zoomAt = (f, x, y) => { const v = C.view, before = fromXY(x, y); v.mpp = Math.max(0.05, Math.min(2000, v.mpp * f)); const after = fromXY(x, y); setView(v.lat + before.lat - after.lat, v.lon + before.lon - after.lon); };
      function fitPts(pts) {
        if (!pts.length) return; let n = -90, s = 90, e = -180, w = 180; for (const p of pts) { n = Math.max(n, p.lat); s = Math.min(s, p.lat); e = Math.max(e, p.lon); w = Math.min(w, p.lon); }
        const lat = (n + s) / 2, lon = (e + w) / 2, wm = Math.max(1, (e - w) * Math.cos(rad(lat)) * MPD), hm = Math.max(1, (n - s) * MPD);
        setView(lat, lon, Math.max(wm / (P.w - 80), hm / (P.h - 80), 0.2) * 1.05);
      }
      const pt2 = p => ({ lat: p[0], lon: p[1] });

      // ---------------- drawing
      let raf = 0; const draw = () => { if (!raf) raf = requestAnimationFrame(render); };
      const dark = () => K.theme.effective() === 'dark';
      function render() {
        raf = 0; if (!C) return; const c = canvas.getContext('2d'), d = P.dpr, v = C.view; c.setTransform(d, 0, 0, d, 0, 0);
        const night = dark(), col = night ? { bg: '#0e1512', gr: 'rgba(160,200,170,.16)', tx: '#9fb8a8', wp: '#ffb347', rt: '#4fc3f7', me: '#3d8bff', ms: '#ff5252', lab: '#e8f2ea', halo: '#0e1512' } : { bg: '#d9e2cf', gr: 'rgba(40,70,40,.18)', tx: '#2f4a33', wp: '#d9480f', rt: '#0b6fb8', me: '#1a5fd0', ms: '#c92a2a', lab: '#10210f', halo: '#eef3e6' };
        c.fillStyle = col.bg; c.fillRect(0, 0, P.w, P.h);
        // tiles (your own images, placed by corner coordinates)
        c.imageSmoothingEnabled = true;
        for (const t of C.tiles) { const b = bitmaps.get(t.id); if (!t.on || !b || !b.width) continue; const a = toXY({ lat: t.n, lon: t.w }), z = toXY({ lat: t.s, lon: t.e }); if (z.x < 0 || a.x > P.w || z.y < 0 || a.y > P.h) continue; if (z.x - a.x > 30000 || z.y - a.y > 30000) continue; c.drawImage(b, a.x, a.y, z.x - a.x, z.y - a.y); }
        // graticule
        if (C.grid) {
          const step = niceUp(50 * v.mpp / (MPD * Math.cos(rad(v.lat)))), dec = Math.max(0, -Math.floor(Math.log10(step) + 1e-9)), tl = fromXY(0, 0), br = fromXY(P.w, P.h);
          c.strokeStyle = col.gr; c.lineWidth = 1; c.fillStyle = col.tx; c.font = '11px system-ui,sans-serif'; c.beginPath();
          if ((br.lon - tl.lon) / step < 300 && (tl.lat - br.lat) / step < 300) {
            for (let lo = Math.ceil(tl.lon / step) * step; lo <= br.lon; lo += step) { const x = Math.round(toXY({ lat: v.lat, lon: lo }).x) + .5; c.moveTo(x, 0); c.lineTo(x, P.h); }
            for (let la = Math.ceil(br.lat / step) * step; la <= tl.lat; la += step) { const y = Math.round(toXY({ lat: la, lon: v.lon }).y) + .5; c.moveTo(0, y); c.lineTo(P.w, y); }
            c.stroke();
            for (let lo = Math.ceil(tl.lon / step) * step; lo <= br.lon; lo += step) c.fillText(lo.toFixed(dec) + '°', toXY({ lat: v.lat, lon: lo }).x + 3, P.h - 4);
            for (let la = Math.ceil(br.lat / step) * step; la <= tl.lat; la += step) c.fillText(la.toFixed(dec) + '°', 3, toXY({ lat: la, lon: v.lon }).y - 3);
          }
        }
        // tracks (breadcrumbs)
        c.lineJoin = 'round'; c.lineCap = 'round';
        C.tracks.forEach((t, i) => {
          if (!t.pts.length) return; c.strokeStyle = t === rec ? '#e8590c' : `hsl(${(i * 67 + 130) % 360} 60% ${night ? 62 : 36}%)`; c.lineWidth = t === rec ? 3 : 2; c.beginPath();
          const cx = P.w / 2, cy = P.h / 2, kx = Math.cos(rad(v.lat)) * MPD / v.mpp, ky = MPD / v.mpp; let lx = -1e9, ly = -1e9, first = true;
          for (let k = 0; k < t.pts.length; k++) { const p = t.pts[k], x = cx + (p[1] - v.lon) * kx, y = cy - (p[0] - v.lat) * ky; if (!first && Math.abs(x - lx) + Math.abs(y - ly) < 1.5 && k < t.pts.length - 1) continue; if (first) { c.moveTo(x, y); first = false; } else c.lineTo(x, y); lx = x; ly = y; }
          c.stroke();
        });
        // routes
        c.lineWidth = 3; c.strokeStyle = col.rt; c.setLineDash([10, 6]);
        for (const r of C.routes) { c.beginPath(); r.pts.forEach((p, i) => { const q = toXY(pt2(p)); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); }); c.stroke(); }
        c.setLineDash([]); c.fillStyle = col.rt;
        for (const r of C.routes) for (const p of r.pts) { const q = toXY(pt2(p)); c.fillRect(q.x - 2.5, q.y - 2.5, 5, 5); }
        // navigation line
        const tw = target && C.wps.find(w => w.id === target);
        if (tw) { const from = my || v, a = toXY(from), b = toXY(tw); c.strokeStyle = '#e03131'; c.lineWidth = 2; c.setLineDash([4, 5]); c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(b.x, b.y); c.stroke(); c.setLineDash([]); }
        // measure / route being drawn
        if (path.length) { c.strokeStyle = col.ms; c.fillStyle = col.ms; c.lineWidth = 2.5; c.beginPath(); let cum = 0; path.forEach((p, i) => { const q = toXY(p); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); }); c.stroke(); c.font = '12px system-ui,sans-serif'; path.forEach((p, i) => { const q = toXY(p); c.beginPath(); c.arc(q.x, q.y, 4, 0, 6.2832); c.fill(); if (i) { cum += geo.dist(path[i - 1], p); halo(c, fmtDist(cum, C.units), q.x + 7, q.y - 7, col); } }); }
        // waypoints
        c.font = '12px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        for (const w of C.wps) {
          const q = toXY(w); if (q.x < -60 || q.y < -30 || q.x > P.w + 60 || q.y > P.h + 30) continue; const s = sel && sel.id === w.id, g = (SYMS.find(x => x[0] === w.sym) || SYMS[0])[1];
          c.beginPath(); c.arc(q.x, q.y, s ? 10 : 8, 0, 6.2832); c.fillStyle = col.wp; c.fill(); c.lineWidth = s ? 3 : 1.5; c.strokeStyle = s ? '#fff' : (night ? '#000' : '#fff'); c.stroke();
          c.fillStyle = '#fff'; c.font = 'bold 11px system-ui,sans-serif'; if (g) c.fillText(g, q.x, q.y + .5); else { c.beginPath(); c.arc(q.x, q.y, 2.5, 0, 6.2832); c.fill(); }
          if (C.labels || s) { c.font = '12px system-ui,sans-serif'; c.textAlign = 'left'; halo(c, w.name, q.x + 12, q.y, col); c.textAlign = 'center'; }
        }
        c.textAlign = 'start'; c.textBaseline = 'alphabetic';
        // me
        if (my) { const q = toXY(my), r = Math.min(myAcc / v.mpp, 400); if (r > 6) { c.beginPath(); c.arc(q.x, q.y, r, 0, 6.2832); c.fillStyle = 'rgba(61,139,255,.15)'; c.fill(); c.strokeStyle = 'rgba(61,139,255,.5)'; c.lineWidth = 1; c.stroke(); } c.beginPath(); c.arc(q.x, q.y, 7, 0, 6.2832); c.fillStyle = col.me; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.stroke(); }
        // scale bar + north
        const u = C.units; let len, label;
        if (u === 'mi' && 100 * v.mpp < 804) { const ft = nice(100 * v.mpp * 3.28084); len = ft / 3.28084; label = ft + ' ft'; }
        else if (u === 'mi') { const m = nice(100 * v.mpp / 1609.344); len = m * 1609.344; label = m + ' mi'; }
        else if (u === 'nm' && 100 * v.mpp >= 926) { const m = nice(100 * v.mpp / 1852); len = m * 1852; label = m + ' nm'; }
        else { const m = nice(100 * v.mpp); len = m; label = m >= 1000 ? m / 1000 + ' km' : m + ' m'; }
        const px = len / v.mpp; c.strokeStyle = col.lab; c.lineWidth = 2; c.beginPath(); c.moveTo(12, P.h - 28); c.lineTo(12, P.h - 22); c.lineTo(12 + px, P.h - 22); c.lineTo(12 + px, P.h - 28); c.stroke(); c.font = '12px system-ui,sans-serif'; c.fillStyle = col.lab; c.fillText(label, 16, P.h - 30);
        c.font = 'bold 14px system-ui,sans-serif'; c.fillText('N', P.w - 22, 24); c.beginPath(); c.moveTo(P.w - 18, 30); c.lineTo(P.w - 25, 44); c.lineTo(P.w - 11, 44); c.closePath(); c.fill();
        scaleEl.textContent = 'scale ' + label + ' ≈ 100 px';
      }
      function halo(c, text, x, y, col) { c.lineWidth = 3; c.strokeStyle = col.halo; c.strokeText(text, x, y); c.fillStyle = col.lab; c.fillText(text, x, y); }

      // ---------------- interaction
      const ptrs = new Map(); let down = null, moved = false, longT = 0, long = false, pinch = 0;
      const rel = e => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
      canvas.addEventListener('pointerdown', e => {
        if (!C) return; canvas.focus(); canvas.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, rel(e));
        if (ptrs.size === 1) { down = rel(e); moved = false; long = false; clearTimeout(longT); longT = setTimeout(() => { if (!moved && ptrs.size === 1) { long = true; quickAdd(down.x, down.y); } }, 650); }
        else { clearTimeout(longT); const [a, b] = [...ptrs.values()]; pinch = Math.hypot(a.x - b.x, a.y - b.y); }
      });
      canvas.addEventListener('pointermove', e => {
        if (!C) return; const p = rel(e); cursor = fromXY(p.x, p.y); hud();
        if (!ptrs.has(e.pointerId)) return; const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, p);
        if (ptrs.size === 1) { if (Math.hypot(p.x - down.x, p.y - down.y) > 5) { moved = true; clearTimeout(longT); } if (moved) { const v = C.view; setView(v.lat + (p.y - prev.y) * v.mpp / MPD, v.lon - (p.x - prev.x) * v.mpp / (MPD * Math.cos(rad(v.lat)))); } }
        else if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch > 0 && d > 0) zoomAt(pinch / d, (a.x + b.x) / 2, (a.y + b.y) / 2); pinch = d; moved = true; }
      });
      const up = e => { if (!ptrs.has(e.pointerId)) return; const p = rel(e); ptrs.delete(e.pointerId); clearTimeout(longT); if (ptrs.size === 0 && !moved && !long && e.type === 'pointerup') click(p.x, p.y); if (ptrs.size < 2) pinch = 0; };
      canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
      canvas.addEventListener('wheel', e => { if (!C) return; e.preventDefault(); const p = rel(e); zoomAt(Math.pow(1.0018, e.deltaY), p.x, p.y); }, { passive: false });
      canvas.addEventListener('dblclick', e => { if (!C) return; const p = rel(e); zoomAt(0.5, p.x, p.y); });
      canvas.addEventListener('contextmenu', e => { e.preventDefault(); if (!C || Date.now() - lastQuick < 1500) return; const p = rel(e); quickAdd(p.x, p.y); });
      canvas.addEventListener('keydown', e => {
        if (!C) return; const v = C.view, st = 60 * v.mpp;
        const mv = (dy, dx) => setView(v.lat + dy * st / MPD, v.lon + dx * st / (MPD * Math.cos(rad(v.lat))));
        if (e.key === 'ArrowUp') mv(1, 0); else if (e.key === 'ArrowDown') mv(-1, 0); else if (e.key === 'ArrowLeft') mv(0, -1); else if (e.key === 'ArrowRight') mv(0, 1);
        else if (e.key === '+' || e.key === '=') zoomAt(0.6, P.w / 2, P.h / 2); else if (e.key === '-') zoomAt(1 / 0.6, P.w / 2, P.h / 2);
        else if (e.key === 'Escape') { if (mode !== 'none') setMode('none'); else { sel = null; drawInfo(); draw(); } }
        else if (e.key === 'Backspace' && path.length) { path.pop(); modeUi(); draw(); }
        else if (e.key === 'Delete' && sel) delWp(sel.id); else return; e.preventDefault();
      });
      const hitWp = (x, y) => { let best = null, bd = 14; for (const w of C.wps) { const q = toXY(w), d = Math.hypot(q.x - x, q.y - y); if (d < bd) { bd = d; best = w; } } return best; };
      function click(x, y) {
        const w = hitWp(x, y), p = fromXY(x, y);
        if (mode === 'wp') { addWp(p); return; }
        if (mode === 'route' || mode === 'measure') { path.push(w ? { lat: w.lat, lon: w.lon, name: w.name } : p); modeUi(); draw(); return; }
        sel = w ? { id: w.id } : null; drawInfo(); draw(); if (panel === 'wps') drawPanel();
      }
      let lastQuick = 0;
      function quickAdd(x, y) { if (mode === 'route' || mode === 'measure') return; lastQuick = Date.now(); addWp(fromXY(x, y), false); }

      // ---------------- waypoints
      const nextName = () => { let n = C.wps.length + 1, s; do { s = 'WPT ' + String(n++).padStart(3, '0'); } while (C.wps.some(w => w.name === s)); return s; };
      async function addWp(p, askNow = true) {
        if (C.wps.length >= MAXW) return K.ui.toast('Waypoint limit reached', 'warn');
        const w = { id: uid(), name: nextName(), lat: p.lat, lon: p.lon, note: '', sym: 'dot', t: K.time.now() };
        if (askNow) { const r = await editWpDialog(w, 'New waypoint'); if (!r) return; Object.assign(w, r); }
        C.wps.push(w); sel = { id: w.id }; if (mode === 'wp') setMode('none'); touch(); rebuild();
      }
      async function editWpDialog(w, title) {
        const name = h('input', { class: 'inp', value: w.name, maxlength: 80 }), pos = h('input', { class: 'inp mono', value: fmtLL(w, 'dd') }), note = h('textarea', { class: 'inp', rows: 3, maxlength: 1000 }, w.note);
        const symSel = h('select', { class: 'inp' }, SYMS.map(([k, g]) => h('option', { value: k, selected: k === w.sym }, k + (g ? '  (' + g + ')' : ''))));
        const row = (l, el) => h('div', { style: { marginBottom: '8px' } }, h('div', { class: 'mut', style: { fontSize: '12px' } }, l), el);
        let out = null;
        const ok = await K.ui.modal({ title, width: 440, cancelValue: false, content: h('div', null, row('Name', name), row('Position (decimal, degrees-minutes or locator)', pos), row('Symbol', symSel), row('Note', note)),
          buttons: [{ label: 'Cancel', value: false }, { label: 'Save', value: true, primary: true, validate: () => { try { const p = parseCoord(pos.value); out = { name: name.value.trim() || w.name, lat: p.lat, lon: p.lon, sym: symSel.value, note: note.value }; return true; } catch (e) { K.ui.toast(e.message, 'warn'); return false; } } }] });
        return ok ? out : null;
      }
      async function editWp(id) { const w = C.wps.find(x => x.id === id); if (!w) return; const r = await editWpDialog(w, 'Edit waypoint'); if (r) { Object.assign(w, r); touch(); rebuild(); } }
      async function delWp(id) { const w = C.wps.find(x => x.id === id); if (!w || !(await K.ui.confirm('Delete waypoint “' + w.name + '”?', { ok: 'Delete', danger: true }))) return; C.wps = C.wps.filter(x => x.id !== id); if (sel && sel.id === id) sel = null; if (target === id) target = null; touch(); rebuild(); }

      // ---------------- modes: add waypoint, draw route, measure
      function setMode(m) { mode = m; if (m !== 'route' && m !== 'measure') path = []; modeUi(); drawToolbar(); draw(); }
      function modeUi() {
        K.clear(modeBar); modeBar.style.display = mode === 'none' ? 'none' : 'flex'; if (mode === 'none') return;
        const b = (l, fn, pri) => h('button', { class: 'btn sm' + (pri ? ' pri' : ''), onclick: fn }, l);
        if (mode === 'wp') { modeBar.append(h('span', null, 'Click the map to place a waypoint.'), h('span', { class: 'sp' }), b('Cancel', () => setMode('none'))); return; }
        let tot = 0; for (let i = 1; i < path.length; i++) tot += geo.dist(path[i - 1], path[i]);
        const last = path.length > 1 ? `  last leg ${fmtDist(geo.dist(path[path.length - 2], path[path.length - 1]), C.units)} at ${fmtBrg(geo.bearing(path[path.length - 2], path[path.length - 1]))}` : '';
        modeBar.append(h('b', null, mode === 'route' ? 'Route' : 'Measure'), h('span', null, `${path.length} point${path.length === 1 ? '' : 's'} · total ${fmtDist(tot, C.units)}${last}`), h('span', { class: 'sp' }),
          b('Undo', () => { path.pop(); modeUi(); draw(); }), b('Clear', () => { path = []; modeUi(); draw(); }), b(mode === 'route' ? 'Save route' : 'Save as route', saveRoute, true), b('Done', () => setMode('none')));
      }
      async function saveRoute() {
        if (path.length < 2) return K.ui.toast('Add at least two points', 'warn'); if (C.routes.length >= MAXR) return K.ui.toast('Route limit reached', 'warn');
        const n = await K.ui.prompt('Save route', 'Route name', 'Route ' + (C.routes.length + 1)); if (!n) return;
        C.routes.push({ id: uid(), name: n.slice(0, 80), pts: path.map(p => [p.lat, p.lon, p.name || 0]) }); path = []; setMode('none'); touch(); rebuild();
      }

      // ---------------- position, tracking, breadcrumbs
      function onFix(p) {
        const c = p.coords; my = { lat: c.latitude, lon: c.longitude }; myAcc = c.accuracy || 0; myManual = false;
        if (recOn && rec && (myAcc <= 150)) { const last = rec.pts[rec.pts.length - 1]; if (!last || geo.dist(pt2(last), my) >= C.spacing) { if (rec.pts.length < MAXTP) { rec.pts.push([+my.lat.toFixed(7), +my.lon.toFixed(7), p.timestamp || Date.now()]); if (rec.pts.length - recSaved >= 200 || Date.now() - lastRecT > 120000) { recSaved = rec.pts.length; lastRecT = Date.now(); saveTrack(rec); touch(); } } else { toggleRec(); K.ui.toast('Track is full — recording stopped', 'warn'); } } }
        if (locOn && followMe) setView(my.lat, my.lon); hud(); drawInfo(); draw();
      }
      let followMe = false;
      function startWatch() {
        if (watchId) return true; if (!navigator.geolocation) { K.ui.toast('Location is not available in this browser', 'bad'); return false; }
        watchId = navigator.geolocation.watchPosition(onFix, e => { K.ui.toast(e.code === 1 ? 'Location permission was refused' : 'Location unavailable (' + e.message + ')', 'warn'); stopAll(); }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 }); return true;
      }
      function stopWatch() { if (watchId && navigator.geolocation) navigator.geolocation.clearWatch(watchId); watchId = 0; }
      function stopAll() { if (recOn) toggleRec(true); locOn = false; followMe = false; stopWatch(); drawToolbar(); }
      function toggleLocate() { if (locOn) { locOn = false; followMe = false; if (!recOn) stopWatch(); } else { if (!startWatch()) return; locOn = true; followMe = true; if (my) setView(my.lat, my.lon); } drawToolbar(); }
      function toggleRec(quiet) {
        if (recOn) { recOn = false; if (rec) { const t = rec; rec = null; if (t.pts.length < 2) C.tracks = C.tracks.filter(x => x !== t); else saveTrack(t); touch(); } if (!locOn) stopWatch(); rebuild(); return; }
        if (C.tracks.length >= MAXT) return K.ui.toast('Track limit reached', 'warn'); if (!startWatch()) return;
        const d = new Date(K.time.now()), z = n => String(n).padStart(2, '0');
        rec = { id: uid(), name: `Track ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}`, t0: K.time.now(), pts: [] }; recSaved = 0; lastRecT = Date.now();
        if (my && myAcc <= 150) rec.pts.push([+my.lat.toFixed(7), +my.lon.toFixed(7), Date.now()]);
        C.tracks.push(rec); recOn = true; touch(); rebuild(); drawToolbar();
      }
      async function setMyPos() {
        const t = await K.ui.prompt('Set my position', 'Where are you? (e.g. 54.28, -0.40, IO94hm or 38T MK 58590 47971)', my ? fmtLL(my, 'dd') : ''); if (!t) return;
        try { my = parseCoord(t); myAcc = 0; myManual = true; setView(my.lat, my.lon); hud(); drawInfo(); draw(); } catch (e) { K.ui.toast(e.message, 'warn'); }
      }

      // ---------------- tiles (your own map images)
      async function loadTile(t) {
        try { const d = await V.get(t.file); const blob = new Blob([d.bytes], { type: IMG[K.ext(t.file)] || 'image/png' }); const bm = await createImageBitmap(blob); if (bm.width * bm.height > MAXPX) { bm.close(); throw new Error('image too large'); } bitmaps.set(t.id, bm); draw(); }
        catch (e) { t.err = e.message; }
      }
      async function chooseImage() {
        const how = await K.ui.pick('Map image', [{ label: 'From this computer…', value: 'pc', sub: 'png, jpg, webp, gif, bmp' }, { label: 'From the vault…', value: 'vault', sub: 'for example a camera snap' }]); if (!how) return null;
        if (how === 'pc') { const fs = await V.pickFiles(); const f = fs && fs[0]; if (!f) return null; if (!IMG[K.ext(f.file.name)]) { K.ui.toast('Choose a png, jpg, webp, gif or bmp image', 'warn'); return null; } if (f.file.size > 40e6) { K.ui.toast('Image is too large (40 MB limit)', 'warn'); return null; } return { name: f.file.name, bytes: new Uint8Array(await f.file.arrayBuffer()) }; }
        const files = V.list().filter(f => IMG[K.ext(f.name)] && !/^Maps\/.*\/tiles\//.test(f.name) && f.size <= 40e6).sort((a, b) => (b.mtime || 0) - (a.mtime || 0)).slice(0, 200);
        const n = await K.ui.pick('Choose an image', files.map(f => ({ label: f.name, value: f.name, sub: K.fmtSize(f.size) }))); if (!n) return null; return { name: n, bytes: (await V.get(n)).bytes };
      }
      // bounds dialog: corners typed in, "use current view", or two-point calibration on a preview
      async function tileDialog(bm, t0) {
        const nw = h('input', { class: 'inp mono', placeholder: 'Top-left corner, e.g. 54.30, -0.45', value: t0 ? fmtLL({ lat: t0.n, lon: t0.w }, 'dd') : '' }), se = h('input', { class: 'inp mono', placeholder: 'Bottom-right corner', value: t0 ? fmtLL({ lat: t0.s, lon: t0.e }, 'dd') : '' });
        const nameI = h('input', { class: 'inp', value: t0 ? t0.name : 'Map image', maxlength: 80 });
        const PW = 480, PH = 300, pv = h('canvas', { width: PW, height: PH, style: { maxWidth: '100%', cursor: 'crosshair', border: '1px solid var(--bd)', display: 'block', touchAction: 'none', background: '#0b1426' } });
        // calibration preview: pan with drag, zoom with wheel / pinch / buttons. v = image pixel at the canvas centre, z = canvas px per image px.
        const fitZ = Math.min(PW / bm.width, PH / bm.height), pvw = { x: bm.width / 2, y: bm.height / 2, z: fitZ }, ZMAX = 40;
        const clampV = () => { pvw.z = Math.max(fitZ * 0.5, Math.min(ZMAX, pvw.z)); pvw.x = Math.max(0, Math.min(bm.width, pvw.x)); pvw.y = Math.max(0, Math.min(bm.height, pvw.y)); };
        const toImg = (cx, cy) => ({ x: pvw.x + (cx - PW / 2) / pvw.z, y: pvw.y + (cy - PH / 2) / pvw.z });
        const toCan = (x, y) => ({ x: PW / 2 + (x - pvw.x) * pvw.z, y: PH / 2 + (y - pvw.y) * pvw.z });
        const A = { px: null, ll: h('input', { class: 'inp mono', placeholder: 'Position of point A' }) }, B = { px: null, ll: h('input', { class: 'inp mono', placeholder: 'Position of point B' }) };
        const drawPv = () => {
          const c = pv.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = '#0b1426'; c.fillRect(0, 0, PW, PH);
          c.imageSmoothingEnabled = pvw.z < 3; c.setTransform(pvw.z, 0, 0, pvw.z, PW / 2 - pvw.x * pvw.z, PH / 2 - pvw.y * pvw.z); c.drawImage(bm, 0, 0); c.setTransform(1, 0, 0, 1, 0, 0);
          [['A', A], ['B', B]].forEach(([k, o]) => { if (!o.px) return; const q = toCan(o.px.x, o.px.y);
            c.strokeStyle = '#e03131'; c.lineWidth = 2; c.beginPath(); c.moveTo(q.x - 11, q.y); c.lineTo(q.x - 3, q.y); c.moveTo(q.x + 3, q.y); c.lineTo(q.x + 11, q.y); c.moveTo(q.x, q.y - 11); c.lineTo(q.x, q.y - 3); c.moveTo(q.x, q.y + 3); c.lineTo(q.x, q.y + 11); c.stroke();
            c.fillStyle = '#fff'; c.strokeStyle = '#000'; c.lineWidth = 3; c.font = 'bold 13px system-ui'; c.strokeText(k, q.x + 8, q.y - 7); c.fillText(k, q.x + 8, q.y - 7); });
          zl.textContent = (pvw.z / fitZ).toFixed(pvw.z / fitZ < 10 ? 1 : 0) + '×  ·  setting point ' + which;
        };
        let which = 'A'; const zl = h('span', { class: 'mut', style: { fontSize: '12px', marginLeft: 'auto' } });
        const zoomAt = (cx, cy, f) => { const b = toImg(cx, cy); pvw.z *= f; clampV(); pvw.x = b.x - (cx - PW / 2) / pvw.z; pvw.y = b.y - (cy - PH / 2) / pvw.z; clampV(); drawPv(); };
        const rel = e => { const r = pv.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * PW, y: (e.clientY - r.top) / r.height * PH }; };
        const pts = new Map(); let dn = null, moved = false, pinch = 0;
        pv.addEventListener('pointerdown', e => { pv.setPointerCapture(e.pointerId); pts.set(e.pointerId, rel(e)); dn = rel(e); moved = false; pinch = 0; });
        pv.addEventListener('pointermove', e => {
          if (!pts.has(e.pointerId)) return; const prev = pts.get(e.pointerId), p = rel(e); pts.set(e.pointerId, p);
          if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (pinch) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / pinch); pinch = d; moved = true; return; }
          if (Math.hypot(p.x - dn.x, p.y - dn.y) > 4) moved = true;
          if (moved) { pvw.x -= (p.x - prev.x) / pvw.z; pvw.y -= (p.y - prev.y) / pvw.z; clampV(); drawPv(); }
        });
        const up = e => { if (!pts.has(e.pointerId)) return; const wasOne = pts.size === 1; pts.delete(e.pointerId); pinch = 0;
          if (wasOne && !moved && e.type === 'pointerup') { const q = rel(e), im = toImg(q.x, q.y); if (im.x >= 0 && im.y >= 0 && im.x <= bm.width && im.y <= bm.height) { (which === 'A' ? A : B).px = im; which = which === 'A' ? 'B' : 'A'; drawPv(); } } };
        pv.addEventListener('pointerup', up); pv.addEventListener('pointercancel', up);
        pv.addEventListener('wheel', e => { e.preventDefault(); const q = rel(e); zoomAt(q.x, q.y, e.deltaY < 0 ? 1.25 : 0.8); }, { passive: false });
        const zb = (t, title, fn) => h('button', { class: 'btn sm', title, onclick: fn }, t);
        const pvBox = h('div', { style: { marginTop: '6px' } },
          h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '6px', flexWrap: 'wrap' } },
            zb('Set A', 'Next click sets point A', () => { which = 'A'; drawPv(); }), zb('Set B', 'Next click sets point B', () => { which = 'B'; drawPv(); }),
            zb('＋', 'Zoom in', () => zoomAt(PW / 2, PH / 2, 1.6)), zb('−', 'Zoom out', () => zoomAt(PW / 2, PH / 2, 1 / 1.6)), zb('Fit', 'Show the whole picture', () => { pvw.x = bm.width / 2; pvw.y = bm.height / 2; pvw.z = fitZ; drawPv(); }), zl), pv);

        const apply = () => {
          try {
            if (!A.px || !B.px) throw new Error('Click two points on the picture first (A then B)'); const a = parseCoord(A.ll.value), b = parseCoord(B.ll.value);
            if (Math.abs(B.px.x - A.px.x) < 20 || Math.abs(B.px.y - A.px.y) < 20) throw new Error('Pick two points further apart, in both directions');
            const sl = (b.lon - a.lon) / (B.px.x - A.px.x), sa = (b.lat - a.lat) / (B.px.y - A.px.y); if (sl <= 0 || sa >= 0) throw new Error('The two points do not fit a north-up picture (A must be left/right and above/below B to match the positions)');
            const W = a.lon - A.px.x * sl, N = a.lat - A.px.y * sa; nw.value = fmtLL({ lat: N, lon: W }, 'dd'); se.value = fmtLL({ lat: N + bm.height * sa, lon: W + bm.width * sl }, 'dd'); K.ui.toast('Corners filled in', 'ok');
          } catch (e) { K.ui.toast(e.message, 'warn'); }
        };
        const useView = () => { const asp = bm.width / bm.height; let wpx = P.w * 0.9, hpx = wpx / asp; if (hpx > P.h * 0.9) { hpx = P.h * 0.9; wpx = hpx * asp; } const a = fromXY((P.w - wpx) / 2, (P.h - hpx) / 2), b = fromXY((P.w + wpx) / 2, (P.h + hpx) / 2); nw.value = fmtLL(a, 'dd'); se.value = fmtLL(b, 'dd'); };
        drawPv(); const lab = (t, el) => h('div', { style: { marginBottom: '6px' } }, h('div', { class: 'mut', style: { fontSize: '12px' } }, t), el);
        let out = null;
        const ok = await K.ui.modal({ title: t0 ? 'Map image position' : 'Place map image', width: 520, cancelValue: false,
          content: h('div', { style: { maxHeight: '70vh', overflow: 'auto' } }, lab('Name', nameI), h('div', { class: 'mut', style: { fontSize: '12px', marginBottom: '6px' } }, `Image ${bm.width} × ${bm.height}. The picture is placed north-up between two corners.`), lab('Top-left corner (north-west)', nw), lab('Bottom-right corner (south-east)', se), h('button', { class: 'btn sm', onclick: useView }, 'Fill from the current view'),
            h('div', { style: { marginTop: '12px', borderTop: '1px solid var(--bd)', paddingTop: '8px' } }, h('b', null, 'Or calibrate with two known points'), h('div', { class: 'mut', style: { fontSize: '12px' } }, 'Zoom in and drag the picture to find two sharp points far apart (for example two crossroads). Click point A, then point B, type their positions, then press Fill corners. Wheel or pinch zooms, drag pans. Click again to replace a point.'), pvBox, lab('Point A', A.ll), lab('Point B', B.ll), h('button', { class: 'btn sm', onclick: apply }, 'Fill corners'))),
          buttons: [{ label: 'Cancel', value: false }, { label: t0 ? 'Save' : 'Place on map', value: true, primary: true, validate: () => { try { const a = parseCoord(nw.value), b = parseCoord(se.value); if (!(a.lat > b.lat && a.lon < b.lon)) throw new Error('Top-left must be north-west of bottom-right'); if (a.lat - b.lat > 30 || b.lon - a.lon > 60) throw new Error('That area is too large for a flat map'); out = { name: nameI.value.trim() || 'Map image', n: a.lat, w: a.lon, s: b.lat, e: b.lon }; return true; } catch (e) { K.ui.toast(e.message, 'warn'); return false; } } }] });
        return ok ? out : null;
      }
      async function addTile(pre) {
        if (C.tiles.length >= MAXTILES) return K.ui.toast('Image limit reached', 'warn');
        const src = pre || await chooseImage(); if (!src) return; const ext = K.ext(src.name); if (!IMG[ext]) return K.ui.toast('Unsupported image type', 'warn');
        let bm; try { bm = await createImageBitmap(new Blob([src.bytes], { type: IMG[ext] })); } catch (e) { return K.ui.toast('Could not read that image', 'bad'); }
        if (bm.width * bm.height > MAXPX) { bm.close(); return K.ui.toast('Image is too large (40 megapixels at most)', 'warn'); }
        const r = await tileDialog(bm, null); if (!r) { bm.close(); return; }
        const id = uid(), file = `Maps/${C.name}/tiles/${id}.${ext}`; await V.put(file, src.bytes, IMG[ext]);
        const t = { id, name: r.name, file, n: r.n, s: r.s, e: r.e, w: r.w, on: true }; C.tiles.push(t); bitmaps.set(id, bm); fitPts([{ lat: r.n, lon: r.w }, { lat: r.s, lon: r.e }]); touch(); rebuild(); panel = 'tiles'; drawPanel();
      }
      async function editTile(t) { const bm = bitmaps.get(t.id); if (!bm) return K.ui.toast('Image not loaded', 'warn'); const r = await tileDialog(bm, t); if (r) { Object.assign(t, r); touch(); draw(); drawPanel(); } }
      async function delTile(t) { if (!(await K.ui.confirm('Remove “' + t.name + '” from this map? The image file stays in the vault history.', { ok: 'Remove', danger: true }))) return; C.tiles = C.tiles.filter(x => x !== t); const b = bitmaps.get(t.id); if (b) b.close(); bitmaps.delete(t.id); try { await V.del(t.file); } catch (e) { /* ignore */ } touch(); rebuild(); }

      // ---------------- import / export
      async function importText(text, label) {
        const asGpx = /<gpx[\s>]/i.test(text.slice(0, 5000)) || /^\s*<\?xml/.test(text);
        let wps = [], routes = [], tracks = [];
        if (asGpx) { const g = parseGpx(text); wps = g.wps; routes = g.routes; tracks = g.tracks; }
        else {
          const c = parseCsv(text); if (!c.pts.length) throw new Error('No positions found in that file');
          const guess = c.hasTime && !c.hasName ? 'track' : 'wps';
          const sel2 = h('select', { class: 'inp' }, [['wps', `${c.pts.length} waypoints`], ['route', 'One route (in order)'], ['track', 'One track (breadcrumbs, in order)']].map(([k, l]) => h('option', { value: k, selected: k === guess }, l)));
          const nm = h('input', { class: 'inp', value: label.replace(/\.[^.]+$/, '').slice(0, 60) || 'Imported' });
          const ok = await K.ui.modal({ title: 'Import positions', content: h('div', null, h('div', { class: 'mut', style: { marginBottom: '6px' } }, `${c.pts.length} positions found in ${label}.`), h('div', { class: 'mut', style: { fontSize: '12px' } }, 'Import as'), sel2, h('div', { class: 'mut', style: { fontSize: '12px', marginTop: '8px' } }, 'Name (for a route or track)'), nm), cancelValue: false, buttons: [{ label: 'Cancel', value: false }, { label: 'Import', value: true, primary: true }] });
          if (!ok) return;
          if (sel2.value === 'wps') wps = c.pts; else if (sel2.value === 'route') routes = [{ name: nm.value || 'Route', pts: c.pts }]; else tracks = [{ name: nm.value || 'Track', pts: c.pts }];
        }
        let nw = 0, nr = 0, nt = 0;
        for (const w of wps) { if (C.wps.length >= MAXW) break; if (C.wps.some(x => x.name === (w.name || x.name) && Math.abs(x.lat - w.lat) < 1e-7 && Math.abs(x.lon - w.lon) < 1e-7 && w.name)) continue; const o = cleanWp({ id: uid(), name: w.name || nextName(), lat: w.lat, lon: w.lon, note: w.note, t: w.t || K.time.now() }); if (o) { C.wps.push(o); nw++; } }
        for (const r of routes) { if (C.routes.length >= MAXR) break; C.routes.push({ id: uid(), name: (r.name || 'Route').slice(0, 80), pts: r.pts.slice(0, 5000).map(p => [p.lat, p.lon, p.name || 0]) }); nr++; }
        for (const t of tracks) { if (C.tracks.length >= MAXT) break; let pts = t.pts; if (pts.length > MAXTP) { const k = pts.length / MAXTP; pts = Array.from({ length: MAXTP }, (_, i) => pts[Math.floor(i * k)]); } const tr = { id: uid(), name: (t.name || 'Track').slice(0, 80), t0: pts[0].t || 0, pts: pts.map(p => [+p.lat.toFixed(7), +p.lon.toFixed(7), p.t || 0]) }; C.tracks.push(tr); await saveTrack(tr); nt++; }
        touch(); rebuild(); await saveChart(); const all = [...wps, ...routes.flatMap(r => r.pts), ...tracks.flatMap(t => t.pts)]; fitPts(all);
        K.ui.toast(`Imported ${nw} waypoint${nw === 1 ? '' : 's'}, ${nr} route${nr === 1 ? '' : 's'}, ${nt} track${nt === 1 ? '' : 's'}`, 'ok');
      }
      async function importFlow() {
        const how = await K.ui.pick('Import positions', [{ label: 'GPX or CSV file from this computer…', value: 'pc' }, { label: 'From the vault…', value: 'vault', sub: 'gpx, csv, log, txt — for example Logs/positions.csv from Locator' }, { label: 'Paste text…', value: 'paste', sub: 'name, lat, lon lines' }]); if (!how) return;
        try {
          if (how === 'pc') { const fs = await V.pickFiles(); const f = fs && fs[0]; if (!f) return; if (f.file.size > 25e6) throw new Error('File is too large'); await importText(await f.file.text(), f.file.name); }
          else if (how === 'vault') { const files = V.list().filter(f => /^(gpx|csv|log|txt|tsv)$/.test(K.ext(f.name)) && f.size < 25e6 && !/^(System|Maps)\//.test(f.name)).slice(0, 300); const n = await K.ui.pick('Choose a file', files.map(f => ({ label: f.name, value: f.name, sub: K.fmtSize(f.size) }))); if (n) await importText(K.unutf8((await V.get(n)).bytes), K.base(n)); }
          else { const ta = h('textarea', { class: 'inp mono', rows: 8, style: { width: '100%' }, placeholder: 'Home, 54.28, -0.40\nCamp, 54.31, -0.38' }); const ok = await K.ui.modal({ title: 'Paste positions', width: 460, content: ta, cancelValue: false, buttons: [{ label: 'Cancel', value: false }, { label: 'Import', value: true, primary: true }] }); if (ok && ta.value.trim()) await importText(ta.value, 'pasted'); }
        } catch (e) { K.ui.toast('Import failed: ' + e.message, 'bad'); }
      }
      async function exportFlow() {
        const how = await K.ui.pick('Export', [{ label: 'GPX file (download)', value: 'gpx', sub: 'waypoints, routes and tracks' }, { label: 'Waypoints as CSV (download)', value: 'csv' }, { label: 'GPX into the vault', value: 'vgpx', sub: 'Maps/' + C.name + '/export/' }]); if (!how) return;
        const base = safe(C.name);
        if (how === 'gpx') K.download(base + '.gpx', K.utf8(toGpx(C)), 'application/gpx+xml'); else if (how === 'csv') K.download(base + '-waypoints.csv', K.utf8(toCsv(C)), 'text/csv');
        else { await V.put(`Maps/${C.name}/export/${base}.gpx`, K.utf8(toGpx(C)), 'application/gpx+xml'); K.ui.toast('Saved to the vault', 'ok'); }
      }

      // ---------------- tools: inverse and project
      async function toolsDialog() {
        const ref = sel && C.wps.find(w => w.id === sel.id), start = ref || my || C.view;
        const a = h('input', { class: 'inp mono', value: fmtLL(start, 'dd') }), b = h('input', { class: 'inp mono', placeholder: 'Second position' }), out1 = h('div', { class: 'mono', style: { fontSize: '13px', minHeight: '40px' } });
        const brg = h('input', { class: 'inp', type: 'number', min: 0, max: 360, step: 'any', placeholder: 'Bearing °', style: { width: '110px' } }), dist = h('input', { class: 'inp', type: 'number', min: 0, step: 'any', placeholder: 'Distance', style: { width: '110px' } });
        const du = h('select', { class: 'inp', style: { width: 'auto' } }, [['m', 'metres'], ['km', 'km'], ['mi', 'miles'], ['nm', 'nautical miles']].map(([k, l]) => h('option', { value: k, selected: k === (C.units === 'km' ? 'km' : C.units) }, l)));
        const out2 = h('div', { class: 'mono', style: { fontSize: '13px', minHeight: '24px' } }); let res = null;
        const add = h('button', { class: 'btn sm', disabled: true, onclick: () => { if (res) { addWp(res, false); K.ui.toast('Waypoint added', 'ok'); } } }, 'Add result as waypoint');
        const calc = () => {
          out1.textContent = ''; out2.textContent = ''; res = null; add.disabled = true;
          try { if (b.value.trim()) { const p = parseCoord(a.value), q = parseCoord(b.value), d = geo.dist(p, q); out1.textContent = `Distance ${fmtDist(d, 'km')} · ${fmtDist(d, 'mi')} · ${fmtDist(d, 'nm')}\nBearing A→B ${fmtBrg(geo.bearing(p, q))} (true)\nBearing B→A ${fmtBrg(geo.bearing(q, p))}`; out1.style.whiteSpace = 'pre'; } } catch (e) { out1.textContent = e.message; }
          try { if (brg.value !== '' && dist.value !== '') { const p = parseCoord(a.value), m = Number(dist.value) * ({ m: 1, km: 1000, mi: 1609.344, nm: 1852 }[du.value]); if (!(m >= 0) || m > 2e7) throw new Error('Distance out of range'); res = geo.dest(p, Number(brg.value), m); out2.textContent = fmtLL(res, 'dd') + '   ' + fmtLL(res, 'loc'); add.disabled = false; } } catch (e) { out2.textContent = e.message; }
        };
        [a, b, brg, dist, du].forEach(e => e.addEventListener('input', calc)); calc();
        const lab = (t, ...el) => h('div', { style: { marginBottom: '6px' } }, h('div', { class: 'mut', style: { fontSize: '12px' } }, t), ...el);
        await K.ui.modal({ title: 'Distance, bearing and projection', width: 480, buttons: [{ label: 'Close', value: true, primary: true }], content: h('div', null, lab('From / position A', a), h('b', null, 'Distance and bearing to…'), lab('Position B (leave blank to skip)', b), out1, h('div', { style: { borderTop: '1px solid var(--bd)', marginTop: '10px', paddingTop: '8px' } }, h('b', null, 'Project a position from A'), h('div', { class: 'row', style: { margin: '6px 0' } }, brg, dist, du), out2, add), h('div', { class: 'mut', style: { fontSize: '12px', marginTop: '8px' } }, 'Bearings are true (not magnetic). Great-circle distances on a spherical Earth: good to about 0.5%.')) });
      }
      async function goTo() {
        const t = await K.ui.prompt('Go to position', 'Position (54.28, -0.40 · 54 16.8 N 0 24.2 W · IO94hm · 38T MK 58590 47971)', cursor ? fmtLL(cursor, 'dd') : ''); if (!t) return;
        try { const p = parseCoord(t); setView(p.lat, p.lon, Math.min(C.view.mpp, 20)); } catch (e) { K.ui.toast(e.message, 'warn'); }
      }
      async function moreMenu() {
        const on = b => b ? '✓ ' : '';
        const v = await K.ui.pick('Map options', [
          { label: 'Distance, bearing and projection…', value: 'tools' }, { label: 'Set my position by hand…', value: 'mypos' }, { label: 'Zoom to everything', value: 'fit' },
          { label: 'Units: ' + { km: 'kilometres', mi: 'miles', nm: 'nautical miles' }[C.units] + ' (change)', value: 'units' }, { label: 'Coordinates: ' + { dd: 'decimal', dm: 'degrees-minutes', loc: 'locator', mgrs: 'MGRS' }[C.fmt] + ' (change)', value: 'fmt' },
          { label: on(C.labels) + 'Waypoint labels', value: 'labels' }, { label: on(C.grid) + 'Grid lines', value: 'grid' }, { label: 'Breadcrumb spacing: every ' + C.spacing + ' m (change)', value: 'spacing' },
          { label: 'New map…', value: 'new' }, { label: 'Rename this map…', value: 'rename' }, { label: 'Delete this map…', value: 'del' }]);
        if (!v) return;
        if (v === 'tools') toolsDialog(); else if (v === 'mypos') setMyPos(); else if (v === 'fit') fitPts([...C.wps, ...C.routes.flatMap(r => r.pts.map(pt2)), ...C.tracks.flatMap(t => t.pts.filter((_, i) => i % 10 === 0).map(pt2)), ...C.tiles.flatMap(t => [{ lat: t.n, lon: t.w }, { lat: t.s, lon: t.e }])]);
        else if (v === 'units') { C.units = { km: 'mi', mi: 'nm', nm: 'km' }[C.units]; touch(); rebuild(); } else if (v === 'fmt') { C.fmt = { dd: 'dm', dm: 'loc', loc: 'mgrs', mgrs: 'dd' }[C.fmt]; touch(); rebuild(); }
        else if (v === 'labels') { C.labels = !C.labels; touch(); draw(); } else if (v === 'grid') { C.grid = !C.grid; touch(); draw(); }
        else if (v === 'spacing') { C.spacing = { 5: 10, 10: 25, 25: 50, 50: 100, 100: 5 }[C.spacing]; touch(); drawToolbar(); }
        else if (v === 'new') newMap(); else if (v === 'rename') renameMap(); else if (v === 'del') delMap();
      }
      async function newMap() { const n = await K.ui.prompt('New map', 'Name', ''); if (!n) return; const s = safe(n); if (names.includes(s)) return K.ui.toast('A map with that name exists', 'warn'); await flush(); C = newChart(s); await saveChart(); names = listMaps(); await loadChart(s); }
      async function renameMap() {
        const n = await K.ui.prompt('Rename map', 'New name', C.name); if (!n) return; const s = safe(n); if (s === C.name) return; if (names.includes(s)) return K.ui.toast('A map with that name exists', 'warn');
        const old = C.name; await flush(); for (const f of V.list()) { if (f.name.startsWith(`Maps/${old}/`)) { const nn = `Maps/${s}/` + f.name.slice(old.length + 6); await V.rename(f.name, nn); } }
        for (const t of C.tiles) t.file = t.file.replace(`Maps/${old}/`, `Maps/${s}/`); C.name = s; await saveChart(); names = listMaps(); rebuild();
      }
      async function delMap() {
        if (names.length < 2) return K.ui.toast('This is your only map. Create another first.', 'warn'); if (!(await K.ui.confirm(`Delete the map “${C.name}” with its waypoints, routes, tracks and images? Older versions stay in the vault history.`, { ok: 'Delete', danger: true }))) return;
        const old = C.name; clearTimeout(saveT); viewDirty = false; if (rec) toggleRec(true); for (const f of V.list()) if (f.name.startsWith(`Maps/${old}/`)) await V.del(f.name); names = listMaps(); C = null; await openMap(names[0]);
      }

      // ---------------- UI chrome
      const mk = (l, fn, o = {}) => h('button', { class: 'btn sm' + (o.on ? ' pri' : ''), title: o.t || l, disabled: o.off || undefined, onclick: fn }, l);
      function drawToolbar() {
        K.clear(toolbar); if (!C) return;
        const msel = h('select', { class: 'inp', style: { width: 'auto', padding: '4px 8px', maxWidth: '150px' }, title: 'Map', onchange: e => { openMap(e.target.value); } }, names.map(n => h('option', { value: n, selected: n === C.name }, n)));
        toolbar.append(msel, mk('Waypoint', () => setMode(mode === 'wp' ? 'none' : 'wp'), { on: mode === 'wp', t: 'Add a waypoint (or right-click / long-press the map)' }), mk('Route', () => setMode(mode === 'route' ? 'none' : 'route'), { on: mode === 'route', t: 'Draw a route by clicking points' }),
          mk('Measure', () => setMode(mode === 'measure' ? 'none' : 'measure'), { on: mode === 'measure', t: 'Measure distance and bearing' }), h('span', { class: 'sep' }),
          mk(locOn ? 'Locating' : 'Locate me', toggleLocate, { on: locOn, t: 'Show my position from the browser (asks permission)' }), mk(recOn ? 'Recording ●' : 'Record', () => toggleRec(), { on: recOn, t: 'Record breadcrumbs as you move (every ' + C.spacing + ' m)' }), h('span', { class: 'sep' }),
          mk('Go to…', goTo), mk('Image…', () => addTile(), { t: 'Place your own map image' }), mk('Import…', importFlow), mk('Export…', exportFlow), mk('Camera', () => K.launch('camera', { vault: V.__holder.v || undefined }), { t: 'Take a photo to use as a map image' }), mk('More…', moreMenu),
          h('span', { class: 'sp' }), mk(showPanel ? 'Hide list' : 'Show list', () => { showPanel = !showPanel; layout(); drawToolbar(); }));
      }
      function hud() {
        if (!C) return; const f = C.fmt; cursorEl.textContent = cursor ? fmtLL(cursor, f) : '—'; myEl.textContent = my ? '  me ' + fmtLL(my, f) + (myManual ? ' (set by hand)' : myAcc ? ' ±' + Math.round(myAcc) + ' m' : '') : '';
      }
      function drawInfo() {
        K.clear(info); if (!C) return; const w = sel && C.wps.find(x => x.id === sel.id), tw = target && C.wps.find(x => x.id === target);
        const from = my || null;
        if (w) {
          const rel = from ? `${fmtDist(geo.dist(from, w), C.units)} at ${fmtBrg(geo.bearing(from, w))} from me` : (cursor ? `${fmtDist(geo.dist(C.view, w), C.units)} at ${fmtBrg(geo.bearing(C.view, w))} from map centre` : '');
          info.append(h('b', null, w.name), h('span', { class: 'mono' }, fmtLL(w, C.fmt)), h('span', { class: 'mut' }, rel), w.note ? h('span', { class: 'mut' }, '· ' + w.note.slice(0, 60)) : null, h('span', { class: 'sp' }),
            mk(target === w.id ? 'Stop navigating' : 'Navigate', () => { target = target === w.id ? null : w.id; drawInfo(); draw(); }), mk('Centre', () => setView(w.lat, w.lon)), mk('Edit', () => editWp(w.id)), mk('Delete', () => delWp(w.id)));
        } else if (tw) {
          const base = from || C.view; info.append(h('b', null, '→ ' + tw.name), h('span', null, `${fmtDist(geo.dist(base, tw), C.units)} at ${fmtBrg(geo.bearing(base, tw))}`), h('span', { class: 'mut' }, from ? 'from my position' : 'from map centre'), h('span', { class: 'sp' }), mk('Stop', () => { target = null; drawInfo(); draw(); }));
        } else info.append(h('span', { class: 'mut' }, C.wps.length || C.tracks.length || C.routes.length || C.tiles.length ? 'Click a waypoint to select it. Right-click or long-press the map to add one.' : 'Empty map. Right-click (or long-press) to add a waypoint, press Go to… for a position, Locate me, or place your own map image.'));
      }
      function drawPanel() {
        K.clear(side); if (!C) return; const tabs = h('div', { class: 'tabs', style: { flexWrap: 'wrap' } }, [['wps', `Points ${C.wps.length}`], ['routes', `Routes ${C.routes.length}`], ['tracks', `Tracks ${C.tracks.length}`], ['tiles', `Images ${C.tiles.length}`]].map(([k, l]) => h('button', { class: 'btn sm' + (panel === k ? ' pri' : ''), onclick: () => { panel = k; drawPanel(); } }, l)));
        const list = h('div', { class: 'scroll', style: { flex: 1, padding: '4px' } }); side.append(tabs, list);
        const row = (title, sub, ...btns) => h('div', { style: { padding: '5px 6px', borderBottom: '1px solid var(--bd)', fontSize: '13px' } }, h('div', { style: { fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: title }, title), sub ? h('div', { class: 'mut', style: { fontSize: '12px' } }, sub) : null, h('div', { class: 'row', style: { gap: '4px', marginTop: '3px', flexWrap: 'wrap' } }, ...btns));
        const empty = t => list.append(h('div', { class: 'mut', style: { padding: '10px', fontSize: '13px' } }, t));
        if (panel === 'wps') {
          if (!C.wps.length) empty('No waypoints yet.');
          [...C.wps].sort((a, b) => my ? geo.dist(my, a) - geo.dist(my, b) : a.name.localeCompare(b.name)).slice(0, 400).forEach(w => list.append(row(w.name, (my ? fmtDist(geo.dist(my, w), C.units) + ' ' + fmtBrg(geo.bearing(my, w)) + ' · ' : '') + fmtLL(w, 'dd'), mk('Show', () => { sel = { id: w.id }; setView(w.lat, w.lon); drawInfo(); }), mk('Edit', () => editWp(w.id)), mk('Delete', () => delWp(w.id)))));
        } else if (panel === 'routes') {
          if (!C.routes.length) empty('No routes. Use Route to draw one, or import a GPX.');
          C.routes.forEach(r => { let d = 0; for (let i = 1; i < r.pts.length; i++) d += geo.dist(pt2(r.pts[i - 1]), pt2(r.pts[i])); list.append(row(r.name, `${r.pts.length} points · ${fmtDist(d, C.units)}`, mk('Show', () => fitPts(r.pts.map(pt2))), mk('Legs', () => legs(r)), mk('Reverse', () => { r.pts.reverse(); touch(); draw(); }), mk('Delete', async () => { if (await K.ui.confirm('Delete route “' + r.name + '”?', { ok: 'Delete', danger: true })) { C.routes = C.routes.filter(x => x !== r); touch(); rebuild(); } }))); });
        } else if (panel === 'tracks') {
          if (!C.tracks.length) empty('No tracks. Press Record to lay breadcrumbs, or import a GPX or a Locator position log.');
          C.tracks.forEach(t => { let d = 0; for (let i = 1; i < t.pts.length; i++) d += geo.dist(pt2(t.pts[i - 1]), pt2(t.pts[i])); list.append(row(t.name + (t === rec ? '  ● recording' : ''), `${t.pts.length} points · ${fmtDist(d, C.units)}`, mk('Show', () => fitPts(t.pts.filter((_, i) => i % 5 === 0 || i === t.pts.length - 1).map(pt2))), mk('Rename', async () => { const n = await K.ui.prompt('Rename track', 'Name', t.name); if (n) { t.name = n.slice(0, 80); touch(); drawPanel(); } }), mk('Delete', async () => { if (t === rec) return K.ui.toast('Stop recording first', 'warn'); if (await K.ui.confirm('Delete track “' + t.name + '”?', { ok: 'Delete', danger: true })) { C.tracks = C.tracks.filter(x => x !== t); try { await V.del(trackFile(C.name, t.id)); } catch (e) { /* ignore */ } touch(); rebuild(); } }))); });
        } else {
          if (!C.tiles.length) empty('No map images. Use Image… to place a picture of a map or a camera photo between two corner positions.');
          C.tiles.forEach(t => list.append(row(t.name, bitmaps.has(t.id) ? `${fmtLL({ lat: t.n, lon: t.w }, 'dd')}` : (t.err ? 'cannot load: ' + t.err : 'loading…'), mk(t.on ? 'Hide' : 'Show', () => { t.on = !t.on; touch(); draw(); drawPanel(); }), mk('Go', () => fitPts([{ lat: t.n, lon: t.w }, { lat: t.s, lon: t.e }])), mk('Position', () => editTile(t)), mk('Remove', () => delTile(t)))));
        }
      }
      async function legs(r) {
        const rows = []; let tot = 0; for (let i = 1; i < r.pts.length && i < 200; i++) { const a = pt2(r.pts[i - 1]), b = pt2(r.pts[i]), d = geo.dist(a, b); tot += d; rows.push(`${String(i).padStart(3)}  ${fmtBrg(geo.bearing(a, b))}  ${fmtDist(d, C.units).padStart(9)}  total ${fmtDist(tot, C.units)}`); }
        await K.ui.modal({ title: r.name + ' — legs', width: 460, content: h('pre', { class: 'mono', style: { fontSize: '12px', maxHeight: '55vh', overflow: 'auto', margin: 0 } }, rows.join('\n') || 'No legs') });
      }
      function layout() {
        side.style.display = showPanel ? 'flex' : 'none';
        const r = stage.getBoundingClientRect(); P.dpr = Math.min(window.devicePixelRatio || 1, 2); P.w = Math.max(100, Math.floor(r.width)); P.h = Math.max(100, Math.floor(r.height));
        canvas.width = Math.floor(P.w * P.dpr); canvas.height = Math.floor(P.h * P.dpr); draw();
      }
      function rebuild() { drawToolbar(); drawInfo(); drawPanel(); hud(); modeUi(); draw(); win.setTitle('Map — ' + (C ? C.name : '')); }

      const ro = new ResizeObserver(() => { layout(); }); ro.observe(stage);
      win.cleanup(() => {
        ro.disconnect(); cancelAnimationFrame(raf); clearTimeout(saveT); clearTimeout(longT); stopWatch();
        if (C) { if (rec) { const t = rec; rec = null; if (t.pts.length < 2) C.tracks = C.tracks.filter(x => x !== t); else saveTrack(t); } saveChart(); }
        bitmaps.forEach(b => b.close && b.close()); bitmaps.clear();
      });
      win.cleanup(K.on('settings', draw)); win.cleanup(K.on('vault', () => { if (V.state === 'none') { C = null; K.clear(toolbar); K.clear(info); K.clear(side); } }));
      win.onArgs = a => { if (a && a.tile) V.get(a.tile.name || a.tile).then(d => addTile({ name: a.tile.name || a.tile, bytes: d.bytes })); else if (a && a.name) V.get(a.name).then(async d => { try { await importText(K.unutf8(d.bytes), K.base(a.name)); } catch (e) { K.ui.toast('Import failed: ' + e.message, 'bad'); } }); };
      (async () => {
        if (!(await V.ensure())) { win.close(); return; }
        names = listMaps(); layout(); await openMap(names[0] || 'My area'); names = listMaps(); rebuild(); layout();
        if (args.tile || args.name) win.onArgs(args);
      })();
      return win;
    },
  });
  Object.assign(K.openers, { gpx: 'map' });
})();
