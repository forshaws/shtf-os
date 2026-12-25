# SHTF OS User Guide

**Version 0.13.0** · © 2026 Scot D Forshaw · Apache-2.0 · Toridion

SHTF OS is a small, signed, self-contained "operating system" that runs in a web browser. It is one HTML file. You open it, check that it is genuine, unlock an encrypted vault, and work with a set of built-in apps. It is designed for the day your normal computer, network or cloud account is gone: ransomware, fire, theft, a hack.

![The SHTF OS desktop](images/desktop.png)

## 1. What it does

- Opens from a single file, with no installation and no server.
- Checks its own code at start-up against a signature (Ed25519) and refuses to run if anything has been altered.
- Keeps your files in an **encrypted vault** (AES-256-GCM, key derived from your passphrase with PBKDF2-SHA256, 600,000 rounds). The vault is a single file you can copy, back up or store anywhere.
- Includes first-party apps: Vault, Text, Writer, Mail, Hex, Terminal, Images, Player, BASIC, Locator, Map, Camera, Archive, Calendar, Contacts, Checklist, Weather, APRS, Morse, Messenger, Clock, Authenticator and System, plus Host on the SHTF OS USB image.
- Makes no network connections unless you ask it to (time sync, weather, APRS, a WebSocket/serial terminal, or a Messenger direct link).
- Sends encrypted messages (Messenger) by code, by a direct browser-to-browser link, or over a LoRa radio board on licence-exempt 868 MHz.

## 2. Getting it and checking it

Download these files from the project's GitHub Releases page. You need `shtf-os.sha256` plus whichever build suits you:

| File | Purpose |
|---|---|
| `shtf-os.html` | The standard build. WebSocket access only to `localhost` / `127.0.0.1`. |
| `shtf-os-net.html` | The "net" build. WebSocket access to any host (asks first for non-private addresses). |
| `shtf-os.sha256` | The published checksums and the publisher key. |
| `shtf-modem-heltec-v3-<version>.bin` and `.bin.sha256` | Optional. Firmware for the Heltec WiFi LoRa 32 V3 radio board used by Messenger. Check it with `shasum -a 256` against the `.sha256` file. See `docs/RADIO_MODEM.md`. |
| `shtfos-<version>-x86_64.iso` and `.iso.sha256` | Optional. A bootable USB image that starts straight into SHTF OS. It is a separate release, named `usb-<version>`. Check it with `shasum -a 256` against the `.sha256` file, then write it to a stick with balenaEtcher or `dd`. |

Always keep a copy on a USB stick or other medium that is separate from your main computer.

**Check the file before you trust it.**

1. Compute the SHA-256 of the file you downloaded. On macOS or Linux: `shasum -a 256 shtf-os.html`. On Windows: `certutil -hashfile shtf-os.html SHA256`.
2. Compare it with the value in `shtf-os.sha256` from the release page.
3. Open the file. On the boot screen, compare the **bundle fingerprint** and the **publisher key** with the values published in the release notes.

If any of these differ, do not use the file.

## 3. Starting up

Open the HTML file in a current Chrome, Edge, Firefox or Safari. The boot screen shows the version, the bundle fingerprint (the first 32 hex characters in groups of four) and a **Boot** button. Click **Boot**.

Before the desktop appears, the loader verifies the signature, every module hash, the Content Security Policy and that there are no extra scripts. If any check fails, the system stops and tells you.

Chrome and Edge give the best experience because they support saving directly to a vault file and dragging files out to the desktop. Other browsers work, but use **Download** to get files out and **Save** will download the vault file.

## 4. The desktop

The taskbar runs along the bottom of the screen (see the picture in section 1).

- **Launcher** (the grid button at the left of the taskbar, or **Ctrl/Cmd+K**): lists every app by category and the main actions. Type to filter. It also searches the file names in every open vault, and the text inside text files (done in memory only; nothing is stored). Locked vaults are listed as not searched. The pin button on an app row adds or removes it from the taskbar.
- **Taskbar**: pinned apps first, then any other app while it is running. A dot shows apps that are running. Right-click an app to pin, unpin or move it, or drag a pinned app to a new place. **Reset dock to default** is in Quick settings. Default pins: Vault, Text, Tools, BASIC, Weather, Locator, Clock, Authenticator, System, Calendar.
- **Vault chip** (right of the taskbar): shows the active vault and whether it is locked or unlocked. Its menu lists the open vaults and marks the **home** vault.
- **Theme button** and **Quick settings** (sliders icon): theme, language, wallpaper, auto-lock time, and auto-save.
- **Language** (Quick settings, under Appearance): English or Russian (Русский). The choice is kept with the desktop settings in the home vault, so the start and unlock screens stay in English until that vault is open. The shell changes at once; windows that are already open change when you open them again. A few status lines that apps update while they run stay in English.
- **Clock** at the far right.

Launcher actions: Create a new vault…, Open a vault file…, Save all unsaved vaults, Lock all vaults, Change vault passphrase / keys…, Create recovery key…, Sync time from network, Toggle dark / light theme, Restart (wipe memory).

If a vault has unsaved changes the browser warns you before you close the tab.

## 5. Vaults

![The Vault app](images/files.png)

A vault is one encrypted file, normally named `something.shtfvault`. Everything inside is encrypted and every change is chained to the previous one, so tampering or rollback can be detected. Older versions of a file are kept until you compact the vault.

### 5.1 Create a vault

1. Click **New** in the Vault app (or use the launcher).
2. Choose a passphrase of at least **10 characters**. Four random words is a good choice. Type it twice.
3. The new vault is seeded with `README - Recovery runbook.txt`. Edit it to hold your own recovery notes.
4. Click **Save** to write the vault file. In Chrome or Edge you pick a file location and later saves go to the same file. In other browsers a file is downloaded.

### 5.2 Open (mount) a vault

Click **Mount…** (or "Open a vault file…" in the launcher), choose the `.shtfvault` file, and enter the passphrase. You can mount several vaults at once; the drop-down at the top left of the Vault window selects the active one.

If you forgot the passphrase, use a recovery key (section 5.6).

### 5.3 Add and take out files

- **Add files…** or drag files or folders onto the Vault window to encrypt them.
- Select a row, then use the row buttons: **Open**, **Hex**, **Download**, **History**, **Copy to…**, **Rename**, **Delete**.
- **Download** decrypts one file to your normal downloads. In Chrome and Edge you can also drag a row out to the desktop.
- **Delete** removes a file from the list but older versions stay in the history until you compact.
- **Copy to…** copies a file into another mounted, unlocked vault.
- **History** shows earlier versions of a file.

