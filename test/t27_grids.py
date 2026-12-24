# UTM / MGRS / SK-42 grid references and Soviet map sheet names in Locator and Map.
# Run from the shtf-os repo root after: node build.mjs --test      Needs: playwright, google-chrome
# Reference values below were produced independently: UTM and SK-42 with PROJ 9.8.1 (pyproj 3.8.0, SK-42 through
# the EPSG "Pulkovo 1942 to WGS 84 (16)" pipeline and Pulkovo 1942 / Gauss-Kruger tmerc), MGRS with the GeoTrans-based
# mgrs package. Sheet names are taken from catalogue titles of Soviet General Staff sheets (Moscow N-37-4,
# Kuntsevo N-37-3, Pavlovskaya Sloboda N-37-3-B).
import asyncio, json, pathlib, re
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = 'file://' + str(ROOT / 'dist/shtf-os.test.html')
VECTORS = json.loads(r'''[{"name": "Yerevan", "lat": 40.1811, "lon": 44.5136, "mgrs": "38TMK5859047971", "utm": [38, "T", 458590.849, 4447971.27], "sk42": [40.181214715, 44.514839053, 8, 4449842.018, 8458679.185]}, {"name": "Gyumri", "lat": 40.7894, "lon": 43.8475, "mgrs": "38TML0276416017", "utm": [38, "T", 402764.152, 4516017.812], "sk42": [40.789512749, 43.848763239, 8, 4517915.926, 8402830.405]}, {"name": "Kapan", "lat": 39.2076, "lon": 46.4058, "mgrs": "38SPJ2137640755", "utm": [38, "S", 621376.638, 4340755.964], "sk42": [39.20770787, 46.406987876, 8, 4342583.36, 8621529.663]}, {"name": "Aragats summit", "lat": 40.5328, "lon": 44.2, "mgrs": "38TMK3224587202", "utm": [38, "T", 432245.594, 4487202.952], "sk42": [40.532912596, 44.201251881, 8, 4489089.459, 8432323.532]}, {"name": "zone 38/39 edge", "lat": 40.5, "lon": 47.999, "mgrs": "38TQK5413587576", "utm": [38, "T", 754135.208, 4487576.371], "sk42": [40.50006364, 48.000189026, 9, 4489460.899, 9245690.324]}, {"name": "London", "lat": 51.5, "lon": -0.12, "mgrs": "30UXC9988909362", "utm": [30, "U", 699889.807, 5709362.293], "sk42": [51.500690508, -0.118174926, 60, 5711829.079, 60700096.796]}, {"name": "Sydney", "lat": -33.86, "lon": 151.21, "mgrs": "56HLH3441651925", "utm": [56, "H", 334416.394, 6251925.36]}, {"name": "Bergen (Norway zone)", "lat": 60.39, "lon": 5.32, "mgrs": "32VKN9723000510", "utm": [32, "V", 297230.22, 6700510.175], "sk42": [60.390515888, 5.322399387, 1, 6699956.0, 1628043.761]}, {"name": "Svalbard", "lat": 78.22, "lon": 15.65, "mgrs": "33XWG1481383004", "utm": [33, "X", 514813.527, 8683004.153], "sk42": [78.220104371, 15.656171298, 3, 8686642.068, 3514960.266]}, {"name": "equator", "lat": 0.0001, "lon": 0.0001, "mgrs": "31NAA6603200011", "utm": [31, "N", 166032.586, 11.068], "sk42": [0.00090781, 0.001162185, 1, 100.521, 1166011.696]}, {"name": "80S", "lat": -79.9, "lon": -60.0, "mgrs": "21CVM4129228062", "utm": [21, "C", 441292.553, 1128062.171]}, {"name": "84N", "lat": 83.9, "lon": 10.0, "mgrs": "33XVP4075419502", "utm": [33, "X", 440754.278, 9319502.269], "sk42": [83.900165746, 10.012018031, 2, 9320942.958, 2512010.505]}]''')
OK = []; BAD = []
def chk(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  ' + str(extra)[:300]))

CALC = '''(vs) => { const L = __K.locator, M = __K.map, m = (a, b, la) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos(la * Math.PI / 180));
  return vs.map(v => { const u = L.toUTM(v.lat, v.lon), r = { name: v.name, mgrs: L.toMGRS(v.lat, v.lon), utm: u && [u.zone, u.band, u.E, u.N] };
    r.mgrsBack = m(L.parseGrid(r.mgrs), v, v.lat); r.utmBack = m(L.parseGrid(u.zone + u.band + ' ' + u.E.toFixed(3) + ' ' + u.N.toFixed(3)), v, v.lat);
    r.mapBack = m(M.parseCoord(r.mgrs), v, v.lat);
    if (v.sk42) { const k = L.toSK42(v.lat, v.lon); r.sk42 = [k.lat, k.lon, k.zone, k.X, k.Y]; r.skBack = m(L.parseGrid('X ' + k.X.toFixed(3) + ' Y ' + k.Y.toFixed(3)), v, v.lat); }
    return r; }); }'''

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1280, 'height': 860}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
        got = await pg.evaluate(CALC, VECTORS)
        for v, r in zip(VECTORS, got):
            n = v['name']
            chk(f'{n}: MGRS {v["mgrs"]}', r['mgrs'].replace(' ', '') == v['mgrs'], r['mgrs'])
            du = max(abs(r['utm'][2] - v['utm'][2]), abs(r['utm'][3] - v['utm'][3]))
            chk(f'{n}: UTM zone, band and E/N within 1 cm of PROJ ({du * 1000:.2f} mm)', r['utm'][:2] == v['utm'][:2] and du < 0.01, (r['utm'], v['utm']))
            chk(f'{n}: MGRS read back to the centre of its 1 m square ({r["mgrsBack"]:.2f} m)', r['mgrsBack'] < 0.75)
            chk(f'{n}: UTM text read back ({r["utmBack"] * 1000:.2f} mm)', r['utmBack'] < 0.01)
            chk(f'{n}: Map accepts the MGRS reference ({r["mapBack"]:.2f} m)', r['mapBack'] < 0.75)
            if 'sk42' in v:
                s, w = r['sk42'], v['sk42']
                dll = max(abs(s[0] - w[0]), abs(s[1] - w[1])) * 111320; dxy = max(abs(s[3] - w[3]), abs(s[4] - w[4]))
                chk(f'{n}: SK-42 position within 1 cm of PROJ ({dll * 1000:.2f} mm)', dll < 0.01, (s, w))
                chk(f'{n}: SK-42 Gauss-Kruger zone and X/Y within 1 cm of PROJ ({dxy * 1000:.2f} mm)', s[2] == w[2] and dxy < 0.01, (s, w))
                chk(f'{n}: SK-42 X/Y read back ({r["skBack"] * 1000:.2f} mm)', r['skBack'] < 0.01)
        sh = await pg.evaluate('''() => { const L = __K.locator; return [L.sheet(55.7520, 37.6175), L.sheet(55.7300, 37.4000), L.sheet(55.8100, 37.0800), L.sheet(40.1811, 44.5136), L.sheet(60.5, 30), L.sheet(-10, 30)]; }''')
        chk('sheet: Moscow centre on N-37-4 (1:100 000), N-37-4-В (1:50 000)', sh[0]['m100'] == 'N-37-4' and sh[0]['m50'] == 'N-37-4-В', sh[0])
        chk('sheet: Kuntsevo on N-37-3', sh[1]['m100'] == 'N-37-3', sh[1])
        chk('sheet: Pavlovskaya Sloboda on N-37-3-В', sh[2]['m50'] == 'N-37-3-В', sh[2])
        chk('sheet: Yerevan on K-38-138, K-38-XXXIII', sh[3]['m100'] == 'K-38-138' and sh[3]['m200'] == 'K-38-XXXIII', sh[3])
        chk('sheet: none above 60N or south of the equator (not covered)', sh[4] is None and sh[5] is None, sh[4:])
        bad = await pg.evaluate('''() => { const L = __K.locator, t = s => { try { return L.parseGrid(s); } catch (e) { return 'ERR ' + e.message; } };
            return [t('38T AK 58590 47971'), t('38T MK 5859 479'), t('40.18, 44.51'), t('IO94hm'), t('X 123 Y 456')]; }''')
        chk('parse: column letter not used in the zone is refused', str(bad[0]).startswith('ERR Column letter A'), bad[0])
        chk('parse: uneven digit groups are refused', str(bad[1]).startswith('ERR Not an MGRS'), bad[1])
        chk('parse: lat/lon, locator and short numbers are not taken as grid references', bad[2:] == [None, None, None], bad[2:])
        # Locator window
        await pg.evaluate('__K.launch("locator")'); W = '.win:has(.locgrid)'
        await pg.wait_for_selector(W)
        await pg.fill(W + ' input[placeholder="lat  e.g. 54.2797"]', '40.1811'); await pg.fill(W + ' input[placeholder="lon  e.g. -0.4044"]', '44.5136')
        txt = await pg.inner_text(W + ' .locres')
        chk('Locator shows UTM, MGRS, SK-42 grid and map sheet', all(x in txt for x in ['38T 458590 4447971', '38T MK 58590 47971', 'X 4449842 Y 8458679 (zone 8)', 'K-38-138 (1:100 000)']), txt)
        await pg.fill(W + ' input[placeholder="MGRS, UTM or SK-42 X Y"]', 'X 4517915 Y 8402830')
        latv = float(await pg.input_value(W + ' input[placeholder="lat  e.g. 54.2797"]')); lonv = float(await pg.input_value(W + ' input[placeholder="lon  e.g. -0.4044"]'))
        chk('Locator: an SK-42 grid reference sets the position (Gyumri)', abs(latv - 40.7894) < 2e-5 and abs(lonv - 43.8475) < 2e-5, (latv, lonv))
        await pg.fill(W + ' input[placeholder="MGRS, UTM or SK-42 X Y"]', '38T AK 1 1')
        chk('Locator: a malformed reference shows an error', 'Column letter A' in await pg.inner_text(W + ' .locres'))
        await pg.fill(W + ' input[placeholder="other locator / lat,lon / grid ref"]', '38T MK 58590 47971')
        await pg.fill(W + ' input[placeholder="lat  e.g. 54.2797"]', '40.7894'); await pg.fill(W + ' input[placeholder="lon  e.g. -0.4044"]', '43.8475')
        txt = await pg.inner_text(W + ' .locres')
        km = re.search(r'To other\s*([0-9.]+) km', txt)
        chk('Locator: distance from Gyumri to a grid reference in Yerevan, 85 to 92 km', km is not None and 85 < float(km.group(1)) < 92, txt[-200:])
        chk('no page errors', not errs, errs)
        await b.close()
    print(f'{len(OK)} passed, {len(BAD)} failed')

if __name__ == '__main__':
    asyncio.run(main())
