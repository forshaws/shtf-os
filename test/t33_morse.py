# Morse: code tables, timing, the decoder under noise, fading, drift and hand sending, and the app window (send, .wav, light,
# recording, audio input, hand key). Run from the shtf-os repo root after: node build.mjs --test
# Needs: playwright, google-chrome, numpy
import asyncio, pathlib, sys, tempfile, wave
import numpy as np
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = 'file://' + str(ROOT / 'dist/shtf-os.test.html')
OK = []; BAD = []
def chk(n, c, x=''):
    (OK if c else BAD).append(n); print(('PASS ' if c else 'FAIL ') + n + (' ' + str(x)[:500] if x and not c else ''))

# Recommendation ITU-R M.1677-1, typed in separately from the app's own table
ITU = dict(zip('ABCDEFGHIJKLMNOPQRSTUVWXYZÉ1234567890.,:?\'-/()"=+@', '''.- -... -.-. -.. . ..-. --. .... .. .--- -.- .-.. -- -. --- .--. --.- .-. ... - ..- ...- .-- -..- -.-- --.. ..-..
  .---- ..--- ...-- ....- ..... -.... --... ---.. ----. -----
  .-.-.- --..-- ---... ..--.. .----. -....- -..-. -.--. -.--.- .-..-. -...- .-.-. .--.-.'''.split()))
RU = dict(zip('АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ', '''.- -... .-- --. -.. . ...- --.. .. .--- -.- .-.. -- -. --- .--. .-. ... - ..- ..-. .... -.-. ---. ---- --.- --.--
  -.-- -..- ..-.. ..-- .-.-'''.split()))
TEXT = 'CQ CQ DE EK6TA = WATER AT KM 14 IS CLEAN. BRIDGE OUT AT 40.18N 44.51E, USE NORTH ROAD. NEED 3 BLANKETS AND INSULIN? <SK>'

def wav_read(path):
    w = wave.open(str(path)); return np.frombuffer(w.readframes(w.getnframes()), '<i2') / 32768, w.getframerate()
