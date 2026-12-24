# APRS receive: Mic-E decoding, AX.25 and KISS framing, the Bell 202 demodulator under noise, a recording made by
# Dire Wolf, and the Receive tab end to end (recording from the vault and a fake microphone).
# Run from the shtf-os repo root after: node build.mjs --test      Needs: playwright, google-chrome
# MICE below: 41 Mic-E packets from a random encoder written to APRS 1.01 chapter 10, each decoded by the aprslib
# package (0.7.2) for the expected latitude, longitude, speed (km/h), course, altitude and comment.
# test/aprs/direwolf-3.wav: Dire Wolf 1.7 "gen_packets -r 11025" of the three packets in DW_PACKETS (atest decodes 3/3).
# gen_packets keeps each line's LF in the payload, as some radios do with CR; the app drops it.
# If Dire Wolf's gen_packets and atest are installed, its standard 100-packet noise test is also run (flat at 44.1 and
# 48 kHz, and through a 750 us de-emphasis as from an FM receiver's speaker) and the decoder must come within 6 packets
# of atest on the same file; otherwise that part is skipped.
import array, asyncio, base64, json, math, os, pathlib, shutil, subprocess, tempfile, wave
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = 'file://' + str(ROOT / 'dist/shtf-os.test.html')
DW_WAV = ROOT / 'test/aprs/direwolf-3.wav'
DW_PACKETS = ['EK1TST-9>TPQP87,WIDE1-1*,WIDE2-1:`H:n dV>/">q}SHTF Mic-E',
              'EK1TST>APZSHT,WIDE1-1*,WIDE2-1::EK1ABC   :SHTF radio test{12',
              'EK1TST-1>APRS,WIDE2-1:!4011.23N/04431.03E-House 145.500']