### 5.4 Toolbar reference

| Button | What it does |
|---|---|
| New | Create a new vault |
| Mount… | Open an existing vault file |
| Unmount | Close the active vault (asks to save if needed) |
| Add files… | Encrypt files into the vault |
| Save | Write the vault to its file |
| Verify | Re-check every record and the hash chain |
| Export all… | Write all files out **decrypted** to a folder or a zip (asks for confirmation) |
| Recovery key… | Show or create a recovery key or recovery shares |
| Change keys… | Change passphrase and keys (the re-key wizard) |
| Compact | Make a copy that keeps only the newest version of each file |
| Lock | Lock the vault and clear its key from memory |

With a file selected, the buttons above the list act on it: Open, Open with…, Hex, Download, **Sign** and **Check signature** (5.13), History, **Copy to…** (another mounted vault), **Move…** and **Copy…** (a folder in this vault), Rename and Delete.

The status bar shows the file name, number of files, whether there are unsaved changes, and the **head** of the hash chain. Write down the head value after each important save: if an old copy of the vault is ever swapped in, the head will not match.

### 5.5 Saving, auto-save and auto-lock

- **Save** writes the vault. Unsaved changes are marked in the status bar.
- **Auto-save** (Quick settings, "Auto-save vaults bound to a file") saves every few seconds for vaults that have a file handle (Chrome and Edge).
- **Auto-lock** locks all vaults after inactivity. Choose Never, 5, 15 or 60 minutes in Quick settings. The default is 15 minutes. Mouse clicks and key presses reset the timer.
- **Lock when the tab is hidden** (Quick settings, off by default) locks all vaults if the tab stays hidden for 30 seconds.
- These settings are stored inside the vault itself (`System/settings.json`).
- **Repair data:** every save made while the vault is unlocked adds about 10 % to the file: error-correcting data (Reed-Solomon) for every 512-byte sector, the size of a disk sector. When a vault is opened, sectors that were lost or changed are rebuilt before anything is read. Sectors are dealt into groups of at most 200, and each group can lose up to one twelfth of its sectors (at least 2). Neighbouring sectors go to different groups, so one run of bad sectors about one twelfth of the file long is also repairable (for example 119 sectors in a row on a 700 KB vault). After a repair the app says how many sectors were rebuilt, and **Save** writes a new file instead of overwriting the damaged one: save it to good media.
  - A disk with bad sectors often cannot be copied normally: the copy stops with a read error. Copy the vault with a tool that fills unreadable sectors with zeros and carries on, such as GNU `ddrescue` (`ddrescue -d -r3 /dev/fd0 vault.img`, or the file itself on a mounted disk), then open the copy.
  - The repair data is computed from the encrypted bytes only, so it reveals nothing the file does not already show, and a rebuilt file still passes every hash-chain and decryption check before it opens.
  - A vault saved while locked has no repair data until the next save while unlocked. Older builds of SHTF OS open a vault with repair data normally (they see it as a deleted file `.shtf-repair-data`), but their **Verify** reports it as one record that fails authentication; that report is harmless.
  - Without a browser, `tools/shtfvault-check.py VAULT --repair OUT` rebuilds the sectors too (see `tools/shtfvault-check.md`).

### 5.6 Recovery keys

The recovery key is the vault key itself, written as text. Anyone who holds it can open the vault, so protect it like the passphrase.

- Use **Recovery key…** to create it. It looks like `SHTF-RK1-…`.
- You can split it into **shares** (`SHTF-SH1-…`) using Shamir's method, so that a chosen number of shares together are needed to recover it and fewer reveal nothing. Give shares to separate trusted people or places.
- To open a vault with a key, choose **Unlock with recovery key** in the unlock dialog.

### 5.7 Changing the passphrase or keys

**Change keys…** runs a wizard that writes a **new** vault with a new salt and new key. The old vault file is not changed and can still be opened with the old passphrase and keys. After re-keying, securely destroy the old file and any old recovery keys.

### 5.8 Layering vaults

A vault file can be stored inside another vault. Each inner vault keeps its own passphrase and key, so one leaked key exposes only that vault.

1. Create the inner vaults and save them.
2. Open the outer vault and use **Add files...** to add the inner `.shtfvault` files. Save the outer vault.
3. To use an inner vault, select it in the outer vault and choose **Download**, then **Mount...** it with its own passphrase.

Layering helps most when different people hold the passphrases. Opening every layer on the same computer exposes every passphrase to anything watching that computer.

### 5.9 Compact

**Compact** creates a copy containing only the newest version of each file. The original stays untouched with its full history. The copy has a new chain head.

### 5.10 Sorting, views and filtering

Click a column heading (Name, Size, Modified) or the **Type** button to sort; click again to reverse. **View** switches between Details, Folders (a collapsible tree) and Compact. Type in **Filter by name** to narrow the list; tick **inside files** to also search the text inside text files. The sort and view are remembered in the home vault.

### 5.11 Moving and copying files into folders

Folders are part of a file's name, so a folder exists as long as a file is inside it. Select a file and press **Move…** or **Copy…**, then choose a folder from the list, the top level, or **New folder…** (use `/` for nested folders such as `Reports/2026`). A copy into the same folder is named `name copy.ext`. If the destination already exists you are asked before it is replaced; the old version stays in the vault history. In the **Folders** view you can also drag a file onto a folder to move it, or hold Alt to copy.

### 5.12 Damaged vault files

A changed or missing byte anywhere in a vault file (a bad floppy sector, a failing USB stick, a copy that stopped part way) breaks the hash chain, and the vault is not opened as it is. Instead SHTF OS offers **Open a recovered copy…**:

1. Enter the passphrase or use a recovery key, as for a normal unlock.
2. Every record that still passes its authentication check is kept, in its original order. Where a record's length is damaged, the rest of the file is searched for the next record that passes.
3. A report lists what was lost: records with damaged contents by file name, unreadable records by number and byte range. A lost record may have held a newer version of a file (you then see the older one) or a deletion (the file is back); the report says so.
4. The copy is a new, unsaved vault named `<name>-recovered`. It has no link to the damaged file, so **Save** asks where to write it and can never overwrite the original. Write down its new chain head.

Keep the damaged file until you have checked the recovered copy. Damage that the repair data can fix (5.5) is rebuilt when the vault is opened and never reaches this point. A damaged header that the repair data cannot rebuild cannot be recovered, because it holds the key-derivation salt; use a backup copy.

### 5.13 Signing files (notices and packs)

