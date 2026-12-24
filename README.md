# SHTF OS

Copyright 2026 Scot D Forshaw. Licensed under the Apache License 2.0 (see `LICENSE` and `NOTICE`).

A browser-hosted "OS" in ONE html file: boot verifier, desktop, encrypted append-only vault,
and first-party apps (Files, Text/HTML editor, Writer, Mail, Hex, Terminal, Images, Player, BASIC,
Locator, Map, Weather, APRS, Morse, Messenger, Camera, Archive, Calendar, Contacts, Checklist, Clock,
Authenticator, System, and Host on the USB image). No third-party code. About 660 KB.

Latest: **v0.13.0** adds Wi-Fi, power off and SSH for the USB image, a Paint-style Images editor, BASIC serial hex mode and a 915 MHz option for the radio modem. See [v0.13.0 additions](#v0130-additions). **v0.12.1** updated the Messenger radio and **v0.12.0** added the encrypted Messenger with a LoRa radio modem.

<img src="shtf_screenshot.jpg" alt="SHTF OS desktop" width="100%">

[User guide](docs/USER_GUIDE.md) · [Roadmap](docs/ROADMAP.md) · [Security policy](SECURITY.md) · [Releases](../../releases)

## Use
Open `dist/shtf-os.html` in Chrome / Edge (best) or Firefox / Safari. Compare the fingerprint on the
boot screen with the one you recorded (`dist/shtf-os.sha256`), click Boot.
Create a vault (passphrase, min 10 chars), drag files in, **Save** (downloads / writes `*.shtfvault`).
Next time: open the OS file, drag the `.shtfvault` onto it, enter the passphrase.
Keep copies of BOTH files on separate offline media. The OS file never changes; the vault grows.

## Build
    node build.mjs            # release  -> dist/shtf-os.html (+ .sha256)
    node build.mjs --net      # network build -> dist/shtf-os-net.html
    node build.mjs --test     # adds test hooks -> dist/shtf-os.test.html (never ship)
    node build.mjs --pack     # packed release -> dist/shtf-os-packed.html (fingerprint as shtf-os.html, ~36% of its size)
First run generates `keys/signing.pem` (Ed25519). KEEP IT PRIVATE and back it up; delete it from any
copy of this folder you share. Your own key => your own publisher fingerprint.
Edit `config.json` for the module list and time sources (these also feed the CSP).
`--pack` combines with `--net` and `--test`. A packed file holds the CSS and every module as one gzip
stream written as 7-bit text; the boot verifier unpacks it with the browser's own DecompressionStream
and checks every part against the same signed hashes before anything runs. It needs Chrome 80,
Firefox 113 or Safari 16.4 or later; use the unpacked build for older browsers.

## Tests (need Chrome + python playwright)
    python3 test/t2_core.py   # crypto, vault tamper cases, TOTP RFC vectors, MIME, docx, sanitiser
    python3 test/t33_morse.py # Morse: tables, timing, decoder under noise and fading, light, hand key, fake microphone
    python3 test/t34_chinese_telegraph.py # Chinese telegraph code: both books, conversion, sent and read back as Morse
    python3 test/t3_ui.py     # end-to-end UI incl. drag-drop, save/reopen
    python3 test/t4_tamper.py # modified bundles must refuse to boot
    python3 test/t25_packed.py # packed build: boots, and damaged or modified packs refuse to boot
    python3 test/t24_radio.py # Messenger radio (simulated modems)
    python3 test/t26_recover.py # damaged vault files: recovered copy keeps every record that authenticates
    python3 test/t27_grids.py # UTM, MGRS, SK-42 and map sheets against PROJ and GeoTrans values
    python3 test/t28_aprs_rx.py # APRS receive: Mic-E, KISS, demodulator under noise, Dire Wolf recording, fake microphone
    python3 test/t29_parity.py # vault repair data: lost and changed sectors, Python tool, older builds
    python3 test/t30_signatures.py # signed files: sign, check, tampering, Python cross-check (needs cryptography)
    python3 test/t31_barometer.py # Weather barometer: sea-level reduction, 3-hour tendency, Zambretti outlook, log
    node test/modem/test_js.mjs && python3 test/modem/test_py.py   # modem protocol

## Vault format (SHTFVLT1)
header JSON (PBKDF2-SHA256 600k, salt, check) then append-only records, each AES-256-GCM with
AAD = seq|prev-hash; prev = SHA-256 of the previous record. Edits/deletes are new records (full history).
Write the "head" fingerprint down occasionally: it is the only way to notice rollback to an older copy,
or removal of the newest records.
Saves made while unlocked end with a repair record: Reed-Solomon parity (GF(2^8), Cauchy matrix) and a CRC-32 of
every 512-byte sector of the file before it, about 10 % extra. Lost or changed sectors are rebuilt on open. The record
is shaped like an ordinary one (a deleted file to older builds); layout in `src/vault.js`.

## Known limits (MVP)
- A compromised host (keylogger, malicious extension, firmware) defeats any browser app.
- The boot verifier is inside the file it verifies; the out-of-band fingerprint is the real anchor.
- KDF is PBKDF2 (built into browsers). Argon2id would need a vendored WASM module (v2).
- Mail cannot send (browsers have no SMTP). Reads .eml/.mbox, composes drafts, hands off via mailto/.eml.
- Network time uses HTTPS time APIs (no NTP in browsers); endpoints are untested from this build env.
- Lock drops keys/names, but already-open editor windows keep their text until closed.
- Direct drag-OUT to the desktop works in Chromium only (Download button elsewhere).
- Writer is basic (no tables/images/links). Docx lists are text-prefixed, not Word numbering.



## v0.13.0 additions
- **USB image:** a Wi-Fi picker in the Host app (scan, connect, forget; up to 8 saved networks, tried in order at boot), a power off button on the taskbar when the Host bridge is present, and SSH from the Terminal through a loopback-only `ttyd` gateway (`openssh-client` and `ttyd` are added to the image). Wi-Fi passphrases are stored as plain text on `SHTF_DATA`.
- **Images:** a Paint-style editor (eraser, line, rectangle, ellipse, fill, picker, palette, select and crop, new blank picture).
- **BASIC:** `OPEN "serial:baud:hex"` for binary protocols such as Icom CI-V, and the `civ_freq.bas` example.
- **Radio firmware 0.3.0:** a 902-928 MHz (North America) image next to the 868 MHz one. The modem reports its band and Messenger follows it; the flasher page (`tools/heltec-modem/flasher`) asks which band. The 915 MHz image is untested on hardware.

## v0.12.1 additions
- **Radio firmware 0.2.0** (`tools/heltec-modem/`): the board screens say what the single PRG button does (short press: next page; hold 1.5 s: the action shown at the bottom), and a Duty cycle page shows the limit and the rest still to run.
- Radio presets now use 10 % duty, the limit of the 869.4 to 869.65 MHz band: a 0.6 s message is followed by a rest of about 6 s instead of 63 s.
- **Messenger > Radio:** a testing-only box switches the rest between messages off (needs firmware 0.2.0). The duty-cycle limit is a legal limit, so you are responsible for keeping to it. It is not saved and switches off when you disconnect.

## v0.12.0 additions
- **Messenger** app (Communications): end-to-end encrypted 160-character messages between SHTF OS users. Keys, contacts and messages live in the vault. Messages are sealed (X25519, HKDF-SHA256, AES-256-GCM) and can be handed over as a text code, a `.shtfmsg` file or a QR code, sent over a direct browser-to-browser link (WebRTC, set up by swapping an OFFER and an ANSWER code, optional STUN server in **Network**), or sent by radio. Receipts confirm delivery. Details: `docs/USER_GUIDE.md` 6.24 and `test/messenger/README.md`.
- **Radio (LoRa)**: Messenger talks to a Heltec WiFi LoRa 32 V3 running the SHTF modem firmware over USB (Web Serial, Chrome or Edge). The board enforces licence-exempt 868 MHz bands, a power cap of 14 dBm and the duty-cycle limit. Firmware and build steps: `tools/heltec-modem/`. Boards with RNode firmware 1.52 or later (T-Deck, T3-S3, T-Beam and others) work too; SHTF OS then keeps the same band, power and duty-cycle limits itself. Flashing and use: `docs/RADIO_MODEM.md`. Protocol: `test/modem/README.md`.
- `tools/stun-server.py`: a small STUN server (Python 3.5 or later) for direct links across the internet.
- **BASIC**: an **Examples** menu with `invaders.bas`, `asteroid_blast.bas` and `civ_freq.bas` built into the signed bundle.
- Status: Messenger is new and experimental. It has not had an independent security review, has no forward secrecy, direct links show each side's network address to the other, and groups are not in yet. Chrome and Edge are tested; Firefox and Safari are not (they have no Web Serial, so no radio).


## v0.11.0 additions
- **Host** app (USB image only): when SHTF OS is served by the SHTF OS USB image (Alpine + Chromium kiosk, `http://127.0.0.1:8080`), a Host app appears under "Security and system". It shows Wi-Fi and system status, pings a host or the gateway, runs system diagnostics (copy, download, or save into the vault) and powers off or restarts the machine cleanly. If a vault has unsaved changes, Host asks you to save before it powers off.
- The Host app talks to a small loopback-only bridge in the image (`/cgi-bin/host`). Requests must come from `127.0.0.1:8080` with the page's own origin, a per-boot token, a JSON body of at most 4 KB and an allow-listed action (`status`, `ping`, `power`, `diagnostics`) with fixed arguments. There is no shell access and no CORS. The privileged parts are three fixed helper scripts run through `doas`, each of which re-checks its input.
- The Host app does not appear when `shtf-os.html` is opened from a file or a normal browser, and the bundle's signed CSP only gains `connect-src` entries for `http://127.0.0.1:8080` and `http://localhost:8080`.
- Release USB images are built without the tty2 debug shell and without any `wifi.conf`. Wi-Fi details you add to the `SHTF_DATA` partition are stored in plain text on that partition: remove `wifi.conf` before giving the stick to anyone.
- `K.beforeStart` hook in the kernel lets an app register itself after an async check.


## v0.10.0 additions
- **Map:** the two-point calibration preview now pans and zooms (wheel, pinch, buttons), with Set A / Set B and a crosshair per point.
- **Vault:** Move… and Copy… into folders of the same vault, and drag a file onto a folder in Folders view (Alt copies). Shared by the Terminal.
- **Terminal:** `cp` and `mv` accept folders, several sources, `-r` and `-f`. `help` is one command per line.
- **APRS:** play a message or position as 1200-baud AFSK audio through the speaker, or save it as a .wav, for sending with a radio's PTT. No network is used.
- **Images:** Edit mode with pencil, text, invert, grey, brightness, contrast, rotate and undo.
- Tools has its own icon (wrench); the sliders icon stays with Quick settings.


## v0.9.0 additions
- **Map** app: an empty offline chart you build yourself. Waypoints (right-click or long-press to drop one, edit name, position, symbol and note), routes (click points, with leg distances and bearings), breadcrumb tracks (record your movement from the browser location, or import them), and your own map images placed between two corner positions (typed in, or calibrated from two known points). Distance, bearing and projection tools, three coordinate formats (decimal, degrees-minutes, Maidenhead), km / miles / nautical miles. Import and export GPX; import CSV (including the Locator position log, `Logs/positions.csv`) as waypoints, a route or a track. Several maps per vault. Stored encrypted in `Maps/<name>/`. The Map never contacts the network.
- **Camera** app: take a photo from a webcam or phone camera into the vault (`Camera/`), as JPEG or PNG. "Use on map" places a photo as a map image.
- Double-clicking a `.gpx` file opens it in Map.


## v0.8.0 additions
- **Home vault**: desktop settings (theme, wallpaper, lock timeout, dock, file sort and view) are kept inside the first vault you unlock, or the one you mark with **Make home** in the vault menu. Other vaults cannot change your settings. With no vault open, the settings on screen stay as they are.
- **Pinned dock**: Vault, Text, Tools, BASIC, Weather, Locator, Clock, Authenticator, System and Calendar. Other apps appear while running. Right-click an app to pin, unpin or move it; drag pinned apps to reorder; **Reset dock to default** in Quick settings.
- **Launcher**: apps grouped by category, a pin button on each app, search of file names in every open vault, and search of the text inside files (memory only, nothing stored). Locked vaults are listed as not searched.
- **Files**: click a column to sort by name, size, modified or type; Details, Folders and Compact views; filter box with an "inside files" option.
- **Calendar**: month and agenda views, repeats (daily, weekly, monthly, yearly), alarms while open, `.ics` import and export. **Contacts**: callsign, phone, email, notes, ICE and medical fields, vCard import and export, **Print ICE card** on demand. **Checklist**: tick lists with notes, saved as plain Markdown in `Checklists/`. Events, contacts and lists are stored encrypted in the vault.
- **Clock**: Stopwatch, Timer and Alarm tabs. Alarms are stored in the vault.
- Safari and Firefox download names are tidied (`vault-2026-12-16-1030.shtfvault` instead of `vault.shtfvault-9.shtfvault-3`). Chrome and Edge still save in place.


## v0.7.0 additions
- **Archive** app: open zip, tar, tar.gz and gz files and extract into the open vault only. Path traversal, links, password-protected entries and the `System/` folder are refused; size limits and CRC checks apply. No library: uses the browser's built-in decompression.
- **Open with...** and remembered file associations (stored in the vault). **Tools** launcher for `.bas` scripts in a `Tools/` folder.
- **Text** app is now a code editor: colouring for HTML, PHP, Python, JS, JSON, shell, CSS and BASIC, line numbers, Find, Tab indent.
- **BASIC**: WHILE/WEND, DO/LOOP, EXIT, DEF FN, SWAP, XOR, PRINT USING, LINE INPUT, DATE$/TIME$, INKEY$, labels for unnumbered programs, RENUMBER, RUN/CHAIN; graphics (SCREEN, PSET, LINE, RECT, CIRCLE, PAINT, RGB), sound (BEEP, SOUND, PLAY), LOADIMG/SAVEIMG, vault file I/O (never the System folder), serial ports (Web Serial, Chrome/Edge).
- **BASIC Runner**: double-click a `.bas` file to run it standalone with output and canvas, no editor.
- Authenticator QR image reading needs Chrome or Edge.


## v0.6.5 additions
- Authenticator: **Import...** for Google Authenticator exports (`otpauth-migration://`), lists of `otpauth://totp` links and Aegis plain JSON. Shows what it found before adding, skips duplicates, HOTP and MD5 accounts, and reads a QR image where the browser supports it.


## v0.6.4 additions
- Unlock failures (wrong passphrase, damaged record, wrong recovery key) now leave no key in memory; locking clears the key and decrypted details.
- Key material derived from the passphrase is overwritten after use; the passphrase fields are emptied after the dialog closes.
- Vault headers are range-checked (key-derivation iterations and required fields) before use.
- Recovery shares from different sets, or with invalid values, are refused.
- New option: lock vaults when the tab has been hidden for 30 seconds (off by default).


## v0.6 additions
- **APRS** app (user-initiated): receive APRS off the air with no internet, from a radio's audio output, a KISS TNC on a serial port or a recording (Mic-E positions included). Through APRS-IS, which needs the internet: send messages to other callsigns and compact (compressed) position beacons, poll for messages addressed to your callsign, and decode pasted packets. Connects to an APRS-IS server over WebSocket (default `wss://ametx.com:8888`); the APRS-IS passcode is calculated from your callsign. Every send shows the exact packet and needs confirmation; sending needs a licensed callsign that is yours. Auto-poll is off by default. Only servers in the signed Content-Security-Policy work; add one with `--aprs-server=wss://HOST:PORT` (the `--net` build allows any ws/wss host). APRS packets are public.
- Fix: stray "null" in the Vault status bar.


## v0.5 additions
- **Weather** app: Open-Meteo by default (free, no key). Search by city, airport code (IATA/ICAO, built-in table, works offline), lat,lon or Maidenhead locator; or use browser location or the Locator's latest position. Forecast and place-search hosts are settings but only hosts present in the signed Content-Security-Policy work; add more at build time with `--weather-host=HOST --geo-host=HOST`. Only coordinates rounded to about 1 km are sent, and only when you press Get weather. Its Barometer section works with no internet: typed readings (hPa, mmHg or inHg, reduced to sea level from the altitude), the 3-hour tendency and a Zambretti outlook, logged to `Logs/pressure.csv`.
- Credits and copyright in the boot screen, About (System app), signed manifest, page metadata and every source file.


## v0.4 additions
- **Change keys wizard** (Vault app -> "Change keys…", or Ctrl/Cmd+K): verifies the current passphrase, takes a new one, writes a NEW vault with a new salt and key (full history or newest versions only), checks every file against the original, then offers a new recovery key. The old vault is left untouched; delete it and its copies yourself.
- **Images** (png/jpg/gif/webp/bmp/svg/ico/avif): zoom, pan, rotate, next/previous. **Player** (mp3/wav/ogg/m4a/flac/opus): playlist, speed, spectrum.
- **Text app** now edits HTML/CSS/SVG with a live preview in a script-less sandbox (no network, no scripts; images only as data: URIs). Tab key, wrap toggle.
- **BASIC**: line-numbered interpreter (PRINT/INPUT/IF-THEN-ELSE/FOR/GOSUB/DATA/arrays/string functions, LOC$()). Sandboxed: it can only compute and print. Stop always works.
- **Locator**: Maidenhead <-> lat/lon, distance & bearing, UK OS grid, position from browser location, serial NMEA GPS (Web Serial) or NMEA over WebSocket; "Set clock from GPS"; "Log position" appends to Logs/positions.csv in the vault.


## v0.3 additions
- **Auto-save**: vaults already bound to a file on disk (Chrome/Edge) are written back every few seconds after changes. It never downloads and never prompts; if permission lapses it simply leaves the vault marked unsaved (•). Toggle in quick settings.
- **Recovery key**: Vault app -> "Recovery key…". Re-enter the passphrase, then print a single key (SHTF-RK1-…) or split it into Shamir shares (any 2 of 3, or any 3 of 5, SHTF-SH1-…). Unlock dialog -> "Use recovery key…". The key is the vault key itself: it opens the vault without the passphrase, so keep it on paper, never in the vault.
- **Export all**: writes every file, decrypted, to a chosen folder (Chrome/Edge) or a zip (other browsers).


## v0.2 additions

- **Desktop**: procedural nature wallpapers (Highlands, Coast, Pine forest; night/day variants), floating dock with running indicators, Ctrl/Cmd+K launcher (apps, vault files, actions), quick settings, dark/light/auto theme. Settings persist inside the active vault (`System/settings.json`), never in browser storage.
- **Mount any vault**: several vaults can be mounted at once; each window is bound to the vault it opened from. Copy files between vaults; "Compact" writes a new vault holding only the newest versions.
- **Hex editor**: virtualised, hex/ASCII editing, insert/delete, undo/redo, find, go-to, data inspector. Saves as a new vault version.
- **Terminal**: VT100/xterm-subset emulator with a local recovery shell (works on the vault), WebSocket (raw or ttyd) and Web Serial (Chrome/Edge).
  - SSH is not possible from a browser alone. Run a gateway you control, e.g. `ttyd -p 7681 ssh user@host`, then connect over WebSocket.
  - `shtf-os.html` allows ws:// to localhost only. `shtf-os-net.html` allows ws:/wss: to any host (a weaker CSP; it has its own fingerprint).
- The CSP is now part of the signed manifest and verified at boot.

Build: `node build.mjs` (standard), `node build.mjs --net` (network variant), `node build.mjs --test` (test hooks).
Tests: `test/t1..t7` (Playwright + Chrome). t7 needs a local ws server (see test/ws-server.js).

## License
Apache License 2.0. See `LICENSE` and `NOTICE`. Forks must keep the copyright and `NOTICE` attribution. The names "SHTF OS" and "Toridion" and the publisher signing key are not licensed: official releases are the ones signed with the author's published key and matching the published fingerprints.

## Building and verifying
```
node build.mjs            # standard build  -> dist/shtf-os.html
node build.mjs --net      # network build   -> dist/shtf-os-net.html
```
The first build creates `keys/signing.pem` (Ed25519). Keep it private and backed up; it is git-ignored. `dist/shtf-os.sha256` lists the file hashes, bundle fingerprints and publisher key to publish with a release. Forks sign with their own key and have their own fingerprints.

Weather: the default provider is Open-Meteo (free for non-commercial use, CC BY 4.0 data). Use `--weather-host=HOST --geo-host=HOST` at build time for a different provider.

APRS: `--aprs-server=wss://HOST:PORT` adds an APRS-IS WebSocket server to the allowed list.
