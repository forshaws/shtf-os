// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// Weather. Optional and user-initiated: nothing is sent until you press Get weather.
// Default provider: Open-Meteo (free, no key, no account). The forecast host and the place-search host are settings,
// but a host only works if this build's Content-Security-Policy allows it (see config.json "weather" / build flags).
// Only coordinates rounded to 0.01 degree (about 1 km) are sent; never your name, files or vault data.
(() => {
  const K = SHTF, { h } = K;
  const CFG = __WEATHER__;                       // { hosts: [...], geoHosts: [...] } fixed at build time
  const W = K.weather = {};

  // ---- built-in airport table (works offline): IATA ICAO lat lon name. Approximate (±1 km): only used to pick a forecast point.
  const AP_RAW = `LHR EGLL 51.47 -0.45 London Heathrow
LGW EGKK 51.15 -0.19 London Gatwick
STN EGSS 51.89 0.24 London Stansted
LTN EGGW 51.87 -0.37 London Luton
LCY EGLC 51.51 0.05 London City
MAN EGCC 53.35 -2.27 Manchester
BHX EGBB 52.45 -1.75 Birmingham
LBA EGNM 53.87 -1.66 Leeds Bradford
NCL EGNT 55.04 -1.69 Newcastle
HUY EGNJ 53.57 -0.35 Humberside
MME EGNV 54.51 -1.43 Teesside (Durham Tees Valley)
EMA EGNX 52.83 -1.33 East Midlands
LPL EGGP 53.33 -2.85 Liverpool John Lennon
BRS EGGD 51.38 -2.72 Bristol
CWL EGFF 51.40 -3.34 Cardiff
SOU EGHI 50.95 -1.36 Southampton
EXT EGTE 50.73 -3.41 Exeter
NQY EGHQ 50.44 -4.99 Newquay
NWI EGSH 52.68 1.28 Norwich
EDI EGPH 55.95 -3.37 Edinburgh
GLA EGPF 55.87 -4.43 Glasgow
PIK EGPK 55.51 -4.59 Glasgow Prestwick
ABZ EGPD 57.20 -2.20 Aberdeen
INV EGPE 57.54 -4.05 Inverness
LSI EGPB 59.88 -1.30 Sumburgh (Shetland)
KOI EGPA 58.96 -2.90 Kirkwall (Orkney)
SYY EGPO 58.21 -6.33 Stornoway
BFS EGAA 54.66 -6.22 Belfast International
BHD EGAC 54.62 -5.87 Belfast City
IOM EGNS 54.08 -4.62 Isle of Man
JER EGJJ 49.21 -2.20 Jersey
GCI EGJB 49.43 -2.60 Guernsey
DUB EIDW 53.42 -6.27 Dublin
ORK EICK 51.84 -8.49 Cork
SNN EINN 52.70 -8.92 Shannon
CDG LFPG 49.01 2.55 Paris Charles de Gaulle
ORY LFPO 48.72 2.38 Paris Orly
AMS EHAM 52.31 4.76 Amsterdam Schiphol
BRU EBBR 50.90 4.48 Brussels
FRA EDDF 50.03 8.57 Frankfurt
MUC EDDM 48.35 11.79 Munich
BER EDDB 52.36 13.50 Berlin Brandenburg
HAM EDDH 53.63 9.99 Hamburg
ZRH LSZH 47.46 8.55 Zurich
GVA LSGG 46.24 6.11 Geneva
VIE LOWW 48.11 16.57 Vienna
MAD LEMD 40.47 -3.56 Madrid
BCN LEBL 41.30 2.08 Barcelona
LIS LPPT 38.77 -9.13 Lisbon
OPO LPPR 41.24 -8.68 Porto
FCO LIRF 41.80 12.25 Rome Fiumicino
MXP LIMC 45.63 8.72 Milan Malpensa
ATH LGAV 37.94 23.94 Athens
IST LTFM 41.26 28.74 Istanbul
CPH EKCH 55.62 12.65 Copenhagen
ARN ESSA 59.65 17.92 Stockholm Arlanda
OSL ENGM 60.19 11.10 Oslo
HEL EFHK 60.32 24.96 Helsinki
KEF BIKF 63.99 -22.62 Keflavik
WAW EPWA 52.17 20.97 Warsaw
PRG LKPR 50.10 14.26 Prague
BUD LHBP 47.44 19.26 Budapest
JFK KJFK 40.64 -73.78 New York JFK
EWR KEWR 40.69 -74.17 Newark
LGA KLGA 40.78 -73.87 New York LaGuardia
BOS KBOS 42.36 -71.01 Boston Logan
IAD KIAD 38.95 -77.46 Washington Dulles
DCA KDCA 38.85 -77.04 Washington Reagan
ATL KATL 33.64 -84.43 Atlanta
MIA KMIA 25.79 -80.29 Miami
MCO KMCO 28.43 -81.31 Orlando
ORD KORD 41.98 -87.90 Chicago O'Hare
DTW KDTW 42.21 -83.35 Detroit
MSP KMSP 44.88 -93.22 Minneapolis
DFW KDFW 32.90 -97.04 Dallas Fort Worth
IAH KIAH 29.98 -95.34 Houston Intercontinental
AUS KAUS 30.19 -97.67 Austin
DEN KDEN 39.86 -104.67 Denver
PHX KPHX 33.43 -112.01 Phoenix
LAS KLAS 36.08 -115.15 Las Vegas
LAX KLAX 33.94 -118.41 Los Angeles
SFO KSFO 37.62 -122.38 San Francisco
SEA KSEA 47.45 -122.31 Seattle
PDX KPDX 45.59 -122.60 Portland
SLC KSLC 40.79 -111.98 Salt Lake City
HNL PHNL 21.32 -157.92 Honolulu
ANC PANC 61.17 -150.00 Anchorage
YYZ CYYZ 43.68 -79.63 Toronto Pearson
YUL CYUL 45.47 -73.74 Montreal
YVR CYVR 49.19 -123.18 Vancouver
YYC CYYC 51.11 -114.02 Calgary
MEX MMMX 19.44 -99.07 Mexico City
DXB OMDB 25.25 55.36 Dubai
DOH OTHH 25.27 51.61 Doha
AUH OMAA 24.43 54.65 Abu Dhabi
DEL VIDP 28.56 77.10 Delhi
BOM VABB 19.09 72.87 Mumbai
SIN WSSS 1.36 103.99 Singapore Changi
HKG VHHH 22.31 113.91 Hong Kong
PEK ZBAA 40.08 116.59 Beijing Capital
PVG ZSPD 31.14 121.81 Shanghai Pudong
NRT RJAA 35.77 140.39 Tokyo Narita
HND RJTT 35.55 139.78 Tokyo Haneda
ICN RKSI 37.46 126.44 Seoul Incheon
BKK VTBS 13.69 100.75 Bangkok Suvarnabhumi
SYD YSSY -33.95 151.18 Sydney
MEL YMML -37.67 144.84 Melbourne
BNE YBBN -27.38 153.12 Brisbane
PER YPPH -31.94 115.97 Perth
AKL NZAA -37.01 174.79 Auckland
JNB FAOR -26.14 28.25 Johannesburg
CPT FACT -33.97 18.60 Cape Town
CAI HECA 30.12 31.41 Cairo
NBO HKJK -1.32 36.93 Nairobi
GRU SBGR -23.43 -46.47 Sao Paulo Guarulhos
EZE SAEZ -34.82 -58.54 Buenos Aires Ezeiza
SCL SCEL -33.39 -70.79 Santiago
BOG SKBO 4.70 -74.15 Bogota
LIM SPJC -12.02 -77.11 Lima`;
  const AP = new Map();
  for (const ln of AP_RAW.split('\n')) {
    const m = /^(\w{3}) (\w{4}) (-?[\d.]+) (-?[\d.]+) (.+)$/.exec(ln); if (!m) continue;
    const a = { iata: m[1], icao: m[2], lat: +m[3], lon: +m[4], name: m[5] + ' Airport (' + m[1] + '/' + m[2] + ')' };
    AP.set(a.iata, a); AP.set(a.icao, a);
  }

  const UNITS = {
    metric: { label: 'Metric: °C, km/h, mm', t: 'celsius', w: 'kmh', p: 'mm', tu: '°C', wu: 'km/h', pu: 'mm' },
    uk: { label: 'UK: °C, mph, mm', t: 'celsius', w: 'mph', p: 'mm', tu: '°C', wu: 'mph', pu: 'mm' },
    imperial: { label: 'US: °F, mph, in', t: 'fahrenheit', w: 'mph', p: 'inch', tu: '°F', wu: 'mph', pu: 'in' },
    knots: { label: 'Aviation/marine: °C, knots, mm', t: 'celsius', w: 'kn', p: 'mm', tu: '°C', wu: 'kn', pu: 'mm' },
  };
  const WMO = { 0: 'Clear sky', 1: 'Mainly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Rime fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Heavy freezing drizzle',
    61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Heavy freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains',
    80: 'Light showers', 81: 'Showers', 82: 'Violent showers', 85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, heavy hail' };
  const kindOf = c => c <= 1 ? 'clear' : c === 2 ? 'pc' : c === 3 ? 'cloud' : c <= 48 ? 'fog' : c <= 67 ? 'rain' : c <= 77 ? 'snow' : c <= 82 ? 'rain' : c <= 86 ? 'snow' : 'storm';
  const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const compass = d => d == null ? '' : COMPASS[Math.round(((d % 360) + 360) % 360 / 22.5) % 16];

  // ---- settings (kept inside the vault with the other settings)
  const defaults = () => {
    const tz = (Intl.DateTimeFormat().resolvedOptions().timeZone || '');
    return { host: CFG.hosts[0], geoHost: CFG.geoHosts[0], units: tz === 'Europe/London' ? 'uk' : tz.startsWith('America/') ? 'imperial' : 'metric', refreshMin: 30, places: [], last: null };
  };
  const cfg = () => {
    const c = Object.assign(defaults(), K.settings.weather || {});
    if (!CFG.hosts.includes(c.host)) c.host = CFG.hosts[0];
    if (!CFG.geoHosts.includes(c.geoHost)) c.geoHost = CFG.geoHosts[0];
    if (!UNITS[c.units]) c.units = 'metric';
    if (!Array.isArray(c.places)) c.places = [];
    return c;
  };
  const store = patch => { K.settings.weather = Object.assign(cfg(), patch); if (K.saveSettings) K.saveSettings(); };
  W.allowedHosts = () => ({ hosts: CFG.hosts.slice(), geoHosts: CFG.geoHosts.slice() });

  // ---- turning what the person typed into coordinates
  const RE_LL = /^(-?\d+(?:\.\d+)?)\s*[ ,;]\s*(-?\d+(?:\.\d+)?)$/;
  const RE_LOC = /^[A-Ra-r]{2}\d\d(?:[A-Xa-x]{2}(?:\d\d(?:[A-Xa-x]{2})?)?)?$/;
  W.resolveLocal = q => {                         // offline interpretations: coordinates, airport code, Maidenhead locator
    q = String(q || '').trim(); if (!q) return null;
    let m = RE_LL.exec(q);
    if (m) { const lat = +m[1], lon = +m[2]; if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return { name: lat.toFixed(3) + ', ' + lon.toFixed(3), lat, lon, kind: 'coordinates' }; return null; }
    if (/^[A-Za-z]{3,4}$/.test(q)) { const a = AP.get(q.toUpperCase()); if (a) return { name: a.name, lat: a.lat, lon: a.lon, kind: 'airport' }; }
    if (RE_LOC.test(q)) { try { const r = K.locator.fromLoc(q); return { name: 'Locator ' + q.toUpperCase(), lat: r.lat, lon: r.lon, kind: 'locator' }; } catch (e) { /* not a locator */ } }
    return null;
  };

  // ---- barometer: an outlook with no internet, from readings of any barometer typed in over a few hours
  // Sea level: p0 = p * (1 - 0.0065 h / (T + 0.0065 h + 273.15)) ^ -5.257, h in metres, T the air temperature (deg C).
  W.toSeaLevel = (p, altM, tC) => p * Math.pow(1 - 0.0065 * altM / (tC + 0.0065 * altM + 273.15), -5.257);
  W.BARO_UNITS = { hPa: 1, mmHg: 1.333224, inHg: 33.86389 };   // to hPa
  // Change over 3 hours (hPa) from the newest reading and the one closest to 3 hours before it (1 to 4 hours back),
  // scaled to 3 hours, in the Met Office's words: steady below 0.1, slowly 0.1-1.5, plain 1.6-3.5, quickly 3.6-6.0,
  // very rapidly above 6.0. trend is the Zambretti class: rising or falling from 1.6 hPa in 3 hours.
  W.tendency = rs => {
    if (rs.length < 2) return null;
    const last = rs[rs.length - 1], hrs = r => (last.t - r.t) / 3.6e6; let best = null;
    for (const r of rs) if (hrs(r) >= 1 && hrs(r) <= 4 && (!best || Math.abs(hrs(r) - 3) < Math.abs(hrs(best) - 3))) best = r;
    if (!best) return null;
    const c = Math.round((last.p - best.p) * 3 / hrs(best) * 10) / 10, a = Math.abs(c), dir = c > 0 ? 'rising' : 'falling';
    return { change3h: c, hours: hrs(best), words: a < 0.1 ? 'steady' : a <= 1.5 ? dir + ' slowly' : a <= 3.5 ? dir : a <= 6 ? dir + ' quickly' : dir + ' very rapidly', trend: a < 1.6 ? 'steady' : dir };
  };
  // Zambretti (Negretti & Zambra, 1915) in its linear form: Z from sea-level pressure for each trend, then a table of
  // 32 outlooks for about the next 12 hours. The disc's wind-direction and season corrections are not applied.
  const ZTEXT = ['Settled fine', 'Fine weather', 'Fine, becoming less settled', 'Fairly fine, showery later', 'Showery, becoming more unsettled', 'Unsettled, rain later',
    'Rain at times, worse later', 'Rain at times, becoming very unsettled', 'Very unsettled, rain', 'Settled fine', 'Fine weather', 'Fine, possibly showers', 'Fairly fine, showers likely',
    'Showery, bright intervals', 'Changeable, some rain', 'Unsettled, rain at times', 'Rain at frequent intervals', 'Very unsettled, rain', 'Stormy, much rain', 'Settled fine',
    'Fine weather', 'Becoming fine', 'Fairly fine, improving', 'Fairly fine, possibly showers early', 'Showery early, improving', 'Changeable, mending', 'Rather unsettled, clearing later',
    'Unsettled, probably improving', 'Unsettled, short fine intervals', 'Very unsettled, finer at times', 'Stormy, possibly improving', 'Stormy, much rain'];
  W.zambretti = (pSea, trend) => {
    const [a, b, lo, hi, plo, phi] = trend === 'falling' ? [127, 0.12, 1, 9, 985, 1050] : trend === 'rising' ? [185, 0.16, 20, 32, 947, 1030] : [144, 0.13, 10, 19, 960, 1033];
    const z = Math.min(hi, Math.max(lo, Math.round(a - b * pSea)));
    return { z, text: ZTEXT[z - 1], outside: pSea < plo || pSea > phi };
  };

  async function getJSON(url) {
    const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 12000);
    try {
      const r = await fetch(url, { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer', signal: ctl.signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json(); if (j && j.error) throw new Error(j.reason || 'provider error');
      return j;
    } catch (e) { throw new Error(e.name === 'AbortError' ? 'timed out' : (e.message === 'Failed to fetch' ? 'no connection, or this build does not allow that host' : e.message)); }
    finally { clearTimeout(to); }
  }
  W.geocode = async (q, c = cfg()) => {
    const p = new URLSearchParams({ name: q, count: '6', language: 'en', format: 'json' });
    const j = await getJSON(`https://${c.geoHost}/v1/search?${p}`);
    return (j.results || []).map(r => ({ name: [r.name, r.admin1, r.country_code || r.country].filter(Boolean).join(', '), lat: r.latitude, lon: r.longitude, kind: 'place' }));
  };
  W.forecastUrl = (pt, c = cfg()) => {
    const U = UNITS[c.units];
    const p = new URLSearchParams({
      latitude: pt.lat.toFixed(2), longitude: pt.lon.toFixed(2), timezone: 'auto', forecast_days: '7',
      temperature_unit: U.t, wind_speed_unit: U.w, precipitation_unit: U.p,
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day',
      hourly: 'temperature_2m,precipitation_probability,weather_code,is_day',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,sunrise,sunset,wind_speed_10m_max',
    });
    return `https://${c.host}/v1/forecast?${p}`;
  };
  W.forecast = async (pt, c = cfg()) => getJSON(W.forecastUrl(pt, c));

  // ---- icons
  function wxIcon(code, day, size) {
    const k = kindOf(code), A = '#f5a524';
    const S = (tag, a) => h('svg:' + tag, a);
    const sun = (cx, cy, r) => h('svg:g', { stroke: A, fill: 'none' }, S('circle', { cx, cy, r }), ...[...Array(8)].map((_, i) => { const a = i * Math.PI / 4; return S('line', { x1: cx + Math.cos(a) * (r + 3), y1: cy + Math.sin(a) * (r + 3), x2: cx + Math.cos(a) * (r + 6), y2: cy + Math.sin(a) * (r + 6) }); }));
    const moon = (x, y) => S('path', { d: 'M30 9A15 15 0 1 0 40 31 12 12 0 0 1 30 9z', stroke: '#9fb3c8', fill: 'none', transform: `translate(${x} ${y}) scale(.9)` });
    const cloud = (dx, dy) => S('path', { d: 'M14 36h20a7 7 0 0 0 .8-13.95A10 10 0 0 0 15.4 20.6 8 8 0 0 0 14 36z', transform: `translate(${dx} ${dy})`, fill: 'rgba(140,160,180,.18)' });
    const kids = [];
    if (k === 'clear') kids.push(day === 0 ? moon(0, 0) : sun(24, 24, 8));
    else if (k === 'pc') { kids.push(day === 0 ? moon(-8, -8) : sun(17, 16, 6), cloud(2, 4)); }
    else { kids.push(cloud(0, k === 'cloud' ? 0 : -4)); }
    if (k === 'fog') [30, 36, 42].forEach((y, i) => kids.push(S('line', { x1: 12 + i * 2, y1: y, x2: 36 - i * 2, y2: y })));
    if (k === 'rain') [16, 24, 32].forEach(x => kids.push(S('line', { x1: x, y1: 36, x2: x - 3, y2: 43, stroke: '#4aa3ff' })));
    if (k === 'snow') [16, 24, 32].forEach(x => kids.push(S('circle', { cx: x, cy: 40, r: 1.4, stroke: '#cfe8ff', fill: '#cfe8ff' })));
    if (k === 'storm') kids.push(S('path', { d: 'M25 30l-6 9h5l-2 7 8-10h-5z', stroke: A, fill: A }));
    return h('svg:svg', { viewBox: '0 0 48 48', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-label': WMO[code] || '' }, kids);
  }

  K.registerApp({
    id: 'weather', name: 'Weather', icon: 'cloud', single: true, desc: 'Forecast (needs internet), barometer outlook (offline)',
    open(args = {}) {
      const V = K.vaultFor(args);
      const win = K.openWindow({ title: 'Weather', icon: 'cloud', appId: 'weather', w: 700, h: 640, minW: 420 });
      let place = null, data = null, timer = null, busy = false;
      const q = h('input', { class: 'inp', placeholder: 'City, airport (LHR / EGLL), lat,lon or locator (IO94tg)', spellcheck: false, style: { flex: 1, minWidth: '180px' } });
      const status = h('div', { class: 'mut', style: { fontSize: '12px', margin: '6px 0' } });
      const cands = h('div', { class: 'wxcands' }), chips = h('div', { class: 'wxchips' }), out = h('div', { class: 'wxout' }), settingsBox = h('div');
      const note = () => { const c = cfg(); K.clear(status).append(`Nothing is sent until you press Get weather. It then sends coordinates (rounded to about 1 km) to ${c.host}` + '.'); };

      function drawChips() {
        const c = cfg(); K.clear(chips);
        c.places.forEach((p, i) => chips.append(h('span', { class: 'wxchip' }, h('button', { class: 'lnk', title: p.lat.toFixed(3) + ', ' + p.lon.toFixed(3), onclick: () => load(p) }, p.name),
          h('button', { class: 'lnk x', title: 'Remove', onclick: () => { const a = cfg().places.slice(); a.splice(i, 1); store({ places: a }); drawChips(); } }, '×'))));
      }
      function setError(msg) { K.clear(out).append(h('div', { class: 'bad', style: { padding: '10px 2px' } }, msg), h('div', { class: 'mut', style: { fontSize: '12px' } }, 'Weather needs internet access. Offline, you can still use the Locator and Clock apps.')); }

      async function go() {
        const text = q.value.trim(); if (!text || busy) return; K.clear(cands);
        const forceCity = /^city:/i.test(text), term = text.replace(/^city:/i, '').trim();
        const local = forceCity ? null : W.resolveLocal(term);
        if (local) { q.value = local.name; return load(local); }
        busy = true; K.clear(status).append('Searching places…'); let one = null;
        try {
          const r = await W.geocode(term);
          if (!r.length) K.clear(status).append(h('span', { class: 'warn' }, 'No place found for “' + term + '”. Try a bigger nearby town, an airport code, or lat,lon.'));
          else if (r.length === 1) one = r[0];
          else {
            K.clear(status).append('Pick a place:');
            cands.append(...r.map(p => h('button', { class: 'btn', onclick: () => { K.clear(cands); load(p); } }, p.name + '  (' + p.lat.toFixed(2) + ', ' + p.lon.toFixed(2) + ')')));
          }
        } catch (e) { K.clear(status).append(h('span', { class: 'bad' }, 'Place search failed: ' + e.message)); }
        finally { busy = false; }
        if (one) load(one);
      }

      async function load(p) {
        busy = true; place = p; K.clear(cands); q.value = p.name;
        const c = cfg(); K.clear(status).append(`Contacting ${c.host}…`);
        try {
          data = await W.forecast(p, c); store({ last: { name: p.name, lat: p.lat, lon: p.lon } });
          render(); K.clear(status).append(`Updated ${new Date(K.time.now()).toLocaleTimeString()} · source ${c.host} · ${p.name}`);
          schedule();
        } catch (e) { data = null; K.clear(status); setError('Could not get the forecast from ' + c.host + ': ' + e.message); }
        finally { busy = false; }
      }
      function schedule() { clearInterval(timer); const m = cfg().refreshMin; if (m > 0 && place) timer = setInterval(() => { if (!busy && place) load(place); }, m * 60000); }
      win.cleanup(() => clearInterval(timer));

      function render() {
        const c = cfg(), U = UNITS[c.units], d = data, cu = d.current || {}, hr = d.hourly || {}, dy = d.daily || {};
        const r0 = (v, n = 0) => v == null ? '–' : (+v).toFixed(n);
        const cur = h('div', { class: 'wxcur' }, h('div', { class: 'wxbig' }, wxIcon(cu.weather_code, cu.is_day, 72)),
          h('div', null, h('div', { class: 'wxtemp' }, r0(cu.temperature_2m) + U.tu), h('div', { class: 'wxcond' }, WMO[cu.weather_code] || 'Unknown'), h('div', { class: 'mut' }, 'Feels like ' + r0(cu.apparent_temperature) + U.tu)),
          h('div', { class: 'wxstats' },
            ...[['Wind', `${r0(cu.wind_speed_10m)} ${U.wu} ${compass(cu.wind_direction_10m)}`], ['Gusts', `${r0(cu.wind_gusts_10m)} ${U.wu}`], ['Humidity', r0(cu.relative_humidity_2m) + '%'], ['Pressure', r0(cu.pressure_msl) + ' hPa'], ['Cloud', r0(cu.cloud_cover) + '%'], ['Rain now', r0(cu.precipitation, 1) + ' ' + U.pu]]
              .map(([k, v]) => h('div', { class: 'lr' }, h('b', null, k), h('span', null, v)))));
        // next 24 h, every 3 h
        let i0 = Math.max(0, (hr.time || []).findIndex(t => t > cu.time) - 1); if (!(hr.time || []).length) i0 = 0;
        const hrs = h('div', { class: 'wxhours' });
        for (let i = i0; i < Math.min((hr.time || []).length, i0 + 25); i += 3) {
          hrs.append(h('div', { class: 'wxh' }, h('div', { class: 'mut' }, hr.time[i].slice(11, 16)), wxIcon(hr.weather_code[i], hr.is_day[i], 30), h('div', null, r0(hr.temperature_2m[i]) + '°'), h('div', { class: 'mut', style: { fontSize: '11px' } }, hr.precipitation_probability[i] != null ? hr.precipitation_probability[i] + '%' : '')));
        }
        const days = h('div', { class: 'wxdays' }, (dy.time || []).map((t, i) => h('div', { class: 'wxd' },
          h('b', null, i === 0 ? 'Today' : new Date(t + 'T12:00:00Z').toLocaleDateString([], { weekday: 'short', timeZone: 'UTC' })), wxIcon(dy.weather_code[i], 1, 28), h('span', { class: 'wxdc' }, WMO[dy.weather_code[i]] || ''),
          h('span', null, r0(dy.temperature_2m_max[i]) + '° / ' + r0(dy.temperature_2m_min[i]) + '°'), h('span', { class: 'mut' }, (dy.precipitation_probability_max[i] != null ? dy.precipitation_probability_max[i] + '% · ' : '') + r0(dy.precipitation_sum[i], 1) + ' ' + U.pu),
          h('span', { class: 'mut' }, '↑' + (dy.sunrise[i] || '').slice(11, 16) + ' ↓' + (dy.sunset[i] || '').slice(11, 16)))));
        K.clear(out).append(cur, h('h4', null, 'Next 24 hours'), hrs, h('h4', null, '7 days'), days,
          h('div', { class: 'row', style: { marginTop: '10px' } },
            h('button', { class: 'btn', onclick: () => load(place) }, 'Refresh'),
            h('button', { class: 'btn', onclick: savePlace }, '★ Save place'),
            h('button', { class: 'btn', onclick: snapshot }, 'Log to vault')));
      }
      function savePlace() {
        if (!place) return; const c = cfg(); if (c.places.some(p => p.name === place.name)) return K.ui.toast('Already saved', 'warn');
        store({ places: [...c.places, { name: place.name, lat: place.lat, lon: place.lon }].slice(-12) }); drawChips(); K.ui.toast('Place saved in your vault settings', 'ok');
      }
      async function snapshot() {
        if (!data || !place) return; if (!(await V.ensure())) return;
        const n = 'Logs/weather.csv', cu = data.current, U = UNITS[cfg().units];
        let t = V.has(n) ? K.unutf8((await V.get(n)).bytes) : 'time_utc,place,lat,lon,temp,unit,wind,wind_unit,gust,pressure_hpa,humidity_pct,condition\n';
        const esc = s => '"' + String(s).replace(/"/g, '""') + '"';
        t += [new Date(K.time.now()).toISOString(), esc(place.name), place.lat.toFixed(4), place.lon.toFixed(4), cu.temperature_2m, U.tu, cu.wind_speed_10m, U.wu, cu.wind_gusts_10m, cu.pressure_msl, cu.relative_humidity_2m, esc(WMO[cu.weather_code] || '')].join(',') + '\n';
        await V.put(n, K.utf8(t), 'text/csv'); K.ui.toast('Logged to ' + n, 'ok');
      }

      function drawSettings() {
        const c = cfg(), dl = 'wxhosts' + Math.random().toString(36).slice(2, 6), dg = 'wxgeo' + Math.random().toString(36).slice(2, 6);
        const hostIn = h('input', { class: 'inp mono', value: c.host, list: dl, spellcheck: false }), geoIn = h('input', { class: 'inp mono', value: c.geoHost, list: dg, spellcheck: false });
        const msg = h('div', { class: 'mut', style: { fontSize: '12px' } });
        const apply = () => {
          const hv = hostIn.value.trim().toLowerCase(), gv = geoIn.value.trim().toLowerCase();
          if (!CFG.hosts.includes(hv) || !CFG.geoHosts.includes(gv)) { K.clear(msg).append(h('span', { class: 'bad' }, 'This build only allows: ' + CFG.hosts.join(', ') + ' (forecast) and ' + CFG.geoHosts.join(', ') + ' (places). To use another host, rebuild with --weather-host=HOST --geo-host=HOST; the signed Content-Security-Policy decides what the page may contact.')); return; }
          store({ host: hv, geoHost: gv }); K.clear(msg).append(h('span', { class: 'ok' }, 'Saved')); note();
        };
        const units = h('select', { class: 'inp', style: { width: 'auto' }, onchange: e => { store({ units: e.target.value }); if (place && data) load(place); } }, Object.entries(UNITS).map(([k, u]) => h('option', { value: k, selected: k === c.units }, u.label)));
        const ref = h('select', { class: 'inp', style: { width: 'auto' }, onchange: e => { store({ refreshMin: +e.target.value }); schedule(); } }, [[0, 'Manual only'], [15, 'Every 15 min'], [30, 'Every 30 min'], [60, 'Every hour']].map(([v, l]) => h('option', { value: v, selected: v === c.refreshMin }, l)));
        K.clear(settingsBox).append(h('details', { class: 'wxset' }, h('summary', null, 'Settings'),
          h('div', { class: 'locgrid', style: { marginTop: '8px' } },
            h('label', null, 'Forecast host', hostIn), h('label', null, 'Place-search host', geoIn),
            h('label', null, 'Units', units), h('label', null, 'Auto-refresh (after first fetch)', ref)),
          h('datalist', { id: dl }, CFG.hosts.map(x => h('option', { value: x }))), h('datalist', { id: dg }, CFG.geoHosts.map(x => h('option', { value: x }))),
          h('div', { class: 'row', style: { marginTop: '8px' } }, h('button', { class: 'btn', onclick: apply }, 'Apply hosts'), msg),
          h('div', { class: 'mut', style: { fontSize: '12px', marginTop: '8px' } }, 'Default provider: Open-Meteo (free, no account or key). Place names, airport codes and lat,lon work; airport codes and coordinates resolve offline, only the forecast itself needs internet. Prefix a word with “city:” to force a city search (for example city:man).')));
      }

      // ---------------------------------------------------------------- barometer (offline)
      const BARO = 'Logs/pressure.csv', baroBox = h('div');
      async function readings() {
        if (V.state !== 'open' || !V.has(BARO)) return [];
        return K.unutf8((await V.get(BARO)).bytes).split('\n').slice(1).map(l => l.split(',')).filter(x => x.length >= 6 && isFinite(+x[5]) && !isNaN(Date.parse(x[0])))
          .map(x => ({ t: Date.parse(x[0]), p: +x[5], asRead: x[1] + ' ' + x[2] })).sort((x, y) => x.t - y.t);
      }
      async function drawBaro() {
        const c = cfg(), b = Object.assign({ unit: 'hPa', sea: false, alt: '', temp: '' }, c.baro);
        const pIn = h('input', { class: 'inp mono', type: 'number', step: 'any', placeholder: 'Reading', style: { width: '110px' } });
        const unit = h('select', { class: 'inp', style: { width: 'auto' } }, Object.keys(W.BARO_UNITS).map(u => h('option', { value: u, selected: u === b.unit }, u)));
        const kind = h('select', { class: 'inp', style: { width: 'auto' } }, h('option', { value: 'station', selected: !b.sea }, 'as read (not adjusted)'), h('option', { value: 'sea', selected: b.sea }, 'already set to sea level'));
        const alt = h('input', { class: 'inp mono', type: 'number', step: 'any', placeholder: 'Altitude m', value: b.alt, style: { width: '110px' } });
        const temp = h('input', { class: 'inp mono', type: 'number', step: 'any', placeholder: 'Air °C (15)', value: b.temp, style: { width: '100px' } });
        const altRow = h('span', { class: 'row', style: { gap: '6px' } }, alt, temp, h('button', { class: 'btn', title: 'Altitude from the Locator app', onclick: () => { const f = K.lastFix; if (f && f.alt != null) alt.value = Math.round(f.alt); else K.ui.toast('The Locator has no altitude yet. Type it, for example from a map.', 'warn'); } }, 'From Locator'));
        const showAlt = () => { altRow.style.display = kind.value === 'station' ? '' : 'none'; };
        kind.onchange = showAlt; showAlt();
        const msg = h('div', { style: { margin: '6px 0' } }), list = h('div', { class: 'mut', style: { fontSize: '12px' } });
        async function add() {
          const v = +pIn.value, u = unit.value, sea = kind.value === 'sea', A = +alt.value, T = temp.value === '' ? 15 : +temp.value;
          const hpa = v * W.BARO_UNITS[u];
          if (!(hpa > 500 && hpa < 1100)) return K.clear(msg).append(h('span', { class: 'bad' }, 'That reading is not a plausible air pressure in ' + u + '.'));
          if (!sea && (alt.value === '' || !(A > -500 && A < 6000))) return K.clear(msg).append(h('span', { class: 'bad' }, 'Enter the altitude where the barometer is, in metres, so the reading can be turned into sea-level pressure.'));
          if (!(T > -60 && T < 60)) return K.clear(msg).append(h('span', { class: 'bad' }, 'Enter the air temperature in °C, or leave it empty for 15 °C.'));
          if (!(await V.ensure())) return;
          const p0 = sea ? hpa : W.toSeaLevel(hpa, A, T);
          let t = V.has(BARO) ? K.unutf8((await V.get(BARO)).bytes) : 'time_utc,reading,unit,adjusted,altitude_m,sea_level_hpa\n';
          t += [new Date(K.time.now()).toISOString(), v, u, sea ? 'sea' : 'station', sea ? '' : A, p0.toFixed(1)].join(',') + '\n';
          await V.put(BARO, K.utf8(t), 'text/csv');
          store({ baro: { unit: u, sea, alt: alt.value, temp: temp.value } }); drawBaro();
        }
        const rs = await readings(), tn = W.tendency(rs), last = rs[rs.length - 1];
        if (!last && V.state !== 'open') msg.append(h('span', { class: 'mut' }, 'Readings are kept in the vault. Unlock it, or add a reading, to see the trend.'));
        else if (!last) msg.append(h('span', { class: 'mut' }, 'No readings yet. Read the barometer now, then again every hour or so: the trend over 3 hours is what tells you most.'));
        else {
          msg.append(h('div', null, h('b', null, 'Sea-level pressure ' + last.p.toFixed(1) + ' hPa'), ', ' + new Date(last.t).toLocaleString()));
          if (!tn) msg.append(h('div', { class: 'mut' }, 'Trend and outlook need a reading from 1 to 4 hours before the newest one.'));
          else {
            const z = W.zambretti(last.p, tn.trend);
            msg.append(...[h('div', null, `Last 3 hours: ${tn.change3h > 0 ? '+' : ''}${tn.change3h.toFixed(1)} hPa, ${tn.words}` + (Math.abs(tn.hours - 3) > 0.25 ? ` (from ${tn.hours.toFixed(1)} hours of readings)` : '')),
              h('div', { style: { fontSize: '16px', margin: '4px 0' } }, 'Outlook, next 12 hours: ', h('b', null, z.text)),
              tn.change3h <= -3.6 ? h('div', { class: 'bad' }, 'A fall this fast usually comes before strong wind and rain within hours.') : null,
              z.outside ? h('div', { class: 'warn' }, 'This pressure is outside the range the method was made for, so the outlook is less reliable.') : null].filter(Boolean));   // append() would print a null as the text "null"
          }
          list.append('Recent: ' + rs.slice(-6).reverse().map(r => new Date(r.t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) + ' ' + r.p.toFixed(1)).join(' · ') + ` (hPa at sea level; all readings in ${BARO})`);
        }
        K.clear(baroBox).append(h('h4', null, 'Barometer (no internet)'),
          h('div', { class: 'row', style: { flexWrap: 'wrap', gap: '6px' } }, pIn, unit, kind, altRow, h('button', { class: 'btn pri', onclick: add }, 'Add reading')),
          msg, list,
          h('div', { class: 'mut', style: { fontSize: '11px', marginTop: '6px' } }, 'The outlook is the Zambretti method (1915): a rough guide for the next 12 hours, best in temperate mid-latitudes. It ignores wind direction and season. The trend words follow the Met Office scale.'));
      }

      const fromBrowser = () => {
        if (!navigator.geolocation) return K.ui.toast('Geolocation is not available here', 'bad');
        K.clear(status).append('Asking the browser for your position…');
        navigator.geolocation.getCurrentPosition(p => load({ name: 'My location', lat: p.coords.latitude, lon: p.coords.longitude, kind: 'device' }), e => K.clear(status).append(h('span', { class: 'warn' }, 'Location: ' + e.message)), { timeout: 20000, maximumAge: 600000 });
      };
      const fromLocator = () => {
        const f = K.lastFix; if (!f) return K.ui.toast('No position in the Locator yet. Open Locator and use GPS, browser location or type a locator.', 'warn');
        load({ name: 'Locator position ' + K.locator.toLoc(f.lat, f.lon, 3), lat: f.lat, lon: f.lon, kind: 'locator' });
      };
      q.addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
      win.body.append(h('div', { class: 'locbody' },
        h('div', { class: 'row', style: { flexWrap: 'wrap' } }, q, h('button', { class: 'btn pri', onclick: go }, 'Get weather'),
          h('button', { class: 'btn', onclick: fromBrowser, title: 'Browser location' }, K.icon('pin', 15), 'My location'),
          h('button', { class: 'btn', onclick: fromLocator, title: 'Latest position from the Locator app (GPS or typed)' }, 'From Locator')),
        status, cands, chips, out, settingsBox, baroBox,
        h('div', { class: 'mut', style: { fontSize: '11px', marginTop: '10px' } }, 'Weather data by Open-Meteo.com (CC BY 4.0). Free API: non-commercial use only.')));
      drawChips(); drawSettings(); note(); drawBaro();
      if (cfg().last) q.value = cfg().last.name;
      K.clear(out).append(h('div', { class: 'mut', style: { padding: '14px 2px' } }, 'Type a place and press Get weather. The last place you used is remembered in your vault settings.'));
      return win;
    },
  });
})();