In a crisis a false notice about water, routes or meeting points does real harm. A signed file shows who it comes from and that nobody has changed it since.

- **Sign:** select any file (a notice, a checklist, a `.tar.gz` pack) and press **Sign**. It writes `<name>.shtfsig` beside the file. The signature uses your Messenger identity, so create one in Messenger first. Give the file and its `.shtfsig` together, by USB stick, mail, Messenger or any other way.
- **Check signature:** put the file and its `.shtfsig` in the same folder of a vault, select either one and press **Check signature**. The answer is one of:
  - **Signed by you**, or **Signed by** a contact whose digits you checked in Messenger: the file comes from them and was not changed.
  - **Signed by** a contact whose digits you have **not** checked: the key is in your contacts, but you cannot be sure it is theirs until you compare digits.
  - **Signed by a key you do not know:** the file was not changed since it was signed, but anyone can make a key with any name. The name in the signature is only a claim.
  - **NOT valid:** the file or the signature was changed, or the signature is for another file. Do not act on it.
- The signature covers the file's exact bytes, its name, the time on the signer's clock and the signer's name. A renamed file still checks, and the name it was signed under is shown. Line endings in the `.shtfsig` itself may change (for example by mail); line endings in the signed file may not.
- The `.shtfsig` is a short text file: Ed25519 (the same key Messenger uses to sign your identity code) over the file's SHA-256. Its format is described at the top of `src/apps/files.js`, so it can be checked with other tools.
- A signature proves who signed, not that what they wrote is true. It cannot be taken back: if your vault (and so your identity) is lost or stolen, tell your contacts so they stop trusting that key.


## 6. The apps

### 6.1 Text

![Text editor](images/text.png)

A text and code editor. Toolbar: **Open, Save, Save as, Download, Preview, Wrap, Find**. Files with a code extension (HTML, PHP, Python, JavaScript, JSON, shell, CSS, BASIC) are coloured and show line numbers. **Wrap** switches to plain wrapped text. **Ctrl/Cmd+F** opens Find (Enter for next, Shift+Enter for previous). Tab and Shift+Tab indent and outdent the selected lines, and Enter keeps the indentation. HTML, HTM and SVG files preview in a sandbox with scripts disabled.

### 6.2 Writer

![Writer](images/writer.png)

A word processor. Toolbar: **Open, Save, Save as, Undo, Redo**, bold, italic, underline, headings, lists and quote, and an **Export…** menu (Word `.docx`, PDF through the print dialog, and other formats). Documents save as `.wdoc`. It also opens HTML, text and Markdown.

### 6.3 Mail

![Mail](images/mail.png)

An offline mail archive and draft writer. **Import…** reads `.eml` and `.mbox` files into the vault so you can read old mail with no mail server. Toolbar: **Compose, Reply, Import…, Save draft to vault, Delete draft, Download .eml, Open in mail client**. HTML mail is shown only in a sandbox with scripts disabled. SHTF OS does not send mail itself: it prepares the message and hands it to your mail client.

### 6.4 Hex

![Hex editor](images/hex.png)

A binary editor for inspecting or repairing files. Toolbar: **New, Open** (local or from the vault), **Save, Download, Find, Go to, Insert 00, Delete, Undo**. The inspector panel shows the selected bytes as numbers and text.

### 6.5 Terminal

![Terminal](images/terminal.png)

Four ways to connect:

- **Local shell**: a recovery shell that works on the active vault. Type `help` for the list. Commands include `ls`, `cat`, `head`, `tail`, `wc`, `grep`, `hexdump`, `sha256sum`, `stat`, `echo TEXT > FILE`, `cp`, `mv`, `rm`, `open`, `hex`, `export`, `history`, `vaults`, `use N`, `unlock`, `lock`, `sync-time`, `date`, `fingerprint`, `version` and `clear`.
  `cp [-r] [-f] SOURCE… DEST` and `mv [-f] SOURCE… DEST` accept a folder as the destination (`cp a.txt Reports/`), several sources, and whole folders (`cp -r Reports Backup`; `mv` moves folders without `-r`). They stop if a destination file exists unless you add `-f`.
- **WebSocket…**: connect to a gateway. Two protocols: `ttyd` (default URL `ws://localhost:7681/ws`) or `raw`. The standard build only allows `localhost` and `127.0.0.1`. The net build allows any host and asks first if the address is not private.
- **Serial…**: connect to a device on a serial port using Web Serial (Chrome and Edge). Baud rates from 9600 to 921600; the default is 115200. Use it for boards, radios and other serial consoles.
- **SSH…**: on the USB image (Host bridge present) it asks for a user, host and port and opens an SSH session in this terminal. Type the password or confirm the host key in the terminal; SHTF OS does not store them. The gateway listens on this computer only and accepts one connection. Elsewhere it shows help: a browser cannot make a raw SSH connection. To reach a remote machine, run a gateway on a computer you trust, for example:

  `ttyd -p 7681 -W -i lo0 ssh user@192.168.1.9`

  then use **WebSocket…** with protocol `ttyd` and the URL `ws://localhost:7681/ws`. Do not use ttyd's `-c` option.

### 6.6 Images

An image viewer. Toolbar: **Open, Fit, 1:1**, zoom in and out, **Rotate, Edit, Download**, and next/previous. Scroll to zoom.

**Edit** (png, jpg, webp, gif, bmp and avif, up to 24 megapixels) opens basic tools on the picture: **Pencil**, **Eraser** (paints white), **Line**, **Rectangle** and **Ellipse** (outline or filled), **Fill**, **Picker** (takes a colour from the picture), **Select** then **Crop** (drag a box, then press Crop), a colour palette and width, **Text** (click where it goes), **Invert**, **Grey**, **Bright +/−**, **Contrast +/−**, **Rotate**, and **Undo** (Ctrl+Z). **Save** replaces the file (the old version stays in the vault history); **Save as…** writes a new file. **New** starts a blank white picture of a size you choose (up to 4000 × 4000); use **Save as…** to keep it. A gif is edited as its first frame. **Done** returns to the viewer.

### 6.7 Player

An audio player. **Open** a file or **Refresh** the playlist built from audio files in the vault. Controls for speed, loop and volume, and a spectrum display.

### 6.8 BASIC

A BASIC interpreter and editor. Toolbar: **Open, Examples, Save, Save as, Renumber, Clear output, Help, Run, Stop**. Programs save as `.bas`. Click **Help** for the language reference.