def wav_write(path, x, rate):
    w = wave.open(str(path), 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(rate); w.writeframes((np.clip(x, -1, 1) * 32767).astype('<i2').tobytes()); w.close()
def by_eye(x, rate, wpm):
    """Independent reading of a clean recording: rectify, threshold, and cut at the nominal times."""
    n = rate // 200; e = np.abs(x[:len(x) // n * n]).reshape(-1, n).max(axis=1) > 0.3; u = 1200 / wpm / 5; s = ''; i = 0
    while i < len(e):
        j = i
        while j < len(e) and e[j] == e[i]: j += 1
        d = (j - i) / u; s += ('-' if d > 2 else '.') if e[i] else ('   ' if d > 5 else ' ' if d > 2 else ''); i = j
    return s.strip()

SIM = '''([text, cases]) => { const M = __K.morse, out = {};
  let seed = 7; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const gauss = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(6.283185 * rnd());
  const lev = (a, b) => { let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const q = [i]; for (let j = 1; j <= b.length; j++) q[j] = Math.min(p[j] + 1, q[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = q; } return p[b.length]; };
  for (const [name, c] of Object.entries(cases)) {
    const rate = c.rate || 44100, els = M.timings(M.encode(text).words, c.wpm || 18, c.over).map((e, i) => ({ on: e.on, ms: e.ms * Math.exp((c.hand || 0) * gauss()) * (1 + (c.drift || 0) * Math.sin(i / 60)) }));
    const s = M.audio(els, rate, c.tone || 700); if (c.fade) for (let i = 0; i < s.length; i++) s[i] *= 1 - c.fade * (0.5 + 0.5 * Math.sin(i / rate * 2 * Math.PI / 7));
    if (c.snr != null) { const g = Math.sqrt(0.245 / Math.pow(10, c.snr / 10) * (rate / 2) / 2500); for (let i = 0; i < s.length; i++) s[i] += g * gauss(); }
    const rx = M.receiver(rate, c.fixed || 0); for (let i = 0, k = 0; i < s.length; i += 4096) { rx.push(s.subarray(i, i + 4096)); if (++k % 6 === 0) rx.read(); }
    const r = rx.read(), t = M.lettersToText(r.letters, 'latin').trim(); out[name] = { errors: lev(text, t), t, wpm: 1200 / r.dot, tone: r.tone };
  }
  const q = M.receiver(44100, 0), n = new Float32Array(44100 * 20); for (let i = 0; i < n.length; i++) n[i] = 0.1 * gauss(); q.push(n); out.noise = q.read().letters.length;
  const z = M.receiver(44100, 0); z.push(new Float32Array(44100 * 20)); out.silence = z.read().letters.length; return out; }'''
CASES = {   # name: (settings, highest number of wrong characters allowed in the 119-character text)
    '5 WPM': ({'wpm': 5}, 0), '12 WPM': ({'wpm': 12}, 0), '25 WPM': ({'wpm': 25}, 0), '45 WPM': ({'wpm': 45}, 0),
    '48 kHz input, 612 Hz tone': ({'rate': 48000, 'tone': 612, 'wpm': 20}, 0), '16 kHz input, 850 Hz tone': ({'rate': 16000, 'tone': 850}, 0),
    'long gaps (18 WPM letters, 8 overall)': ({'over': 8}, 0), 'speed drifting by 20 %': ({'drift': .2}, 1),
    'hand sending, 10 % timing error': ({'hand': .1, 'wpm': 15}, 0), 'hand sending, 15 % timing error': ({'hand': .15, 'wpm': 15}, 2),
    'noise, 0 dB in 2.5 kHz': ({'snr': 0}, 0), 'noise, -5 dB in 2.5 kHz': ({'snr': -5}, 4), '30 WPM, 0 dB': ({'snr': 0, 'wpm': 30}, 3),
    'fading by 14 dB, 10 dB SNR': ({'fade': .8, 'snr': 10}, 3), 'tone set by hand': ({'fixed': 700, 'snr': 0}, 0)}
W = '.win:has(.wt:text-is("Morse"))'

async def boot(p, *args):
    b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required', *args])
    pg = await (await b.new_context(viewport={'width': 1300, 'height': 900}, accept_downloads=True, permissions=['microphone'])).new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append('pageerror ' + str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    await pg.add_init_script('window.showSaveFilePicker=undefined;window.showOpenFilePicker=undefined;')
    await pg.goto(URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
    return b, pg, errs
def button(name): return f'{W} button:has-text("{name}"):visible'
async def until(pg, js, seconds=10):     # the page's CSP forbids Playwright's own string polling
    for _ in range(seconds * 10):
        if await pg.evaluate(js): return True
        await asyncio.sleep(.1)
    return False
async def output(pg): return await pg.input_value(W + ' textarea[readonly]')

async def main():
    tmp = pathlib.Path(tempfile.mkdtemp())
    async with async_playwright() as p:
        b, pg, errs = await boot(p)
        t = await pg.evaluate('__K.morse.tables')
        chk('international table equals ITU-R M.1677-1', t['latin'] == ITU, {k: (t['latin'].get(k), ITU.get(k)) for k in set(t['latin']) | set(ITU) if t['latin'].get(k) != ITU.get(k)})
        chk('Russian letters', {k: v for k, v in t['russian'].items() if k in RU} == RU)
        chk('Russian full stop, comma and exclamation mark', [t['russian'][c] for c in '.,!'] == ['......', '.-.-.-', '--..--'])
        for name in ('latin', 'russian'): chk(f'no two {name} characters share a code', len(set(t[name].values())) == len(t[name]))
        el = await pg.evaluate('[__K.morse.timings(__K.morse.encode("PARIS PARIS").words, 20), __K.morse.timings(__K.morse.encode("PARIS PARIS").words, 18, 5)].map(e => e.reduce((t, x) => t + x.ms, 0))')
        chk('PARIS takes 50 dots with its word gap', abs(el[0] - (43 + 7 + 43) * 60) < 1e-6, el)
        # Farnsworth: five words with their gaps last a minute at 5 WPM overall, so one is 12 s. Subtract one word gap from two words.
        gap = 7 * (60 / 5 - 37.2 / 18) / 19 * 1000; chk('18 WPM letters at 5 WPM overall', abs(el[1] + gap - 24000) < 1, el)
        m = await pg.evaluate('__K.morse.encode("Ёлка, да #  <SK> <XX>")')
        chk('Ё is sent as Е, Russian comma used, <SK> joined, unknown reported', m == {'words': [['.', '.-..', '-.-', '.-', '.-.-.-'], ['-..', '.-'], ['...-.-']], 'missing': ['#', '<XX>']}, m)
        names = list(CASES); half = len(names) // 2; res = {}
        for part in (names[:half], names[half:]): res.update(await pg.evaluate(SIM, [TEXT, {n: CASES[n][0] for n in part}]))
        for n in names: chk('reads ' + n, res[n]['errors'] <= CASES[n][1], res[n])
        chk('speed and tone are reported', abs(res['25 WPM']['wpm'] - 25) < 1.5 and res['48 kHz input, 612 Hz tone']['tone'] == 612, res['25 WPM'])
        chk('plain noise and silence give no letters', res['noise'] == 0 and res['silence'] == 0, (res['noise'], res['silence']))
        ru = 'ВСЕМ ВСЕМ. ДОРОГА ЗАКРЫТА, ИДИТЕ ЧЕРЕЗ ЩЕЛЬ! ЦЕНТР ЭЮЯ ЖЬФЪЫ 1830?'
        back = await pg.evaluate('t => { const M = __K.morse, rx = M.receiver(22050, 0); rx.push(M.audio(M.timings(M.encode(t).words, 15), 22050, 600)); return M.lettersToText(rx.read().letters, "russian"); }', ru)
        chk('Russian text there and back', back == ru, back)

        # ---- window
        await pg.evaluate('(async()=>{await __K.vault.create("correct horse battery");__K.launch("morse")})()'); await pg.wait_for_selector(W)
        await pg.fill(W + ' textarea >> nth=0', 'SOS de EK6TA %')
        chk('preview shows the code', await pg.inner_text(W + ' .morsecode') == '... --- ...   -.. .   . -.- -.... - .-', await pg.inner_text(W + ' .morsecode'))
        chk('a character with no code is named', 'No Morse code for: %' in await pg.inner_text(W), '')
        await pg.fill(W + ' textarea >> nth=0', 'SOS SOS DE EK6TA/P = 3 PEOPLE'); await pg.fill(W + ' input[title^="Speed of each"]', '20'); await pg.fill(W + ' input[title^="Overall"]', '20')
        async with pg.expect_download() as d: await pg.click(button('Save .wav'))
        wav = tmp / 'morse.wav'; await (await d.value).save_as(wav); x, rate = wav_read(wav)
        want = '   '.join(' '.join(ITU[c] for c in w) for w in 'SOS SOS DE EK6TA/P = 3 PEOPLE'.split()); got = by_eye(x, rate, 20)
        chk('.wav read by separate code', got == want, (got, want))
        spec = np.abs(np.fft.rfft(x)); chk('.wav tone is 600 Hz', abs(np.argmax(spec) * rate / len(x) - 600) < 3)
        await pg.click(button('Play')); await pg.wait_for_selector(W + ' :text("Playing")'); await pg.click(button('Stop')); chk('Play and Stop', await pg.locator(W + ' :text("Stopped.")').count() > 0)
        await pg.fill(W + ' textarea >> nth=0', 'EE'); await pg.fill(W + ' input[title^="Speed of each"]', '5')
        await pg.evaluate('''() => { window.__seen = []; new MutationObserver(() => { const s = document.querySelector('.morselight'); const c = s ? s.style.background : 'gone'; if (__seen.at(-1)?.[0] !== c) __seen.push([c, performance.now()]); }).observe(document.body, { childList: true, subtree: true, attributes: true }); }''')
        await pg.click(button('Flash')); await pg.wait_for_selector('.morselight'); await pg.wait_for_selector('.morselight', state='detached', timeout=15000)
        seen = await pg.evaluate('__seen'); lit = [(seen[i + 1][1] - s[1]) for i, s in enumerate(seen[:-1]) if s[0] == 'rgb(255, 255, 255)']
        chk('light: two flashes of one dot each at 5 WPM', len(lit) == 2 and all(abs(l - 240) < 60 for l in lit), seen)
        await pg.check(W + ' input[type=checkbox]'); await pg.click(button('Flash')); await pg.wait_for_selector('.morselight'); await pg.keyboard.press('Escape')
        chk('Esc ends a repeating light', await pg.locator('.morselight').count() == 0)

        # ---- recording from the vault
        await pg.click(button('Read')); noisy = np.concatenate([np.zeros(rate), x, np.zeros(rate)]); noisy = noisy * .3 + np.random.default_rng(3).normal(0, .05, len(noisy)); wav_write(tmp / 'n.wav', noisy, rate)
        await pg.evaluate('async a => { await __K.vault.put("Recordings/net.wav", Uint8Array.from(a), "audio/wav"); }', list((tmp / 'n.wav').read_bytes()))
        await pg.click(button('Read a recording')); await pg.click('.dlg button:has-text("net.wav")'); await until(pg, 'document.querySelector("textarea[readonly]").value.length > 5')
        chk('recording read from the vault', (await output(pg)).strip() == 'SOS SOS DE EK6TA/P = 3 PEOPLE', await output(pg))
        await pg.click(button('Save to vault')); await until(pg, '__K.vault.has("Logs/morse.txt")')
        chk('saved to Logs/morse.txt', 'SOS SOS DE EK6TA/P = 3 PEOPLE' in await pg.evaluate('(async()=>__K.unutf8((await __K.vault.get("Logs/morse.txt")).bytes))()'))
        # ---- hand key: the space bar at about 10 WPM
        await pg.click(button('Clear')); await pg.focus(W + ' .morsekey')
        for k, letter in enumerate(['...', '---', '...', '.-', '..---']):
            if k: await asyncio.sleep(.36)
            for i, c in enumerate(letter):
                if i: await asyncio.sleep(.12)
                await pg.keyboard.down(' '); await asyncio.sleep(.36 if c == '-' else .12); await pg.keyboard.up(' ')
        await asyncio.sleep(1.3); chk('hand key', (await output(pg)).replace(' ', '') == 'SOSA2', await output(pg))
        await pg.select_option(W + ' select', 'russian'); chk('the same letters in Russian', (await output(pg)).replace(' ', '') == 'СОСА2', await output(pg)); await pg.click(button('Stop'))
        await pg.click(button('Table')); chk('table tab', 'Procedure signals' in await pg.inner_text(W))
        chk('no page errors', not errs, errs); await b.close()

        # ---- audio input: a recording as the microphone (Chrome plays the file in a loop)
        b, pg, errs = await boot(p, '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + str(tmp / 'n.wav'))
        await pg.evaluate('__K.launch("morse")'); await pg.wait_for_selector(W); await pg.click(button('Read')); await pg.click(button('Listen'))
        heard = await until(pg, 'document.querySelector("textarea[readonly]").value.includes("SOS SOS DE EK6TA/P = 3 PEOPLE")', 60)
        chk('audio input is read live', heard, await output(pg)); await pg.click(button('Stop'))
        chk('no page errors with the audio input', not errs, errs); await b.close()
    print('\n%d passed, %d failed' % (len(OK), len(BAD))); sys.exit(1 if BAD else 0)
asyncio.run(main())
