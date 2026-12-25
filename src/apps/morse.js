// SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
'use strict';
// Morse code: send text as sound, light or a .wav file; read it from an audio input, a recording or a hand key.
// Works offline. Timing and the international table follow Recommendation ITU-R M.1677-1; the Russian table is the
// usual Russian one, including its own full stop, comma and exclamation mark. Chinese goes as four-figure groups (lib-ctc.js).
(() => {
  const K = SHTF, { h } = K;
  const M = K.morse = {};
  const table = s => Object.fromEntries(s.split(' ').map(x => [x[0], x.slice(1)]));
  const DIGITS = '1.---- 2..--- 3...-- 4....- 5..... 6-.... 7--... 8---.. 9----. 0-----';
  const SIGNS = ':---... ?..--.. \'.----. --....- /-..-. (-.--. )-.--.- ".-..-. =-...- +.-.-. @.--.-.';
  // ---------- pure helpers (also used by the tests) ----------
  M.tables = {
    latin: table('A.- B-... C-.-. D-.. E. F..-. G--. H.... I.. J.--- K-.- L.-.. M-- N-. O--- P.--. Q--.- R.-. S... T- U..- V...- W.-- X-..- Y-.-- Z--.. É..-.. ' + DIGITS + ' ..-.-.- ,--..-- ' + SIGNS),
    russian: table('А.- Б-... В.-- Г--. Д-.. Е. Ж...- З--.. И.. Й.--- К-.- Л.-.. М-- Н-. О--- П.--. Р.-. С... Т- У..- Ф..-. Х.... Ц-.-. Ч---. Ш---- Щ--.- Ъ--.-- Ы-.-- Ь-..- Э..-.. Ю..-- Я.-.- ' + DIGITS + ' ....... ,.-.-.- !--..-- ;-.-.-. ' + SIGNS),
  };
  // procedure signals, sent without letter gaps: <SK> end of work, <AS> wait, <KA> start, <HH> error, <VE> understood
  const PROSIGNS = { SOS: '...---...', SK: '...-.-', AS: '.-...', KA: '-.-.-', HH: '........', VE: '...-.' };

  // Text -> { words: [[code, ...], ...], missing: characters with no Morse code }. Russian signs apply when the text has Russian letters.
  M.encode = text => {
    const t = text.toUpperCase().replace(/Ё/g, 'Е').replace(/[‘’]/g, "'").replace(/[“”«»]/g, '"').replace(/[–—]/g, '-');
    const map = { ...M.tables.latin, ...(/[А-Я]/.test(t) ? M.tables.russian : null) }, missing = new Set();
    const words = t.split(/\s+/).map(w => (w.match(/<[A-Z]+>|./gu) || []).map(c => {
      const code = c.length > 2 && c[0] === '<' ? PROSIGNS[c.slice(1, -1)] : map[c]; if (!code) missing.add(c); return code;
    }).filter(Boolean)).filter(w => w.length);
    return { words, missing: [...missing] };
  };
  // Codes -> [{ on, ms }]. wpm is the speed of each letter (PARIS); a lower overall speed stretches only the gaps (Farnsworth).
  M.timings = (words, wpm, overall = wpm) => {
    const u = 1200 / wpm, g = overall < wpm ? (60 / overall - 37.2 / wpm) * 1000 / 19 : u, out = [];
    words.forEach((w, i) => {
      if (i) out.push({ on: false, ms: 7 * g });
      w.forEach((code, j) => {
        if (j) out.push({ on: false, ms: 3 * g });
        [...code].forEach((c, k) => { if (k) out.push({ on: false, ms: u }); out.push({ on: true, ms: c === '-' ? 3 * u : u }); });
      });
    });
    return out;
  };
  // Timings -> samples. Each element starts and ends with a 5 ms raised-cosine edge, so the tone does not click.
  M.audio = (els, rate, tone) => {
    const edge = Math.round(rate * 0.005), lead = Math.round(rate * 0.1); let t = 0;
    const out = new Float32Array(Math.ceil(els.reduce((s, e) => s + e.ms, 0) * rate / 1000) + 2 * lead);
    for (const e of els) {
      const a = lead + Math.round(t * rate / 1000), n = Math.round(e.ms * rate / 1000); t += e.ms;
      if (e.on) for (let i = 0; i < n; i++) out[a + i] = 0.7 * Math.sin(2 * Math.PI * tone * i / rate) * (0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, i / edge, (n - i) / edge)));
    }
    return out;
  };

  // ---------- reading ----------
  const LN3 = Math.log(3), LN7 = Math.log(7);
  // Least-squares fit of one time unit to logs of durations; cost(l, x) is the squared error of duration l when the unit is x.
  const fit = (logs, cost, from, to, prior) => {
    let best = Infinity, bx = prior;
    for (let x = from; x <= to; x += 0.05) { let c = 0.02 * (x - prior) ** 2; for (const l of logs) c += cost(l, x); if (c < best) { best = c; bx = x; } }
    return bx;
  };
  const unitCost = (e, x) => { const a = Math.min(0.5, Math.abs(e.l - x)), b = Math.min(0.5, Math.abs(e.l - x - LN3)); return e.on ? Math.min(a, b) ** 2 : e.l > x + 0.7 ? 0.02 : a * a; };
  const gapCost = (e, x) => Math.min(0.25, (e.l - x - LN3) ** 2, (e.l - x - LN7) ** 2 + 0.02);   // when one length explains all gaps, they are letter gaps
  // Marks and gaps -> [{ code, end, word }]: end is the index of the element after the letter, word is set before a word gap.
  // The dot length is fitted around each element, so the speed may drift. Letter and word gaps are fitted apart from it,
  // because hand senders and learners stretch them. dot0 is the dot length to assume while there is little to go on.
  // misfit is the mean squared error of the fit, in log units: small for Morse, large for noise.
  M.read = (els, dot0) => {
    const L = els.map(e => ({ on: e.on, l: Math.log(Math.max(1, e.ms)) })), p0 = Math.log(dot0), out = []; let code = '', dot = p0, misfit = 0;
    const near = (i, n, f) => L.slice(Math.max(0, i - n), i + n + 1).filter(f);
    L.forEach((e, i) => {
      if (i % 4 === 0) dot = fit(near(i, 14, () => true), unitCost, Math.log(20), Math.log(400), p0);
      misfit += unitCost(e, dot);
      if (e.on) { code += e.l > dot + 0.62 ? '-' : '.'; return; }
      if (!code || e.l < dot + 0.65) return;
      const g = fit(near(i, 40, x => !x.on && x.l > dot + 0.65), gapCost, dot, dot + 2, dot);
      out.push({ code, end: i, word: e.l > g + (LN3 + LN7) / 2 }); code = '';
    });
    if (code) out.push({ code, end: L.length, word: false });
    return { letters: out, dot: Math.exp(dot), misfit: misfit / L.length };
  };
  M.lettersToText = (letters, alphabet) => {
    const rev = {}; for (const [n, c] of Object.entries(PROSIGNS)) rev[c] = `<${n}>`; for (const [ch, c] of Object.entries(M.tables[alphabet])) rev[c] = ch;
    return letters.map(x => (rev[x.code] || `[${x.code}]`) + (x.word ? ' ' : '')).join('');
  };
  // Audio -> letters. The input is mixed down against a bank of tones (300-1200 Hz) into 5 ms steps, which are kept, so the
  // tone, the dot length and the filter that fits it can be worked out from up to 40 s of signal and applied to all of it.
  // push() takes samples; read() returns { letters, dot, tone } for everything heard so far; tone 0 = find the strongest.
  M.receiver = (rate, tone) => {
    const D = Math.max(1, Math.floor(rate / 8000)), fs = rate / D, hop = Math.round(fs / 200), dt = 1000 * hop / fs, F = 37, f0 = 300, df = 25;
    const cr = new Float64Array(F), ci = new Float64Array(F), pr = new Float64Array(F).fill(1), pi = new Float64Array(F); let row = new Float32Array(2 * F), rows = [], acc = 0, na = 0, nh = 0, done = [], dot = 65, found = 0;
    for (let f = 0; f < F; f++) { const w = 2 * Math.PI * (f0 + f * df) / fs; cr[f] = Math.cos(w); ci[f] = -Math.sin(w); }
    const push = x => {
      for (let i = 0; i < x.length; i++) {
        acc += x[i]; if (++na < D) continue;
        const v = acc / D; acc = 0; na = 0;
        for (let f = 0; f < F; f++) { const a = pr[f], b = pi[f]; row[2 * f] += v * a; row[2 * f + 1] += v * b; pr[f] = a * cr[f] - b * ci[f]; pi[f] = a * ci[f] + b * cr[f]; }
        if (++nh === hop) { nh = 0; rows.push(row); row = new Float32Array(2 * F); for (let f = 0; f < F; f++) { const m = Math.hypot(pr[f], pi[f]); pr[f] /= m; pi[f] /= m; } if (rows.length > 8000) read(); }
      }
    };
    // amplitude over a sliding window of w steps, added in phase, for the chosen tone z
    const envelope = (z, w) => {
      const n = z.length / 2, e = new Float32Array(n), half = w >> 1; let a = 0, b = 0;
      for (let i = 0; i < n + half; i++) { if (i < n) { a += z[2 * i]; b += z[2 * i + 1]; } if (i >= w) { a -= z[2 * (i - w)]; b -= z[2 * (i - w) + 1]; } if (i >= half) e[i - half] = Math.hypot(a, b) / w; }
      return e;
    };
    // on/off elements: on above 45 % of the strongest signal within span ms (so fading is followed), if that clears the noise
    const slice = (e, floor, span) => {
      const R = Math.round(span / dt), B = 20, nb = Math.ceil(e.length / B), mx = new Float32Array(nb), els = [];
      for (let i = 0; i < e.length; i++) if (e[i] > mx[(i / B) | 0]) mx[(i / B) | 0] = e[i];
      for (let b = 0; b < nb; b++) {
        let hi = 0; for (let j = Math.max(0, b - R / B | 0); j <= Math.min(nb - 1, b + R / B); j++) hi = Math.max(hi, mx[j]);
        const th = hi > floor ? 0.45 * hi : Infinity;
        for (let i = b * B; i < Math.min(e.length, (b + 1) * B); i++) { const on = e[i] > th, q = els[els.length - 1]; if (q && q.on === on) q.ms += dt; else els.push({ on, ms: dt }); }
      }
      return els;
    };
    // drop clicks and dropouts: the shortest element first, joined to its neighbours, until none is under min
    const clean = (els, min) => {
      for (;;) {
        let k = -1; for (let i = 1; i < els.length - 1; i++) if (els[i].ms < min && (k < 0 || els[i].ms < els[k].ms)) k = i;
        if (k < 0) return els;
        els.splice(k - 1, 3, { on: els[k - 1].on, ms: els[k - 1].ms + els[k].ms + els[k + 1].ms });
      }
    };
    const read = () => {
      const n = rows.length, pw = new Float64Array(F), nz = new Float64Array(F);
      for (let f = 0; f < F; f++) for (let i = 3; i < n; i++) {
        let a = 0, b = 0; for (let j = 0; j < 4; j++) { a += rows[i - j][2 * f]; b += rows[i - j][2 * f + 1]; }
        pw[f] += a * a + b * b; nz[f] += rows[i][2 * f] ** 2 + rows[i][2 * f + 1] ** 2;
      }
      let c = -1; for (let f = 0; f < F; f++) if ((!tone || Math.abs(f0 + f * df - tone) <= 40) && (c < 0 || pw[f] > pw[c])) c = f;
      const other = [...nz].filter((_, f) => Math.abs(f - c) >= 6).sort((a, b) => a - b), sigma = Math.sqrt(other[other.length >> 1] / Math.max(1, n));
      // residual frequency from the phase step between neighbours, taken out so that long windows add up in phase
      const z = new Float32Array(2 * n); let a = 0, b = 0;
      for (let i = 1; i < n; i++) { const [x, y, u, v] = [rows[i][2 * c], rows[i][2 * c + 1], rows[i - 1][2 * c], rows[i - 1][2 * c + 1]]; a += x * u + y * v; b += y * u - x * v; }
      const turn = Math.atan2(b, a); for (let i = 0; i < n; i++) { const p = -turn * i, x = rows[i][2 * c], y = rows[i][2 * c + 1]; z[2 * i] = x * Math.cos(p) - y * Math.sin(p); z[2 * i + 1] = x * Math.sin(p) + y * Math.cos(p); }
      // the best filter is about one dot long, so try some dot lengths, take the one whose timing fits best, then fit again
      const attempt = d => clean(slice(envelope(z, Math.max(3, Math.min(40, Math.round(0.9 * d / dt)))), 3.4 * sigma / Math.sqrt(0.9 * d / dt) + 1e-5 * hop, 5 * d), 0.5 * d);
      let r = null; for (const d of [30, 45, 68, 100, 150, 240]) { const q = M.read(attempt(d), d), score = q.misfit + 0.2 * Math.log(q.dot / d) ** 2; if (!r || score < r.score) r = { dot: q.dot, score }; }
      const els = attempt(r.dot); r = M.read(els, r.dot);
      if (els.some(e => e.on)) { dot = r.dot; found = Math.round(f0 + c * df + turn / (2 * Math.PI) * 1000 / dt); }
      else { if (n > 1200) rows = rows.slice(-600); return { letters: done, dot, tone: found }; }
      // keep the letters up to a word gap (or, failing that, any letter gap) over 12 s back, and forget the signal under them
      if (n > 6000) {
        const ends = []; let t = 0; for (const e of els) { t += e.ms; ends.push(t); }
        const old = r.letters.filter(x => x.end < els.length && ends[x.end] < n * dt - 12000), cut = old.filter(x => x.word).pop() || old.pop();
        if (cut) { done = done.concat(r.letters.filter(x => x.end <= cut.end)); rows = rows.slice(Math.round((ends[cut.end] - els[cut.end].ms / 2) / dt)); return { letters: done.concat(r.letters.filter(x => x.end > cut.end)), dot, tone: found }; }
        if (n > 8000) rows = rows.slice(-4000);
      }
      return { letters: done.concat(r.letters), dot, tone: found };
    };
    return { push, read };
  };

  const lasts = s => { const [m, x] = [Math.floor(s / 60), Math.round(s % 60)]; return m ? `${m} min ${x} s` : `${x} s`; };

  K.registerApp({
    id: 'morse', name: 'Morse', icon: 'morse', single: true, desc: 'Send and read Morse code (sound, light, hand key)',
    open(args = {}) {
      const V = K.vaultFor(args);
      const win = K.openWindow({ title: 'Morse', icon: 'morse', appId: 'morse', w: 720, h: 640, minW: 420 });
      const status = h('div', { class: 'mut', style: { fontSize: '12px', margin: '6px 0', minHeight: '18px' } });
      const say = (t, cls) => { K.clear(status).append(h('span', { class: cls || '' }, t)); };
      const num = (v, min, max, title) => h('input', { class: 'inp', type: 'number', min, max, value: v, title, style: { width: '72px' } });
      const val = e => Math.max(+e.min, Math.min(+e.max, +e.value || +e.defaultValue));
      const AC = window.AudioContext || window.webkitAudioContext;
      const small = { fontSize: '12px', margin: '10px 0 6px' }, wrap = { flexWrap: 'wrap', gap: '8px', margin: '6px 0' };

      // ---------- SEND ----------
      const text = h('textarea', { class: 'inp', rows: 4, spellcheck: false, placeholder: 'Text to send, for example CQ CQ DE ...   <SK> sends a procedure signal', style: { width: '100%' } });
      const wpmI = num(15, 3, 50, 'Speed of each letter, in words per minute (PARIS)'), overI = num(15, 2, 50, 'Overall speed. Lower than the letter speed: longer gaps, for a reader who is learning'), toneI = num(600, 300, 1200, 'Tone in Hz');
      const repeat = h('input', { type: 'checkbox' });
      const code = h('div', { class: 'mono morsecode', style: { fontSize: '15px', wordBreak: 'break-word', whiteSpace: 'pre-wrap', margin: '8px 0', maxHeight: '180px', overflow: 'auto' } });
      const message = () => M.encode(text.value), elements = words => M.timings(words, val(wpmI), Math.min(val(wpmI), val(overI)));
      const preview = () => {
        const m = message(); code.textContent = m.words.map(w => w.join(' ')).join('   ');
        if (m.missing.length) say('No Morse code for: ' + m.missing.join(' ') + '. These are left out.', 'bad');
        else say(m.words.length ? 'Takes ' + lasts(elements(m.words).reduce((t, e) => t + e.ms, 0) / 1000) + ' to send.' : '');
      };
      [text, wpmI, overI, toneI].forEach(e => e.addEventListener('input', preview));
      let playing = null;
      const stopSend = () => { const p = playing; playing = null; if (p) p(); };
      const words = () => { const w = message().words; if (!w.length) say('Type a message first.', 'bad'); return w; };
      function play() {
        const w = words(); if (!w.length) return; stopSend(); stopReading();
        const ac = new AC(), s = M.audio(elements(w), ac.sampleRate, val(toneI)), loop = repeat.checked, pause = loop ? Math.round(ac.sampleRate * 8.4 / val(wpmI)) : 0;   // repeats are one word gap apart
        const buf = ac.createBuffer(1, s.length + pause, ac.sampleRate), src = ac.createBufferSource(); buf.copyToChannel(s, 0);
        src.buffer = buf; src.loop = loop; src.connect(ac.destination); src.onended = () => { stopSend(); say('Finished.', 'ok'); }; src.start();
        playing = () => { src.onended = null; try { src.stop(); } catch (e) { /* already stopped */ } ac.close(); };
        say(loop ? 'Playing again and again. Press Stop to end it.' : `Playing ${lasts(s.length / ac.sampleRate)}.`);
      }
      function light() {
        const w = words(); if (!w.length) return; stopSend(); stopReading();
        const els = [{ on: false, ms: 1000 }, ...elements(w), { on: false, ms: 8400 / val(wpmI) }]; let i = -1, timer = 0, next = performance.now();
        const sheet = h('div', { class: 'morselight', title: 'Click to stop', style: { position: 'fixed', inset: '0', zIndex: 9999, background: '#000', cursor: 'pointer' }, onclick: () => { stopSend(); say('Stopped.'); } });
        const step = () => {
          if (++i >= els.length) { if (!repeat.checked) { stopSend(); say('Finished.', 'ok'); return; } i = 1; }
          sheet.style.background = els[i].on ? '#fff' : '#000'; next += els[i].ms; timer = setTimeout(step, next - performance.now());
        };
        const key = e => { if (e.key === 'Escape') sheet.click(); };
        document.body.append(sheet); document.addEventListener('keydown', key);
        playing = () => { clearTimeout(timer); sheet.remove(); document.removeEventListener('keydown', key); };
        say('Flashing. Click the screen or press Esc to stop.'); step();
      }
      const saveWav = () => { const w = words(); if (w.length) K.download('morse.wav', K.aprs.wav(M.audio(elements(w), 22050, val(toneI)), 22050), 'audio/wav'); };
      const sendPane = h('div', null, h('div', { style: { height: '10px' } }), text,
        h('div', { class: 'row', style: wrap }, h('span', { class: 'mut' }, 'Letters'), wpmI, h('span', { class: 'mut' }, 'WPM, overall'), overI, h('span', { class: 'mut' }, 'WPM, tone'), toneI, h('span', { class: 'mut' }, 'Hz'), h('label', { class: 'row', style: { gap: '4px' } }, repeat, 'Repeat')),
        h('div', { class: 'row', style: wrap }, h('button', { class: 'btn pri', onclick: play }, K.icon('speaker', 15), 'Play'), h('button', { class: 'btn', onclick: light }, K.icon('sun', 15), 'Flash the screen'),
          h('button', { class: 'btn', onclick: saveWav }, K.icon('download', 15), 'Save .wav'), h('button', { class: 'btn', onclick: () => { stopSend(); say('Stopped.'); } }, 'Stop')),
        code,
        h('div', { class: 'mut', style: small }, 'Sound: hold the speaker to a radio’s microphone and its PTT key (transmitting on amateur bands needs a licence). Light: turn the brightness up and point the screen at the reader; 5 to 8 WPM can be read by eye. Fast flashing can trigger seizures in people with photosensitive epilepsy.'));

      // ---------- READ ----------
      const alphabet = h('select', { class: 'inp', 'aria-label': 'Alphabet', style: { width: 'auto' } }, h('option', { value: 'latin' }, 'International'), h('option', { value: 'russian' }, 'Russian'));
      const rtone = h('input', { class: 'inp', type: 'number', min: 300, max: 1200, placeholder: 'auto', title: 'Tone to read, in Hz. Empty: the strongest one', style: { width: '80px' } });
      const out = h('textarea', { class: 'inp mono', rows: 9, readOnly: true, placeholder: 'What is read appears here.', style: { width: '100%', fontSize: '15px' } });
      const level = h('span', { class: 'mono mut', style: { fontSize: '12px' } });
      let before = '', now = [], stopInput = null;       // text of earlier runs, letters of this one
      const drawRead = () => { const at = out.scrollHeight - out.scrollTop - out.clientHeight < 8; out.value = before + M.lettersToText(now, alphabet.value); if (at) out.scrollTop = out.scrollHeight; };
      alphabet.addEventListener('change', drawRead);
      const newRun = () => { before = out.value ? out.value.trimEnd() + '\n' : ''; now = []; };
      const show = r => { now = r.letters; drawRead(); return r.letters.length ? `${Math.round(1200 / r.dot)} WPM, ${r.tone} Hz` : 'no Morse heard yet'; };
      const receiver = rate => M.receiver(rate, rtone.value ? val(rtone) : 0);
      const stopReading = () => { const s = stopInput; stopInput = null; level.textContent = ''; if (s) s(); };
      async function listen() {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return say('This browser cannot reach an audio input here.', 'bad');
        stopSend(); stopReading(); let stream;
        // the browser's echo cancelling, noise suppression and gain control treat a steady tone as noise, so all three are off
        try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } }); } catch (e) { return say('Audio input: ' + e.message, 'bad'); }
        const ac = new AC(), src = ac.createMediaStreamSource(stream), proc = ac.createScriptProcessor(4096, 1, 1), rx = receiver(ac.sampleRate); let peak = 0;
        proc.onaudioprocess = e => { const x = e.inputBuffer.getChannelData(0); rx.push(x); for (const v of x) if (Math.abs(v) > peak) peak = Math.abs(v); };
        src.connect(proc); proc.connect(ac.destination);         // a processor node only runs when connected; it outputs silence
        newRun();
        const timer = setInterval(() => { level.textContent = show(rx.read()) + ', input ' + (peak > 1e-4 ? Math.round(20 * Math.log10(peak)) + ' dBFS' : 'silent') + (peak > 0.98 ? ' (clipping: turn it down)' : ''); peak = 0; }, 500);
        stopInput = () => { clearInterval(timer); proc.onaudioprocess = null; src.disconnect(); proc.disconnect(); stream.getTracks().forEach(t => t.stop()); ac.close(); show(rx.read()); };
        say('Listening. The last letters may still change as more is heard.', 'ok');
      }
      async function recording() {
        if (!(await V.ensure())) return;
        const files = V.list().filter(f => /\.(wav|ogg|oga|opus|flac|mp3|m4a|webm)$/i.test(f.name));
        const name = await K.ui.pick('Read a recording from the vault', files.map(f => ({ label: f.name, sub: K.fmtSize(f.size), value: f.name }))); if (!name) return;
        stopSend(); stopReading(); const ac = new AC(); let au;
        try { au = await ac.decodeAudioData((await V.get(name)).bytes.slice().buffer); } catch (e) { return say('Cannot read that recording: ' + (e.message || e), 'bad'); } finally { ac.close(); }
        const rx = receiver(au.sampleRate); rx.push(au.getChannelData(0)); newRun(); const r = rx.read(); say(`${name}: ${show(r)}.`, r.letters.length ? 'ok' : 'warn');
      }
      // hand key: a button or the space bar; for a key you tap, or to follow a lamp or a sound by ear
      const taps = { els: [], at: 0, on: false, ac: null, tone: null, timer: 0 };
      const keyBtn = h('button', { class: 'btn morsekey', title: 'Press and hold like a Morse key, or use the space bar while this button is selected', style: { width: '100%', height: '64px', justifyContent: 'center', touchAction: 'none', userSelect: 'none' } }, 'KEY: hold for a dash, tap for a dot');
      const readTaps = () => { const gap = { on: false, ms: performance.now() - taps.at }; const r = M.read(taps.on ? taps.els : [...taps.els, gap], 100); now = r.letters; drawRead(); level.textContent = `${Math.round(1200 / r.dot)} WPM by hand`; };
      function key(on) {
        if (on === taps.on) return; const t = performance.now();
        if (!taps.timer) {
          stopSend(); stopReading(); newRun(); taps.els = []; taps.ac = new AC(); taps.tone = taps.ac.createGain(); taps.tone.gain.value = 0; taps.tone.connect(taps.ac.destination);
          const o = taps.ac.createOscillator(); o.frequency.value = val(toneI); o.connect(taps.tone); o.start(); taps.timer = setInterval(readTaps, 250);
          stopInput = () => { clearInterval(taps.timer); taps.timer = 0; taps.on = false; taps.ac.close(); };
        } else taps.els.push({ on: taps.on, ms: t - taps.at });
        taps.on = on; taps.at = t; taps.tone.gain.setTargetAtTime(on ? 0.3 : 0, taps.ac.currentTime, 0.003); readTaps();
      }
      keyBtn.addEventListener('pointerdown', e => { keyBtn.setPointerCapture(e.pointerId); key(true); });
      ['pointerup', 'pointercancel'].forEach(n => keyBtn.addEventListener(n, () => { if (taps.on) key(false); }));
      keyBtn.addEventListener('keydown', e => { if (e.key === ' ') { e.preventDefault(); if (!e.repeat) key(true); } });
      keyBtn.addEventListener('keyup', e => { if (e.key === ' ') { e.preventDefault(); if (taps.on) key(false); } });
      keyBtn.addEventListener('blur', () => { if (taps.on) key(false); });
      async function saveRead() {
        if (!out.value.trim()) return say('Nothing to save yet.', 'bad'); if (!(await V.ensure())) return;
        const n = 'Logs/morse.txt', old = V.has(n) ? K.unutf8((await V.get(n)).bytes) : '';
        await V.put(n, K.utf8(old + new Date(K.time.now()).toISOString() + '\n' + out.value.trim() + '\n\n'), 'text/plain'); K.ui.toast('Saved to ' + n, 'ok');
      }
      const readPane = h('div', null,
        h('div', { class: 'row', style: wrap }, h('button', { class: 'btn pri', onclick: listen }, K.icon('speaker', 15), 'Listen (audio input)'), h('button', { class: 'btn', onclick: recording }, 'Read a recording…'),
          h('button', { class: 'btn', onclick: () => { stopReading(); say('Stopped.'); } }, 'Stop'), h('span', { class: 'mut' }, 'Alphabet'), alphabet, h('span', { class: 'mut' }, 'Tone'), rtone, h('span', { class: 'mut' }, 'Hz')),
        level, out,
        h('div', { class: 'row', style: wrap }, h('button', { class: 'btn', onclick: () => navigator.clipboard.writeText(out.value).then(() => K.ui.toast('Copied', 'ok'), () => K.ui.toast('Could not copy', 'bad')) }, K.icon('copy', 15), 'Copy'),
          h('button', { class: 'btn', onclick: saveRead }, 'Save to vault'), h('button', { class: 'btn', onclick: () => { stopReading(); out.value = ''; newRun(); } }, 'Clear')),
        keyBtn,
        h('div', { class: 'mut', style: small }, 'Listen reads a radio in CW or SSB mode, through a cable or the microphone. To read a lamp, press the key in time with it. A signal with no matching letter is shown as its dots and dashes in square brackets.'));

      // ---------- TABLE ----------
      const chart = (title, map) => [h('h4', { style: { margin: '14px 0 6px' } }, title), h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: '2px 10px' } },
        ...Object.entries(map).map(([c, m]) => h('div', { class: 'row mono', style: { gap: '10px' } }, h('b', { style: { minWidth: '16px' } }, c), m)))];
      const tablePane = h('div', null, chart('International', M.tables.latin), chart('Russian', M.tables.russian), chart('Procedure signals (sent as one letter)', PROSIGNS),
        h('div', { class: 'mut', style: small }, 'A dash is three dots long. Leave one dot between the parts of a letter, three dots between letters and seven between words.'));

      // ---------- CHINESE TELEGRAPH CODE (lib-ctc.js) ----------
      const book = h('select', { class: 'inp', 'aria-label': 'Code book', style: { width: 'auto' } }, h('option', { value: 'mainland' }, 'Mainland book (simplified)'), h('option', { value: 'taiwan' }, 'Taiwan book (traditional)'));
      const short = h('input', { type: 'checkbox' }), area = (cls, rows, ph) => h('textarea', { class: 'inp ' + cls, rows, spellcheck: false, placeholder: ph, style: { width: '100%', fontSize: '16px', marginTop: '6px' } });
      const han = area('ctchan', 3, 'Chinese characters'), groups = area('mono ctcgroups', 3, 'Four-figure groups, for example 0022 2429');
      const pairs = h('div', { class: 'ctcpairs', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))', gap: '2px 10px', margin: '8px 0' } });
      // every character with its code, and what the same code means in the other book when that differs
      const drawPairs = list => {
        const other = K.ctc.books[book.value === 'mainland' ? 'taiwan' : 'mainland']; K.clear(pairs);
        for (const x of list) { const alt = /^\d{4}$/.test(x.code) && other[+x.code]; pairs.append(h('div', { class: 'row' }, h('b', { style: { fontSize: '20px' } }, x.text || '?'), h('span', { class: 'mono' }, x.code || 'no code'), alt && alt !== x.text ? h('span', { class: 'mut', title: 'The same code in the other book' }, alt) : null)); }
      };
      const fromHan = () => {
        const list = K.ctc.encode(han.value, book.value), none = [...new Set(list.filter(x => !x.code).map(x => x.text))], words = list.some(x => /[A-Z]/.test(x.text)), s = list.map(x => x.code).filter(Boolean).join(' ');
        groups.value = short.checked && !words ? K.ctc.toShort(s) : s; drawPairs(list);
        if (none.length) say(`No code in this book for: ${none.join(' ')}. Left out.${none.some(x => /\d/.test(x)) ? ' Write figures as characters: 三 for 3.' : ''}`, 'bad');
        else say(short.checked && words ? 'Full figures used: short figures cannot be told from Latin letters.' : '', 'warn');
      };
      const fromGroups = () => {
        const list = K.ctc.decode(short.checked ? K.ctc.fromShort(groups.value.toUpperCase()) : groups.value, book.value), bad = list.filter(x => !x.text).map(x => x.code);
        han.value = list.map(x => !x.text ? `[${x.code}]` : /[A-Z]/.test(x.text) ? ` ${x.text} ` : x.text).join('').trim(); drawPairs(list);
        say(bad.length ? 'Not in this book, or damaged: ' + bad.join(' ') : '', 'warn');
      };
      let convert = fromHan;             // the side typed in last is the one kept when the book or the figures change
      han.addEventListener('input', () => { convert = fromHan; convert(); }); groups.addEventListener('input', () => { convert = fromGroups; convert(); });
      [book, short].forEach(e => e.addEventListener('change', () => convert()));
      const chinesePane = h('div', null,
        h('div', { class: 'row', style: wrap }, book, h('label', { class: 'row', style: { gap: '4px' }, title: '1 A, 2 U, 3 V, 7 B, 8 D, 9 N, 0 T' }, short, 'Short figures')), han, groups,
        h('div', { class: 'row', style: wrap }, h('button', { class: 'btn pri', onclick: () => { text.value = groups.value; showTab('Send'); } }, 'Put in Send'),
          h('button', { class: 'btn', onclick: () => { groups.value = out.value; convert = fromGroups; convert(); } }, 'Take from Read')),
        pairs,
        h('div', { class: 'mut', style: small }, 'Type on either side. Both ends must use the same book: a grey character is what the code means in the other one. Punctuation has no code here. Words with Latin letters, such as callsigns, are sent as they are.'));

      // ---------- layout ----------
      const panes = { Send: sendPane, Read: readPane, Chinese: chinesePane, Table: tablePane }, tbtn = {};
      const showTab = n => { for (const k in panes) { panes[k].style.display = k === n ? '' : 'none'; tbtn[k].classList.toggle('pri', k === n); } say(''); if (n === 'Send') preview(); if (n === 'Chinese') convert(); };
      const tabs = h('div', { class: 'row', style: { gap: '6px' } }, ...Object.keys(panes).map(k => (tbtn[k] = h('button', { class: 'btn', onclick: () => showTab(k) }, k))));
      win.body.append(h('div', { class: 'locbody', style: { padding: '10px 14px', overflow: 'auto' } }, tabs, status, ...Object.values(panes)));
      win.cleanup(() => { stopSend(); stopReading(); });
      showTab('Send');
      return win;
    },
  });
})();