**Examples** lists the programs built into SHTF OS: `invaders.bas`, `asteroid_blast.bas` and `civ_freq.bas` (reads an Icom radio's frequency over a serial port in hex mode). **Open** puts a copy in the editor, **Run** plays it, and **Save as** keeps your own copy in a vault. The two games use the arrow keys or A and D to turn or move, W or the up arrow to thrust (asteroids), Space to fire and Q to quit. The examples are part of the signed bundle.

Programs can be numbered (`10 PRINT "HI"`) or unnumbered with labels (`start:` ... `GOTO start`). Do not mix the two. Label names cannot be BASIC words such as LOOP.

**Language.** PRINT, PRINT USING, INPUT, LINE INPUT, IF/THEN/ELSE, FOR/NEXT, WHILE/WEND, DO/LOOP (WHILE or UNTIL), EXIT, GOSUB, ON, DATA/READ, DIM, DEF FN, SWAP, XOR, `&H` hex, `'` comments, string and maths functions, DATE$, TIME$, INKEY$, RUN and CHAIN.

**Graphics.** `SCREEN w,h` (up to 1024 x 768) shows a canvas above the text. COLOR, GCLS, PSET, LINE, RECT, CIRCLE, PAINT, GETPIXEL, RGB, SCRW, SCRH, MOUSEX, MOUSEY, MOUSEB. Colours 0 to 15 are the standard palette; larger values come from `RGB(r,g,b)`.

**Sound.** BEEP, `SOUND freq,ms`, `PLAY "T120 O4 L4 C D E"`.

**Images.** `LOADIMG "pics/a.png",x,y,w,h` draws an image from the vault onto the canvas. `SAVEIMG "name"` saves the canvas as a PNG.

**Files.** `OPEN "name" FOR INPUT|OUTPUT|APPEND AS #1`, PRINT #, INPUT #, LINE INPUT #, EOF, CLOSE, KILL, FILES, EXISTS. A program can only reach the vault it was opened from, and never the System folder or anything outside the vault.

**Serial (Chrome and Edge).** `OPEN "serial:115200" AS #1` asks you to pick a USB serial port, then PRINT #1 sends and INPUT #1 or RECV$(1) receives. Add `:cr`, `:lf` or `:crlf` to set the line ending. There is no network access from BASIC.

**Running programs on their own.** Double-click a `.bas` file and it opens in the **BASIC Runner**, a window with the program's output and canvas but no editor. Use **Edit** in the Runner, or **Open with...** in Files, to change the program.

### 6.9 Locator

![Locator](images/locator.png)

Converts between Maidenhead grid locators, GPS coordinates and grid references. It can use the device's GPS if the browser allows it. Its last result is also available to the Weather app.

For a position it shows latitude/longitude, Maidenhead locators, the UK OS grid, and:

- **UTM** and **MGRS** (WGS84), the grids used by rescue services, military maps and many GPS receivers. They cover 80°S to 84°N.
- **SK-42**: the position on the Pulkovo 1942 datum and its 6° Gauss-Krüger grid (X, and Y with the zone number in front), as printed on Soviet and Russian topographic maps. The datum shift is the EPSG transformation for Armenia, Azerbaijan, Georgia, Belarus and Kazakhstan, with a stated accuracy of 4.5 m, which is finer than the drawing accuracy of a 1:50 000 sheet.
- **Map sheet**: the Soviet sheet names at 1:100 000, 1:50 000 and 1:200 000 (for example K-38-138, K-38-138-А, K-38-XXXIII for Yerevan), so you can find the right paper sheet. Covered from 0° to 60°N.

Type into **Grid reference** to set the position from an MGRS reference (`38T MK 58590 47971`), a UTM reference (`38T 458590 4447971`) or SK-42 grid coordinates read off a Soviet map (`X 4449842 Y 8458679`). **Distance to…** accepts the same references. A typed MGRS reference is placed at the centre of its square.

### 6.10 Weather

Shows current conditions, the next 24 hours and a 7-day forecast. **The forecast needs the internet**; the barometer section below does not. Weather, APRS and Clock sync are the only features that talk to external servers.

- **Location**: type a city, an airport code (IATA or ICAO; about 110 are built in and work offline), `lat,lon`, or a Maidenhead locator. Prefix with `city:` to force a city search.
- Buttons: **Get weather**, **My location** (browser location) and **From Locator**. Nothing is requested until you press **Get weather**.
- **Saved places** appear as chips. **Log to vault** appends a snapshot to `Logs/weather.csv`.
- **Settings**: forecast host and place-search host, units (metric, UK, imperial, knots) and auto-refresh (manual, 15, 30 or 60 minutes). Units default from your time zone.
- Default provider is Open-Meteo, which needs no key. Coordinates are rounded to 0.01 degrees before they are sent.
- Only hosts that are in the build's Content Security Policy can be used. To use another weather host, rebuild with `--weather-host=HOST` and `--geo-host=HOST`.
- **Barometer (no internet)**: type in what any barometer shows (an aneroid on the wall, a handheld altimeter-barometer, a phone app) and press **Add reading**. Choose the unit (hPa, mmHg or inHg) and whether the barometer is **as read** or **already set to sea level** (many wall barometers are set by their owner). For an unadjusted reading, enter the altitude in metres (or press **From Locator**) and, if you know it, the air temperature; the reading is turned into sea-level pressure, which is what the outlook needs (at 1,000 m an unadjusted barometer reads about 115 hPa low). Readings go to `Logs/pressure.csv` in the vault.
  - Read it every hour or so. With a reading from 1 to 4 hours earlier, the app shows the change over 3 hours in the Met Office's words (steady below 0.1 hPa, slowly 0.1 to 1.5, rising or falling 1.6 to 3.5, quickly 3.6 to 6.0, very rapidly above 6.0) and an outlook for the next 12 hours. A fall of 3.6 hPa or more in 3 hours adds a warning: strong wind and rain usually follow within hours.
  - The outlook is the Zambretti method (Negretti & Zambra, 1915) in its usual linear form. It is a rough guide, made for temperate mid-latitudes, and ignores wind direction and season, which the original disc used. In mountains, local effects can outweigh it.
- **Licence note**: Open-Meteo's free API is for non-commercial use only and requires attribution (CC BY 4.0). Commercial users need an Open-Meteo subscription or their own host.

### 6.11 APRS

Send and receive APRS messages and position beacons through an APRS-IS internet server, or receive them straight off the air from a radio with no internet at all. Only the APRS-IS features need the internet. Nothing connects until you press a button.

- **Setup:** enter your callsign (for example `M0ABC-7`). The APRS-IS passcode is calculated for you and shown under the box; it is an identity check, not a secret. The server defaults to `wss://ametx.com:8888`. Only servers allowed in the signed build can be used; add one with `--aprs-server=wss://HOST:PORT` when building, or use the net build.
- **Licence:** tick the box to confirm you are a licensed radio amateur using your own callsign. Sending is blocked until you do.
- **Send a message:** enter the To callsign and up to 67 characters of plain text (no `{`, `|` or `~`). The app shows the exact packet and asks you to confirm. Messages are numbered so the other station can acknowledge them.
- **Send a compact position:** enter a locator (for example IO94tg), `lat,lon`, an airport code or a city, or press **From Locator**. Add a comment (up to 43 characters) and choose a symbol. The packet uses the compact (compressed) position format by default. A position beacon shows your location publicly on aprs.fi and similar sites.
- **Send by radio (speaker):** plays the message or position above as 1200-baud AFSK audio, so a radio can send it without a TNC. Tick the licence box, check the on-air line (it uses the digipeater **Path**, default `WIDE1-1,WIDE2-1`), key the radio's PTT, press **Play message** or **Play position**, and release PTT when it finishes. **Lead-in** is the length of the preamble before the data, which gives the radio time to open its transmitter. **Save .wav** writes the audio to a file instead. Play buttons are enabled once the callsign and the message or location are valid. Turn the volume down enough not to overdrive the radio. No internet is needed.
- **Inbox / Poll:** **Poll now** connects, asks the server for messages addressed to your callsign and listens for the set time (default 20 seconds), then disconnects. APRS-IS does not store messages, so you only receive messages that arrive while you are listening. **Auto-poll** repeats this every 1, 2, 5 or 15 minutes while the window is open. It is **off by default** and always starts off. **Reply** fills the To box; **Ack** sends an acknowledgement; **Save inbox to vault** appends to `Logs/aprs-messages.csv`. When the other station acknowledges your message, it shows as acked in the Sent list.
- **Receive (radio):** listens to APRS on the air, with no internet and no licence needed. Use one of three sources:
  - **Listen (audio input):** connect the radio's speaker or data output to the computer's audio input (a cable to the line or mic socket, or a USB sound card interface such as a SignaLink or a Digirig), tune to the APRS frequency (144.800 MHz in Europe, Africa and the Middle East, 144.390 MHz in North America), and press the button. Allow the browser to use the input. Set the volume so the **Input level** stays below 0 dBFS. Packets come through with the squelch open or closed; a closed squelch can cut the start of a packet if it opens slowly. The browser's echo cancelling, noise suppression and automatic gain are turned off, because they distort the tones.
  - **KISS TNC (serial):** a hardware TNC, or a radio with a built-in TNC, in KISS mode on a USB serial port (Chrome or Edge on desktop). Enter its baud rate; the app remembers it.
  - **Decode a recording:** decodes an audio file already in the vault (WAV, OGG, FLAC, MP3, M4A or WebM), for example a recording made with another program.
  - Only packets whose AX.25 checksum is correct are listed. Positions (including Mic-E, which most handheld and mobile APRS radios send) show latitude, longitude, speed, course and altitude; **Use position** passes one to Weather and Locator. Messages to your callsign also go to the Inbox. **Save to vault** appends what was heard since the last save to `Logs/aprs-heard.csv`. **Stop** ends listening.
  - The demodulator decodes about as well as Dire Wolf, the usual software TNC: on Dire Wolf's own 100-packet noise test it decodes 70 of 100 (flat audio, 44.1 kHz) and 65 of 100 (de-emphasised audio), against Dire Wolf's 72 and 69.
- **Decode:** paste packets copied from a radio, a TNC log or the APRS-IS feed. It decodes plain, compressed and Mic-E positions, messages, status, objects and basic weather. **Use position** passes a decoded position to Weather and Locator.
- **Server log:** the Send and Inbox tabs share a collapsible log at the bottom that shows exactly what was sent to the server and what came back. If a server gives no reply, the app says the send is unconfirmed. Some APRS-IS WebSocket ports are send-only, so polling there may return nothing.
- APRS-IS confirms your login, not individual packets. "Sent" means the server accepted the login and received the packet.

### 6.12 Clock

Shows the time and lets you correct it, which matters for one-time codes when the machine clock is wrong. **Sync from network** uses HTTPS time services (not NTP). **Use device clock** returns to the local clock. You can also set the time by hand.

### 6.13 Authenticator

![Authenticator](images/auth.png)

Generates one-time codes (TOTP and HOTP) for two-factor sign-in. Add an account with a service name, account name and Base32 secret, or import an `otpauth://totp` link. Secrets are stored encrypted in the vault at `System/authenticator.json`. Keep your secrets here as a backup so that losing a phone does not lock you out of accounts.

**Importing your existing accounts.** Choose **Import...** to bring in many accounts at once. You can paste:

- Google Authenticator's export: in that app choose Transfer accounts, then Export, and read the QR code with a QR reader app. Paste the text it shows (it starts with `otpauth-migration://`). A large export is split into several QR codes, so paste all of them.
- A list of `otpauth://totp/...` links, one per line.
- An Aegis plain-text JSON export.

The window lists what it found before anything is added. Accounts already present are not duplicated. Counter-based (HOTP) accounts, MD5 accounts and encrypted exports are skipped and named. **Read QR image...** reads the QR code from a screenshot or photo. This needs Chrome or Edge; in Safari and Firefox paste the link instead.

Check one imported code against your phone, then save the vault. The export links contain your secrets in the clear, so delete the QR screenshots, notes and messages afterwards.

### 6.14 System

![System app](images/system.png)

Shows the integrity card: version, author, bundle fingerprint, publisher key, signature status, and the network origins the build may contact. **Re-verify running code** repeats the integrity checks on demand. It also shows the Content Security Policy and module hashes, and explains what the system does and does not protect against.

### 6.15 Archive

Opens zip, tar, tar.gz (tgz) and gz files from the vault. The window lists the contents; tick files and choose **Extract checked...**, or **Extract all...**, and name a folder. Files are written into the vault only, never to the computer's disk or the running system.

Not extracted: names that point outside the folder (`../`), links and special files, password-protected zip entries, and anything inside a top-level `System` folder. Limits: 20,000 entries, 300 MB in total, 200 MB per file. Zip files are checked against their stored checksums.

### 6.16 Tools and Open with

**Tools** lists the `.bas` files in a `Tools/` folder of any open vault. Select one and choose **Run** (or double-click) to run it in the BASIC Runner, **Edit** to change it, **New...** to start one. Copy a script into `Tools/` in a vault and it appears here whenever that vault is mounted.

**Open with...** (in Files) chooses which app opens the selected file. Choose "Always open .ext files with" to remember it. The choice is stored in the vault, in `System/associations.json`.

### 6.17 Calendar

Month and agenda views. **New event** (or double-click a day) sets title, date, time, repeat (daily, weekly, monthly, yearly, with an optional end date), alarm and notes. **Import .ics** and **Export .ics** exchange events with other calendars (title, date, time, repeat, alarm and notes are kept). Events are saved in the vault as `Calendar/events.json`. Alarms ring only while Calendar is open and the vault is unlocked; browsers can delay background tabs by up to a minute.

### 6.18 Contacts

Name, callsign, phone, email, address and notes for each contact, plus emergency-contact and medical fields (blood group, allergies, conditions, medications, doctor, notes). Everything is stored encrypted in the vault as `Contacts/contacts.json`. **Import .vcf** and **Export .vcf** exchange basic contact details; the export does not include the emergency or medical fields. **Print ICE card** opens the print dialog with a plain one-page card for that person. Nothing is printed unless you press it.

### 6.19 Checklist

Tick lists with a note under each item. Each list is a Markdown file in `Checklists/` (`- [ ] item`, notes indented by two spaces), so it also opens in Text. Buttons: New list, Delete list, Clear ticked, Untick all; each item can be moved, noted or deleted.

### 6.20 Clock tabs

The Clock window has four tabs: **Clock**, **Stopwatch** (with laps), **Timer** (with presets and a label) and **Alarm** (time, label, days). Alarms are stored in the vault as `Clock/alarms.json`. Timer and alarms ring while the Clock window is open; a ring plays a tone and flashes the screen.

### 6.21 Map

![Map](images/map.png)

An empty chart that you fill in yourself, in the spirit of an old handheld GPS. It never loads anything from the internet. Everything is saved encrypted in the vault under `Maps/<map name>/`; you can keep several maps (the box at the top left, and **More…** > New map).

- **Move and zoom**: drag to pan, mouse wheel or pinch to zoom, double-click to zoom in, arrow keys and + / − from the keyboard. The grid lines show latitude and longitude; the scale bar is at the bottom left.
- **Waypoints**: right-click (or long-press on a touch screen) to drop one at once, or press **Waypoint** and click. Click a waypoint to select it: **Navigate** draws a line from your position (or the map centre) and shows distance and bearing, **Centre**, **Edit** (name, position, symbol, note) and **Delete**. The **Points** list on the right shows each waypoint, nearest first when your position is known.
- **Route**: click points in order (a click near a waypoint snaps to it), then **Save route**. **Routes** list: Show, Legs (bearing and distance of each leg), Reverse, Delete.
- **Measure**: click points to see the total distance and the last leg's bearing. **Save as route** keeps it.
- **Locate me** shows your position from the browser (the browser asks permission; accuracy is shown as a circle). **Record** lays breadcrumbs as a track, one point at least every 10 metres (change in More…), ignoring fixes worse than 150 m. Recording and locating work only while the Map window is open; a background tab may be slowed by the browser. Tracks are saved every couple of minutes and when you stop.
- **Image…** places your own map image: a scan, a screenshot, a camera photo. Choose the file, then either type the top-left and bottom-right corner positions, press **Fill from the current view**, or click two known points on the picture (A and B), type their positions and press **Fill corners**. In the calibration preview, scroll or pinch to zoom, drag to pan, **Fit** shows the whole picture, and **Set A** / **Set B** choose which point the next click sets, so you can zoom right in for an accurate click. The picture is placed north-up. Hide, re-position or remove images from the **Images** list.
- **Go to…** centres the map on a position (any form, including MGRS, UTM and SK-42 grid references). **More…** has the distance / bearing / projection tool (distance and both bearings between two positions, or a new position from a start, a bearing and a distance), setting your position by hand, units, coordinate format (decimal, degrees-minutes, Maidenhead locator, MGRS), labels, grid, and breadcrumb spacing.
- **Import…** reads GPX (waypoints, routes and tracks), or CSV (with or without a header; latitude and longitude columns, optional name, note and time). CSV positions can be imported as waypoints, one route, or one track; the Locator's `Logs/positions.csv` imports as a track. **Export…** writes GPX or a waypoint CSV, to a download or into the vault. Double-clicking a `.gpx` file in Vault imports it into the Map.

Distances are great-circle on a spherical Earth (about 0.5% accurate). The map is flat and local: use it for an area up to a few hundred kilometres across. Bearings are true, not magnetic.

### 6.22 Camera

Takes a photo from a webcam or phone camera and saves it in the vault as `Camera/snap-<date and time>.jpg` (or `.png`). Press **Start** (the browser asks permission), choose a camera or resolution if needed, then **Take photo**. The last photos appear below; click one to open it, or press **Use on map** to place it as a map image. Press **Stop** or close the window to switch the camera off. Chrome and Edge allow the camera for a local file; Safari needs a secure (https) page.

### 6.23 Host

Appears only when SHTF OS runs from the SHTF OS USB image (served at `http://127.0.0.1:8080`) and the image includes its host bridge. In any other browser or copy the app does not exist.

- **This computer**: image version, host name, uptime, clock, gateway, DNS, free space on `SHTF_DATA`, battery, and each network interface with its addresses and, for Wi-Fi, the network name and signal. It refreshes every 5 seconds while the window is open.
- **Wi-Fi** (when the computer has a Wi-Fi adapter): **Scan for networks** lists what is in range with signal strength. **Connect** asks for the passphrase (8 to 63 characters), saves the network and joins it straight away; the result is shown when the join succeeds or fails. **Add hidden network…** takes a name you type. Saved networks are listed in the order they are tried, the one you connected last first, and each has **Forget**. Up to 8 networks are kept. They are stored as plain text in `wifi.conf` on `SHTF_DATA`, so the stick reconnects at boot: remove that file before giving the stick to anyone.
- **Ping**: a host name or IP address, 1 to 5 packets. The **Gateway** button fills in the default gateway.
- **Diagnostics**: a text report for bug reports (versions, wireless modules, PCI IDs, interfaces, recent logs). Wi-Fi passwords are never included. **Copy**, **Download**, or **Save to vault**.
- **SSH**: the Terminal's **SSH…** button uses the image (see Terminal).
- **Power**: **Restart** and **Power off**. If a vault has unsaved changes the app offers to save first. The image then unmounts the data partition cleanly before it powers off.

A **Power off** button also sits on the taskbar whenever the image's host bridge is present. The app talks only to the image on this computer, with a per-boot token. See the host bridge section of the image's README for what it allows.

### 6.24 Messenger

Short end-to-end encrypted messages (160 characters) between two SHTF OS users. Your keys, contacts and messages are stored in the vault under `Messenger/`; if the vault is lost, so is the identity.

1. **Set up.** Open Messenger and enter a name. This creates your keys inside the vault.
2. **Swap identity codes.** Click your name at the top left to see your identity code, its fingerprint digits and a QR code. Give the code to the other person (paste it, save the `.shtfid` file or show the QR code). **Add contact** takes theirs. Compare the fingerprint digits with them in person or over a channel you trust, then tick the box. A contact whose digits you have not checked shows `?`; a checked one shows `✓`.
3. **Send.** Choose a contact, write up to 160 characters (at most 170 bytes) and press **Seal**. A window shows the sealed message as a text code, a `.shtfmsg` file and a QR code. Pass it to the contact any way you like, then press **Done: handed over**.
4. **Receive.** Press **Receive**, paste the codes or open the files. Codes from someone who is not in your contacts are refused.
5. **Receipts.** When you receive a message, a receipt is waiting in that contact's **Outbox**. Hand it back the same way and the sender sees the message as delivered. (On a direct link, below, this is automatic.)

If you add a code from someone with the same name as an existing contact but different keys, Messenger warns you. Replace the old keys only if that person told you their keys changed.

**Direct link.** Two people can also message live, browser to browser, with no message server. Messages on the link are still sealed. It takes two codes, one each way, and only one of you starts. The starter presses **Connect**, then **I’m starting it**, and sends the other person the OFFER code (`SHTFOFFER1:…`). The other person presses **Connect**, then **I was sent a code**, pastes it, confirms, and sends back the ANSWER code (`SHTFANSWER1:…`). The starter pastes that into the box in the window where the offer is still showing, and presses **Connect**. Both sides then show **Direct link, verified**, queued messages go across by themselves, and the button changes from **Seal** to **Send**. Receipts are automatic. If the check fails, the link closes and says so. A code pasted in the wrong place is refused with a message saying which code is needed. Connecting shows each person's network address to the other. **Disconnect** ends it. Sending then goes by the radio if one is connected, otherwise by hand-over codes.

**Radio (LoRa).** With a Heltec WiFi LoRa 32 V3 running the SHTF modem firmware (`tools/heltec-modem`), Messenger can send and receive sealed messages over licence-exempt 868 MHz radio. It needs Chrome or Edge. Press **Radio**, then **Connect radio**, and choose the board's USB port. The standard settings are 869.525 MHz, SF9, 125 kHz, 14 dBm, 10 % duty; both ends must use the same. The board enforces the legal duty-cycle limit: after each message it rests (the standard preset allows 10 %, so about 6 seconds for a 0.6 s message), and a message sent too soon stays in the Outbox with a note saying how long to wait. For bench testing, a box in the Radio dialog switches the rest off until you disconnect; the limit is a legal one, so you are then responsible for keeping to it. Sending goes by the live direct link if there is one, otherwise by the radio, otherwise by hand-over codes. Receipts go back by radio by themselves. Packets that are not for you are counted and thrown away. The board has one usable button, PRG. A short press shows its next screen (status, settings, duty cycle, activity, help); holding it for about 1.5 seconds runs the action shown at the bottom of the screen. On the Home screen that is a test message in the chat, which comes from the board over USB, not over the air. A board running firmware 0.4.0 or later can also be left on high ground as a relay that repeats everyone's sealed messages (Relay screen, hold PRG); see "Hilltop relay" in `docs/RADIO_MODEM.md`. Flashing and troubleshooting are in `docs/RADIO_MODEM.md`. With the 915 MHz modem firmware (North America, 902-928 MHz) Messenger detects the band by itself and offers 500 kHz settings at 915.000 MHz (SF10 standard, SF11 long range, SF8 fast) with no rest between messages; you are responsible for the FCC Part 15 or Canadian RSS-247 rules. Boards with RNode firmware 1.52 or later (LilyGO T-Deck, T3-S3, T-Beam and others) also work, with nothing to flash: **Connect radio** finds out which firmware the board has. An RNode only talks to other RNodes, and SHTF OS keeps the band, power and rest limits for it itself. RNode boards are used on the 868 MHz settings only. Messages are sealed, but never use amateur-radio frequencies for them.

**Network.** A direct link needs no setup on the same network. Across the internet, set a STUN server in **Network** first (for example `stun:stun.example.org:3478`); without one it will normally fail. The STUN server's operator then sees your public network address when you connect. The default is none. Some networks, such as mobile carriers and corporate firewalls, block direct links even with one, because there is no relay. Use the radio or hand-over codes instead. `tools/stun-server.py` is a small STUN server you can run on a Raspberry Pi or any Linux machine; see `tools/stun-server.md`.

Group messages are not in it yet. Messages cannot be read by anyone without the recipient's keys, but anyone who sees a code can tell roughly how long the message is and who it is addressed to.

### 6.25 Morse

Sends and reads Morse code with nothing but the computer's own speaker, screen and audio input. It works offline and uses no network.

**Send**

- Type the text; the dots and dashes appear below it. Letters, figures and signs follow the international table (ITU-R M.1677-1). Text with Russian letters uses the Russian table, which has its own full stop, comma and exclamation mark. Characters with no Morse code are named and left out.
- `<SK>`, `<AS>`, `<KA>`, `<VE>`, `<HH>` and `<SOS>` send procedure signals, run together as one letter.
- **Letters** is the speed of each letter in words per minute. A lower **overall** speed lengthens only the gaps, which is easier for a reader who is learning.
- **Play** sounds it, **Flash the screen** sends it as light (click or press Esc to stop), and **Save .wav** makes an audio file. **Repeat** sends it again and again, one word gap apart, for a call for help or a beacon.
- To send by radio, hold the speaker to the microphone and key the PTT, or play the `.wav` into it. Transmitting on amateur bands needs a licence.
- For light, 5 to 8 words per minute can be read by eye. Fast flashing can trigger seizures in people with photosensitive epilepsy.

**Read**

- **Listen (audio input)** reads Morse from a radio in CW or SSB mode (by cable, or the microphone near its speaker), a buzzer or a whistle. **Read a recording** does the same with an audio file in the vault. Speed is found by itself, from about 5 to 45 words per minute. The strongest tone between 300 and 1200 Hz is read; type its frequency into **Tone** if a louder one is in the way.
- The last letters may change while more is heard, because the speed is worked out from what comes before and after them.
- **KEY** is a hand key: click or touch it, or select it and use the space bar. Use it to practise, or to read a lamp by pressing it in time with the light.
- **Alphabet** chooses international or Russian letters and can be changed afterwards. A signal with no matching letter is shown as dots and dashes in square brackets.
- **Save to vault** adds the text, with the time, to `Logs/morse.txt`.

How well it reads, on simulated signals: no errors at 5 to 45 words per minute when clean or with noise as strong as the signal in a 2.5 kHz channel at 18 words per minute; one or two characters in a hundred wrong when the noise is three times stronger than that. Uneven hand sending is harder: up to 15 % timing error reads almost without mistakes, 20 % gives about one wrong character in ten. It has not been tried on signals off the air yet.

**Chinese**

Chinese characters are sent as the Chinese telegraph code: each one is a four-figure number, so 中文 goes as `0022 2429`. Type characters to get the groups, or groups to get the characters; each pair is listed below so it can be checked.

- There are two code books: **Mainland** (7,078 simplified characters) and **Taiwan** (9,024 traditional ones). Both ends must use the same one. Most codes agree, but some mean different characters; when they do, the other book's character is shown in grey.
- **Put in Send** hands the groups to the Send tab. **Take from Read** turns figures that were read into characters. Groups run together are cut into fours; a group that is not in the book, or lost a figure, is shown in square brackets.
- **Short figures** sends 1, 2, 3, 7, 8, 9 and 0 as A, U, V, B, D, N and T, which is about half as long. Only use it when the other end knows, and tick it to read such a message.
- Words with Latin letters, such as callsigns, go as they are. Bare figures would be taken for codes, so write them as characters (三 for 3). The special codes for punctuation, dates and letters in the printed books are not included, because the source of the tables does not have them.
- The characters show only if the computer has a Chinese font. The groups are right either way.

**Table** lists every Morse code.

## 7. Settings

Open **Quick settings** (sliders icon):

| Setting | Options |
|---|---|
| Theme | Light or dark |
| Wallpaper | Several built-in wallpapers |
| Auto-lock | Never, 5, 15 or 60 minutes (default 15) |
| Auto-save | On or off |

Settings are saved in the **home vault**: the first vault you unlock, or the one you mark with **Make home** in the vault menu. They follow that vault to another machine. Other vaults you open do not change your settings, and with no vault open the settings on screen stay as they are. The dock layout and the Files sort and view are saved with them.

## 8. Security notes

**What it protects.** Vault contents at rest: without the passphrase or recovery key the file is unreadable, and any change to it is detected. The running code is checked against the publisher's signature.

**What it does not protect against.**

- A compromised computer. Malware that watches the keyboard or screen can capture the passphrase and the data. Use a computer you trust.
- Keys in memory. The browser cannot guarantee that memory is wiped. Locking clears the key and decrypted details, but restart the browser after a sensitive session.
- A weak passphrase. Anyone with a copy of the vault can try guesses offline. Use a long passphrase.
- A forgotten passphrase with no recovery key. The data cannot be recovered.
- Old copies. After a re-key, the old vault still opens with the old keys.
- A bad download. Always check the hash and the fingerprint.
- Messenger is new. Its message sealing has had no independent review and has no forward secrecy: if a long-term key is stolen, saved messages from the past can be read. A direct link shows each side's network address to the other. Radio is a broadcast: anyone in range can see that a packet was sent and how large it was, not what it says.

**Good habits.**

- Keep at least two copies of the vault on separate media, and one off-site.
- Record the vault's chain head after each important save.
- Store recovery key shares in different places with different people.
- Keep a copy of `shtf-os.html` with the vault. The vault format is documented in the source, but the app is the easy way in.
- Lock the vault when you step away.

## 9. Troubleshooting

| Problem | What to do |
|---|---|
| Boot screen says verification failed | The file was changed or damaged. Download it again and re-check the hash. |
| "Wrong passphrase" | Check caps lock and keyboard layout. Try a recovery key. |
| Copying a vault from an old disk fails with a read error | Copy it with GNU `ddrescue`, which fills unreadable sectors with zeros, then open the copy: the repair data rebuilds them (5.5). |
| Cannot save directly to a file | Your browser does not support file access. Use Chrome or Edge, or use the downloaded copy. Safari and Firefox download a new copy on each save, named with the date and time. In Safari, Settings > General > File download location > "Ask for each download" lets you choose where it goes. |
| Camera or location does not start | The browser needs permission. Check the lock/camera icon in the address bar. Safari needs https. Another program may be using the camera. |
| Cannot drag files out | Only some browsers support it. Use **Download**. |
| Weather shows an error | Check the internet connection, then the host settings. A blocked host needs a rebuild with the weather host flags. |
| WebSocket refused | The standard build only allows localhost. Use the net build for other hosts. |
| Serial button does nothing | Web Serial is supported only in Chrome and Edge, and only on secure pages (https or file). |
| The radio board is not in the port list | Use Chrome or Edge, close any other program using the board, and unplug and replug it. If no port appears, install the Silicon Labs CP210x driver. Choose `cu.usbserial-…` on macOS. |
| "The radio is resting" | The duty-cycle limit. The message stays in the Outbox and goes when the rest ends (about 6 seconds with the standard preset). |
| A direct link will not connect | Check that both sides pasted the right code in the right place. Across the internet, enter a STUN server in **Network**. |
| Time-based codes are wrong | Open Clock and use **Sync from network**. |
| Vault will not unlock after re-keying | You are using the old file with new keys or the reverse. Check which file you opened. |

## 10. Limits and untested items

Tested with an automated test suite against the test build. Not yet tested: live weather requests, a real `ttyd` gateway, native file pickers on every platform, and mobile browsers. Messenger is new: Chrome and Edge are tested, Firefox and Safari are not (they have no Web Serial, so no radio), radio range testing with two boards is only beginning, and groups are not implemented. The vault format and code have not had an independent cryptographic review.

## 11. Licence and credits

SHTF OS is © 2026 Scot D Forshaw and released under the **Apache License 2.0**. You may use, modify and redistribute it, keeping the copyright, licence and `NOTICE` file. The names "SHTF OS" and "Toridion" and the publisher signing key are not licensed: only releases signed by the publisher's key are official releases.

Weather data by Open-Meteo.com (CC BY 4.0). Chinese telegraph code tables from the Unicode Han Database, © 2001-2026 Unicode, Inc. (Unicode License V3, see `NOTICE`).
