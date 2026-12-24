# Vault repair data: Reed-Solomon parity written at every save, used on open to rebuild lost or changed sectors.
# Run from the shtf-os repo root after: node build.mjs --test      Needs: playwright, google-chrome
# The Python check tool (tools/shtfvault-check.py) has its own decoder; it must rebuild the same bytes as the browser.
import asyncio, base64, pathlib, subprocess, sys, tempfile, os
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = 'file://' + str(ROOT / 'dist/shtf-os.test.html')
TOOL = str(ROOT / 'tools/shtfvault-check.py')
PW = 'correct horse battery staple'
DLG = '.dlg'
OK = []; BAD = []
def chk(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  ' + str(extra)[:400]))

BUILD = '''async (pw) => {
  const K = __K, V = K.vault, t = s => K.utf8(s), rnd = n => { const b = new Uint8Array(n); for (let i = 0; i < n; i += 65536) crypto.getRandomValues(b.subarray(i, i + 65536)); return b; };
  await V.create(pw, 'par.shtfvault'); const v = K.mount.active();
  await v.put('a.txt', t('alpha')); await v.put('big.bin', rnd(600000)); await v.put('notes.txt', t('notes v1')); await v.put('mid.bin', rnd(90000)); await v.put('notes.txt', t('notes v2'));
  const plain = new Uint8Array(await v.toBlob().arrayBuffer());
  let t0 = performance.now(); const full = new Uint8Array(await (await v.fileBlob()).arrayBuffer()); const ms = performance.now() - t0;
  return { plain: K.b64(plain), full: K.b64(full), ms, files: v.list().map(f => f.name + ' ' + f.sha) };
}'''
# open bytes in an unmounted vault object, unlock, verify; returns what came out
OPEN = '''async ([b, pw]) => { const K = __K, w = K.vaultFlows.makeVault(), o = {};
  try { await w.load(K.unb64(b), 'x.shtfvault', { kind: 'file' }); } catch (e) { return { err: e.message }; }
  o.repaired = w.repaired; o.recs = w.recs.length; o.dirty = w.dirty; o.handle = !!w.handle;
  o.plain = K.b64(new Uint8Array(await w.toBlob().arrayBuffer()));
  await w.unlock(pw); const vr = await w.verify(); o.verify = vr.ok; o.errors = vr.errors;
  o.files = w.list().map(f => f.name + ' ' + f.sha); return o; }'''

def tool(*args):
    r = subprocess.run([sys.executable, TOOL, *args], capture_output=True, text=True)
    return r.returncode, r.stdout + r.stderr

def layout(P):
    n = -(-P // 512); g = max(1, -(-n // 200)); return n, g, max(2, -(-(-(-n // g)) // 12))

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1280, 'height': 860}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.add_init_script('window.showSaveFilePicker=undefined;window.showOpenFilePicker=undefined;')
        await pg.goto(URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
        r = await pg.evaluate(BUILD, PW)
        plain, full, files = base64.b64decode(r['plain']), base64.b64decode(r['full']), r['files']
        P = len(plain); n, g, m = layout(P)
        chk(f'saved file = the records, then repair data ({len(full) / P - 1:.1%} extra for {P} bytes, {r["ms"]:.0f} ms)', full[:P] == plain and 0.04 < len(full) / P - 1 < 0.15, (len(full), P))
        chk('repair record is shaped like a record: the Python tool sees an intact chain with one more record', 'Chain       OK' in tool(write(full))[1] and 'Repair data present, no damaged sectors' in tool(write(full))[1], tool(write(full))[1])
        print(f'     layout: {n} sectors, {g} groups, {m} parity sectors each, longest repairable run {g * m} sectors')

        def damage(spans, fill=b'\0'):
            x = bytearray(full)
            for a, z in spans: x[a:z] = (fill * (z - a))[:z - a] if fill != b'?' else os.urandom(z - a)
            return bytes(x)
        S = 512
        cases = {
            'clean': full,
            'first sector (magic and header) and 4 more lost': damage([(0, S), (3 * S, 4 * S), (50 * S, 52 * S), (700 * S, 701 * S)]),
            '10 sectors overwritten with random bytes': damage([(k * 97 * S, k * 97 * S + S) for k in range(1, 11)], b'?'),
            f'longest repairable run ({g * m} sectors in a row)': damage([(20 * S, (20 + g * m) * S)]),
            'a single changed byte': damage([(777, 778)], b'\x5a'),
            'last sector lost (end copy of the descriptor)': damage([(len(full) - S, len(full))]),
            'last sector and a data sector lost': damage([(len(full) - S, len(full)), (9 * S, 10 * S)]),
            'repair data damaged, data intact': damage([(P + 200, P + 900), (len(full) - 5000, len(full) - 3000)]),
        }
        want = {'clean': 0, 'first sector (magic and header) and 4 more lost': 5, '10 sectors overwritten with random bytes': 10, f'longest repairable run ({g * m} sectors in a row)': g * m,
                'a single changed byte': 1, 'last sector lost (end copy of the descriptor)': 0, 'last sector and a data sector lost': 1, 'repair data damaged, data intact': 0}
        for name, data in cases.items():
            o = await pg.evaluate(OPEN, [base64.b64encode(data).decode(), PW])
            good = 'err' not in o and o['repaired'] == want[name] and base64.b64decode(o['plain']) == plain and o['verify'] and o['files'] == files and o['recs'] == 6
            chk(f'{name}: {o.get("repaired")} sector(s) rebuilt, every byte as saved, all files verify', good, o)
            if 'err' not in o:
                chk(f'{name}: ' + ('Save writes a new file, never over the damaged one' if want[name] else 'opens as usual, bound to its file'), (o['dirty'], o['handle']) == ((True, False) if want[name] else (False, True)), o)
        # one sector more than a group can lose
        over = damage([(20 * S, (20 + g * m + 1) * S)])
        o = await pg.evaluate(OPEN, [base64.b64encode(over).decode(), PW])
        chk('too much damage: refused as before, and the message says why repair was impossible', 'err' in o and 'repair data cannot fix' in o['err'] and f'at most {m}' in o['err'], o)
        # ---- the repair-record exemption is decided by authenticated metadata, never by the ivD bytes
        sp = bytearray(plain)   # the records without their repair record
        o = 12 + int.from_bytes(sp[8:12], 'big'); last = None
        while o < len(sp): l = int.from_bytes(sp[o:o + 4], 'big'); last = o + 4; o += 4 + l
        mlen = int.from_bytes(sp[last + 48:last + 52], 'big'); ivd = last + 52 + mlen
        sp[ivd:ivd + 12] = b'SHTF-PARITY1'; sp[ivd + 20] ^= 0x5a
        r = await pg.evaluate("""async ([b, pw]) => { const K = __K, w = K.vaultFlows.makeVault(); await w.load(K.unb64(b), 'iv.shtfvault', { kind: 'file' }); await w.unlock(pw); return await w.verify(); }""", [base64.b64encode(bytes(sp)).decode(), PW])
        chk('Verify: a record whose ivD imitates the repair marker is still authenticated, and fails', not r['ok'] and any('authentication failed' in e for e in r['errors']), r)
        # the tool reads the passphrase from the terminal; here getpass is replaced for the test run only
        r2 = subprocess.run([sys.executable, '-c', 'import getpass, runpy, sys; pw = sys.argv[3]; getpass.getpass = lambda *a: pw; sys.argv = [sys.argv[1], sys.argv[2], "--pass"]; runpy.run_path(sys.argv[0], run_name="__main__")',
                             TOOL, write(bytes(sp)), PW], capture_output=True, text=True); txt = r2.stdout + r2.stderr
        chk('Python tool: the same record is reported, not skipped as repair data', 'does not authenticate' in txt, txt[-400:])
        # beyond repair, the recovered copy still works and does not list the repair data as a lost file
        r = await pg.evaluate("""async ([b, pw]) => { const K = __K, w = K.vaultFlows.makeVault(); let dmg = false;
          try { await w.load(K.unb64(b), 'x.shtfvault', { kind: 'file' }); } catch (e) { dmg = !!e.damaged; }
          const c = K.vaultFlows.makeVault(); await c.loadDamaged(K.unb64(b), 'x.shtfvault'); await c.unlock(pw);
          return { dmg, kept: c.recovery.kept, lost: c.recovery.lost.map(x => x.name == null ? null : x.name), files: c.list().map(f => f.name) }; }""", [base64.b64encode(over).decode(), PW])
        chk('too much damage: still marked as damage, so the recovered copy is offered', r['dmg'], r)
        chk('recovered copy of a file with repair data: the repair record is not reported as a lost file', '.shtf-repair-data' not in r['lost'] and '.shtf-repair-data' not in r['files'], r)
        chk('recovered copy keeps the records outside the damage', 'a.txt' in r['files'] and 'notes.txt' in r['files'], r)
        o = await pg.evaluate(OPEN, [base64.b64encode(full[:-1000]).decode(), PW])
        chk('cut-off file: no repair is attempted (the repair data belongs to a longer file)', 'err' in o and 'truncated' in o['err'] and 'repair data' not in o['err'], o)

        # the Python tool rebuilds the same bytes, independently
        with tempfile.TemporaryDirectory() as td:
            src, out = os.path.join(td, 'd.shtfvault'), os.path.join(td, 'r.shtfvault')
            open(src, 'wb').write(cases['10 sectors overwritten with random bytes'])
            rc, txt = tool(src, '--repair', out)
            chk('Python tool: --repair rebuilds exactly the bytes the browser rebuilds (10 random sectors)', rc == 0 and open(out, 'rb').read() == plain, txt)
            open(src, 'wb').write(cases['first sector (magic and header) and 4 more lost']); os.remove(out)
            rc, txt = tool(src, '--repair', out)
            chk('Python tool: --repair rebuilds a lost first sector', rc == 0 and open(out, 'rb').read() == plain, txt)
            rc, txt = tool(out)
            chk('Python tool: the rebuilt file has an intact chain', 'Chain       OK' in txt and 'Repair data none' in txt, txt)
            open(src, 'wb').write(over); os.remove(out)
            rc, txt = tool(src, '--repair', out)
            chk('Python tool: too much damage is reported, nothing written', rc != 0 and 'cannot repair' in txt and not os.path.exists(out), txt)

        # a build without repair support reads the repair record as an ordinary record; simulate that by breaking both descriptors
        r = await pg.evaluate('''async ([b, pw]) => { const K = __K, x = K.unb64(b), o = {};
          for (let i = x.length - 1; i >= 7; i--) if (K.unutf8(x.subarray(i - 7, i + 1)) === 'SHTFPAR1') x[i - 7] = 0x58;
          const w = K.vaultFlows.makeVault(); await w.load(x, 'old.shtfvault'); o.recs = w.recs.length; await w.unlock(pw);
          o.list = w.list().map(f => f.name); o.verify = (await w.verify()).ok;
          await w.put('later.txt', K.utf8('added after an older build')); const y = new Uint8Array(await (await w.fileBlob()).arrayBuffer());
          const z = K.vaultFlows.makeVault(); await z.load(y, 'old.shtfvault'); await z.unlock(pw);
          o.recs2 = z.recs.length; o.repaired2 = z.repaired; o.list2 = z.list().map(f => f.name); o.verify2 = (await z.verify()).ok;
          const d = y.slice(); d.fill(0, 512 * 30, 512 * 33); const q = K.vaultFlows.makeVault(); await q.load(d, 'old.shtfvault'); o.repaired3 = q.repaired;
          return o; }''', [base64.b64encode(full).decode(), PW])
        chk('older build: the repair record is one more record, hidden from the file list, chain intact', r['recs'] == 7 and '.shtf-repair-data' not in r['list'] and len(r['list']) == 5 and r['verify'], r)
        chk('file edited after an older build saved it: the stale repair record stays as history, new repair data protects the file', r['recs2'] == 8 and r['repaired2'] == 0 and 'later.txt' in r['list2'] and r['verify2'] and r['repaired3'] == 3, r)

        # locked vault: saved without repair data; compact copy carries repair data
        r = await pg.evaluate('''async (pw) => { const K = __K, v = K.mount.active(), o = {}, tail = async bl => K.unutf8(new Uint8Array(await bl.arrayBuffer()).subarray(-36, -28));
          v.lock(); o.locked = [(await v.fileBlob()).size, v.toBlob().size]; await v.unlock(pw);
          o.unlocked = (await v.fileBlob()).size > v.toBlob().size; const c = await v.compact(); o.compact = await tail(c.blob); return o; }''', PW)
        chk('locked vault: saved without repair data (its metadata needs the key)', r['locked'][0] == r['locked'][1] and r['unlocked'], r)
        chk('compact copy is written with repair data', r['compact'] == 'SHTFPAR1', r)

        # opening a damaged file from the desktop (unmount the original first: the same vault cannot be mounted twice)
        await pg.evaluate('() => { const v = __K.mount.active(); v.dirty = false; return __K.mount.unmount(v); }')
        await pg.evaluate('([b, n]) => { window.__done = false; __K.vaultFlows.openFlow(new File([__K.unb64(b)], n)).then(v => { window.__v = v; window.__done = true; }); }', [base64.b64encode(cases['first sector (magic and header) and 4 more lost']).decode(), 'damaged.shtfvault'])
        await pg.wait_for_selector(DLG + ':has-text("Vault repaired")'); txt = await pg.inner_text(DLG)
        chk('open: the user is told how many sectors were rebuilt and to save to good media', '5 damaged sectors were rebuilt' in txt and 'Save writes a new file' in txt, txt)
        await pg.click(DLG + ' button:text-is("OK")')
        await pg.wait_for_selector(DLG + ' input[placeholder="Passphrase"]'); await pg.fill(DLG + ' input[placeholder="Passphrase"]', PW); await pg.click(DLG + ' button:text-is("Unlock")')
        for _ in range(100):
            if await pg.evaluate('() => window.__done === true'): break
            await pg.wait_for_timeout(100)
        st = await pg.evaluate('() => [window.__v.state, window.__v.dirty, window.__v.handle, window.__v.list().length]')
        chk('open: unlocked, all files there, marked unsaved and not bound to the damaged file', st == ['open', True, None, 5], st)
        chk('no page errors', not errs, errs)
        await b.close()
    print(f'\n{len(OK)} passed, {len(BAD)} failed'); raise SystemExit(1 if BAD else 0)

_tmp = tempfile.mkdtemp()
def write(data):
    path = os.path.join(_tmp, 'v%d.shtfvault' % len(os.listdir(_tmp))); open(path, 'wb').write(data); return path

asyncio.run(main())
