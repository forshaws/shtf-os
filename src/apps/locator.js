// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// Locator: Maidenhead grid <-> latitude/longitude, distance & bearing, UK OS grid reference,
// UTM / MGRS (WGS84), SK-42 (Pulkovo 1942) Gauss-Kruger and Soviet map sheet names,
// and a position source from the browser, a serial NMEA GPS (Web Serial) or a WebSocket NMEA feed.
// A GPS fix can also set the system clock (useful when there is no network time).
(() => {
  const K = SHTF, { h } = K;
  const L = K.locator = {};
  const UP = 'ABCDEFGHIJKLMNOPQRSTUVWX';
  const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
  // pairs: 1 = field (JO), 2 = square (JO02), 3 = subsquare (JO02ab), 4 = extended, 5 = ...
  L.toLoc = (lat, lon, pairs = 3) => {
    lat = Math.max(-90, Math.min(89.9999999, lat)); lon = ((lon + 180) % 360 + 360) % 360 - 180;
    let x = lon + 180, y = lat + 90, cx = 20, cy = 10, out = ''; const bases = [18, 10, 24, 10, 24];
    for (let i = 0; i < pairs; i++) {
      const ix = Math.min(bases[i] - 1, Math.floor(x / cx + 1e-9)), iy = Math.min(bases[i] - 1, Math.floor(y / cy + 1e-9));
      x -= ix * cx; y -= iy * cy;
      if (i === 0) out += UP[ix] + UP[iy]; else if (i % 2 === 1) out += ix + '' + iy; else out += UP[ix].toLowerCase() + UP[iy].toLowerCase();
      const nb = bases[i + 1] || 10; cx /= nb; cy /= nb;
    }
    return out;
  };
  L.fromLoc = s => {
    s = String(s).trim(); if (!/^[A-Ra-r]{2}([0-9]{2}([A-Xa-x]{2}([0-9]{2}([A-Xa-x]{2})?)?)?)?$/.test(s)) throw new Error('Not a Maidenhead locator (e.g. IO94 or IO94hm)');
    let lon = -180, lat = -90, cx = 20, cy = 10; const bases = [18, 10, 24, 10, 24];
    for (let i = 0; i * 2 < s.length; i++) {
      const a = s[i * 2], b = s[i * 2 + 1]; const ix = i % 2 === 1 ? +a : a.toUpperCase().charCodeAt(0) - 65, iy = i % 2 === 1 ? +b : b.toUpperCase().charCodeAt(0) - 65;
      lon += ix * cx; lat += iy * cy; if (i * 2 + 2 < s.length) { const nb = bases[i + 1]; cx /= nb; cy /= nb; }
    }
    return { lat: lat + cy / 2, lon: lon + cx / 2, size: [cx, cy] };
  };
  L.dist = (a, b) => {
    const R = 6371.0088, p1 = rad(a.lat), p2 = rad(b.lat), dp = p2 - p1, dl = rad(b.lon - a.lon);
    const q = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2, km = 2 * R * Math.asin(Math.min(1, Math.sqrt(q)));
    const brg = (deg(Math.atan2(Math.sin(dl) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl))) + 360) % 360;
    return { km, mi: km / 1.609344, nm: km / 1.852, bearing: brg };
  };
  // WGS84 -> OSGB36 (Helmert) -> National Grid. Good to a few metres; valid for Great Britain only.
  L.toOS = (lat, lon, digits = 10) => {
    const a1 = 6378137, b1 = 6356752.314245, e1 = 1 - b1 * b1 / (a1 * a1), p = rad(lat), l = rad(lon);
    const nu = a1 / Math.sqrt(1 - e1 * Math.sin(p) ** 2); let x = nu * Math.cos(p) * Math.cos(l), y = nu * Math.cos(p) * Math.sin(l), z = (nu * (1 - e1)) * Math.sin(p);
    const s = 20.4894e-6 + 1, rx = rad(-0.1502 / 3600), ry = rad(-0.2470 / 3600), rz = rad(-0.8421 / 3600), tx = -446.448, ty = 125.157, tz = -542.060;
    const x2 = tx + x * s - y * rz + z * ry, y2 = ty + x * rz + y * s - z * rx, z2 = tz - x * ry + y * rx + z * s;
    const a = 6377563.396, b = 6356256.909, e2 = 1 - b * b / (a * a), pp = Math.hypot(x2, y2); let ph = Math.atan2(z2, pp * (1 - e2));
    for (let i = 0; i < 8; i++) { const n = a / Math.sqrt(1 - e2 * Math.sin(ph) ** 2); ph = Math.atan2(z2 + e2 * n * Math.sin(ph), pp); }
    const la = Math.atan2(y2, x2), F0 = 0.9996012717, p0 = rad(49), l0 = rad(-2), N0 = -100000, E0 = 400000, n = (a - b) / (a + b), n2 = n * n, n3 = n2 * n;
    const sp = Math.sin(ph), cp = Math.cos(ph), nu2 = a * F0 / Math.sqrt(1 - e2 * sp * sp), rho = a * F0 * (1 - e2) / Math.pow(1 - e2 * sp * sp, 1.5), eta2 = nu2 / rho - 1;
    const Ma = (1 + n + 5 / 4 * n2 + 5 / 4 * n3) * (ph - p0), Mb = (3 * n + 3 * n2 + 21 / 8 * n3) * Math.sin(ph - p0) * Math.cos(ph + p0), Mc = (15 / 8 * n2 + 15 / 8 * n3) * Math.sin(2 * (ph - p0)) * Math.cos(2 * (ph + p0)), Md = 35 / 24 * n3 * Math.sin(3 * (ph - p0)) * Math.cos(3 * (ph + p0));
    const M = b * F0 * (Ma - Mb + Mc - Md), c3 = cp ** 3, c5 = cp ** 5, t2 = Math.tan(ph) ** 2, t4 = t2 * t2;
    const I = M + N0, II = nu2 / 2 * sp * cp, III = nu2 / 24 * sp * c3 * (5 - t2 + 9 * eta2), IIIA = nu2 / 720 * sp * c5 * (61 - 58 * t2 + t4);
    const IV = nu2 * cp, V = nu2 / 6 * c3 * (nu2 / rho - t2), VI = nu2 / 120 * c5 * (5 - 18 * t2 + t4 + 14 * eta2 - 58 * t2 * eta2), dl = la - l0;
    const N = I + II * dl ** 2 + III * dl ** 4 + IIIA * dl ** 6, E = E0 + IV * dl + V * dl ** 3 + VI * dl ** 5;
    if (E < 0 || E > 700000 || N < 0 || N > 1300000) return null;
    const e100 = Math.floor(E / 1e5), n100 = Math.floor(N / 1e5); let l1 = (19 - n100) - (19 - n100) % 5 + Math.floor((e100 + 10) / 5), l2 = (19 - n100) * 5 % 25 + e100 % 5; if (l1 > 7) l1++; if (l2 > 7) l2++;
    const d = digits / 2, ee = String(Math.floor(E % 1e5)).padStart(5, '0').slice(0, d), nn = String(Math.floor(N % 1e5)).padStart(5, '0').slice(0, d);
    return { ref: String.fromCharCode(l1 + 65, l2 + 65) + ' ' + ee + ' ' + nn, E: Math.round(E), N: Math.round(N) };
  };
  // ---- Transverse Mercator (Kruger series to n^3: about 1 mm within a UTM zone) ----
  const ELL = { wgs84: { a: 6378137, f: 1 / 298.257223563 }, krass: { a: 6378245, f: 1 / 298.3 } };
  for (const e of Object.values(ELL)) {
    const n = e.f / (2 - e.f), n2 = n * n, n3 = n2 * n;
    Object.assign(e, { n, e2: e.f * (2 - e.f), A: e.a * (1 + n2 / 4 + n2 * n2 / 64) / (1 + n),
      al: [n / 2 - 2 * n2 / 3 + 5 * n3 / 16, 13 * n2 / 48 - 3 * n3 / 5, 61 * n3 / 240],
      be: [n / 2 - 2 * n2 / 3 + 37 * n3 / 96, n2 / 48 + n3 / 15, 17 * n3 / 480],
      de: [2 * n - 2 * n2 / 3 - 2 * n3, 7 * n2 / 3 - 8 * n3 / 5, 56 * n3 / 15] });
  }
  const tmFwd = (e, lat, dlon, k0) => {
    const c = 2 * Math.sqrt(e.n) / (1 + e.n), sp = Math.sin(rad(lat)), l = rad(dlon);
    const t = Math.sinh(Math.atanh(sp) - c * Math.atanh(c * sp)), xi0 = Math.atan2(t, Math.cos(l)), eta0 = Math.atanh(Math.sin(l) / Math.sqrt(1 + t * t));
    let xi = xi0, eta = eta0;
    e.al.forEach((a, i) => { const j = 2 * (i + 1); xi += a * Math.sin(j * xi0) * Math.cosh(j * eta0); eta += a * Math.cos(j * xi0) * Math.sinh(j * eta0); });
    return { x: k0 * e.A * eta, y: k0 * e.A * xi };
  };
  const tmInv = (e, x, y, k0) => {
    const xi = y / (k0 * e.A), eta = x / (k0 * e.A);
    let xi0 = xi, eta0 = eta;
    e.be.forEach((b, i) => { const j = 2 * (i + 1); xi0 -= b * Math.sin(j * xi) * Math.cosh(j * eta); eta0 -= b * Math.cos(j * xi) * Math.sinh(j * eta); });
    const chi = Math.asin(Math.sin(xi0) / Math.cosh(eta0));
    let lat = chi; e.de.forEach((d, i) => { lat += d * Math.sin(2 * (i + 1) * chi); });
    return { lat: deg(lat), dlon: deg(Math.atan2(Math.sinh(eta0), Math.cos(xi0))) };
  };
  // ---- UTM / MGRS (WGS84). Covers 80S to 84N; the polar UPS grid is not included. ----
  const BANDS = 'CDEFGHJKLMNPQRSTUVWX', COLS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'], ROWS = 'ABCDEFGHJKLMNPQRSTUV';
  const BAND_MIN_N = { C: 1.1e6, D: 2e6, E: 2.8e6, F: 3.7e6, G: 4.6e6, H: 5.5e6, J: 6.4e6, K: 7.3e6, L: 8.2e6, M: 9.1e6, N: 0, P: 8e5, Q: 1.7e6, R: 2.6e6, S: 3.5e6, T: 4.4e6, U: 5.3e6, V: 6.2e6, W: 7e6, X: 7.9e6 };
  L.toUTM = (lat, lon) => {
    if (!(lat >= -80 && lat <= 84)) return null;
    lon = ((lon + 180) % 360 + 360) % 360 - 180;
    let zone = Math.min(60, Math.floor((lon + 180) / 6) + 1);
    if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32;                      // Norway
    if (lat >= 72) zone = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : lon < 42 ? 37 : zone;  // Svalbard
    const r = tmFwd(ELL.wgs84, lat, lon - (zone * 6 - 183), 0.9996);
    return { zone, band: BANDS[Math.min(19, Math.floor((lat + 80) / 8))], E: 500000 + r.x, N: r.y + (lat < 0 ? 1e7 : 0) };
  };
  const fromUTM = (zone, band, E, N) => {
    const r = tmInv(ELL.wgs84, E - 500000, band < 'N' ? N - 1e7 : N, 0.9996);
    return { lat: r.lat, lon: ((r.dlon + zone * 6 - 183 + 540) % 360) - 180 };
  };
  L.toMGRS = (lat, lon, digits = 5) => {
    const u = L.toUTM(lat, lon); if (!u) return null;
    const col = COLS[(u.zone - 1) % 3][Math.floor(u.E / 1e5) - 1], row = ROWS[(Math.floor(u.N / 1e5) + (u.zone % 2 ? 0 : 5)) % 20];
    const f = v => String(Math.floor(v % 1e5)).padStart(5, '0').slice(0, digits);
    return `${u.zone}${u.band} ${col}${row} ${f(u.E)} ${f(u.N)}`;
  };
  // ---- SK-42 (Pulkovo 1942, Krassovsky ellipsoid) and its Gauss-Kruger 6-degree grid ----
  // Datum shift: EPSG "Pulkovo 1942 to WGS 84 (16)" (Armenia, Azerbaijan, Belarus, Georgia, Kazakhstan and
  // others; stated accuracy 4.5 m): coordinate frame rotation, tx 25, ty -141, tz -78.5 m, ry -0.35", rz -0.736".
  const SK42 = { t: [25, -141, -78.5], r: [0, -0.35, -0.736].map(v => rad(v / 3600)) };
  const toXYZ = (e, lat, lon) => { const p = rad(lat), l = rad(lon), nu = e.a / Math.sqrt(1 - e.e2 * Math.sin(p) ** 2); return [nu * Math.cos(p) * Math.cos(l), nu * Math.cos(p) * Math.sin(l), nu * (1 - e.e2) * Math.sin(p)]; };
  const fromXYZ = (e, [x, y, z]) => {
    const pp = Math.hypot(x, y); let p = Math.atan2(z, pp * (1 - e.e2));
    for (let i = 0; i < 6; i++) { const nu = e.a / Math.sqrt(1 - e.e2 * Math.sin(p) ** 2); p = Math.atan2(z + e.e2 * nu * Math.sin(p), pp); }
    return { lat: deg(p), lon: deg(Math.atan2(y, x)) };
  };
  // dir +1: SK-42 -> WGS84, -1: WGS84 -> SK-42 (inverse to well under 1 mm: the rotations are arc seconds)
  const helmert = ([x, y, z], dir) => {
    const [tx, ty, tz] = SK42.t.map(v => v * dir), [rx, ry, rz] = SK42.r.map(v => v * dir);
    if (dir < 0) { x += tx; y += ty; z += tz; }
    const o = [x + rz * y - ry * z, -rz * x + y + rx * z, ry * x - rx * y + z];
    return dir > 0 ? [o[0] + tx, o[1] + ty, o[2] + tz] : o;
  };
  L.toSK42 = (lat, lon) => {
    const g = fromXYZ(ELL.krass, helmert(toXYZ(ELL.wgs84, lat, lon), -1));
    const zone = Math.floor((((g.lon % 360) + 360) % 360) / 6) + 1, r = tmFwd(ELL.krass, g.lat, ((g.lon - (zone * 6 - 3) + 540) % 360) - 180, 1);
    return { lat: g.lat, lon: g.lon, zone, X: r.y, Y: zone * 1e6 + 500000 + r.x };
  };
  const fromSK42 = (X, Y) => {
    const zone = Math.floor(Y / 1e6), r = tmInv(ELL.krass, Y - zone * 1e6 - 500000, X, 1);
    const g = fromXYZ(ELL.wgs84, helmert(toXYZ(ELL.krass, r.lat, r.dlon + zone * 6 - 3), 1));
    return { lat: g.lat, lon: ((g.lon + 540) % 360) - 180 };
  };
  // Soviet / Russian map sheet names (northern hemisphere up to 60N, where sheets are not yet doubled)
  const ROMAN = n => [[10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']].reduce((s, [v, r]) => { while (n >= v) { s += r; n -= v; } return s; }, '');
  L.sheet = (lat, lon) => {
    if (!(lat >= 0 && lat < 60)) return null;
    // 1:1 000 000 is 4 x 6 degrees; inside it 1:200 000 sheets are 40' x 1 degree (I-XXXVI), 1:100 000 are
    // 20' x 30' (1-144), numbered from the north-west corner; a 1:100 000 sheet splits into four 1:50 000 (А Б / В Г)
    lon = ((lon + 180) % 360 + 360) % 360;
    const row = Math.floor(lat / 4), col = Math.floor(lon / 6), la = lat - row * 4, lo = lon - col * 6;
    const m = 'ABCDEFGHIJKLMNO'[row] + '-' + (col + 1), s100 = m + '-' + ((11 - Math.floor(la * 3)) * 12 + Math.floor(lo * 2) + 1);
    const q = (1 - Math.floor(la * 6) % 2) * 2 + Math.floor(lo * 4) % 2;
    return { m1: m, m200: m + '-' + ROMAN((5 - Math.floor(la * 1.5)) * 6 + Math.floor(lo) + 1), m100: s100, m50: s100 + '-' + 'АБВГ'[q] };
  };
  // Grid reference text -> position: MGRS ("38T MK 58590 47971"), UTM ("38T 458590 4447971") or
  // SK-42 Gauss-Kruger ("X 4449512 Y 8432570", Y with its zone number in front). Returns null for other text.
  // An MGRS reference names the south-west corner of a square; the centre of that square is returned.
  L.parseGrid = s => {
    s = String(s).trim().toUpperCase();
    let m = /^(\d{1,2})\s*([C-HJ-NP-X])\s*([A-HJ-NP-Z])([A-HJ-NP-V])\s*(\d+)\s*(\d*)$/.exec(s);
    if (m) {
      const zone = +m[1], digs = m[6] ? [m[5], m[6]] : [m[5].slice(0, m[5].length / 2), m[5].slice(m[5].length / 2)];
      if (zone < 1 || zone > 60 || digs[0].length !== digs[1].length || digs[0].length < 1 || digs[0].length > 5) throw new Error('Not an MGRS reference (e.g. 38T MK 58590 47971)');
      const ci = COLS[(zone - 1) % 3].indexOf(m[3]), ri = ROWS.indexOf(m[4]); if (ci < 0) throw new Error(`Column letter ${m[3]} is not used in zone ${zone}`);
      const half = 10 ** (5 - digs[0].length) / 2, E = (ci + 1) * 1e5 + +digs[0].padEnd(5, '0') + half;
      let N = ((ri - (zone % 2 ? 0 : 5) + 20) % 20) * 1e5 + +digs[1].padEnd(5, '0') + half;
      while (N < BAND_MIN_N[m[2]]) N += 2e6;
      return fromUTM(zone, m[2], E, N);
    }
    m = /^(\d{1,2})\s*([C-HJ-NP-X])\s+(\d{6}(?:\.\d+)?)\s+(\d{1,8}(?:\.\d+)?)$/.exec(s);
    if (m && +m[1] >= 1 && +m[1] <= 60) return fromUTM(+m[1], m[2], +m[3], +m[4]);
    m = /^(?:SK-?42\s*)?X\s*=?\s*(\d{1,7}(?:\.\d+)?)\s*[,; ]\s*Y\s*=?\s*(\d{7,8}(?:\.\d+)?)$/.exec(s);
    if (m && +m[2] >= 1e6 && +m[2] < 61e6) return fromSK42(+m[1], +m[2]);
    return null;
  };
  // ---- NMEA ----
  const nmeaOk = s => { const m = /^\$(.*)\*([0-9A-Fa-f]{2})\s*$/.exec(s); if (!m) return false; let c = 0; for (const ch of m[1]) c ^= ch.charCodeAt(0); return c === parseInt(m[2], 16); };
  const dm = (v, hemi) => { if (!v) return null; const d = Math.floor(parseFloat(v) / 100), m = parseFloat(v) - d * 100; const r = d + m / 60; return (hemi === 'S' || hemi === 'W') ? -r : r; };
  L.parseNmea = line => {
    line = line.trim(); if (!line.startsWith('$') || !nmeaOk(line)) return null; const f = line.slice(1, line.indexOf('*')).split(','), t = f[0].slice(2);
    if (t === 'GGA') { const lat = dm(f[2], f[3]), lon = dm(f[4], f[5]); return { type: 'GGA', time: f[1], lat, lon, fix: +f[6] || 0, sats: +f[7] || 0, hdop: parseFloat(f[8]), alt: parseFloat(f[9]) }; }
    if (t === 'RMC') {
      const lat = dm(f[3], f[4]), lon = dm(f[5], f[6]); let utc = null;
      if (f[1] && f[9] && f[1].length >= 6 && f[9].length === 6) { const y = 2000 + +f[9].slice(4), mo = +f[9].slice(2, 4) - 1, d = +f[9].slice(0, 2); utc = Date.UTC(y, mo, d, +f[1].slice(0, 2), +f[1].slice(2, 4), Math.floor(parseFloat(f[1].slice(4))), Math.round((parseFloat(f[1].slice(4)) % 1) * 1000)); }
      return { type: 'RMC', valid: f[2] === 'A', lat, lon, speedKn: parseFloat(f[7]), course: parseFloat(f[8]), utc };
    }
    return null;
  };

  K.registerApp({
    id: 'locator', name: 'Locator', icon: 'pin', desc: 'Maidenhead, GPS, grid references',
    open(args = {}) {
      const V = K.vaultFor(args);
      const win = K.openWindow({ title: 'Locator', icon: 'pin', appId: 'locator', w: 640, h: 560, minW: 420 });
      let pos = null, gps = null, port = null, reader = null, ws = null, fixUtc = null;
      const inp = (ph, w) => h('input', { class: 'inp mono', placeholder: ph, spellcheck: false, style: w ? { width: w } : null });
      const lat = inp('lat  e.g. 54.2797'), lon = inp('lon  e.g. -0.4044'), loc = inp('locator  e.g. IO94hg'), other = inp('other locator / lat,lon / grid ref'), grid = inp('MGRS, UTM or SK-42 X Y');
      const res = h('div', { class: 'locres mono' }), src = h('div', { class: 'mut', style: { margin: '6px 0' } }, 'Position: none');
      const gpsBox = h('div', { class: 'locres mono mut' });
      const parseOther = s => { s = s.trim(); const g = L.parseGrid(s); if (g) return g; const m = /^(-?\d+(\.\d+)?)[ ,;]+(-?\d+(\.\d+)?)$/.exec(s); if (m) return { lat: +m[1], lon: +m[3] }; return L.fromLoc(s); };
      const dms = (v, p, n) => { const a = Math.abs(v), d = Math.floor(a), m = Math.floor((a - d) * 60), s = ((a - d) * 60 - m) * 60; return `${d}°${String(m).padStart(2, '0')}′${s.toFixed(1).padStart(4, '0')}″${v >= 0 ? p : n}`; };
      function show(p, from) {
        pos = p; K.lastFix = { lat: p.lat, lon: p.lon, alt: p.alt, from: from || 'manual', at: Date.now() }; const rows = [];
        rows.push(['Lat / Lon', `${p.lat.toFixed(5)}, ${p.lon.toFixed(5)}`], ['DMS', dms(p.lat, 'N', 'S') + '  ' + dms(p.lon, 'E', 'W')]);
        rows.push(['Locator (6)', L.toLoc(p.lat, p.lon, 3)], ['Locator (8)', L.toLoc(p.lat, p.lon, 4)], ['Locator (10)', L.toLoc(p.lat, p.lon, 5)]);
        const os = L.toOS(p.lat, p.lon); rows.push(['OS grid', os ? os.ref + `   (E ${os.E} N ${os.N})` : 'outside Great Britain']);
        const u = L.toUTM(p.lat, p.lon); rows.push(['UTM', u ? `${u.zone}${u.band} ${Math.floor(u.E)} ${Math.floor(u.N)}` : 'outside 80°S to 84°N'], ['MGRS', L.toMGRS(p.lat, p.lon) || 'outside 80°S to 84°N']);
        if (p.lat >= 0) { const k = L.toSK42(p.lat, p.lon), sh = L.sheet(p.lat, p.lon); rows.push(['SK-42', dms(k.lat, 'N', 'S') + '  ' + dms(k.lon, 'E', 'W')], ['SK-42 grid', `X ${Math.floor(k.X)} Y ${Math.floor(k.Y)} (zone ${k.zone})`], ['Map sheet', sh ? `${sh.m100} (1:100 000) · ${sh.m50} (1:50 000) · ${sh.m200} (1:200 000)` : 'names covered from 0° to 60°N']); }
        if (p.alt != null && !isNaN(p.alt)) rows.push(['Altitude', p.alt.toFixed(1) + ' m']);
        if (other.value.trim()) { try { const o = parseOther(other.value), d = L.dist(p, o); rows.push(['To other', `${d.km.toFixed(1)} km · ${d.mi.toFixed(1)} mi · ${d.nm.toFixed(1)} nm · bearing ${d.bearing.toFixed(0)}°`]); } catch (e) { rows.push(['To other', e.message]); } }
        K.clear(res).append(...rows.map(([k, v]) => h('div', { class: 'lr' }, h('b', null, k), h('span', null, v)))); src.textContent = 'Position: ' + (from || 'manual');
      }
      const fromLatLon = () => { const a = parseFloat(lat.value), o = parseFloat(lon.value); if (isNaN(a) || isNaN(o) || Math.abs(a) > 90 || Math.abs(o) > 180) return; loc.value = L.toLoc(a, o, 3); show({ lat: a, lon: o }); };
      const fromLoc = () => { try { const r = L.fromLoc(loc.value); lat.value = r.lat.toFixed(5); lon.value = r.lon.toFixed(5); show({ lat: r.lat, lon: r.lon }, 'locator centre'); } catch (e) { K.clear(res).append(h('div', { class: 'err' }, loc.value ? e.message : '')); } };
      const fromGrid = () => {
        try { const r = L.parseGrid(grid.value); if (!r) throw new Error('Use MGRS (38T MK 58590 47971), UTM (38T 458590 4447971) or SK-42 (X 4449842 Y 8458679)'); lat.value = r.lat.toFixed(5); lon.value = r.lon.toFixed(5); loc.value = L.toLoc(r.lat, r.lon, 3); show(r, 'grid reference'); }
        catch (e) { K.clear(res).append(h('div', { class: 'err' }, grid.value ? e.message : '')); }
      };
      grid.addEventListener('input', fromGrid);
      lat.addEventListener('input', fromLatLon); lon.addEventListener('input', fromLatLon); loc.addEventListener('input', fromLoc); other.addEventListener('input', () => pos && show(pos, src.textContent.replace('Position: ', '')));
      const setPos = (p, from) => { lat.value = p.lat.toFixed(5); lon.value = p.lon.toFixed(5); loc.value = L.toLoc(p.lat, p.lon, 3); show(p, from); };

      function onFix(g, from) {
        if (g.type === 'GGA') { gps = { ...(gps || {}), ...g }; if (g.fix > 0 && g.lat != null) setPos({ lat: g.lat, lon: g.lon, alt: g.alt }, from); }
        else if (g.type === 'RMC') { gps = { ...(gps || {}), ...g }; if (g.utc) fixUtc = { utc: g.utc, at: Date.now() }; if (g.valid && g.lat != null) setPos({ lat: g.lat, lon: g.lon, alt: gps.alt }, from); }
        K.clear(gpsBox).append(h('div', null, `fix: ${gps.fix ? 'yes' : (gps.valid ? 'yes' : 'no')} · sats: ${gps.sats ?? '–'} · hdop: ${gps.hdop ?? '–'}`), h('div', null, 'GPS time: ' + (fixUtc ? new Date(fixUtc.utc + (Date.now() - fixUtc.at)).toISOString() : '–') + (gps.speedKn != null ? ` · ${(gps.speedKn * 1.852).toFixed(1)} km/h · ${gps.course ?? '–'}°` : '')));
      }
      const feed = (text, from) => { for (const ln of text.split(/\r?\n/)) { const g = L.parseNmea(ln); if (g) onFix(g, from); } };
      async function stopSources() { if (ws) { try { ws.close(); } catch (e) { /* */ } ws = null; } if (reader) { try { await reader.cancel(); } catch (e) { /* */ } reader = null; } if (port) { try { await port.close(); } catch (e) { /* */ } port = null; } }
      async function serial() {
        if (!('serial' in navigator)) return K.ui.alert('Use Chrome or Edge on desktop. Firefox and Safari do not support Web Serial.', 'Web Serial is not available');
        const baud = await K.ui.prompt('Serial GPS', 'Baud rate (most GPS pucks: 9600, older 4800)', '9600'); if (!baud) return;
        try { await stopSources(); port = await navigator.serial.requestPort(); await port.open({ baudRate: +baud }); } catch (e) { return K.ui.toast('Serial: ' + e.message, 'bad'); }
        src.textContent = 'Position: waiting for GPS fix…'; const dec = new TextDecoder(); let buf = ''; reader = port.readable.getReader();
        (async () => { try { for (;;) { const { value, done } = await reader.read(); if (done) break; buf += dec.decode(value, { stream: true }); const i = buf.lastIndexOf('\n'); if (i >= 0) { feed(buf.slice(0, i), 'serial GPS'); buf = buf.slice(i + 1); } } } catch (e) { /* closed */ } })();
      }
      async function wsConnect() {
        const url = await K.ui.prompt('NMEA over WebSocket', 'URL of a gateway that forwards NMEA text lines (e.g. ws://localhost:8765)', 'ws://localhost:8765'); if (!url) return;
        let host; try { host = new URL(url).hostname; } catch (e) { return K.ui.alert('Not a valid ws:// URL.'); }
        if (!/^(localhost|127\.|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|.+\.local$)/i.test(host) && !(await K.ui.confirm(`“${host}” is not a local or private-network address. Connect anyway?`, { ok: 'Connect', danger: true }))) return;
        await stopSources(); try { ws = new WebSocket(url); } catch (e) { return K.ui.toast(e.message, 'bad'); }
        src.textContent = 'Position: connecting…'; ws.onmessage = async e => feed(typeof e.data === 'string' ? e.data : new TextDecoder().decode(await e.data.arrayBuffer ? await e.data.arrayBuffer() : e.data), 'network GPS'); ws.onerror = () => K.ui.toast('WebSocket error (is the gateway running? the standard build only allows localhost)', 'bad'); ws.onclose = () => { src.textContent = 'Position: gateway closed'; };
      }
      function browser() {
        if (!navigator.geolocation) return K.ui.toast('Geolocation is not available here', 'bad'); src.textContent = 'Position: asking the browser…';
        navigator.geolocation.getCurrentPosition(p => { setPos({ lat: p.coords.latitude, lon: p.coords.longitude, alt: p.coords.altitude }, 'browser location (±' + Math.round(p.coords.accuracy) + ' m)'); fixUtc = { utc: p.timestamp, at: Date.now() }; }, e => { src.textContent = 'Position: ' + e.message; K.ui.toast('Location: ' + e.message, 'warn'); }, { enableHighAccuracy: true, timeout: 20000 });
      }
      function setClock() {
        if (!fixUtc) return K.ui.toast('No GPS time yet', 'warn'); const gt = fixUtc.utc + (Date.now() - fixUtc.at);
        K.time.offset = gt - Date.now(); K.time.source = 'GPS'; K.time.syncedAt = Date.now(); K.emit('time'); K.ui.toast('System clock set from GPS (offset ' + Math.round(K.time.offset) + ' ms)', 'ok');
      }
      async function logPos() {
        if (!pos) return K.ui.toast('No position yet', 'warn'); if (!(await V.ensure())) return; const n = 'Logs/positions.csv'; let t = V.has(n) ? K.unutf8((await V.get(n)).bytes) : 'time_utc,lat,lon,locator,os_grid,note\n';
        const os = L.toOS(pos.lat, pos.lon); t += `${new Date(K.time.now()).toISOString()},${pos.lat.toFixed(6)},${pos.lon.toFixed(6)},${L.toLoc(pos.lat, pos.lon, 3)},${os ? os.ref : ''},\n`;
        await V.put(n, K.utf8(t), 'text/csv'); K.ui.toast('Position logged to ' + n, 'ok');
      }
      const b = (label, icon, fn, t) => h('button', { class: 'btn', title: t || label, onclick: fn }, K.icon(icon, 15), label);
      win.body.append(
        h('div', { class: 'toolbar' }, b('Browser location', 'pin', browser), b('Serial GPS…', 'layers', serial), b('Network GPS…', 'plug', wsConnect, 'NMEA lines over WebSocket'), b('Stop', 'x', async () => { await stopSources(); src.textContent = 'Position: stopped'; }), h('span', { class: 'sep' }), b('Set clock from GPS', 'clock', setClock), b('Log position', 'save', logPos)),
        h('div', { class: 'locbody' },
          h('div', { class: 'locgrid' }, h('label', null, 'Latitude', lat), h('label', null, 'Longitude', lon), h('label', null, 'Maidenhead', loc), h('label', null, 'Distance to…', other), h('label', null, 'Grid reference', grid)), src, res, h('h5', { style: { margin: '14px 0 4px' } }, 'GPS status'), gpsBox,
          h('div', { class: 'mut', style: { fontSize: '11px', marginTop: '14px' } }, 'OS grid uses a standard datum transformation (accurate to a few metres) and only covers Great Britain. UTM and MGRS are on WGS84. SK-42 (Pulkovo 1942, the datum of Soviet and Russian topographic maps) uses the EPSG transformation for Armenia, Azerbaijan, Georgia, Belarus and Kazakhstan, stated accuracy 4.5 m; the grid is the 6° Gauss-Krüger grid printed on those maps, Y with its zone number in front. A typed MGRS reference is placed at the centre of its square. Nothing leaves this page: position is only stored if you press “Log position”.')));
      win.cleanup(() => { stopSources(); });
      if (args.ws) { /* reserved */ }
      return win;
    },
  });
})();
