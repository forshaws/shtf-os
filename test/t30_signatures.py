# Signed files (.shtfsig): signing with the Messenger identity, checking against Messenger contacts, and every way a
# signature or file can be changed. Python's cryptography package checks signatures made in SHTF OS, and makes
# signatures that SHTF OS must accept, so the format is checked by a second implementation.
# Run from the shtf-os repo root after: node build.mjs --test      Needs: playwright, google-chrome, cryptography
import asyncio, base64, hashlib, pathlib
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat, PrivateFormat, NoEncryption
from playwright.async_api import async_playwright
ROOT = pathlib.Path(__file__).resolve().parent.parent
URL = 'file://' + str(ROOT / 'dist/shtf-os.test.html')
DLG = '.dlg'
OK = []; BAD = []
def chk(name, cond, extra=''):
    (OK if cond else BAD).append(name); print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else '  ' + str(extra)[:400]))
raw = lambda k: k.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
b64 = lambda b: base64.b64encode(b).decode()

# a second person ("Ani"), made outside SHTF OS
ANI_ED, ANI_X = Ed25519PrivateKey.generate(), X25519PrivateKey.generate()
def py_sign(data, name, by='Ani', when='2026-12-24T08:00:00.000Z', key=ANI_ED, xk=ANI_X):
    head = '\n'.join(['SHTF-SIG-1', 'file: ' + name, 'size: %d' % len(data), 'sha256: ' + hashlib.sha256(data).hexdigest(), 'signed: ' + when,
                      'by: ' + by, 'ed25519: ' + b64(raw(key)), 'x25519: ' + b64(raw(xk))]) + '\n'
    return head + 'sig: ' + b64(key.sign(head.encode())) + '\n'

SETUP = '''async ([ani, verified]) => { const K = __K, M = K.lib.msg, v = K.mount.active(), e = s => K.b64(s);
  const k = await M.newIdentity();
  await v.put('Messenger/identity.json', K.utf8(JSON.stringify({ v: 1, name: 'Arthur', created: 1, ed: { sk: e(k.ed.sk), pk: e(k.ed.pk) }, x: { sk: e(k.x.sk), pk: e(k.x.pk) } })), 'application/json');
  const contacts = ani ? [{ id: 'c1', name: 'Ani', edPk: ani[0], xPk: ani[1], fp: await M.fingerprint(K.unb64(ani[0]), K.unb64(ani[1])), verified, added: 1 }] : [];
  await v.put('Messenger/contacts.json', K.utf8(JSON.stringify({ v: 1, contacts })), 'application/json');
  return e(k.ed.pk); }'''
