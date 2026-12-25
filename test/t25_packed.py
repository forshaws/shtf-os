# Packed build: the untouched bundle boots to the desktop; a damaged or modified pack must refuse to boot.
# Run from the shtf-os repo root after: node build.mjs --test && node build.mjs --pack --test      Needs: playwright, google-chrome
import asyncio, gzip, json, pathlib, re
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
PACKED = ROOT / 'dist/shtf-os-packed.test.html'
PLAIN = ROOT / 'dist/shtf-os.test.html'
ESC = [0, 13, 60]   # same escape set as build.mjs and boot.js
PACK_RE = re.compile(r"""<script type="text/plain" id="pack" data-n="(\d+)" data-len='([^']*)'>(.*?)</script>""", re.S)

def from7(s, n):
    out, acc, bits = bytearray(), 0, 0
    def put(v):
        nonlocal acc, bits
        acc = ((acc << 7) | v) & 0x7fff; bits += 7
        if bits >= 8:
            bits -= 8
            if len(out) < n: out.append((acc >> bits) & 255)
    for ch in s:
        c = ord(ch)
        if c < 128: put(c)
        elif c - 256 < 384: put(ESC[(c - 256) >> 7]); put((c - 256) & 127)
        else: put(ESC[c - 256 - 384])
    return bytes(out)

def to7(buf):
    g, acc, bits = [], 0, 0
    for b in buf:
        acc = (acc << 8) | b; bits += 8
        while bits >= 7: bits -= 7; g.append((acc >> bits) & 127)
        acc &= (1 << bits) - 1
    if bits: g.append((acc << (7 - bits)) & 127)
    out, i = [], 0
    while i < len(g):
        if g[i] not in ESC: out.append(chr(g[i]))
        elif i + 1 < len(g): out.append(chr(256 + ESC.index(g[i]) * 128 + g[i + 1])); i += 1
        else: out.append(chr(256 + 384 + ESC.index(g[i])))
        i += 1
    return ''.join(out)

def unpack(html):
    m = PACK_RE.search(html); n = int(m.group(1)); parts = json.loads(m.group(2))
    u16 = gzip.decompress(from7(m.group(3), n)).decode('utf-8').encode('utf-16-le')   # lengths count UTF-16 units, as in JS
    out, p = [], 0
    for pid, ln in parts: out.append([pid, u16[2 * p:2 * (p + ln)].decode('utf-16-le')]); p += ln
    assert 2 * p == len(u16), 'part lengths do not cover the pack'
    return m, out

def u16len(t):
    return len(t.encode('utf-16-le')) // 2

def repack(html, parts):
    m = PACK_RE.search(html)
    gz = gzip.compress(''.join(t for _, t in parts).encode('utf-8'), 9)
    tag = '<script type="text/plain" id="pack" data-n="%d" data-len=\'%s\'>%s</script>' % (len(gz), json.dumps([[i, u16len(t)] for i, t in parts], separators=(',', ':')), to7(gz))
    return html[:m.start()] + tag + html[m.end():]

def edit_part(parts, pid, f):
    return [[i, f(t) if i == pid else t] for i, t in parts]

def make_cases():
    html = PACKED.read_text(encoding='utf-8')
    m, parts = unpack(html)
    body = m.group(3); k = len(body) // 2
    cases = {
        'untouched': (html, True),
        'repacked by this test, no change': (repack(html, parts), True),
        'one character changed in the pack': (html[:m.start(3) + k] + ('a' if body[k] != 'a' else 'b') + html[m.start(3) + k + 1:], False),
        'pack truncated': (html[:m.start(3) + k] + html[m.end(3):], False),
        'byte count off by one': (html.replace('data-n="%s"' % m.group(1), 'data-n="%d"' % (int(m.group(1)) - 1), 1), False),
        'part lengths shifted': (html.replace(m.group(2), json.dumps([[i, u16len(t) + (1 if j == 0 else -1 if j == 1 else 0)] for j, (i, t) in enumerate(parts)], separators=(',', ':')), 1), False),
        'kernel edited, valid gzip': (repack(html, edit_part(parts, 'kernel', lambda t: t.replace('K.fmtSize = n =>', 'K.fmtSize = n =>  ', 1))), False),
        'css edited, valid gzip': (repack(html, edit_part(parts, 'css', lambda t: t + '\n.bootfail{display:none}')), False),
        'module dropped from pack': (repack(html, [p for p in parts if p[0] != 'apps/system']), False),
    }
    i = html.rindex('</body>')
    cases['stray data-mod element added'] = (html[:i] + '<script type="text/plain" data-mod="kernel">x</script>' + html[i:], False)
    cases['extra script injected'] = (html[:i] + '<script>window.pwn=1</script>' + html[i:], False)
    return cases

# refusal text expected where it matters to the person reading the boot screen
EXPECT = {'one character changed in the pack': 'gzip data damaged', 'byte count off by one': 'gzip data damaged'}

def same_manifest():
    get = lambda p: re.search(r'<script type="application/json" id="manifest">(.*?)</script>', p.read_text(encoding='utf-8'), re.S).group(1)
    return get(PACKED) == get(PLAIN)

async def main():
    ok = True
    def chk(c, what):
        nonlocal ok
        print(('PASS ' if c else 'FAIL ') + what); ok = ok and c
    chk(same_manifest(), 'packed and plain builds carry the same signed manifest (same fingerprint)')
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        for name, (h, boots) in make_cases().items():
            f = pathlib.Path('/tmp/t25_case.html'); f.write_text(h, encoding='utf-8')
            pg = await b.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(f.as_uri()); await pg.wait_for_selector('#boot .btn.pri, .bootfail', timeout=8000)
            refused = await pg.locator('.bootfail').count() > 0
            bad = [l for l in (await pg.inner_text('.bootlog')).split('\n') if l.startswith('✗')]
            if boots:
                chk(not refused and not bad, f'{name}: verifier passes')
                await pg.click('#boot .btn.pri'); await pg.wait_for_selector('.dock', timeout=8000)
                chk(not errs, f'{name}: desktop up, no page errors {errs[:1]}')
            else:
                css = await pg.evaluate('document.getElementById("css").textContent.length')
                pwn = await pg.evaluate('window.pwn || 0')
                chk(refused and not pwn, f'{name}: refused, nothing ran {bad[:1]}')
                if name.startswith('css'): chk(css == 0, f'{name}: edited css was never applied')
                if name in EXPECT: chk(any(EXPECT[name] in l for l in bad), f'{name}: boot screen says "{EXPECT[name]}"')
            await pg.close()
        await b.close()
    print('ALL PASS' if ok else 'SOME FAILED')

if __name__ == '__main__':
    asyncio.run(main())
