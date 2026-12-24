# Messenger radio over RNode firmware: two browsers, each with a simulated RNode (test/modem/sim_rnode.js); the "air" between them is relayed here.
# Run from the repo root after: node build.mjs --test
import asyncio, json, math, pathlib, re, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import t20_messenger as T
from playwright.async_api import async_playwright
ROOT = T.ROOT; W = T.W; chk = T.chk
LIB = (ROOT / 'src/lib-modem.js').read_text(); SIM = (ROOT / 'test/modem/sim_rnode.js').read_text()
VEC = json.loads((ROOT / 'test/modem/rnode_vectors.json').read_text())
INIT = T.INIT + '(function(){const module={exports:{}};' + LIB + ';window.__D=module.exports;})();' + SIM
async def person(b, name):
    ctx = await b.new_context(viewport={'width': 1300, 'height': 860}); pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append('pageerror ' + str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    await pg.add_init_script(INIT); await pg.goto(T.URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
    await pg.evaluate('__K.vault.create(%r)' % T.PW); await pg.evaluate('__K.launch("messenger")')
    await pg.wait_for_selector(W + ' input[placeholder^="Your name"]'); await pg.fill(W + ' input[placeholder^="Your name"]', name)
    await pg.click(W + ' button:text-is("Create my identity")'); await pg.wait_for_selector('.mg-me')
    return pg, errs
async def toasts(pg): return await pg.inner_text('.toasts')
async def open_radio(pg, label='Radio'):
    await pg.click(W + ' button:text-is("%s")' % label); await pg.wait_for_selector('.dlg:has-text("Radio")')
async def connect(pg):
    await open_radio(pg); await pg.click('.dlg button:text-is("Connect radio")'); await pg.wait_for_selector('.dlg:has-text("Connected")', timeout=15000)
async def relay(src, dst, rssi=-92):
    n = 0
    for fr in await src.evaluate('__sim.takeTx()'):
        await dst.evaluate('([f,r])=>__sim.rx(f,r,6)', [fr, rssi]); n += 1
    return n
async def send_txt(pg, s): await pg.fill(W + ' .mg-compose textarea', s); await pg.click(W + ' .mg-compose button:text-is("Send")'); await asyncio.sleep(0.5)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        A, ea = await person(b, 'Alice'); B, eb = await person(b, 'Bob')
        acode, _, _ = await T.my_code(A); bcode, _, _ = await T.my_code(B)
        await T.add_contact(B, acode); await T.close_dlg(B, 'Add contact'); await T.add_contact(A, bcode); await T.close_dlg(A, 'Add contact')
        await B.click('.mg-list .pi:has-text("Alice")'); await A.click('.mg-list .pi:has-text("Bob")')
        # connect; the first two detect requests are lost (board still starting), so a HELLO reaches the RNode in between
        await B.evaluate('__sim.ignoreDetect=2'); await connect(B)
        t = await T.dlg_text(B)
        chk('RNode found after lost detects, board and firmware shown', 'LilyGO T-Deck, RNode firmware 1.86 (ESP32)' in t, t)
        chk('DTR/RTS released so the board is not held in reset', await B.evaluate('JSON.stringify(__sim.signals)') == '{"dataTerminalReady":false,"requestToSend":false}')
        chk('standard preset in use, sync and preamble left to the firmware', 'In use: 869.525 MHz, SF9, 125 kHz, 14 dBm, duty 10 %. Sync word and preamble are set by the RNode firmware.' in t, t)
        chk('duty text says SHTF OS keeps the rest, with the RNode lock as second guard', "kept by SHTF OS, with the RNode's own one-hour limit" in t, t)
        chk('no SHTF-modem-only controls for an RNode', 'Refresh status' not in t and 'PRG button' not in t, t)
        fr = await B.evaluate('__sim.frames')
        on_at = await B.evaluate('__sim.onAt')
        chk('radio switched on exactly once, and only with the settings asked for', on_at == [{'freq': 869525000, 'bw': 125000, 'txp': 14, 'sf': 9}], on_at)
        hellos = [f for f in fr if f['cmd'] == 1 and f['data'] != [0x33, 0xD3, 0xE6, 0x08]]
        chk('the HELLO that reached the starting RNode came before its radio was on', len(hellos) >= 1 and all(not f['on'] for f in hellos), hellos)
        last_detect = max(i for i, f in enumerate(fr) if f['cmd'] == 8)
        cmds = [f['cmd'] for f in fr[last_detect:] if f['cmd'] not in (0x50, 0x48, 0x49)]
        chk('after the answered detect: board query, then the settings in Reticulum order, no SHTF frames', cmds == [8, 0x47, 1, 2, 3, 4, 5, 0x0B, 0x0C, 6], cmds)
        sent = ''.join('c0%02x%sc0' % (f['cmd'], ''.join('%02x' % x for x in f['data'])) for f in fr[last_detect:] if f['cmd'] in (1, 2, 3, 4, 5, 0x0B, 0x0C, 6))
        chk('setting bytes equal what Reticulum sends for the same preset', sent == VEC['cases'][0]['setup'], sent)
        chk('the RNode holds the one-hour lock at 10 percent', await B.evaluate('__sim.lt') == 1000)
        await T.close_dlg(B, 'Close'); await connect(A); await T.close_dlg(A, 'Close')
        chk('side button shows the radio is connected', await B.locator(W + ' button:text-is("Radio ●")').count() == 1)
        # send by radio
        await B.fill(W + ' .mg-compose textarea', 'radio hello'); await B.click(W + ' .mg-compose button:text-is("Send")')
        await B.wait_for_selector('.toasts:has-text("Sent by radio")'); await asyncio.sleep(0.3)
        chk('no hand-over dialog when the radio sent it', await B.locator('.dlg').count() == 0)
        tx = await B.evaluate('__sim.tx.slice()'); chk('exactly one packet handed to the RNode, 117 bytes', len(tx) == 1 and len(tx[0]) == 117, [len(x) for x in tx])
        chk('packet does not contain the plain text', bytes(tx[0]).find(b'radio hello') < 0)
        # second message at once: SHTF OS keeps the rest; nothing reaches the RNode
        expect = await B.evaluate('(()=>{const c=__D.checkConfig(__D.PRESETS.standard).cfg,a=Math.ceil(__D.rnAirtimeMs(c,117));return a+__D.restMs(a,c.duty)})()')
        await B.fill(W + ' .mg-compose textarea', 'second'); await B.click(W + ' .mg-compose button:text-is("Send")')
        await B.wait_for_selector('.toasts:has-text("resting")'); await asyncio.sleep(0.3)
        m = re.search(r'resting for (\d+) s', await toasts(B))
        chk('rest kept by SHTF OS: air time x 9 after the packet', m is not None and int(m.group(1)) in (math.ceil(expect / 1000) - 1, math.ceil(expect / 1000)), (m and m.group(1), expect))
        chk('the held message stays in the Outbox with no dialog', await B.locator('.dlg').count() == 0 and 'not handed over yet' in await B.inner_text(W + ' .mg-log'))
        chk('held packet never reached the RNode', len(await B.evaluate('__sim.tx')) == 1)
        # rest survives a disconnect and reconnect
        await open_radio(B, 'Radio ●'); await B.click('.dlg button:text-is("Disconnect")'); await asyncio.sleep(0.3)
        fr = await B.evaluate('__sim.frames'); tail = [(f['cmd'], f['data']) for f in fr[-2:]]
        chk('disconnect switches the RNode radio off and says the host left', tail == [(6, [0]), (0x0A, [0xFF])] and await B.evaluate('__sim.on') is False, tail)
        await B.click('.dlg button:text-is("Connect radio")'); await B.wait_for_selector('.dlg:has-text("Connected")', timeout=15000); await T.close_dlg(B, 'Close')
        await send_txt(B, 'third'); chk('rest still held after reconnecting', len(await B.evaluate('__sim.tx')) == 1 and 'resting' in await toasts(B))
        # relay to Alice; she opens it, and her receipt goes back over her RNode
        await relay(B, A)
        await A.wait_for_selector(W + ' .mg-log:has-text("radio hello")', timeout=8000); chk('Alice received the message over RNode', True)
        await asyncio.sleep(0.8); n = await relay(A, B)
        chk('Alice sent exactly one receipt packet back', n == 1, n)
        await B.wait_for_selector(W + ' .mg-log:has-text("delivered ✓")', timeout=8000); chk('Bob sees delivered after the radio receipt', True)
        # packets not for us (another network on the same channel) are counted, never stored
        await A.evaluate('(f)=>__sim.rx(f)', [1] + [7] * 116); await A.evaluate('(f)=>__sim.rx(f)', [0x08, 0x00] + [5] * 40); await asyncio.sleep(0.5)
        await A.evaluate('__sim.chtm(1.23)'); await asyncio.sleep(0.2)
        await open_radio(A, 'Radio ●'); t = await T.dlg_text(A)
        chk('foreign packets counted, not shown', re.search(r'Heard 3 packets, 2 not for you', t) is not None, t)
        chk('the RNode\'s own one-hour air time is shown', 'The RNode counts 1.23 % air time over the last hour.' in t, t)
        await T.close_dlg(A, 'Close')
        chk('foreign packets never created a stored message', await A.evaluate('document.querySelectorAll(".mg-b").length') == 1)
        await A.evaluate('__sim.error(4)'); await A.wait_for_selector('.toasts:has-text("send queue full")'); chk('RNode error shown in plain words', True)
        # illegal custom settings are stopped in the app; nothing reaches the RNode
        n0 = len(await B.evaluate('__sim.frames'))
        await open_radio(B, 'Radio ●'); await B.select_option('.dlg select >> nth=0', 'custom'); await B.wait_for_selector('.dlg input.inp.mono')
        await B.fill('.dlg input.inp.mono >> nth=0', '915.000'); await B.click('.dlg button:text-is("Save and apply")')
        await B.wait_for_selector('.dlg .err:has-text("868")'); chk('915 MHz refused, nothing sent to the RNode', len(await B.evaluate('__sim.frames')) == n0)
        await B.fill('.dlg input.inp.mono >> nth=0', '869.525'); await B.fill('.dlg input.inp.mono >> nth=3', '20'); await B.click('.dlg button:text-is("Save and apply")')
        await B.wait_for_selector('.dlg .err:has-text("dBm")'); chk('20 dBm refused, nothing sent to the RNode', len(await B.evaluate('__sim.frames')) == n0)
        await B.fill('.dlg input.inp.mono >> nth=3', '14'); await B.fill('.dlg input.inp.mono >> nth=0', '869.000'); await B.click('.dlg button:text-is("Save and apply")'); await asyncio.sleep(0.6)
        t = await T.dlg_text(B); chk('869.000 MHz accepted, duty clamped to 0.1 %, lock follows', 'In use: 869.000 MHz' in t and 'duty 0.1 %' in t and await B.evaluate('__sim.lt') == 10, t)
        chk('no testing override offered for an RNode', await B.locator('.dlg input[type=checkbox]').count() == 0)
        # a board that answers with another value than sent is not used
        await B.evaluate('__sim.echoOverride[3]=[13]'); await B.click('.dlg button:text-is("Save and apply")')
        await B.wait_for_selector('.toasts:has-text("did not take the radio settings")'); t = await T.dlg_text(B)
        chk('power echo mismatch leaves the radio unconfigured', 'Not configured yet.' in t, t)
        await B.evaluate('delete __sim.echoOverride[3]'); await B.click('.dlg button:text-is("Save and apply")'); await asyncio.sleep(0.6)
        chk('settings apply again once the echo matches', 'In use: 869.000 MHz' in await T.dlg_text(B))
        await T.close_dlg(B, 'Close')
        # old firmware refused
        C, ec = await person(b, 'Carol'); await C.evaluate('__sim.fw=[1,50]')
        await open_radio(C); await C.click('.dlg button:text-is("Connect radio")'); await C.wait_for_selector('.toasts:has-text("older than 1.52")')
        chk('firmware older than 1.52 refused, radio never configured', await C.evaluate('__sim.freq') == 0 and 'No radio connected.' in await T.dlg_text(C))
        await T.close_dlg(C, 'Close')
        # unplug
        await A.evaluate('__sim.unplug()'); await A.wait_for_selector('.toasts:has-text("disconnected")')
        chk('unplugging drops back to hand-over', await A.locator(W + ' .mg-compose button:text-is("Seal")').count() == 1 and await A.locator(W + ' button:text-is("Radio")').count() == 1)
        chk('no page errors', not ea and not eb and not ec, (ea + eb + ec)[:3])
        await b.close()
    print(len(T.OK), 'passed', len(T.BAD), 'failed'); sys.exit(1 if T.BAD else 0)
asyncio.run(main())
