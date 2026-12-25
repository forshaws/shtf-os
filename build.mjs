#!/usr/bin/env node
// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
// SHTF OS build: inlines modules into ONE html file, hashes each module, signs the
// manifest (Ed25519) and emits a CSP that whitelists exactly those script hashes.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const rd = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const TEST = process.argv.includes('--test');
const PACK = process.argv.includes('--pack');   // one gzip stream for css + modules, 7-bit text encoding
const cfg = JSON.parse(rd('config.json'));
const sha = s => crypto.createHash('sha256').update(s, 'utf8').digest();

// ---- signing key (generate once; keep keys/ private and backed up) ----
const keyPath = path.join(root, 'keys', 'signing.pem');
fs.mkdirSync(path.dirname(keyPath), { recursive: true });
if (!fs.existsSync(keyPath)) {
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(keyPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  console.log('generated new signing key at keys/signing.pem');
}
const priv = crypto.createPrivateKey(fs.readFileSync(keyPath));
const pubRaw = Buffer.from(crypto.createPublicKey(priv).export({ format: 'jwk' }).x, 'base64url');
const PUB_B64 = pubRaw.toString('base64');

const NET = process.argv.includes('--net');   // variant allowing ws:/wss: to ANY host (LAN gateways, devices)
// ---- weather hosts (CSP only allows these; add more at build time with --weather-host=HOST --geo-host=HOST) ----
const flag = n => process.argv.filter(a => a.startsWith('--' + n + '=')).map(a => a.slice(n.length + 3).trim().toLowerCase());
const hostOk = x => /^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(x) && x.includes('.');
const weather = { hosts: [...new Set([...(cfg.weather?.hosts || []), ...flag('weather-host')])], geoHosts: [...new Set([...(cfg.weather?.geoHosts || []), ...flag('geo-host')])] };
for (const x of [...weather.hosts, ...weather.geoHosts]) if (!hostOk(x)) { console.error('bad weather host: ' + x); process.exit(1); }
const weatherOrigins = [...weather.hosts, ...weather.geoHosts].map(x => 'https://' + x);

// ---- APRS-IS servers (WebSocket; CSP only allows these; add with --aprs-server=wss://HOST:PORT) ----
const aprsServers = [...new Set([...(cfg.aprs?.servers || []), ...process.argv.filter(a => a.startsWith('--aprs-server=')).map(a => a.slice(14).trim())])];
for (const u of aprsServers) { let x; try { x = new URL(u); } catch (e) { x = null; } if (!x || !/^wss?:$/.test(x.protocol) || !x.hostname) { console.error('bad aprs server (need ws:// or wss://host:port): ' + u); process.exit(1); } }
const aprs = { servers: aprsServers, net: NET };
const aprsOrigins = aprsServers.map(u => new URL(u).protocol + '//' + new URL(u).host);

// ---- example BASIC programs (embedded in the signed BASIC module) ----
const examples = {};
for (const p of cfg.examples || []) { const n = path.basename(p); if (!/^[A-Za-z0-9_.-]+\.bas$/.test(n) || examples[n] !== undefined) { console.error('bad example name: ' + p); process.exit(1); } examples[n] = rd(p); }

// ---- sources ----
const sub = s => s
  .replaceAll('__EXAMPLES__', () => JSON.stringify(examples))
  .replaceAll('__VERSION__', cfg.version)
  .replaceAll('__TIME_SOURCES__', JSON.stringify(cfg.timeSources))
  .replaceAll('__WEATHER__', JSON.stringify(weather))
  .replaceAll('__APRS__', JSON.stringify(aprs))
  .replaceAll('__COPYRIGHT__', cfg.copyright)
  .replaceAll('__AUTHOR__', cfg.author);
const mods = {};
const order = [...cfg.modules];
for (const m of order) mods[m] = sub(rd(`src/${m}.js`));
if (TEST) { mods.testhooks = sub(rd('test/testhooks.js')); order.push('testhooks'); }
const boot = sub(rd('src/boot.js')).replaceAll('__PUBKEY__', PUB_B64);
const css = rd('src/style.css');

// ---- lint: things that must never appear in the shipped code ----
const bad = [
  [/\.(innerHTML|outerHTML)\s*=[^=]/, 'assignment to innerHTML/outerHTML'],
  [/insertAdjacentHTML/, 'insertAdjacentHTML'], [/document\.write/, 'document.write'],
  [/\beval\s*\(/, 'eval('], [/new\s+Function/, 'new Function'], [/importScripts/, 'importScripts'],
  [/<\/script/i, 'closing script tag'], [/<!--/, 'html comment opener'],
];
for (const [name, src] of [...Object.entries(mods), ['boot', boot]]) {
  for (const [re, why] of bad) if (re.test(src)) { console.error(`LINT FAIL in ${name}: ${why}`); process.exit(1); }
}

// ---- CSP ----
const b64h = s => `'sha256-${sha(s).toString('base64')}'`;
const scriptSrc = [boot, ...order.map(m => mods[m])].map(b64h).join(' ');
const connect = [...new Set([...cfg.timeSources.map(s => new URL(s.url).origin), ...(cfg.connect || []), ...weatherOrigins, ...aprsOrigins, ...(NET ? ['ws:', 'wss:'] : [])])].join(' ') || "'none'";
const csp = [
  "default-src 'none'", `script-src ${scriptSrc}`, "style-src 'unsafe-inline'",
  "img-src data: blob:", "media-src blob:", `connect-src ${connect}`,
  "frame-src about: data:", "form-action 'none'", "base-uri 'none'", "object-src 'none'",
].join('; ');

// ---- manifest ----
const hashes = { boot: sha(boot).toString('hex'), css: sha(css).toString('hex') };
for (const m of order) hashes[m] = sha(mods[m]).toString('hex');
const manifest = JSON.stringify({
  name: cfg.name, version: cfg.version, built: cfg.built, order, hashes, csp: sha(csp).toString('hex'),
  timeSources: cfg.timeSources.map(s => new URL(s.url).origin),
  weather: weatherOrigins,
  aprs: aprsOrigins,
  author: cfg.author, copyright: cfg.copyright, license: cfg.license,
});
const sig = crypto.sign(null, Buffer.from(manifest, 'utf8'), priv).toString('base64');
const fingerprint = sha(manifest).toString('hex');

// ---- packed variant: css + modules in one gzip stream, written as 7-bit text ----
// 7 bits per character; the three values that cannot appear raw inside a script element
// (NUL, CR, '<') are sent as one character in U+0100..U+0282 together with the next 7 bits.
const ESC = [0, 13, 60];
function to7(buf) {
  const g = [];
  let acc = 0, bits = 0;
  for (const b of buf) { acc = (acc << 8) | b; bits += 8; while (bits >= 7) { bits -= 7; g.push((acc >> bits) & 127); } acc &= (1 << bits) - 1; }
  if (bits) g.push((acc << (7 - bits)) & 127);
  let out = '';
  for (let i = 0; i < g.length; i++) {
    const e = ESC.indexOf(g[i]);
    if (e < 0) out += String.fromCharCode(g[i]);
    else if (i + 1 < g.length) out += String.fromCharCode(256 + e * 128 + g[++i]);
    else out += String.fromCharCode(256 + 384 + e);
  }
  return out;
}
function packScript() {
  const parts = [['css', css], ...order.map(m => [m, mods[m]])];
  const gz = zlib.gzipSync(Buffer.from(parts.map(p => p[1]).join(''), 'utf8'), { level: 9, memLevel: 9 });
  const len = JSON.stringify(parts.map(([id, t]) => [id, t.length]));   // UTF-16 lengths, as boot.js slices them
  return `<script type="text/plain" id="pack" data-n="${gz.length}" data-len='${len}'>${to7(gz)}</script>`;
}

// ---- assemble ----
const html =
`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="author" content="${cfg.author}">
<meta name="copyright" content="${cfg.copyright}. ${cfg.license}.">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${cfg.name}</title>
<!-- ${cfg.name} ${cfg.version}  ${cfg.copyright}. ${cfg.license}. Written by ${cfg.author}. -->
<style id="css">${PACK ? '' : css}</style></head>
<body><div id="boot"></div><div id="os" hidden></div><div id="printroot"></div>
<script type="application/json" id="manifest">${manifest}</script>
<script type="text/plain" id="manifest-sig">${sig}</script>
${PACK ? packScript() : order.map(m => `<script type="text/plain" data-mod="${m}">${mods[m]}</script>`).join('\n')}
<script id="bootjs">${boot}</script>
</body></html>
`;
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist/shtf-os' + (NET && !TEST ? '-net' : '') + (PACK ? '-packed' : '') + (TEST ? '.test' : '') + '.html');
fs.writeFileSync(out, html);
const fileHash = crypto.createHash('sha256').update(html).digest('hex');
if (!TEST) fs.appendFileSync(path.join(root, 'dist/shtf-os.sha256'),
  `${fileHash}  ${path.basename(out)}\nbundle-fingerprint  ${fingerprint}  (${path.basename(out)})\npublisher-key       ${PUB_B64}\n`);
console.log(`${path.relative(root, out)}  ${(html.length / 1024).toFixed(0)} KiB`);
console.log('bundle fingerprint:', fingerprint.slice(0, 32).replace(/(.{4})/g, '$1 ').trim());
console.log('file sha256       :', fileHash);
