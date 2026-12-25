# Chinese telegraph code: the two code books against Unihan, conversion both ways, and a message sent and read back as Morse.
# Run from the shtf-os repo root after: node build.mjs --test     Needs: playwright, google-chrome
# With UNIHAN=/path/to/Unihan_OtherMappings.txt every code is also compared with that file.
import asyncio, hashlib, os, pathlib, sys
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = 'file://' + str(ROOT / 'dist/shtf-os.test.html')
OK = []; BAD = []
def chk(n, c, x=''):
    (OK if c else BAD).append(n); print(('PASS ' if c else 'FAIL ') + n + (' ' + str(x)[:500] if x and not c else ''))
# SHA-256 of "<code><character>\n" for every code in order, worked out from Unihan 15.1.0 without the app's packing
BOOKS = {'mainland': (7078, '8f23e9089f3e098aa406266e2a21c8403afb4aa5147dba7d94e62a3d591f9fcb'), 'taiwan': (9026, '7cca0fb8f8206382fdddab0926fe155312dc8595d9956a71e159759f5affa8ae')}
W = '.win:has(.wt:text-is("Morse"))'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox', '--autoplay-policy=no-user-gesture-required'])
        pg = await (await b.new_context(viewport={'width': 1300, 'height': 900})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append('pageerror ' + str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await pg.goto(URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
        got = await pg.evaluate('Object.fromEntries(Object.entries(__K.ctc.books).map(([n, b]) => [n, b.map((c, i) => [i, c]).filter(Boolean)]))')
        for name, (count, sha) in BOOKS.items():
            t = ''.join('%04d%s\n' % (i, c) for i, c in got[name]); chk(f'{name} book: {count} codes, as in Unihan 15.1.0', len(got[name]) == count and hashlib.sha256(t.encode()).hexdigest() == sha, len(got[name]))
        if os.environ.get('UNIHAN'):
            want = {'mainland': {}, 'taiwan': {}}
            for line in open(os.environ['UNIHAN'], encoding='utf-8'):
                f = line.rstrip('\n').split('\t'); n = {'kMainlandTelegraph': 'mainland', 'kTaiwanTelegraph': 'taiwan'}.get(f[1]) if len(f) == 3 else None
                if n:
                    for c in f[2].split(): want[n][int(c)] = chr(int(f[0][2:], 16))
            for n in want: chk(f'{n} book equals the given Unihan file', dict(got[n]) == want[n])
        r = await pg.evaluate('''() => { const C = __K.ctc, codes = (t, b) => C.encode(t, b).map(x => x.code), text = (g, b) => C.decode(g, b).map(x => x.text), o = {};
          o.wiki = [codes('中文信息', 'mainland'), codes('萧爱国', 'mainland'), codes('蕭愛國', 'taiwan')]; o.wrong = codes('蕭', 'mainland');
          o.mixed = C.encode('桥断了, EK6TA 5km 12', 'mainland'); o.wide = codes('ＥＫ６ＴＡ', 'mainland');
          o.back = text('002224290207 1873 ek6ta 12 9999', 'mainland'); o.two = [text('1057 7775', 'taiwan'), codes('塵', 'taiwan')];
          o.all = Object.entries(C.books).map(([n, b]) => b.filter((c, i) => { const e = C.encode(c, n)[0]; return e.code === null || C.decode(e.code, n)[0].text !== c.normalize('NFKC'); }).length);   // two Taiwan entries are compatibility forms
          o.short = [C.toShort('0022 2429 0207 1873'), C.fromShort('TTUU U4UN TUTB AEBV 456BDN'), C.fromShort(C.toShort('1234567890'))]; return o; }''')
        chk('中文信息 is 0022 2429 0207 1873', r['wiki'][0] == ['0022', '2429', '0207', '1873'], r['wiki'])
        chk('萧爱国 and 蕭愛國 are both 5618 1947 0948, each in its book', r['wiki'][1:] == [['5618', '1947', '0948']] * 2, r['wiki'])
        chk('a character missing from the book is reported, not swapped', r['wrong'] == [None], r['wrong'])
        chk('punctuation and bare figures have no code, words with letters stay', [(x['text'], x['code'] is None) for x in r['mixed']] == [('桥', False), ('断', False), ('了', False), (',', True), ('EK6TA', False), ('5KM', False), ('12', True)] and r['mixed'][4]['code'] == 'EK6TA', r['mixed'])
        chk('full-width letters are read as ordinary ones', r['wide'] == ['EK6TA'], r['wide'])
        chk('groups run together are cut in fours, damaged and unknown groups are reported', r['back'] == ['中', '文', '信', '息', 'EK6TA', None, None], r['back'])
        chk('a character with two Taiwan codes is read from both and sent as the first', r['two'] == [['塵', '塵'], ['1057']], r['two'])
        chk('every character of both books goes to a code and back', r['all'] == [0, 0], r['all'])
        chk('short figures', r['short'] == ['TTUU U4UN TUTB ADBV', '0022 2429 0207 1573 456789', '1234567890'], r['short'])

        # ---- window: type, send as Morse audio, read the audio back, turn it into characters
        tab = lambda n: pg.click(f'{W} button:text-is("{n}")'); val = lambda c: pg.input_value(f'{W} .{c}')
        await pg.evaluate('(async()=>{await __K.vault.create("correct horse battery");__K.launch("morse")})()'); await pg.wait_for_selector(W)
        await tab('Chinese'); await pg.fill(W + ' .ctchan', '北桥已断。走南路'); chk('groups appear', len((await val('ctcgroups')).split()) == 7, await val('ctcgroups'))
        chk('the full stop is named as left out', 'No code in this book for: 。' in await pg.inner_text(W))
        await pg.fill(W + ' .ctchan', '有3人'); chk('advice for figures', '三 for 3' in await pg.inner_text(W))
        for short in (False, True):
            await pg.fill(W + ' .ctchan', '北桥已断走南路'); await pg.set_checked(W + ' label:has-text("Short figures") input', short); sent = await val('ctcgroups')
            chk(f'{"short" if short else "full"} figures in the groups', sent.replace(' ', '').isdigit() != short, sent)
            await pg.click(W + ' button:text-is("Put in Send")'); chk('groups are in Send', await pg.input_value(W + ' textarea >> nth=0') == sent)
            await pg.evaluate('''async t => { const M = __K.morse, s = M.audio(M.timings(M.encode(t).words, 20), 16000, 650); await __K.vault.put("net.wav", __K.aprs.wav(s, 16000), "audio/wav"); }''', sent)
            await tab('Read'); await pg.click(W + ' button:text-is("Clear")'); await pg.click(W + ' button:has-text("Read a recording")'); await pg.click('.dlg button:has-text("net.wav")')
            for _ in range(100):
                if await pg.input_value(W + ' textarea[readonly]'): break
                await asyncio.sleep(.1)
            await tab('Chinese'); await pg.click(W + ' button:text-is("Take from Read")')
            chk(f'sent and read back as Morse with {"short" if short else "full"} figures', await val('ctchan') == '北桥已断走南路', await val('ctchan'))
        await pg.set_checked(W + ' label:has-text("Short figures") input', False); await pg.fill(W + ' .ctcgroups', '0022 0201 12')
        chk('damaged group shown in brackets', (await val('ctchan')).endswith('[12]'), await val('ctchan'))
        chk('the other book\'s character is shown where it differs', '俛' in await pg.inner_text(W + ' .ctcpairs') and '佡' in await pg.inner_text(W + ' .ctcpairs'), await pg.inner_text(W + ' .ctcpairs'))
        await pg.select_option(W + ' select[aria-label="Code book"]', 'taiwan'); chk('changing the book reads the groups again', await val('ctchan') == '中俛[12]', await val('ctchan'))
        await pg.fill(W + ' .ctchan', 'EK6TA 中'); await pg.check(W + ' label:has-text("Short figures") input'); chk('no short figures beside Latin letters', await val('ctcgroups') == 'EK6TA 0022', await val('ctcgroups'))
        chk('no page errors', not errs, errs); await b.close()
    print('\n%d passed, %d failed' % (len(OK), len(BAD))); sys.exit(1 if BAD else 0)
asyncio.run(main())
