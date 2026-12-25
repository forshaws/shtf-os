# Russian interface: the language list in Quick settings, the Messenger texts in Russian, patterns with values, English untouched.
# Run from the repo root after: node build.mjs --test
import asyncio, pathlib, sys
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import t20_messenger as T
from playwright.async_api import async_playwright
W = T.W; chk = T.chk
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1300, 'height': 860}); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        await pg.add_init_script(T.INIT); await pg.goto(T.URL); await pg.wait_for_selector('#boot .btn'); await pg.click('#boot .btn'); await pg.wait_for_selector('.dock')
        await pg.evaluate('__K.vault.create(%r)' % T.PW)
        chk('English by default, nothing swapped', await pg.evaluate('__K.lang.current') == 'en' and await pg.evaluate('__K.t("Cancel")') == 'Cancel')
        chk('Russian offered in the language list', await pg.evaluate('JSON.stringify(__K.lang.list())') == '[{"id":"en","name":"English"},{"id":"ru","name":"Русский"}]')
        await pg.click('.pill.sq[title="Quick settings"]'); await pg.wait_for_selector('text=Language')
        await pg.select_option('select:has(option[value="ru"])', 'ru'); await pg.wait_for_selector('.toasts:has-text("сменят язык")')
        chk('choosing Russian switches the kernel and is kept in the desktop settings', await pg.evaluate('__K.lang.current') == 'ru' and await pg.evaluate('__K.settings.lang') == 'ru')
        await pg.keyboard.press('Escape'); await pg.click('.pill.sq[title="Quick settings"]'); await pg.wait_for_selector('h5:text-is("Оформление")')
        chk('quick settings in Russian', await pg.locator('h5:text-is("Оформление")').count() == 1 and await pg.locator('span:text-is("Язык")').count() == 1)
        await pg.keyboard.press('Escape')
        await pg.evaluate('__K.launch("messenger")'); await pg.wait_for_selector(W + ' input[placeholder="Ваше имя, как его увидят другие"]')
        t = await pg.inner_text(W)
        chk('Messenger setup in Russian', 'Настройка мессенджера' in t and 'Создать мой профиль' in t, t[:300])
        chk('window title in Russian', 'Мессенджер' in await pg.inner_text(W + ' .wt'))
        await pg.fill(W + ' input[placeholder="Ваше имя, как его увидят другие"]', 'Алиса'); await pg.click(W + ' button:text-is("Создать мой профиль")'); await pg.wait_for_selector('.mg-me')
        chk('pattern with a value: window title keeps the name', await pg.inner_text(W + ' .wt') == 'Мессенджер — Алиса', await pg.inner_text(W + ' .wt'))
        t = await pg.inner_text(W)
        chk('main view texts in Russian', 'Добавить контакт' in t and 'Получить' in t and 'Сеть' in t and 'Радио' in t, t[:400])
        await pg.click(W + ' button:text-is("Радио")'); await pg.wait_for_selector('.dlg:has-text("Настройки радио")')
        t = await T.dlg_text(pg)
        chk('radio dialog in Russian', 'Подключить радио' in t and 'Сохранить и применить' in t and 'нелицензируемых каналах 868 МГц' in t, t[:500])
        await T.close_dlg(pg, 'Закрыть')
        chk('the user\'s own text is left as typed', await pg.evaluate('__K.t("Алиса")') == 'Алиса' and await pg.evaluate('__K.t("radio hello")') == 'radio hello')
        chk('pattern fills values in order', await pg.evaluate('__K.t("Receipt from Bob: delivered.")') == 'Подтверждение от Bob: доставлено.')
        chk('a text with no Russian stays English', await pg.evaluate('__K.t("Crate of tinned beans")') == 'Crate of tinned beans')
        chk('a number pattern matches a count', await pg.evaluate('__K.t("3 files")') == 'Файлов: 3')
        chk('a number pattern leaves the user\'s own text alone', await pg.evaluate('__K.t("Old files")') == 'Old files')
        chk('the more specific pattern wins over a shorter one with the same start',
            await pg.evaluate('__K.t("4 points · total 2.1 km")') == 'Точек: 4 · всего 2.1 km')
        await pg.evaluate('__K.lang.set("en")')
        chk('back to English: nothing swapped', await pg.evaluate('__K.t("Cancel")') == 'Cancel' and await pg.evaluate('__K.t("Receipt from Bob: delivered.")') == 'Receipt from Bob: delivered.')
        chk('no page errors', not errs, errs[:3])
        await b.close()
    print(len(T.OK), 'passed', len(T.BAD), 'failed'); sys.exit(1 if T.BAD else 0)
asyncio.run(main())
