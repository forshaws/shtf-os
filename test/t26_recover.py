# Damaged vault files: the strict loader still refuses them, and "Open a recovered copy" keeps every record that
# authenticates, reports what was lost, and never touches the damaged original.
# Run from the shtf-os repo root after: node build.mjs --test      Needs: playwright, google-chrome
import asyncio, base64, pathlib, time
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = 'file://' + str(ROOT / 'dist/shtf-os.test.html')
PW = 'correct horse battery staple'
DLG = '.dlg'
OK = []; BAD = []
def chk(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  ' + str(extra)[:300]))

# record layout (src/vault.js): u32 rlen | u32 seq | 32B prev | 12B ivM | u32 mlen | meta | 12B ivD | data
BUILD = '''async (pw) => {
  const K = __K, V = K.vault, t = s => K.utf8(s);
  await V.create(pw, 'base.shtfvault');                                    // record 0: runbook
  await V.put('a.txt', t('alpha'));                                        // 1
  await V.put('notes.txt', t('notes v1'));                                 // 2
  const big = new Uint8Array(300000); for (let i = 0; i < big.length; i += 65536) crypto.getRandomValues(big.subarray(i, i + 65536));
  await V.put('big.bin', big);                                             // 3
  await V.put('notes.txt', t('notes v2'));                                 // 4
  await V.put('b.txt', t('bravo'));                                        // 5
  await V.del('a.txt');                                                    // 6
  await V.put('notes.txt', t('notes v3'));                                 // 7
  await V.put('c.txt', t('charlie'));                                      // 8
  const base = new Uint8Array(await V.toBlob().arrayBuffer()), dv = new DataView(base.buffer);
  const recs = []; let off = 12 + dv.getUint32(8);
  while (off < base.length) { const rl = dv.getUint32(off); recs.push({ off, rl, mlen: dv.getUint32(off + 4 + 48) }); off += 4 + rl; }
  const raw = await V.rawKey(pw), rk = await K.recovery.encodeKey(raw); raw.fill(0);
  const c = {}, cp = () => base.slice(), flip = (b, i) => { b[i] ^= 0x5a; return b; };
  const dataAt = r => r.off + 4 + 64 + r.mlen, metaAt = r => r.off + 4 + 52;
  c.intact = cp();
  c.newestDamaged = flip(cp(), dataAt(recs[7]) + 2);                     // notes.txt v3 contents
  c.gap = cp(); c.gap.fill(0, dataAt(recs[4]) + 4, recs[5].off + 4);       // rec 4 contents and rec 5 length field
  c.sector = cp(); c.sector.fill(0, recs[5].off - 100, recs[5].off + 412); // 512 zero bytes: rec 4 to rec 7 hit
  c.bigLength = cp(); c.bigLength.fill(0, recs[3].off, recs[3].off + 4);  // length field of the 300 KB record
  c.truncated = base.slice(0, recs[8].off + 50);
  c.lastMeta = flip(cp(), metaAt(recs[8]) + 3);                          // only the newest record: the chain cannot see it
  c.header = flip(cp(), 14);
  const out = { rk, n: recs.length };
  for (const k in c) out[k] = K.b64(c[k]);
  return out;
}'''

async def page(b):
    pg = await b.new_page(viewport={'width': 1280, 'height': 860}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await pg.goto(URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
    return pg, errs

async def open_file(pg, b64, name='damaged.shtfvault'):
    await pg.evaluate('([b, n]) => { window.__done = false; __K.vaultFlows.openFlow(new File([__K.unb64(b)], n)).then(v => { window.__opened = v ? v.name : null; window.__done = true; }); }', [b64, name])

async def wait_done(pg):
    for _ in range(200):
        if await pg.evaluate('() => window.__done === true'): return
        await pg.wait_for_timeout(100)
    raise TimeoutError('open flow did not finish')

async def passphrase(pg, pw=PW):
    await pg.wait_for_selector(DLG + ' input[placeholder="Passphrase"]'); await pg.fill(DLG + ' input[placeholder="Passphrase"]', pw)
    await pg.click(DLG + ' button:text-is("Unlock")')

async def recovery_key(pg, rk):
    await pg.wait_for_selector(DLG + ' button:text-is("Use recovery key…")'); await pg.click(DLG + ' button:text-is("Use recovery key…")')
    await pg.wait_for_selector(DLG + ' textarea'); await pg.fill(DLG + ' textarea', rk); await pg.click(DLG + ' button:text-is("Unlock")')

async def report(pg):
    await pg.wait_for_selector(DLG + ':has-text("Recovered copy opened")', timeout=20000)
    txt = await pg.inner_text(DLG); await pg.click(DLG + ' button:text-is("OK")')
    await wait_done(pg)
    return txt

async def recover(pg, b64):
    await open_file(pg, b64)
    await pg.wait_for_selector(DLG + ':has-text("This vault file is damaged")'); await pg.click(DLG + ' button:text-is("Open a recovered copy…")')
    await passphrase(pg)
    return await report(pg)

FILES = '() => __K.mount.active().list().map(f => f.name).sort().join(",")'
READ = '(n) => __K.mount.active().get(n).then(f => __K.unutf8(f.bytes))'

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg, errs = await page(b)
        C = await pg.evaluate(BUILD, PW); await pg.close()
        chk('test vault has 9 records', C['n'] == 9, C['n'])

        # strict loader is unchanged: every damaged case is still refused by load()
        pg, errs = await page(b)
        r = await pg.evaluate('''async (c) => { const out = {}; for (const k of ['newestDamaged', 'sector', 'bigLength', 'truncated']) {
            const v = __K.vaultFlows.makeVault(); try { await v.load(__K.unb64(c[k]), 'x'); out[k] = 'loaded'; } catch (e) { out[k] = (e.damaged ? 'damaged: ' : '') + e.message; } } return out; }''', C)
        chk('strict load still refuses all damaged files, marked as damage', all(v.startswith('damaged: ') for v in r.values()), r)
        await pg.close()

        # 1. newest version of a file damaged: the older version is shown and the loss is named
        pg, errs = await page(b)
        txt = await recover(pg, C['newestDamaged'])
        chk('newest-version damage: report names the record and file', 'Record 7, “notes.txt”: contents damaged. An older version is shown.' in txt, txt)
        chk('newest-version damage: 8 records kept', 'holds 8 records' in txt, txt)
        chk('newest-version damage: older version of notes.txt is served', await pg.evaluate(READ, 'notes.txt') == 'notes v2')
        chk('newest-version damage: files as expected (a.txt stays deleted)', await pg.evaluate(FILES) == 'README - Recovery runbook.txt,b.txt,big.bin,c.txt,notes.txt', await pg.evaluate(FILES))
        st = await pg.evaluate('() => { const v = __K.mount.active(); return { name: v.name, handle: v.handle, dirty: v.dirty, head: v.head(), n: __K.vaults.length }; }')
        chk('recovered copy is new, unsaved, has no file handle and a -recovered name', st['name'] == 'damaged-recovered.shtfvault' and st['handle'] is None and st['dirty'] and st['n'] == 1, st)
        chk('report shows the new chain head', st['head'] in txt, txt)
        rt = await pg.evaluate('''async (pw) => { const a = __K.mount.active(), bytes = new Uint8Array(await a.toBlob().arrayBuffer());
            const v = __K.vaultFlows.makeVault(); await v.load(bytes, 'again'); await v.unlock(pw); const vr = await v.verify();
            return { ok: vr.ok, files: v.list().map(f => f.name).sort().join(','), notes: __K.unutf8((await v.get('notes.txt')).bytes), hist: v.history('notes.txt').length }; }''', PW)
        chk('saved recovered copy passes the strict loader and verify', rt['ok'] and rt['notes'] == 'notes v2', rt)
        chk('version history of surviving records is kept (notes.txt v1, v2)', rt['hist'] == 2, rt)
        chk('no page errors (newest-version case)', not errs, errs)
        await pg.close()

        # 2. damaged contents of one record and the length field of the next: resynchronises on the next authentic record
        pg, errs = await page(b)
        txt = await recover(pg, C['gap'])
        chk('gap: damaged older version named, newer version intact', 'Record 4, “notes.txt”: contents damaged. A newer version is intact.' in txt, txt)
        chk('gap: record with damaged length reported by number', 'Record 5 could not be read' in txt, txt)
        chk('gap: unknown losses explained', 'may have held a newer version' in txt, txt)
        chk('gap: everything after the damage kept (a.txt stays deleted)', await pg.evaluate(FILES) == 'README - Recovery runbook.txt,big.bin,c.txt,notes.txt' and await pg.evaluate(READ, 'notes.txt') == 'notes v3', await pg.evaluate(FILES))
        await pg.close()

        # 3. 512 zero bytes (one floppy sector) across four small records, including the deletion of a.txt
        pg, errs = await page(b)
        txt = await recover(pg, C['sector'])
        chk('sector: records 4 to 7 reported with the byte range', 'Records 4–7 could not be read (bytes ' in txt and 'holds 5 records' in txt, txt)
        chk('sector: record after the damage kept; a.txt back because its deletion was lost, as the report warns',
            await pg.evaluate(FILES) == 'README - Recovery runbook.txt,a.txt,big.bin,c.txt,notes.txt' and 'or a deletion (the file is back)' in txt, await pg.evaluate(FILES))
        await pg.close()

        # 4. length field of a 300 KB record zeroed: forward scan over the record body, in reasonable time
        pg, errs = await page(b)
        t0 = time.time(); txt = await recover(pg, C['bigLength']); dt = time.time() - t0
        chk('length damage: record 3 reported, 8 records kept', 'Record 3 could not be read' in txt and 'holds 8 records' in txt, txt)
        chk('length damage: big.bin gone, the rest present', await pg.evaluate(FILES) == 'README - Recovery runbook.txt,b.txt,c.txt,notes.txt', await pg.evaluate(FILES))
        chk(f'length damage: scan over 300 KB finished in {dt:.1f} s (limit 10 s)', dt < 10)
        await pg.close()

        # 5. truncated file
        pg, errs = await page(b)
        txt = await recover(pg, C['truncated'])
        chk('truncation: tail reported', 'Everything from record 8 to the end of the file could not be read' in txt, txt)
        chk('truncation: c.txt gone, notes v3 present', await pg.evaluate(FILES) == 'README - Recovery runbook.txt,b.txt,big.bin,notes.txt' and await pg.evaluate(READ, 'notes.txt') == 'notes v3')
        await pg.close()

        # 6. damaged metadata in the newest record: load passes, unlock finds it, a recovered copy is offered
        pg, errs = await page(b)
        await open_file(pg, C['lastMeta']); await passphrase(pg)
        await pg.wait_for_selector(DLG + ':has-text("This vault file is damaged")')
        msg = await pg.inner_text(DLG)
        chk('unlock-time damage: explained, not shown as a wrong passphrase', 'Record 8 is damaged' in msg and 'Wrong passphrase' not in msg, msg)
        await pg.click(DLG + ' button:text-is("Open a recovered copy…")'); await passphrase(pg)
        txt = await report(pg)
        chk('unlock-time damage: recovered copy without c.txt', 'Everything from record 8' in txt and await pg.evaluate(FILES) == 'README - Recovery runbook.txt,b.txt,big.bin,notes.txt', txt)
        n = await pg.evaluate('() => __K.vaults.map(v => v.name + ":" + v.state).join(",")')
        chk('unlock-time damage: damaged original stays mounted, locked and unchanged', n == 'damaged.shtfvault:locked,damaged-recovered.shtfvault:open', n)
        await pg.close()

        # 7. the same through recovery keys (passphrase not used at all)
        pg, errs = await page(b)
        await open_file(pg, C['lastMeta']); await recovery_key(pg, C['rk'])
        await pg.wait_for_selector(DLG + ':has-text("This vault file is damaged")'); await pg.click(DLG + ' button:text-is("Open a recovered copy…")')
        await recovery_key(pg, C['rk']); txt = await report(pg)
        chk('recovery key: damage offered and recovered copy opened', 'holds 8 records' in txt, txt)
        await pg.close()

        # 8. wrong passphrase for the recovered copy: refused, nothing stays mounted
        pg, errs = await page(b)
        await open_file(pg, C['newestDamaged'])
        await pg.wait_for_selector(DLG + ':has-text("This vault file is damaged")'); await pg.click(DLG + ' button:text-is("Open a recovered copy…")')
        await passphrase(pg, 'not the passphrase at all')
        await pg.wait_for_selector(DLG + ' .err:has-text("Wrong passphrase.")'); await pg.click(DLG + ' button:text-is("Cancel")')
        await wait_done(pg)
        chk('wrong passphrase: no recovered copy, nothing mounted', await pg.evaluate('() => [window.__opened, __K.vaults.length]') == [None, 0])
        await pg.close()

        # 9. damaged header: not recoverable (the salt is in it), plain error, no offer
        pg, errs = await page(b)
        await open_file(pg, C['header'])
        await pg.wait_for_selector(DLG + ':has-text("Cannot open vault")')
        chk('damaged header: plain error, no recovery offered', 'This vault file is damaged' not in await pg.inner_text(DLG))
        await pg.close()

        # 10. an intact vault opens exactly as before
        pg, errs = await page(b)
        await open_file(pg, C['intact'], 'base.shtfvault'); await passphrase(pg); await wait_done(pg)
        st = await pg.evaluate('() => { const v = __K.mount.active(); return [v.name, v.state, v.dirty, v.recs.length]; }')
        chk('intact vault: opens normally, no copy, not dirty', st == ['base.shtfvault', 'open', False, 9], st)
        chk('no page errors (intact case)', not errs, errs)
        await pg.close()
        # ---- a record from another copy of the vault is reported, not silently chained in
        pg, errs = await page(b)
        r = await pg.evaluate("""async (pw) => { const K = __K, F = K.vaultFlows, t = s => K.utf8(s);
          await K.vault.create(pw, 'h.shtfvault'); const A = K.mount.active(); await A.put('a.txt', t('alpha')); await A.put('b.txt', t('bravo'));
          const snap = new Uint8Array(await A.toBlob().arrayBuffer());
          await A.put('x.txt', t('history one')); const one = new Uint8Array(await A.toBlob().arrayBuffer());
          const B = F.makeVault(); await B.load(snap, 'h2.shtfvault'); await B.unlock(pw); await B.put('y.txt', t('history two')); await B.put('z.txt', t('two again'));
          const two = new Uint8Array(await B.toBlob().arrayBuffer());
          const recs = u => { const dv = new DataView(u.buffer), out = []; let o = 12 + dv.getUint32(8); while (o < u.length) { const l = dv.getUint32(o); out.push([o, o + 4 + l]); o += 4 + l; } return out; };
          const r1 = recs(one), r2 = recs(two), spliced = new Uint8Array([...one.subarray(0, r1[r1.length - 1][1]), ...two.subarray(r2[r2.length - 1][0])]);
          const C = F.makeVault(); let dmg = false; try { await C.load(spliced, 's.shtfvault'); } catch (e) { dmg = !!e.damaged; }
          const D = F.makeVault(); await D.loadDamaged(spliced, 's.shtfvault'); await D.unlock(pw);
          return { dmg, n1: r1.length, unlinked: D.recovery.unlinked, files: D.list().map(f => f.name).sort() }; }""", PW)
        chk('spliced copy: refused by the strict check, marked as damage', r['dmg'], r)
        chk('spliced copy: the record from the other copy is reported as not linked', r['unlinked'] == [r['n1']], r)
        # ---- a crafted file cannot make the recovery scan copy or decrypt megabytes at every offset
        r = await pg.evaluate("""async (pw) => { const K = __K, F = K.vaultFlows;
          await K.vault.create(pw, 'd.shtfvault', { seed: false }); const u = new Uint8Array(await K.mount.active().toBlob().arrayBuffer());
          const start = 12 + new DataView(u.buffer).getUint32(8), pat = new Uint8Array(2 << 20);
          for (let i = 0; i < pat.length; i += 8) { pat[i + 1] = 0x10; }   // every 8 bytes: length 1 MiB, sequence 0, metadata length 0
          const bytes = new Uint8Array([...u.subarray(0, start), ...pat]), D = F.makeVault(); await D.loadDamaged(bytes, 'd.shtfvault');
          const t0 = performance.now(); await D.unlock(pw); return { ms: performance.now() - t0, kept: D.recovery.kept, lost: D.recovery.lost.length }; }""", PW)
        chk(f'crafted file: the recovery scan stays bounded ({r["ms"]:.0f} ms), everything after the header reported lost', r['ms'] < 20000 and r['kept'] == 0 and r['lost'] >= 1, r)
        chk('no page errors (splice and crafted scan)', not errs, errs)
        await b.close()
    print(f'{len(OK)} passed, {len(BAD)} failed')

if __name__ == '__main__':
    asyncio.run(main())
