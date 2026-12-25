// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// Desktop shell: wallpaper, floating dock (apps + running indicators), launcher search (Ctrl/Cmd+K),
// vault & quick-settings popovers, theme toggle, global drag & drop, idle auto-lock.
(() => {
  const K = SHTF, { h } = K, F = K.vaultFlows;
  const SETFILE = 'System/settings.json';
  const DEFAULT_PINS = ['files', 'text', 'tools', 'basic', 'weather', 'locator', 'clock', 'auth', 'system', 'calendar'];
  K.settings = { autoLockMin: 15, lockOnHide: false, wallpaper: 'highlands', autoSave: true, weather: null, aprs: null, pins: DEFAULT_PINS.slice(), fileSort: 'name', fileDir: 1, fileView: 'details', lang: 'en' };
  K.home = null;   // the vault that holds the desktop settings (first vault unlocked, or the one marked as home)
  const CATS = [
    ['Files and documents', ['files', 'text', 'writer', 'archive', 'hex', 'images']],
    ['Organise', ['calendar', 'contacts', 'checklist']],
    ['Communications', ['mail', 'messenger', 'aprs', 'morse', 'terminal']],
    ['Media', ['camera', 'player']],
    ['Programming', ['basic', 'run', 'tools']],
    ['Field', ['locator', 'map', 'weather', 'clock']],
    ['Security and system', ['auth', 'system', 'host']],
  ];

  K.onStart(() => {
    const os = document.getElementById('os');
    const apps = [...K.apps.values()];
    const desktop = h('div', { class: 'desktop' });
    const winLayer = h('div', { class: 'windows' });
    const dock = h('div', { class: 'dock' });
    os.append(desktop);

    // ---------------------------------------------------------------- wallpaper
    let wall = null;
    const paintWall = () => { if (wall) wall.remove(); wall = K.wallpaper.render(K.settings.wallpaper, K.theme.effective()); desktop.prepend(wall); };
    desktop.append(winLayer, dock);
    paintWall();

    // ---------------------------------------------------------------- settings (kept inside the HOME vault, never in browser storage)
    const SORTS = ['name', 'size', 'mtime', 'type'], VIEWS = ['details', 'folders', 'compact'];
    const settingsObject = v => ({ theme: K.theme.mode, wallpaper: K.settings.wallpaper, autoLockMin: K.settings.autoLockMin, lockOnHide: K.settings.lockOnHide, autoSave: K.settings.autoSave, weather: K.settings.weather, aprs: K.settings.aprs,
      pins: K.settings.pins, fileSort: K.settings.fileSort, fileDir: K.settings.fileDir, fileView: K.settings.fileView, lang: K.settings.lang, home: !!v._homeMark });
    const putSettings = async (v, o) => {
      const json = JSON.stringify(o); if (v._setJson === json) return;
      await v.put(SETFILE, K.utf8(json), 'application/json'); v._setJson = json; v._set = o;
    };
    const saveSettings = async () => {
      const v = K.home; if (!v || v.state !== 'open' || !v._setReady) return;
      try { await putSettings(v, settingsObject(v)); } catch (e) { /* ignore */ }
    };
    K.saveSettings = saveSettings;
    const setTheme = m => { K.theme.set(m); saveSettings(); };
    const setWall = id => { K.settings.wallpaper = id; paintWall(); saveSettings(); rebuildPop(); };
    // Only the home vault's settings are applied. Other vaults are read but ignored, so opening someone else's vault cannot change your lock settings.
    const readSettings = async v => {
      v._set = null; v._setJson = null; v._homeMark = false;
      if (!v.has(SETFILE)) return;
      try { const t = K.unutf8((await v.get(SETFILE)).bytes), s = JSON.parse(t); if (s && typeof s === 'object') { v._set = s; v._setJson = JSON.stringify(s); v._homeMark = s.home === true; } } catch (e) { /* ignore */ }
    };
    const pickHome = () => {
      const open = K.vaults.filter(v => v.state === 'open' && v._setReady).sort((a, b) => a._seq - b._seq);
      return open.find(v => v._homeMark) || open[0] || null;
    };
    const applyHome = v => {
      K.home = v;
      const s = v._set; if (!s) return;     // a vault with no settings yet keeps what is on screen and receives it on the next change
      const S = K.settings;
      if (['auto', 'light', 'dark'].includes(s.theme)) K.theme.set(s.theme);
      S.wallpaper = typeof s.wallpaper === 'string' ? s.wallpaper : 'highlands';
      S.autoLockMin = Number.isFinite(s.autoLockMin) && s.autoLockMin >= 0 && s.autoLockMin <= 1440 ? s.autoLockMin : 15;
      S.lockOnHide = s.lockOnHide === true; S.autoSave = s.autoSave !== false;
      S.weather = s.weather && typeof s.weather === 'object' ? s.weather : null; S.aprs = s.aprs && typeof s.aprs === 'object' ? s.aprs : null;
      S.pins = Array.isArray(s.pins) ? s.pins.filter(x => typeof x === 'string').slice(0, 60) : DEFAULT_PINS.slice();
      S.fileSort = SORTS.includes(s.fileSort) ? s.fileSort : 'name'; S.fileDir = s.fileDir === -1 ? -1 : 1; S.fileView = VIEWS.includes(s.fileView) ? s.fileView : 'details';
      S.lang = typeof s.lang === 'string' && K.lang.has(s.lang) ? s.lang : 'en'; K.lang.set(S.lang);
      paintWall(); renderApps(true); K.emit('settings');
    };
    let seq = 0;
    const syncVaults = async () => {
      let changed = false;
      for (const v of [...K.vaults]) {
        if (v.state === 'open' && !v._setReady && !v._setLoading) { v._setLoading = true; try { await readSettings(v); } finally { v._setLoading = false; } v._seq = ++seq; v._setReady = true; changed = true; }
        else if (v.state !== 'open' && v._setReady) { v._setReady = false; v._set = null; v._setJson = null; v._homeMark = false; changed = true; }
      }
      if (changed || (K.home && !K.vaults.includes(K.home))) { const hv = pickHome(); if (hv && hv !== K.home) applyHome(hv); else if (hv && hv === K.home) rebuildPop(); }
    };
    K.on('vault', () => { syncVaults(); });
    // Make one vault the home vault explicitly (the choice is stored inside that vault; any other vault's mark is cleared).
    const markHome = async v => {
      if (v.state !== 'open' || !v._setReady) return K.ui.toast('Unlock that vault first', 'warn');
      for (const x of K.vaults) if (x !== v && x.state === 'open' && x._setReady && x._homeMark) { x._homeMark = false; try { await putSettings(x, { ...(x._set || {}), home: false }); } catch (e) { /* ignore */ } }
      v._homeMark = true; K.home = v; K.sigTrust = v;   // an explicit choice also makes it the vault whose contacts signatures trust
      await putSettings(v, settingsObject(v));
      K.ui.toast('Desktop settings now live in “' + K.mount.label(v) + '” (remember to Save it)', 'ok'); rebuildPop();
    };
    K.on('settings', () => rebuildPop());

    // ---------------------------------------------------------------- popovers
    let pop = null, popAnchor = null, popBuild = null;
    const closePop = () => { if (pop) { pop.remove(); pop = null; popAnchor = null; popBuild = null; } };
    const place = () => {
      if (!pop || !popAnchor) return; const a = popAnchor.getBoundingClientRect(), d = desktop.getBoundingClientRect();
      pop.style.left = Math.max(8, Math.min(d.width - pop.offsetWidth - 8, a.left + a.width / 2 - pop.offsetWidth / 2 - d.left)) + 'px';
    };
    const openPop = (anchor, build, width) => {
      const same = pop && popAnchor === anchor; closePop(); closeLauncher(); if (same) return;
      popAnchor = anchor; popBuild = build; pop = h('div', { class: 'pop', style: width ? { width: width + 'px' } : null }, build());
      desktop.append(pop); place();
    };
    const rebuildPop = () => { if (pop && popBuild) { K.clear(pop).append(popBuild()); place(); } };
    document.addEventListener('pointerdown', e => {
      if (pop && !pop.contains(e.target) && !(popAnchor && popAnchor.contains(e.target))) closePop();
      if (launcher && !launcher.contains(e.target) && !e.target.closest('.dk.launch')) closeLauncher();
    }, true);
    K.on('vault', rebuildPop); K.on('wins', rebuildPop);

    // ---------------------------------------------------------------- launcher
    let launcher = null;
    function closeLauncher() { if (launcher) { launcher.remove(); launcher = null; } }
    const actions = () => [
      { label: 'Toggle dark / light theme', icon: K.theme.effective() === 'dark' ? 'sun' : 'moon', run: () => setTheme(K.theme.effective() === 'dark' ? 'light' : 'dark') },
      { label: 'Lock all vaults', icon: 'lock', run: () => { K.mount.lockAll(); K.ui.toast('All vaults locked'); } },
      { label: 'Save all unsaved vaults', icon: 'save', run: async () => { for (const v of K.vaults.filter(x => x.dirty)) await v.save(); } },
      { label: 'Sync time from network', icon: 'clock', run: () => { K.launch('clock'); K.time.sync && K.time.sync().then(() => K.emit('time')); } },
      { label: 'Open a vault file…', icon: 'open', run: () => F.openPickFlow() },
      { label: 'Create a new vault…', icon: 'plus', run: () => F.createFlow() },
      { label: 'Change vault passphrase / keys…', icon: 'rotate', run: () => F.rekeyFlow(K.mount.active()) },
      { label: 'Create recovery key…', icon: 'key', run: () => F.recoveryCreate(K.mount.active()) },
      { label: 'Restart (wipe memory)', icon: 'x', run: () => location.reload() },
    ];
    function openLauncher() {
      if (launcher) return closeLauncher(); closePop();
      const inp = h('input', { placeholder: 'Search apps, files and actions…', spellcheck: false, autocomplete: 'off' });
      const res = h('div', { class: 'res' });
      launcher = h('div', { class: 'launcher' }, h('div', { class: 'sb' }, K.icon('search', 18), inp, h('span', { class: 'mut', style: { fontSize: '11px' } }, 'Esc')), res);
      desktop.append(launcher);
      let items = [], hi = 0;
      const run = it => { closeLauncher(); it.run(); };
      let content = [], cq = '', ctok = 0, ctimer = 0;
      const catOf = id => { const c = CATS.find(([, ids]) => ids.includes(id)); return c ? c[0] : 'Other'; };
      const draw = () => {
        const q = inp.value.trim().toLowerCase(); items = [];
        const m = s => !q || s.toLowerCase().includes(q);
        const mine = apps.filter(a => m(a.name + ' ' + (a.desc || '')));
        const order = q ? mine : CATS.flatMap(([, ids]) => ids.map(id => mine.find(a => a.id === id)).filter(Boolean)).concat(mine.filter(a => catOf(a.id) === 'Other'));
        order.forEach(a => items.push({ sec: q ? 'Apps' : catOf(a.id), label: a.name, sub: a.desc, icon: a.icon, appId: a.id, run: () => K.launch(a.id) }));
        if (q) {
          const hits = K.search.names(q, 12);
          hits.forEach(f => items.push({ sec: 'Files', label: f.name, sub: K.mount.label(f.vault), icon: 'text', run: () => K.openFile(f.name, f.vault) }));
          if (content.length && cq === q) content.forEach(c => items.push({ sec: 'Inside files', label: c.name, sub: c.snippet, icon: 'search', run: () => K.openFile(c.name, c.vault) }));
          const locked = K.vaults.filter(v => v.state === 'locked');
          if (locked.length) items.push({ sec: 'Files', label: locked.length + ' locked vault' + (locked.length > 1 ? 's' : '') + ' not searched — unlock to include', icon: 'unlock', run: () => F.unlockLoop(locked[0]) });
          else if (!K.vaults.length) items.push({ sec: 'Files', label: 'No vault mounted — mount one to search files', icon: 'open', run: () => F.openPickFlow() });
        }
        actions().filter(a => m(a.label)).forEach(a => items.push({ sec: 'Actions', label: a.label, icon: a.icon, run: a.run }));
        hi = Math.min(hi, Math.max(0, items.length - 1));
        K.clear(res); let last = '';
        items.forEach((it, i) => {
          if (it.sec !== last) { res.append(h('div', { class: 'hd' }, it.sec)); last = it.sec; }
          res.append(h('button', { class: 'pi' + (i === hi ? ' hi' : ''), onclick: () => run(it), onmousemove: () => { if (hi !== i) { hi = i; draw(); } } }, h('span', { class: 'mi' }, K.icon(it.icon, 18)), it.label, it.sub ? h('small', null, it.sub) : null,
            it.appId ? h('span', { class: 'pinb' + (isPinned(it.appId) ? ' on' : ''), role: 'button', title: isPinned(it.appId) ? 'Unpin from dock' : 'Pin to dock', onclick: e => { e.stopPropagation(); togglePin(it.appId); draw(); } }, K.icon('pin', 14)) : null));
        });
        if (!items.length) res.append(h('div', { class: 'center' }, 'Nothing matches “' + inp.value + '”'));
        const cur = res.querySelector('.hi'); if (cur) cur.scrollIntoView({ block: 'nearest' });
      };
      inp.addEventListener('input', () => {
        hi = 0; draw(); clearTimeout(ctimer); content = []; const q = inp.value.trim().toLowerCase(), tok = ++ctok;
        if (q.length < 3) return;
        ctimer = setTimeout(async () => { const r = await K.search.contents(q, 8, () => tok !== ctok); if (tok === ctok && launcher) { content = r; cq = q; draw(); } }, 250);
      });
      inp.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') { e.preventDefault(); hi = Math.min(items.length - 1, hi + 1); draw(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); hi = Math.max(0, hi - 1); draw(); }
        else if (e.key === 'Enter' && items[hi]) { e.preventDefault(); run(items[hi]); }
        else if (e.key === 'Escape') closeLauncher();
      });
      draw(); inp.focus();
    }
    window.addEventListener('keydown', e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !e.shiftKey) { e.preventDefault(); openLauncher(); }
      else if (e.key === 'Escape') { closePop(); if (!document.querySelector('.ovl')) closeLauncher(); }
    });

    // ---------------------------------------------------------------- dock
    const wins = id => [...K.windows.values()].filter(w => w.appId === id);
    const dockBtns = new Map();
    // ---- pinned dock: pinned apps in order, then any other app that is running. Layout is stored in the home vault.
    const pinned = () => (K.settings.pins || []).filter((id, i, arr) => K.apps.has(id) && arr.indexOf(id) === i);
    const isPinned = id => pinned().includes(id);
    const setPins = list => { K.settings.pins = list; renderApps(true); saveSettings(); K.emit('settings'); };
    const togglePin = id => setPins(isPinned(id) ? pinned().filter(x => x !== id) : [...pinned(), id]);
    const movePin = (id, dir) => { const p = pinned(), i = p.indexOf(id), j = i + dir; if (i < 0 || j < 0 || j >= p.length) return; [p[i], p[j]] = [p[j], p[i]]; setPins(p); };
    const dropPin = (id, before) => { const p = pinned().filter(x => x !== id), i = p.indexOf(before); if (i < 0) return; p.splice(i, 0, id); setPins(p); };
    const resetDock = () => setPins(DEFAULT_PINS.slice());
    const appsBox = h('span', { style: { display: 'contents' } });
    let dockSig = '';
    function renderApps(force) {
      const ids = [...pinned()];
      for (const a of apps) if (!ids.includes(a.id) && wins(a.id).length) ids.push(a.id);
      const sig = ids.join(',');
      if (force || sig !== dockSig) { dockSig = sig; K.clear(appsBox).append(...ids.map(id => appBtn(K.apps.get(id)))); }
      renderDock();
    }
    const btnCache = new Map();
    const appBtn = a => {
      if (btnCache.has(a.id)) return btnCache.get(a.id).b;
      const dots = h('span', { class: 'dots' });
      const b = h('button', { class: 'dk', 'aria-label': a.name }, h('span', { class: 'ic' }, K.icon(a.icon, 24)), h('span', { class: 'tip' }, a.name), dots);
      b.addEventListener('click', () => {
        const ws = wins(a.id);
        if (!ws.length) return K.launch(a.id);
        if (ws.length === 1) { const w = ws[0]; if (w.minimized || !w.el.classList.contains('focus')) w.restore(); else w.minimize(); return; }
        openPop(b, () => h('div', null, h('h5', null, a.name),
          ws.map(w => h('button', { class: 'pi', onclick: () => { closePop(); w.restore(); } }, h('span', { class: 'mi' }, K.icon(a.icon, 16)), (w.dirty ? '• ' : '') + w.title)),
          a.single ? null : h('button', { class: 'pi', onclick: () => { closePop(); K.launch(a.id); } }, h('span', { class: 'mi' }, K.icon('plus', 16)), 'New window')), 260);
      });
      b.addEventListener('contextmenu', e => {
        e.preventDefault();
        openPop(b, () => h('div', null, h('h5', null, a.name),
          a.single && wins(a.id).length ? null : h('button', { class: 'pi', onclick: () => { closePop(); K.launch(a.id); } }, h('span', { class: 'mi' }, K.icon('plus', 16)), 'New window'),
          wins(a.id).map(w => h('button', { class: 'pi', onclick: () => { closePop(); w.restore(); } }, h('span', { class: 'mi' }, K.icon(a.icon, 16)), (w.dirty ? '• ' : '') + w.title)),
          wins(a.id).length ? h('button', { class: 'pi', onclick: async () => { closePop(); for (const w of wins(a.id)) await w.close(); } }, h('span', { class: 'mi' }, K.icon('x', 16)), 'Close all') : null,
          h('button', { class: 'pi', onclick: () => { closePop(); togglePin(a.id); } }, h('span', { class: 'mi' }, K.icon('pin', 16)), isPinned(a.id) ? 'Unpin from dock' : 'Pin to dock'),
          isPinned(a.id) && pinned().indexOf(a.id) > 0 ? h('button', { class: 'pi', onclick: () => { closePop(); movePin(a.id, -1); } }, h('span', { class: 'mi' }, '←'), 'Move left') : null,
          isPinned(a.id) && pinned().indexOf(a.id) < pinned().length - 1 ? h('button', { class: 'pi', onclick: () => { closePop(); movePin(a.id, 1); } }, h('span', { class: 'mi' }, '→'), 'Move right') : null), 260);
      });
      b.draggable = true;
      b.addEventListener('dragstart', e => { if (!isPinned(a.id)) { e.preventDefault(); return; } e.dataTransfer.setData('text/x-shtf-app', a.id); e.dataTransfer.effectAllowed = 'move'; });
      b.addEventListener('dragover', e => { if ([...(e.dataTransfer.types || [])].includes('text/x-shtf-app') && isPinned(a.id)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; } });
      b.addEventListener('drop', e => { const id = e.dataTransfer.getData('text/x-shtf-app'); if (id && id !== a.id && isPinned(id) && isPinned(a.id)) { e.preventDefault(); e.stopPropagation(); dropPin(id, a.id); } });
      dockBtns.set(a.id, { b, dots }); btnCache.set(a.id, { b });
      return b;
    };
    const renderDock = () => {
      dockBtns.forEach(({ b, dots }, id) => {
        const ws = wins(id); K.clear(dots);
        for (let i = 0; i < Math.min(3, ws.length); i++) dots.append(h('i'));
        b.classList.toggle('act', ws.some(w => w.el.classList.contains('focus') && !w.minimized));
      });
    };
    K.on('wins', () => renderApps());

    const launchBtn = h('button', { class: 'dk launch', 'aria-label': 'Launcher (Ctrl/Cmd+K)', onclick: openLauncher }, K.icon('grid', 24), h('span', { class: 'tip' }, 'Launcher  Ctrl/⌘K'));
    const vaultPill = h('button', { class: 'pill none', onclick: () => openPop(vaultPill, vaultPop, 340) });
    const themeBtn = h('button', { class: 'pill sq', title: 'Toggle dark / light', onclick: () => setTheme(K.theme.effective() === 'dark' ? 'light' : 'dark') });
    const qsBtn = h('button', { class: 'pill sq', title: 'Quick settings', onclick: () => openPop(qsBtn, qsPop, 300) }, K.icon('sliders', 18));
    const clk = h('div', { class: 'clk', onclick: () => K.launch('clock'), title: 'Open Clock' });
    const powerBtn = K.host && K.host.canPower() ? h('button', { class: 'pill sq', title: 'Power off this computer', 'aria-label': 'Power off', onclick: () => K.host.powerOff() }, K.icon('power', 18)) : null;
    dock.append(launchBtn, h("span", { class: "vr" }), appsBox, h('span', { class: 'vr' }), vaultPill, themeBtn, qsBtn, ...(powerBtn ? [powerBtn] : []), clk);
    renderApps(true);

    const renderPill = () => {
      const a = K.mount.active(), n = K.vaults.length, anyDirty = K.mount.anyDirty();
      vaultPill.className = 'pill ' + (a.state === 'open' ? 'open' : a.state === 'locked' ? 'locked' : 'none');
      K.clear(vaultPill).append(K.icon(a.state === 'open' ? 'unlock' : 'lock', 15), n ? K.mount.label(a) + (n > 1 ? ` +${n - 1}` : '') + (anyDirty ? ' •' : '') : 'No vault');
    };
    const renderTheme = () => { K.clear(themeBtn).append(K.icon(K.theme.effective() === 'dark' ? 'moon' : 'sun', 18)); };
    K.on('vault', renderPill); K.on('theme', () => { paintWall(); renderTheme(); rebuildPop(); }); renderPill(); renderTheme();
    const tick = () => {
      const d = new Date(K.time.now());
      K.clear(clk).append(d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        h('small', null, d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' }) + (K.time.syncedAt ? ' · synced' : '')));
    };
    tick(); setInterval(tick, 1000);

    function vaultPop() {
      const rows = K.vaults.map(v => h('div', { class: 'pi' + (v === K.mount.active() ? ' hi' : ''), style: { cursor: 'default' } },
        h('span', { class: 'mi', onclick: () => K.mount.setActive(v), style: { cursor: 'pointer' } }, K.icon(v.state === 'open' ? 'unlock' : 'lock', 18)),
        h('div', { style: { flex: 1, minWidth: 0, cursor: 'pointer' }, onclick: () => K.mount.setActive(v) }, h('div', null, K.mount.label(v) + (v === K.mount.active() ? '  (active)' : '')),
          h('div', { class: 'mut', style: { fontSize: '11px' } }, `${v.state === 'open' ? v.list().length + ' files' : 'locked'} · ${v.recs.length} records${v.dirty ? ' · UNSAVED' : ''}`)),
        v === K.home ? h('span', { class: 'mut', style: { fontSize: '11px' }, title: 'Desktop settings (theme, dock, lock timeout…) are kept in this vault' }, 'home') : (v.state === 'open' && K.vaults.length > 1 ? h('button', { class: 'btn sm', title: 'Keep the desktop settings in this vault', onclick: () => markHome(v) }, 'Make home') : null),
        v.dirty ? h('button', { class: 'btn sm pri', onclick: () => v.save() }, 'Save') : null,
        v.state === 'open' ? h('button', { class: 'btn sm', onclick: () => v.lock() }, 'Lock') : h('button', { class: 'btn sm', onclick: () => F.unlockLoop(v) }, 'Unlock'),
        h('button', { class: 'btn sm', title: 'Unmount', onclick: () => K.mount.unmount(v) }, K.icon('eject', 13))));
      return h('div', null, h('h5', null, 'Mounted vaults'), rows.length ? rows : h('div', { class: 'mut', style: { padding: '4px 10px 10px' } }, 'No vault mounted.'),
        h('div', { class: 'grp', style: { marginTop: '6px' } },
          h('button', { class: 'pi', onclick: () => { closePop(); F.openPickFlow(); } }, h('span', { class: 'mi' }, K.icon('open', 18)), 'Mount a vault file…'),
          h('button', { class: 'pi', onclick: () => { closePop(); F.createFlow(); } }, h('span', { class: 'mi' }, K.icon('plus', 18)), 'Create new vault…'),
          h('button', { class: 'pi', onclick: () => { closePop(); K.launch('files'); } }, h('span', { class: 'mi' }, K.icon('vault', 18)), 'Open Vault app')));
    }
    function qsPop() {
      const eff = K.theme.effective();
      const seg = h('div', { class: 'seg' }, [['auto', 'Auto', 'auto'], ['light', 'Light', 'sun'], ['dark', 'Dark', 'moon']].map(([m, l, ic]) =>
        h('button', { class: K.theme.mode === m ? 'on' : '', onclick: () => setTheme(m) }, K.icon(ic, 14), l)));
      const grid = h('div', { class: 'wpgrid' }, K.wallpaper.scenes.map(s => h('button', { class: 'wpt' + (K.settings.wallpaper === s.id ? ' on' : ''), title: s.name, onclick: () => setWall(s.id) }, K.wallpaper.render(s.id, eff), h('span', null, s.name))));
      const lang = h('select', { class: 'inp', style: { width: 'auto' }, onchange: e => { K.settings.lang = e.target.value; K.lang.set(K.settings.lang); saveSettings(); renderApps(true); rebuildPop(); K.ui.toast('Windows that are open now change language when you open them again.'); } },
        K.lang.list().map(l => h('option', { value: l.id, selected: l.id === K.settings.lang }, l.name)));
      const lock = h('select', { class: 'inp', style: { width: 'auto' }, onchange: e => { K.settings.autoLockMin = +e.target.value; saveSettings(); } },
        [[0, 'Never'], [5, '5 min'], [15, '15 min'], [60, '60 min']].map(([v, l]) => h('option', { value: v, selected: v === K.settings.autoLockMin }, l)));
      return h('div', null,
        h('div', { class: 'grp' }, h('h5', null, 'Appearance'), seg, h('div', { class: 'row' }, h('span', { class: 'mut' }, 'Language'), h('span', { class: 'sp' }), lang)),
        h('div', { class: 'grp' }, h('h5', null, 'Wallpaper'), grid),
        h('div', { class: 'grp' }, h('h5', null, 'Saving'),
          h('label', { class: 'chk', style: { padding: '4px 10px' } }, h('input', { type: 'checkbox', checked: K.settings.autoSave, onchange: e => { K.settings.autoSave = e.target.checked; saveSettings(); } }), 'Auto-save vaults bound to a file'),
          h('div', { class: 'mut', style: { fontSize: '11px', padding: '0 10px 6px' } }, 'Chrome/Edge only. A vault is bound to its file after the first manual Save (or when opened from disk). Otherwise unsaved changes are marked • in the dock.')),
        h('div', { class: 'grp' }, h('h5', null, 'Security'), h('div', { class: 'row' }, h('span', { class: 'mut' }, 'Auto-lock after idle'), h('span', { class: 'sp' }), lock),
          h('label', { class: 'chk', style: { padding: '4px 10px' } }, h('input', { type: 'checkbox', checked: K.settings.lockOnHide, onchange: e => { K.settings.lockOnHide = e.target.checked; saveSettings(); } }), 'Lock vaults when this tab is hidden for 30 s'),
          h('button', { class: 'pi', onclick: () => { K.mount.lockAll(); K.ui.toast('All vaults locked'); closePop(); } }, h('span', { class: 'mi' }, K.icon('lock', 18)), 'Lock all vaults now')),
        h('div', { class: 'grp' }, h('h5', null, 'System'),
          h('button', { class: 'pi', onclick: () => { closePop(); K.launch('clock'); } }, h('span', { class: 'mi' }, K.icon('clock', 18)), 'Time & sync', h('small', null, K.time.source)),
          h('button', { class: 'pi', onclick: () => { closePop(); K.launch('system'); } }, h('span', { class: 'mi' }, K.icon('system', 18)), 'Integrity & about'),
          h('button', { class: 'pi', onclick: () => { resetDock(); } }, h('span', { class: 'mi' }, K.icon('rotate', 18)), 'Reset dock to default', h('small', null, 'right-click an app to pin')),
          h('button', { class: 'pi', onclick: () => location.reload() }, h('span', { class: 'mi' }, K.icon('x', 18)), 'Restart (wipe memory)')),
        h('div', { class: 'mut', style: { fontSize: '11px', marginTop: '6px' } }, K.home ? 'Desktop settings are kept inside “' + K.mount.label(K.home) + '” (the home vault), never in browser storage.' : 'Desktop settings are kept inside the first vault you unlock, never in browser storage.'));
    }

    // ---------------------------------------------------------------- drag & drop (files in)
    let depth = 0, overlay = null;
    const hasFiles = e => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
    const showOv = t => { if (!overlay) { overlay = h('div', { class: 'droplay' }, t); document.body.append(overlay); } };
    const hideOv = () => { depth = 0; if (overlay) { overlay.remove(); overlay = null; } };
    window.addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; showOv(K.mount.active().state === 'open' ? 'Drop to encrypt into “' + K.mount.label(K.mount.active()) + '” — or drop a vault file to mount it' : 'Drop a vault file to open it, or files to add'); });
    window.addEventListener('dragover', e => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } });
    window.addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--depth <= 0) hideOv(); });
    window.addEventListener('drop', async e => {
      if (!hasFiles(e)) return;
      e.preventDefault(); hideOv();
      const items = [...e.dataTransfer.items].filter(i => i.kind === 'file');
      const handles = items.map(i => (i.getAsFileSystemHandle ? i.getAsFileSystemHandle().catch(() => null) : Promise.resolve(null)));
      const entries = items.map(i => (i.webkitGetAsEntry ? i.webkitGetAsEntry() : null));
      const files = [...e.dataTransfer.files];
      try {
        if (files.length === 1) {
          const head = new Uint8Array(await files[0].slice(0, 8).arrayBuffer());
          if (K.unutf8(head) === 'SHTFVLT1') { const hd = await handles[0]; return F.openFlow(files[0], hd && hd.kind === 'file' ? hd : null); }
        }
        const out = [];
        const walk = async (en, prefix) => {
          if (en.isFile) out.push({ path: prefix + en.name, file: await new Promise((r, j) => en.file(r, j)) });
          else if (en.isDirectory) { const rdr = en.createReader(); let b; do { b = await new Promise((r, j) => rdr.readEntries(r, j)); for (const c of b) await walk(c, prefix + en.name + '/'); } while (b.length); }
        };
        if (entries.every(Boolean)) for (const en of entries) await walk(en, '');
        else files.forEach(f => out.push({ path: f.name, file: f }));
        if (out.length) await F.ingest(out);
      } catch (err) { console.error(err); K.ui.toast('Drop failed: ' + err.message, 'bad'); }
    });
    window.addEventListener('beforeunload', e => { if (K.mount.anyDirty()) { e.preventDefault(); e.returnValue = ''; } });
    desktop.addEventListener('dblclick', e => { if (e.target === desktop || e.target.classList.contains('wall') || e.target.closest('svg.wall')) openLauncher(); });

    // ---------------------------------------------------------------- auto-save (only vaults already bound to a file on disk; never downloads, never prompts)
    const autoSave = async () => {
      if (!K.settings.autoSave) return;
      for (const v of K.vaults) {
        if (!v.dirty || v.state !== 'open' || !v.handle || v._saving) continue;
        v._saving = true; try { await v.save({ silent: true }); } catch (e) { /* keep dirty; user can save manually */ } finally { v._saving = false; }
      }
    };
    setInterval(autoSave, 3000);

    // ---------------------------------------------------------------- idle auto-lock
    let last = Date.now();
    ['pointerdown', 'keydown'].forEach(t => window.addEventListener(t, () => { last = Date.now(); }, true));
    setInterval(() => {
      const m = K.settings.autoLockMin;
      if (m > 0 && K.vaults.some(v => v.state === 'open') && Date.now() - last > m * 60000) { K.mount.lockAll(); K.ui.toast('Vaults auto-locked after ' + m + ' min idle', 'warn'); }
    }, 5000);

    let hideT = null;
    document.addEventListener('visibilitychange', () => {
      clearTimeout(hideT);
      if (document.hidden && K.settings.lockOnHide) hideT = setTimeout(() => { if (document.hidden && K.vaults.some(v => v.state === 'open')) { K.mount.lockAll(); K.ui.toast('Vaults locked: tab was hidden', 'warn'); } }, 30000);
    });

    K.launch('files');
  });
})();