VERIFY = '''async ([b, t]) => { const r = await __K.lib.sig.verify(__K.unb64(b), t); return { ok: r.ok, why: r.why || '', name: r.name, by: r.by, fp: r.fp }; }'''

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 1400, 'height': 900}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
        await pg.evaluate("async () => { await __K.vault.create('pass-sig-pass-sig', 'sig.shtfvault'); }"); await pg.wait_for_timeout(300)
        my_pk = base64.b64decode(await pg.evaluate(SETUP, [[b64(raw(ANI_ED)), b64(raw(ANI_X))], True]))
        notice = 'Water at the north spring is safe again from 24 December.\nMeet at the school at 10:00.\n'.encode()
        await pg.evaluate("(b) => __K.mount.active().put('Notices/water.txt', __K.unb64(b), 'text/plain')", b64(notice))

        # ---- made in SHTF OS, checked by Python
        t = await pg.evaluate('''async () => { const K = __K, v = K.mount.active(), k = await K.lib.sig.keys(v); return K.lib.sig.sign((await v.get('Notices/water.txt')).bytes, 'Notices/water.txt', k.me); }''')
        lines = t.rstrip('\n').split('\n'); head = '\n'.join(lines[:8]) + '\n'; f = dict(l.split(': ', 1) for l in lines[1:])
        try: Ed25519PublicKey.from_public_bytes(base64.b64decode(f['ed25519'])).verify(base64.b64decode(f['sig']), head.encode()); pv = True
        except Exception as e: pv = repr(e)
        chk('signature made in SHTF OS verifies with Python cryptography (Ed25519 over the first eight lines)', pv is True, pv)
        chk('signature names the file, its size and SHA-256, the signer and the Messenger signing key', lines[0] == 'SHTF-SIG-1' and f['file'] == 'water.txt' and f['size'] == str(len(notice)) and f['sha256'] == hashlib.sha256(notice).hexdigest() and f['by'] == 'Arthur' and base64.b64decode(f['ed25519']) == my_pk and len(lines) == 9, t)

        # ---- made by Python, checked in SHTF OS, and every way to break it
        good = py_sign(notice, 'water.txt')
        r = await pg.evaluate(VERIFY, [b64(notice), good])
        chk('signature made by Python is accepted, fingerprint as Messenger shows it', r['ok'] and r['by'] == 'Ani' and len(r['fp'].split()) == 8, r)
        r = await pg.evaluate(VERIFY, [b64(notice), good.replace('\n', '\r\n')])
        chk('CRLF line ends (Windows editors, mail) do not break a signature', r['ok'], r)
        cases = [
            ('one byte of the file changed', notice.replace(b'safe', b'SAFE'), good, 'changed after it was signed'),
            ('a byte added to the file', notice + b'!', good, 'changed after it was signed'),
            ('the name in the signature changed', notice, good.replace('by: Ani', 'by: Mayor'), 'does not match its own text'),
            ('the date in the signature changed', notice, good.replace('2026-12-24', '2026-12-25'), 'does not match its own text'),
            ('file and SHA-256 line both changed', notice + b'x', good.replace(hashlib.sha256(notice).hexdigest(), hashlib.sha256(notice + b'x').hexdigest()).replace('size: %d' % len(notice), 'size: %d' % (len(notice) + 1)), 'does not match its own text'),
            ('signing key swapped for another', notice, good.replace(b64(raw(ANI_ED)), b64(raw(Ed25519PrivateKey.generate()))), 'does not match its own text'),
            ('signature bytes changed', notice, (lambda L: '\n'.join(L[:8] + ['sig: ' + b64(bytes([base64.b64decode(L[8][5:])[0] ^ 1]) + base64.b64decode(L[8][5:])[1:])]) + '\n')(good.rstrip('\n').split('\n')), 'does not match its own text'),
            ('a line missing', notice, '\n'.join(good.split('\n')[:3] + good.split('\n')[4:]), 'damaged'),
            ('lines in another order', notice, (lambda L: '\n'.join([L[0], L[2], L[1]] + L[3:]))(good.split('\n')), 'damaged'),
            ('not a signature at all', notice, 'hello\n', 'not an SHTF signature'),
            ('signature cut short', notice, good[:-30], 'damaged'),
        ]
        for name, data, text, why in cases:
            r = await pg.evaluate(VERIFY, [b64(data), text])
            chk(f'refused: {name}', not r['ok'] and why in r['why'], r)

        # ---- in the Files app: sign, check, trust levels
        async def select(name):
            await pg.click(f'.win .tbl tbody tr:has-text("{name}")')
        async def dialog_text():
            await pg.wait_for_selector(DLG); t = await pg.inner_text(DLG); await pg.click(DLG + ' button:text-is("OK")'); await pg.wait_for_selector(DLG, state='detached'); return t
        await pg.evaluate("__K.launch('files', {})"); await pg.wait_for_timeout(400)
        await select('Notices/water.txt'); await pg.click('.win button:text-is("Sign")')
        await pg.wait_for_selector(DLG + ':has-text("Sign file")'); await pg.click(DLG + ' button:text-is("Sign")'); await pg.wait_for_timeout(500)
        has = await pg.evaluate("__K.mount.active().has('Notices/water.txt.shtfsig')")
        chk('Files: Sign writes water.txt.shtfsig beside the file', has)
        await select('Notices/water.txt.shtfsig'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('Files: own signature is reported as signed by you', 'Signed by you' in t and 'Digits:' in t, t)
        async def put(name, data, text):
            await pg.evaluate("([n, b, t]) => { const v = __K.mount.active(); return Promise.all([v.put(n, __K.unb64(b), 'text/plain'), v.put(n + '.shtfsig', __K.utf8(t), 'text/plain')]); }", [name, b64(data), text])
        await put('Notices/roads.txt', b'Road to the pass is closed.\n', py_sign(b'Road to the pass is closed.\n', 'roads.txt'))
        await pg.wait_for_timeout(300); await select('Notices/roads.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('Files: a contact whose digits were checked: "Signed by Ani"', 'Signed by Ani' in t and 'digits you checked' in t and 'not checked' not in t, t)
        await pg.evaluate(SETUP, [[b64(raw(ANI_ED)), b64(raw(ANI_X))], False])
        await select('Notices/roads.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('Files: a contact whose digits were not checked: warned', 'digits not checked' in t, t)
        await pg.evaluate(SETUP, [None, False])
        await select('Notices/roads.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('Files: a key that is not a contact: warned that the name is only a claim', 'key you do not know' in t and 'only a claim' in t, t)
        await put('Notices/roads-copy.txt', b'Road to the pass is closed.\n', py_sign(b'Road to the pass is closed.\n', 'roads.txt'))
        await pg.wait_for_timeout(300); await select('Notices/roads-copy.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('Files: a renamed file still checks, and the original name is shown', 'signed under the name “roads.txt”' in t, t)
        chk('Files: a renamed file says the name may matter', 'check it' in t, t)
        await pg.evaluate("async () => { const K = __K, v = K.mount.active(), b = K.utf8('Well 3 is safe.\\n'), k = await K.lib.sig.keys(); await v.put('Notices/water-renamed.txt', b, 'text/plain'); await v.put('Notices/water-renamed.txt.shtfsig', K.utf8(await K.lib.sig.sign(b, 'well-3.txt', k.me)), 'text/plain'); }")
        await pg.wait_for_timeout(300); await select('Notices/water-renamed.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('Files: own signature on a renamed file is a warning, not a plain green verdict', 'Signed by you (renamed)' in t, t)
        await put('Notices/fake.txt', b'Road to the pass is OPEN.\n', py_sign(b'Road to the pass is closed.\n', 'fake.txt'))
        await pg.wait_for_timeout(300); await select('Notices/fake.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('Files: a changed notice is reported as NOT valid', 'NOT valid' in t and 'changed after it was signed' in t, t)
        await pg.evaluate("() => __K.mount.active().del('Messenger/identity.json')")
        await select('Notices/roads.txt'); await pg.click('.win button:text-is("Sign")'); t = await dialog_text()
        chk('Files: without a Messenger identity, Sign explains what to do', 'No identity yet' in t and 'Messenger' in t, t)
        # ---- a second, received vault cannot vouch for a key: trust comes from the home vault only
        MAYOR_ED, MAYOR_X = Ed25519PrivateKey.generate(), X25519PrivateKey.generate()
        await pg.evaluate("async () => { await __K.vault.create('pass-other-pass-other', 'received.shtfvault'); }"); await pg.wait_for_timeout(300)
        chk('second vault is active and is not the home vault', await pg.evaluate("() => __K.mount.active() !== __K.home && __K.home && __K.home.state === 'open'"))
        e = lambda k: b64(raw(k))
        await pg.evaluate("""([ed, x, sk]) => { const K = __K, v = K.mount.active();
          const contacts = [{ id: 'c9', name: 'Mayor', edPk: ed, xPk: x, fp: 'x', verified: true, added: 1 }];
          return Promise.all([v.put('Messenger/contacts.json', K.utf8(JSON.stringify({ v: 1, contacts })), 'application/json'),
            v.put('Messenger/identity.json', K.utf8(JSON.stringify({ v: 1, name: 'Mayor', created: 1, ed: { sk, pk: ed }, x: { sk: x, pk: x } })), 'application/json')]); }""",
          [e(MAYOR_ED), e(MAYOR_X), b64(MAYOR_ED.private_bytes(Encoding.Raw, PrivateFormat.Raw, NoEncryption()))])
        # the received vault also claims to be home; lock and unlock it so the desktop reads that claim
        await pg.evaluate("async () => { const v = __K.mount.active(); await v.put('System/settings.json', __K.utf8(JSON.stringify({ home: true })), 'application/json'); v.lock(); await v.unlock('pass-other-pass-other'); }"); await pg.wait_for_timeout(500)
        st = await pg.evaluate("() => ({ homeIsReceived: __K.home === __K.mount.active(), trustIsFirst: __K.sigTrust === __K.vaults[0] })")
        chk('received vault that claims home: desktop takes it as home, signature trust stays with the first vault', st['homeIsReceived'] and st['trustIsFirst'], st)
        order = b'All residents must leave the valley tonight.\n'
        await put('Notices/order.txt', order, py_sign(order, 'order.txt', by='Mayor', key=MAYOR_ED, xk=MAYOR_X))
        await pg.wait_for_timeout(300); await select('Notices/order.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('received vault listing the key as a checked contact: not trusted, "a key you do not know"', 'Signed by a key you do not know' in t and 'Signed by Mayor' not in t, t)
        chk('the verdict names the vault that lists the key, and why it is not trusted', 'received' in t and 'lists this key as “Mayor”' in t and 'any vault can list any key' in t, t)
        await select('Notices/order.txt'); await pg.click('.win button:text-is("Sign")'); t = await dialog_text()
        chk('Sign never uses an identity from a vault other than the trusted one', 'No identity yet' in t, t)
        await pg.evaluate("""([ed, x]) => { const K = __K, v = K.mount.active(); return v.put('Messenger/contacts.json', K.utf8(JSON.stringify({ v: 1, contacts: [{ id: 'c8', name: 'Ma\u202eroyor\u2028Signed by you', edPk: ed, xPk: x, fp: 'x', verified: true, added: 1 }] })), 'application/json'); }""", [e(MAYOR_ED), e(MAYOR_X)])
        await select('Notices/order.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('names from a vault are shown without bidi or line-separator characters', '\u202e' not in t and '\u2028' not in t, repr(t[-300:]))
        await pg.evaluate("() => __K.vaults[0].lock()"); await pg.wait_for_timeout(300)
        await put('Notices/ani.txt', b'Water is safe.\n', py_sign(b'Water is safe.\n', 'ani.txt'))
        await pg.evaluate("""([ed, x]) => { const K = __K, v = K.mount.active(); return v.put('Messenger/contacts.json', K.utf8(JSON.stringify({ v: 1, contacts: [{ id: 'c1', name: 'Ani', edPk: ed, xPk: x, fp: 'x', verified: true, added: 1 }] })), 'application/json'); }""", [b64(raw(ANI_ED)), b64(raw(ANI_X))])
        await pg.wait_for_timeout(300); await select('Notices/ani.txt'); await pg.click('.win button:text-is("Check signature")'); t = await dialog_text()
        chk('trusted vault locked: nothing is trusted, and the verdict says why', 'Signed by Ani' not in t and 'No vault is trusted' in t, t)
        chk('no page errors', not errs, errs)
        await b.close()
    print(f'\n{len(OK)} passed, {len(BAD)} failed'); raise SystemExit(1 if BAD else 0)

asyncio.run(main())
