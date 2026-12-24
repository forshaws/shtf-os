# Weather > Barometer (no internet): sea-level reduction, 3-hour tendency in Met Office terms, Zambretti outlook, the log.
# Run from the shtf-os repo root after: node build.mjs --test      Needs: playwright, google-chrome
# Sea-level reduction is checked against the ICAO standard atmosphere: at height h with the standard temperature
# 15 - 0.0065 h deg C, a station pressure of 1013.25 (1 - 2.25577e-5 h)^5.25588 must come back as 1013.25 hPa.
# Zambretti values are the published table (Z = 127 - 0.12 P falling, 144 - 0.13 P steady, 185 - 0.16 P rising).
import asyncio, pathlib
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = 'file://' + str(ROOT / 'dist/shtf-os.test.html')
OK = []; BAD = []
def chk(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  ' + str(extra)[:400]))
H = 3600000

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1300, 'height': 1000}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
        W = '__K.weather'
        for h in [0, 500, 990, 2000, 3000]:
            got = await pg.evaluate(f'(h) => {W}.toSeaLevel(1013.25 * Math.pow(1 - 2.25577e-5 * h, 5.25588), h, 15 - 0.0065 * h)', h)
            chk(f'sea-level pressure at {h} m matches the standard atmosphere ({got:.2f} hPa)', abs(got - 1013.25) < 0.15, got)
        u = await pg.evaluate(f'() => [760 * {W}.BARO_UNITS.mmHg, 29.92 * {W}.BARO_UNITS.inHg]')
        chk('760 mmHg and 29.92 inHg are 1013.2 hPa', abs(u[0] - 1013.25) < 0.01 and abs(u[1] - 1013.2) < 0.05, u)

        async def tend(pairs):     # pairs: (hours before the newest reading, sea-level hPa)
            return await pg.evaluate(f'(ps) => {W}.tendency(ps.map(([h, p]) => ({{ t: 1e12 - h * {H}, p }})).sort((a, b) => a.t - b.t))', pairs)
        for d, words, trend in [(0.04, 'steady', 'steady'), (0.1, 'rising slowly', 'steady'), (1.5, 'rising slowly', 'steady'), (1.6, 'rising', 'rising'), (3.5, 'rising', 'rising'),
                                (-3.6, 'falling quickly', 'falling'), (-6.0, 'falling quickly', 'falling'), (-6.1, 'falling very rapidly', 'falling'), (-1.0, 'falling slowly', 'steady')]:
            r = await tend([(3, 1010), (0, 1010 + d)])
            chk(f'tendency {d:+.2f} hPa in 3 h: "{words}", Zambretti class {trend}', r and r['words'] == words and r['trend'] == trend and abs(r['change3h'] - round(d, 1)) < 1e-9, r)
        r = await tend([(2, 1010), (0, 1012)])
        chk('2 hPa in 2 hours is scaled to 3.0 hPa in 3 hours', r and r['change3h'] == 3.0 and r['words'] == 'rising', r)
        r = await tend([(5, 1000), (3.2, 1004), (1.5, 1006), (0, 1008)])
        chk('the reading closest to 3 hours back is used', r and abs(r['hours'] - 3.2) < 1e-9 and r['change3h'] == round(4 * 3 / 3.2, 1), r)
        r = await tend([(0.5, 1000), (0, 1001)])
        chk('no reading 1 to 4 hours back: no tendency', r is None, r)
        r = await tend([(6, 1000), (0, 1001)])
        chk('only a reading 6 hours back: no tendency', r is None, r)

        Z = [(1050, 'falling', 1, 'Settled fine'), (985, 'falling', 9, 'Very unsettled, rain'), (1000, 'falling', 7, 'Rain at times, worse later'),
             (1033, 'steady', 10, 'Settled fine'), (960, 'steady', 19, 'Stormy, much rain'), (1013, 'steady', 12, 'Fine, possibly showers'),
             (1030, 'rising', 20, 'Settled fine'), (1000, 'rising', 25, 'Showery early, improving'), (947, 'rising', 32, 'Stormy, much rain')]
        for pr, tr, z, text in Z:
            r = await pg.evaluate(f'([p, t]) => {W}.zambretti(p, t)', [pr, tr])
            chk(f'Zambretti {tr} {pr} hPa: Z {z} "{text}"', r['z'] == z and r['text'] == text and not r['outside'], r)
        r = await pg.evaluate(f'() => [{W}.zambretti(1060, "falling"), {W}.zambretti(930, "rising")]')
        chk('outside the method\'s pressure range: clamped to the end of the scale and flagged', r[0]['z'] == 1 and r[0]['outside'] and r[1]['z'] == 32 and r[1]['outside'], r)

        # ---- in the Weather window
        await pg.evaluate("async () => { await __K.vault.create('pass-baro-pass-baro', 'baro.shtfvault'); }"); await pg.wait_for_timeout(300)
        await pg.evaluate('() => { window.__t0 = Date.parse("2026-12-24T06:00:00Z"); __K.time.now = () => window.__t0; }')
        await pg.evaluate("__K.launch('weather', {})"); await pg.wait_for_selector('.win h4:has-text("Barometer")')
        win = '.win:has(h4:has-text("Barometer"))'
        async def add(val, unit='hPa', kind='sea', alt=None, temp=None):
            await pg.fill(win + ' input[placeholder="Reading"]', str(val))
            await pg.select_option(win + ' select:has(option[value="mmHg"])', unit)
            await pg.select_option(win + ' select:has(option[value="sea"])', kind)
            if alt is not None: await pg.fill(win + ' input[placeholder="Altitude m"]', str(alt))
            if temp is not None: await pg.fill(win + ' input[placeholder="Air °C (15)"]', str(temp))
            await pg.click(win + ' button:text-is("Add reading")'); await pg.wait_for_timeout(300)
            return await pg.inner_text(win)
        nulls = []
        t = await add(1013)
        nulls.append(t)
        chk('first reading: pressure shown, trend needs a reading 1 to 4 hours earlier', 'Sea-level pressure 1013.0 hPa' in t and 'need a reading from 1 to 4 hours' in t, t[-600:])
        await pg.evaluate(f'() => {{ window.__t0 += 3 * {H}; }}')
        t = await add(1008)
        nulls.append(t)
        chk('3 hours later, 5 hPa lower: "falling quickly", strong-wind warning, Zambretti outlook', '-5.0 hPa, falling quickly' in t and 'strong wind and rain' in t and 'Unsettled, rain later' in t, t[-700:])
        await pg.evaluate(f'() => {{ window.__t0 += 1 * {H}; }}')
        t = await add(675, unit='mmHg', kind='station', alt=990, temp=5)
        nulls.append(t)
        exp = await pg.evaluate(f'() => {W}.toSeaLevel(675 * 1.333224, 990, 5)')
        chk(f'mmHg reading at 990 m, 5 °C, reduced to sea level ({exp:.1f} hPa)', f'Sea-level pressure {exp:.1f} hPa' in t, t[-700:])
        csv = await pg.evaluate("async () => new TextDecoder().decode((await __K.mount.active().get('Logs/pressure.csv')).bytes)")
        rows = csv.strip().split('\n')
        chk('readings kept in Logs/pressure.csv: time, reading as typed, unit, adjustment, altitude, sea-level hPa', rows[0] == 'time_utc,reading,unit,adjusted,altitude_m,sea_level_hpa' and len(rows) == 4 and rows[1].startswith('2026-12-24T06:00:00.000Z,1013,hPa,sea,,1013.0') and rows[3].split(',')[1:5] == ['675', 'mmHg', 'station', '990'], csv)
        s = await pg.evaluate('() => __K.settings.weather.baro')
        chk('unit, adjustment and altitude are remembered for the next reading', s == {'unit': 'mmHg', 'sea': False, 'alt': '990', 'temp': '5'}, s)
        before = len(rows)
        t = await add(5, unit='hPa', kind='sea')
        nulls.append(t)
        chk('an implausible reading is refused and not logged', 'not a plausible air pressure' in t, t[-300:])
        await pg.select_option(win + ' select:has(option[value="sea"])', 'station'); await pg.fill(win + ' input[placeholder="Altitude m"]', '')
        t = await add(900, unit='hPa', kind='station')
        nulls.append(t)
        chk('a reading that is not adjusted needs the altitude', 'Enter the altitude' in t, t[-300:])
        n = await pg.evaluate("async () => new TextDecoder().decode((await __K.mount.active().get('Logs/pressure.csv')).bytes).trim().split('\\n').length")
        chk('refused readings were not written', n == before, n)
        chk('no optional line is shown as the text "null"', not any('null' in x.split() or 'nullnull' in x for x in nulls), [x for x in nulls if 'null' in x][:1])
        chk('no page errors', not errs, errs)
        await b.close()
    print(f'\n{len(OK)} passed, {len(BAD)} failed'); raise SystemExit(1 if BAD else 0)

asyncio.run(main())