MICE = json.loads(r'''[["N0CALL>RXQ1RQ,WIDE1-1:`5AK^X4>/hello",-28.186833333,-125.6245,1233.432,24,null,"hello"],["N0CALL>QSQTW7,WIDE1-1:`K4a1v/>/\":Q}hello",13.246166667,147.4115,405.588,19,604,"hello"],["N0CALL>VXT9SY,WIDE1-1:`K+aGD:>/",-68.823166667,-147.2615,803.768,30,null,""],["N0CALL>RPUT01,WIDE1-1:`9Of\"<{>/\"gN}",20.900166667,29.862333333,116.676,295,4696,""],["N0CALL>WVQRPU,WIDE1-1:`[`B)YL>/SHTF test",76.200833333,-163.139666667,251.872,148,null,"SHTF test"],["N0CALL>VQP91Y,WIDE1-1:``RMalx>/hello",-61.153166667,-68.908166667,1292.696,92,null,"hello"],["N0CALL>VTR467,WIDE1-1:`h/!Ub:>/hello",-64.411166667,76.3175,1068.604,30,null,"hello"],["N0CALL>RXUQ8T,WIDE1-1:`6[*<(B>/\"gN}hello",28.864,-26.052333333,594.492,238,4696,"hello"],["N0CALL>SRP2R4,WIDE1-1:`qS\"cO4>/\":/}SHTF test",-32.037333333,105.917666667,1324.18,124,570,"SHTF test"],["N0CALL>PPT68X,WIDE1-1:`T/ IwK>/",-0.781333333,-56.317333333,850.068,147,null,""],["N0CALL>PQUTUV,WIDE1-1:`0<l?\u001ci>/\"^j}",1.909333333,-120.546666667,648.2,77,3905,""],["N0CALL>WSUUSY,WIDE1-1:`OV=U(y>/\"O$}SHTF test",73.923166667,-151.972166667,1057.492,293,2470,"SHTF test"],["N0CALL>RSU8RY,WIDE1-1:`w'jJb?>/\";4}hello",-23.9715,-1.196333333,864.884,35,666,"hello"],["N0CALL>SQSQVP,WIDE1-1:`T:jfoW>/\"N]}hello",31.526666667,-156.513,1385.296,359,2436,"hello"],["N0CALL>STSYV2,WIDE1-1:`C+G?N'>/\"\\A}",34.660333333,139.257166667,657.46,11,3682,""],["N0CALL>QWTTXS,WIDE1-1:`x,,2;K>/hello",17.747166667,-2.269333333,412.996,147,null,"hello"],["N0CALL>QWR6X8,WIDE1-1:`=B6$0q>/\"[5}SHTF test",-17.448,133.637666667,151.864,85,3579,"SHTF test"],["N0CALL>SUS2WT,WIDE1-1:`:B H\u001em>/\"Kn}hello",-35.545666667,-130.634,814.88,281,2180,"hello"],["N0CALL>RYQT1T,WIDE1-1:`GY\u001f3Xi>/",29.235666667,-43.017166667,437.072,77,null,""],["N0CALL>TRU32Q,WIDE1-1:`{TfM[\u001d>/\"C3}hello",-42.886833333,-95.945666667,918.592,301,1393,"hello"],["N0CALL>WYR07P,WIDE1-1:`9ajAo(>/\"eg}",-79.345,-29.163,700.056,312,4539,""],["N0CALL>SPRXW4,WIDE1-1:`{>G[3?>/\"7\\}SHTF test",30.479,5.573833333,1170.464,335,342,"SHTF test"],["N0CALL>TWSY5X,WIDE1-1:`BG=Dn\u001d>/\"<+}SHTF test",47.659666667,-38.722166667,755.616,201,748,"SHTF test"],["N0CALL>QUU5WU,WIDE1-1:`'/(1<5>/hello",-15.929166667,-111.318666667,394.476,225,null,"hello"],["N0CALL>QVPVYX,WIDE1-1:`G[oV\u001ci>/hello",16.116333333,-143.063833333,1074.16,77,null,"hello"],["N0CALL>QXQQXX,WIDE1-1:`R@\u001f13*>/SHTF test",18.198,-154.6005,392.624,314,null,"SHTF test"],["N0CALL>SYS83S,WIDE1-1:`RRSA2F>/hello",-39.638833333,-54.909166667,688.944,242,null,"hello"],["N0CALL>WXUS7X,WIDE1-1:`(*2MOW>/",78.896333333,-12.237,916.74,159,null,""],["N0CALL>SYUV87,WIDE1-1:`r8bM\u001fR>/",39.947833333,86.478333333,907.48,354,null,""],["N0CALL>WRPY46,WIDE1-1:`&&\u001e+\u001fQ>/SHTF test",72.157666667,10.167,277.8,353,null,"SHTF test"],["N0CALL>SRQ834,WIDE1-1:`O5:%=T>/\"J<}",-32.305666667,51.421666667,172.236,356,2039,""],["N0CALL>RSP53R,WIDE1-1:`\u007fH?SFU>/SHTF test",-23.088666667,-99.739166667,1026.008,257,null,"SHTF test"],["N0CALL>TYUPU1,WIDE1-1:`f8V/w2>/",49.841833333,174.476333333,368.548,122,null,""],["N0CALL>PRTY3S,WIDE1-1:`OV(\u001ev*>/\"Kv}hello",2.822166667,-51.968666667,53.708,14,2188,"hello"],["N0CALL>TYP101,WIDE1-1:`AMf?28>/\"R8}",-49.016833333,37.829,651.904,228,2763,""],["N0CALL>TTT35V,WIDE1-1:`~,q0'd>/\"E2}SHTF test",-44.726,-98.280833333,372.252,172,1574,"SHTF test"],["N0CALL>WWSX39,WIDE1-1:`CD>\u001c(I>/SHTF test",77.639833333,39.672333333,1.852,245,null,"SHTF test"],["N0CALL>VPT89R,WIDE1-1:`D^9dm\u001e>/hello",-60.815333333,-40.104833333,1348.256,102,null,"hello"],["N0CALL>TVQU7P,WIDE1-1:`X+Zex\u001e>/\"\\M}SHTF test",46.261666667,-60.260333333,1368.628,202,3694,"SHTF test"],["N0CALL>WQRY25,WIDE1-1:`lP|-D]>/SHTF test",71.4875,80.882666667,322.248,65,null,"SHTF test"],["N0CALL>TPQP87,WIDE1-1:`H:n\u001c\u001c\u001c>/\">q}Yerevan",40.181166667,44.513666667,0.0,0,1000,"Yerevan"]]''')
OK = []; BAD = []
W = '.win:has(input[placeholder^="Your callsign"])'   # the APRS window (the vault window is open too)
def chk(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  ' + str(extra)[:400]))

# decode a byte array of audio with the app's own demodulator; returns the TNC2 lines
DECODE = '''async (b64) => { const A = __K.aprs, bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const ac = new AudioContext(), au = await ac.decodeAudioData(u.buffer); ac.close(); const out = [];
  A.demod(au.sampleRate, f => out.push(A.unax25(f)))(au.getChannelData(0)); return out; }'''
# 40 different packets from the app's own modulator, white noise of the given level (seeded, so the run is repeatable),
# optionally through a 750 us de-emphasis filter as from an FM receiver's speaker output
NOISE = '''([rate, sigma, deemph, gain]) => { const A = __K.aprs; let seed = 1; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  const g = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const parts = []; for (let i = 0; i < 40; i++) parts.push(A.audio('EK1TST-' + (i % 15 + 1), '>noise test ' + i + ' ' + 'x'.repeat(i % 20), { rate, delayMs: 200, path: 'WIDE1-1' }).samples);
  const len = parts.reduce((a, p) => a + p.length, 0), s = new Float32Array(len); let o = 0; for (const p of parts) { s.set(p, o); o += p.length; }
  let y = 0; const a = Math.exp(-1 / (rate * 750e-6));
  for (let i = 0; i < len; i++) { let v = s[i]; if (deemph) { y = a * y + (1 - a) * v; v = y * 3; } s[i] = gain * (v + sigma * g()); }
  const got = new Set(); A.demod(rate, f => got.add(A.unax25(f)))(s); return got.size; }'''

def deemphasise(src, dst):
    w = wave.open(src); rate = w.getframerate(); x = array.array('h', w.readframes(w.getnframes())); w.close()
    a = math.exp(-1 / (rate * 750e-6)); y = 0.0; ys = []
    for v in x: y = a * y + (1 - a) * v; ys.append(y)
    g = 30000 / max(abs(v) for v in ys); o = wave.open(dst, 'wb'); o.setnchannels(1); o.setsampwidth(2); o.setframerate(rate)
    o.writeframes(array.array('h', (int(v * g) for v in ys)).tobytes()); o.close()

async def boot(p, args=()):
    b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', *args])
    pg = await b.new_page(viewport={'width': 1280, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.add_init_script('window.showSaveFilePicker=undefined;window.showOpenFilePicker=undefined;'
                             'window.__stops=0;const st=MediaStreamTrack.prototype.stop;MediaStreamTrack.prototype.stop=function(){window.__stops++;return st.call(this)};')
    await pg.goto(URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
    return b, pg, errs

async def open_rx(pg):
    await pg.evaluate("async () => { await __K.vault.create('pass-rx-pass-rx', 'rx.shtfvault'); }"); await pg.wait_for_timeout(300)
    await pg.evaluate("__K.launch('aprs',{})"); await pg.wait_for_selector('input[placeholder^="Your callsign"]')
    await pg.fill('input[placeholder^="Your callsign"]', 'EK1ABC')
    await pg.click(W + ' button:has-text("Receive (radio)")')

async def heard(pg):
    return await pg.evaluate("(w) => [...document.querySelectorAll(w + ' table.tbl tbody tr')].filter(r => r.offsetParent).map(r => [...r.cells].map(c => c.innerText))", W)

async def main():
    async with async_playwright() as p:
        b, pg, errs = await boot(p)
        # ---------------- Mic-E against aprslib
        got = await pg.evaluate('''(vs) => vs.map(([pkt]) => { const r = __K.aprs.parse(pkt); return [r.kind, r.lat, r.lon, r.speedKn, r.course, r.alt, r.comment, r.info]; })''', MICE)
        bad = []
        for v, r in zip(MICE, got):
            pkt, lat, lon, kmh, crs, alt, com = v
            ok = r[0] == 'position' and abs(r[1] - lat) < 1e-6 and abs(r[2] - lon) < 1e-6 and abs(r[3] * 1.852 - (kmh or 0)) < 0.01                 and (crs is None or r[4] == crs) and ((alt is None and r[5] is None) or (alt is not None and r[5] is not None and abs(r[5] - alt) < 0.01)) and r[6].strip() == com.strip()
            if not ok: bad.append((pkt, r, v))
        chk(f'Mic-E: {len(MICE)} packets match aprslib (position, speed, course, altitude, comment)', not bad, bad[:2])
        r = await pg.evaluate('''() => { const A = __K.aprs; return [A.parse('N0CALL>APRS:`H:n dV>/').kind, A.parse("N0CALL>TPQP8:'H:n dV>/").kind, A.parse('N0CALL>TPQP87:`H:n').kind]; }''')
        chk('Mic-E: a destination that is not Mic-E, or a short field, is not decoded as a position', r == ['mic-e', 'mic-e', 'unknown'] or (r[0] == 'mic-e' and r[1] == 'mic-e' and r[2] != 'position'), r)
        # ---------------- AX.25 and KISS framing
        r = await pg.evaluate('''() => { const A = __K.aprs, o = {};
          const f = A.ax25('EK1TST-9', ':EK1ABC   :hi{3', 'WIDE1-1,WIDE2-1'), body = f.slice(0, f.length - 2);
          o.plain = A.unax25(body);
          const rep = body.slice(); rep[20] |= 0x80; o.rep1 = A.unax25(rep); rep[27] |= 0x80; o.rep2 = A.unax25(rep);
          const notui = body.slice(); notui[28] = 0x13; o.notui = A.unax25(notui);
          o.trunc = A.unax25(body.slice(0, 10));
          const frames = [], feed = A.kiss(x => frames.push(A.unax25(x)));
          const esc = [0xc0, 0x00]; for (const x of body) { if (x === 0xc0) esc.push(0xdb, 0xdc); else if (x === 0xdb) esc.push(0xdb, 0xdd); else esc.push(x); } esc.push(0xc0);
          const k2 = Uint8Array.from(esc); const special = body.slice(); special[30] = 0xc0; special[31] = 0xdb;
          const e2 = [0xc0, 0x10]; for (const x of special) { if (x === 0xc0) e2.push(0xdb, 0xdc); else if (x === 0xdb) e2.push(0xdb, 0xdd); else e2.push(x); } e2.push(0xc0);
          feed(k2.subarray(0, 5)); feed(k2.subarray(5));                 // split across two reads
          feed(Uint8Array.of(0xc0, 0x01, 0x32, 0xc0));                    // TXDELAY command: not a frame
          feed(Uint8Array.from(e2));                                      // port 1, with escaped FEND and FESC in the payload
          o.kiss = frames; o.special = String.fromCharCode(0xc0, 0xdb);
          return o; }''')
        chk('AX.25 frame to text', r['plain'] == 'EK1TST-9>APZSHT,WIDE1-1,WIDE2-1::EK1ABC   :hi{3', r['plain'])
        chk('AX.25 has-been-repeated bit marks the last repeating digipeater', r['rep1'] == 'EK1TST-9>APZSHT,WIDE1-1*,WIDE2-1::EK1ABC   :hi{3' and r['rep2'] == 'EK1TST-9>APZSHT,WIDE1-1,WIDE2-1*::EK1ABC   :hi{3', (r['rep1'], r['rep2']))
        chk('AX.25 frames that are not UI, or are cut short, are ignored', r['notui'] is None and r['trunc'] is None, (r['notui'], r['trunc']))
        chk('KISS: frame split across reads, command frame ignored, escapes undone, any port', len(r['kiss']) == 2 and r['kiss'][0] == r['plain'] and r['kiss'][1].startswith('EK1TST-9>APZSHT') and r['special'] in r['kiss'][1], r['kiss'])
        # ---------------- demodulator
        r = await pg.evaluate('''() => { const A = __K.aprs, out = {};
          for (const rate of [8000, 11025, 22050, 44100, 48000]) { const au = A.audio('EK1TST-7', '=4011.23N/04431.03E-SHTF ' + rate, { rate, delayMs: 300, path: 'WIDE1-1,WIDE2-1' }), got = [];
            A.demod(rate, f => got.push(A.unax25(f)))(au.samples); out[rate] = got; }
          const au = A.audio('EK1TST-7', '>quiet', { rate: 44100, delayMs: 300, path: '' }), q = au.samples.map(x => x * 0.01), got = []; A.demod(44100, f => got.push(A.unax25(f)))(q); out.quiet = got;
          const fr = A.audio('EK1TST-7', '>split', { rate: 48000, delayMs: 300, path: '' }).samples, sp = [], dm = A.demod(48000, f => sp.push(A.unax25(f)));
          for (let i = 0; i < fr.length; i += 4096) dm(fr.subarray(i, i + 4096)); out.split = sp;
          // flip one bit cell's tone in the middle of the frame: the FCS must reject it
          const c = A.audio('EK1TST-7', '>corrupt this frame', { rate: 44100, delayMs: 300 }).samples, mid = Math.floor(c.length * 0.6), spb = 44100 / 1200, bad = [];
          for (let i = mid; i < mid + spb; i++) c[i] = Math.sin(2 * Math.PI * 1700 * i / 44100) * 0.7;
          for (let i = mid + 2 * spb; i < mid + 3 * spb; i++) c[i] = -c[i];
          A.demod(44100, f => bad.push(A.unax25(f)))(c); out.corrupt = bad;
          return out; }''')
        for rate in ['8000', '11025', '22050', '44100', '48000']:
            chk(f'demodulator decodes clean audio at {rate} Hz', r[rate] == [f'EK1TST-7>APZSHT,WIDE1-1,WIDE2-1:=4011.23N/04431.03E-SHTF {rate}'], r[rate])
        chk('demodulator is level independent (audio at 1 % of full scale)', r['quiet'] == ['EK1TST-7>APZSHT:>quiet'], r['quiet'])
        chk('demodulator keeps state across 4096-sample blocks (as from the audio input)', r['split'] == ['EK1TST-7>APZSHT:>split'], r['split'])
        chk('a damaged frame is rejected by the FCS, nothing is passed on', r['corrupt'] == [], r['corrupt'])
        for rate, sigma, de, gain, need in [(44100, 0.5, False, 1, 39), (48000, 0.5, False, 1, 39), (22050, 0.4, False, 1, 36), (44100, 0.2, True, 1, 38), (48000, 0.25, True, 0.05, 30)]:
            n = await pg.evaluate('(a) => (' + NOISE + ')(a)', [rate, sigma, de, gain])
            chk(f'noise: {n}/40 decoded at {rate} Hz, noise sigma {sigma}{", de-emphasised" if de else ""}{", gain " + str(gain) if gain != 1 else ""} (need {need})', n >= need, n)
        got = await pg.evaluate('(b) => (' + DECODE + ')(b)', base64.b64encode(DW_WAV.read_bytes()).decode())
        chk('Dire Wolf recording: all three packets decoded, Mic-E included', got == DW_PACKETS, got)
        dw = shutil.which('gen_packets') and shutil.which('atest')
        if dw:
            with tempfile.TemporaryDirectory() as td:
                for name, rate, de in [('flat 44.1 kHz', 44100, False), ('de-emphasised 44.1 kHz', 44100, True), ('flat 48 kHz', 48000, False)]:
                    w = os.path.join(td, 'n.wav'); subprocess.run(['gen_packets', '-n', '100', '-r', str(rate), '-o', w], check=True, capture_output=True)
                    if de: deemphasise(w, os.path.join(td, 'd.wav')); w = os.path.join(td, 'd.wav')
                    a = subprocess.run(['atest', w], capture_output=True, text=True).stdout
                    want = int([l for l in a.splitlines() if 'packets decoded in' in l][-1].split()[0])
                    got = await pg.evaluate('(b) => (' + DECODE + ')(b)', base64.b64encode(open(w, 'rb').read()).decode())
                    chk(f'Dire Wolf noise test, {name}: {len(set(got))} of 100 decoded, atest {want} (need {want - 6} or more)', len(set(got)) >= want - 6, (len(got), want))
        else:
            print('SKIP Dire Wolf noise test (gen_packets and atest not installed)')
        # ---------------- Receive tab: decode a recording from the vault
        await open_rx(pg)
        await pg.evaluate('(b) => { const bin = atob(b), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return __K.mount.active().put("Radio/aprs.wav", u, "audio/wav"); }', base64.b64encode(DW_WAV.read_bytes()).decode())
        await pg.click(W + ' button:has-text("Decode a recording")'); await pg.click('.pick button:has-text("Radio/aprs.wav")')
        for _ in range(50):
            if len(await heard(pg)) >= 3: break
            await pg.wait_for_timeout(100)
        rows = await heard(pg)
        chk('Receive: three packets listed from the recording', len(rows) == 3, rows)
        st = await pg.evaluate("document.querySelector('" + W + "').innerText")
        chk('Receive: status says how many were decoded', '3 packets decoded from Radio/aprs.wav' in st, st[-400:])
        chk('Receive: Mic-E row shows position, speed, course and altitude', any(r[1] == 'EK1TST-9' and r[2] == 'position' and '40.1812, 44.5137' in r[3] and '87 km/h 258°' in r[3] and '1000 m' in r[3] for r in rows), rows)
        await pg.click(W + ' button:has-text("Inbox / Poll")')
        ib = await pg.evaluate("document.querySelector('" + W + "').innerText")
        chk('Receive: message to my callsign went to the Inbox', 'SHTF radio test' in ib and 'EK1TST' in ib, ib[-500:])
        await pg.click(W + ' button:has-text("Receive (radio)")')
        await pg.click(W + ' table.tbl tbody tr:has-text("EK1TST-9") button:has-text("Use position")')
        fx = await pg.evaluate('__K.lastFix')
        chk('Receive: Use position hands the Mic-E position and altitude to Locator and Weather', abs(fx['lat'] - 40.181167) < 1e-5 and abs(fx['lon'] - 44.513667) < 1e-5 and fx['alt'] == 1000 and fx['from'] == 'APRS EK1TST-9', fx)
        await pg.click(W + ' button:has-text("Decode a recording")'); await pg.click('.pick button:has-text("Radio/aprs.wav")'); await pg.wait_for_timeout(500)
        await pg.click(W + ' button:has-text("Inbox / Poll")')
        n = await pg.evaluate("(document.querySelector('" + W + "').innerText.match(/SHTF radio test/g) || []).length")
        chk('Receive: the same message heard twice is not added to the Inbox twice', n == 1, n)
        await pg.click(W + ' button:has-text("Receive (radio)")'); await pg.click(W + ' button:has-text("Save to vault")'); await pg.wait_for_timeout(400)
        csv = await pg.evaluate("async () => new TextDecoder().decode((await __K.mount.active().get('Logs/aprs-heard.csv')).bytes)")
        lines = csv.strip().split('\n')
        chk('Receive: heard log saved to Logs/aprs-heard.csv with time, source and packet', lines[0] == 'time_utc,via,packet' and len(lines) == 7 and '"recording Radio/aprs.wav"' in lines[1] and DW_PACKETS[2] in csv, csv[:300])
        await pg.click(W + ' button:has-text("Save to vault")'); await pg.wait_for_timeout(400)
        n = await pg.evaluate("async () => new TextDecoder().decode((await __K.mount.active().get('Logs/aprs-heard.csv')).bytes).trim().split('\\n').length")
        chk('Receive: saving again adds nothing already saved', n == 7, n)
        # ---- a radio packet must not add lines to the logged-in APRS-IS session, nor rows or formulas to the CSV logs
        r = await pg.evaluate(r"""async () => { const A = __K.aprs, f = A.ax25('EK1TST-9', ':EK1ABC   :hi{ab\r\nEK1ABC>APRS::N0CALL   :injected', 'WIDE1-1'), line = A.unax25(f.slice(0, f.length - 2));
          const p = A.parse(line), q = A.parse('EK1TST>APRS::EK1ABC   :hi{ab\r\nX'), c = A.parse('EK1TST>APRS::EK1ABC   :hi{1,=HYPERLINK("http://x","ok")');
          const ok = A.parse('EK1TST>APRS::EK1ABC   :hello{12'), rr = A.parse('EK1TST>APRS::EK1ABC   :hello{MM}AA');
          const run = await A.run({ url: 'ws://127.0.0.1:9', call: 'EK1ABC', pass: '1', packet: 'EK1ABC>APRS::EK1TST   :ack1\r\nuser X pass 1' });
          return { line, id: p.id, idq: q.id, idc: c.id, ok: ok.id, rr: rr.id, runErr: run.error, runLog: run.log.length,
            cells: [A.csvCell('=HYPERLINK("http://x")'), A.csvCell('+1'), A.csvCell('@SUM(A1)'), A.csvCell('-2+3'), A.csvCell('plain "q"')] }; }""")
        chk('radio: a received packet ends at its first line break', '\r' not in r['line'] and '\n' not in r['line'] and 'injected' not in r['line'], r)
        chk('a message id with a line break, comma or formula in it is not taken as an id (the cut radio line keeps only its own id)', r['id'] == 'ab' and r['idq'] == '' and r['idc'] == '', r)
        chk('ordinary ids still work ({12, reply-ack {MM}AA)', r['ok'] == '12' and r['rr'] == 'MM', r)
        chk('APRS-IS: a packet with a line break is refused before anything is sent', 'line break' in r['runErr'] and r['runLog'] == 0, r)
        chk('CSV cells are quoted and a leading = + - @ cannot run as a formula', r['cells'] == ['"\'=HYPERLINK(""http://x"")"', '"\'+1"', '"\'@SUM(A1)"', '"\'-2+3"', '"plain ""q"""'], r['cells'])
        chk('no page errors (recording run)', not errs, errs)
        await b.close()
        # ---------------- Receive tab: Listen through a (fake) microphone playing a recording on a loop
        with tempfile.TemporaryDirectory() as td:
            wav = os.path.join(td, 'mic.wav'); shutil.copy(DW_WAV, wav)
            b, pg, errs = await boot(p, ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + wav])
            await open_rx(pg)
            await pg.click(W + ' button:has-text("Listen (audio input)")')
            for _ in range(80):
                if len(await heard(pg)) >= 3: break
                await pg.wait_for_timeout(100)
            rows = await heard(pg); st = await pg.evaluate("document.querySelector('" + W + "').innerText")
            chk('Listen: packets decoded live from the audio input', {r[1] for r in rows} >= {'EK1TST', 'EK1TST-1', 'EK1TST-9'}, rows)
            chk('Listen: status names the sample rate and the input level is shown', 'Listening on the audio input' in st and 'Input level:' in st, st[-400:])
            await pg.click(W + ' button:text-is("Stop"):visible'); await pg.wait_for_timeout(1500)
            n1 = len(await heard(pg)); await pg.wait_for_timeout(3000); n2 = len(await heard(pg))
            st = await pg.evaluate("document.querySelector('" + W + "').innerText")
            chk('Stop: microphone released, nothing more decoded, level meter cleared', n1 == n2 and 'Input level:' not in st and await pg.evaluate('window.__stops') == 1, (n1, n2))
            await pg.click(W + ' button:has-text("Listen (audio input)")'); await pg.wait_for_timeout(500)
            await pg.click(W + ' button[title="Close"]'); await pg.wait_for_timeout(500)
            chk('closing the APRS window while listening releases the microphone', await pg.evaluate('window.__stops') == 2)
            chk('no page errors (microphone run)', not errs, errs)
            await b.close()
    print(f'\n{len(OK)} passed, {len(BAD)} failed'); raise SystemExit(1 if BAD else 0)

asyncio.run(main())
