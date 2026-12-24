# SHTF radio modem protocol, version 1

The Messenger talks to a USB LoRa board (the modem) over a serial port at 115200 baud. The board only sends and receives packets.
Every message is sealed by SHTF OS before it reaches the board, so the board never holds a key and never sees plain text.

Reference code: `shtf_modem.py` (Python), `src/lib-modem.js` (browser), `tools/heltec-modem/src/modem_core.hpp` (firmware).
All three must give the same bytes. `make_vectors.py` writes `vectors.json`; `test_js.mjs`, `test_py.py` and `tools/heltec-modem/test/test_core.py` check them.

## Framing

SLIP style. A frame is `C0 <body> C0`. Inside the body, `C0` is sent as `DB DC` and `DB` as `DB DD`.
Body: `type(1) seq(1) payload(0..256) crc(2)`. CRC-16/CCITT-FALSE (poly 0x1021, init 0xFFFF) over type, seq and payload, big-endian.
A frame with a bad CRC, a bad escape or too many bytes is dropped. Numbers are big-endian.
The host picks `seq`; the modem repeats it in its reply. Events from the modem (RX, TEST) use seq 0.

## Host to modem

| type | name | payload |
|---|---|---|
| 01 | HELLO | protocol version (1) |
| 02 | CONFIG | freq kHz u32, bandwidth index u8 (0 62.5, 1 125, 2 250, 3 500 kHz), SF u8 (7-12), CR u8 (5-8 for 4/5-4/8), power dBm i8 (2-14), sync word u8, preamble u8 (6-32), duty permille u16 (bit 15 set = rest between packets off, testing only; the board must report capability 8) |
| 03 | TX | the packet, 1 to 255 bytes |
| 04 | STATUS | none |
| 05 | RX_ON | 1 or 0 |

## Modem to host

| type | name | payload |
|---|---|---|
| 80 | OK | echo of the command type |
| 81 | HELLO_ACK | protocol, fw major, minor, patch, board (1 = Heltec WiFi LoRa 32 V3), capabilities u16 (1 button test, 2 display, 4 duty cycle, 8 accepts the "rest off" flag, 16 can relay), max packet (255) |
| 82 | CONFIG_OK | the settings now in use (same 12 bytes as CONFIG; duty may be lower than asked) |
| 83 | TX_DONE | air time ms u32, rest ms u32 (the radio will refuse to send again for this long) |
| 84 | TX_REFUSED | reason u8 (1 duty cycle, 2 size, 3 not configured, 4 busy), wait ms u32 |
| 85 | STATUS | configured u8, rx on u8, sent u32, received u32, damaged u32, total air ms u32, wait ms u32 |
| 8F | ERROR | code u8 (1 unknown command, 2 bad length, 3 radio fault, 4 frequency not allowed, 5 value out of range, 6 sync word reserved), command type |
| 90 | RX | RSSI dBm x10 i16, SNR x4 i8, then the packet |
| 91 | TEST | kind u8 (1 = button), 3 spare bytes, text. Made by the board itself when the PRG button is held about 1.5 s. Never sent over the air. |

## Rules the modem enforces itself

* Frequency plus half the bandwidth must sit inside one of: 868.0-868.6 MHz (duty 1 %), 868.7-869.2 MHz (0.1 %), 869.4-869.65 MHz (10 %). Anything else is refused. The duty cycle is lowered to the band's limit.
* Power at most 14 dBm. Sync words 0x12, 0x34 and 0x2B (LoRaWAN, Meshtastic and the default private network) are refused.
* With the "rest off" flag (CONFIG duty bit 15) no rest is kept and TX_DONE reports a rest of 0. Frequency, power, sync and the rest of the CONFIG checks still apply, and the flag is not stored: a restart or a new CONFIG without it brings the rest back.
* After each packet the radio rests `air time x (1000 - duty) / duty`. A TX during the rest is refused with the time left. The timer survives the 49-day wrap of the millisecond clock.
* Relay mode (capability 32, firmware 0.4.0): switched on at the board, not over this protocol, and active only while no host frame has arrived for 12 seconds. Each packet heard is sent again once, byte for byte, after 300 ms plus up to 1700 ms at random; a packet heard again within 2 minutes (by its FNV-1a hash and length) is not sent again, and one heard again while waiting is not sent at all. Relayed packets always keep the duty-cycle rest. At most 8 wait; the ones heard first are dropped. Packets heard are still passed to the host as RX events. The relay setting and the last CONFIG a host sent are kept in flash; at power-up with relay on, the board sets the radio up from them (or the standard preset) after the same checks as CONFIG.
* Default settings: 869.525 MHz, 125 kHz, SF9, CR 4/5, 14 dBm, sync word 0x5A, duty 10 % (the cap of the 869.4-869.65 MHz band). A sealed message takes 0.6 to 1.2 s on air at SF9.

Check the limits against the current Ofcom rules for licence-exempt short range devices before relying on them.

## RNode firmware

Messenger also drives boards running RNode firmware ([RNode_Firmware](https://github.com/markqvist/RNode_Firmware), the firmware Reticulum uses), version 1.52 or later.
The RNode protocol is not ours: `src/lib-modem.js` sends exactly the bytes Reticulum's `RNodeInterface.py` sends. `rnode_vectors.py` writes `rnode_vectors.json` with Reticulum's own code
(`python3 -m pip install rns`; the vectors in the repo were made with rns 1.6.2) and `test_js.mjs` checks against it. `sim_rnode.js` is a simulated RNode for the browser test `test/t32_rnode.py`,
written from the firmware's serial handler.

Framing is the same byte stuffing as above, but a frame is `C0 <command> <data> C0`: one command byte, no sequence number, no CRC.

| command | name | data |
|---|---|---|
| 00 | DATA | a packet, up to 508 bytes; over 254 the firmware sends two LoRa packets |
| 01 | FREQUENCY | Hz, u32 |
| 02 | BANDWIDTH | Hz, u32 |
| 03 | TXPOWER | dBm, u8 |
| 04 / 05 | SF / CR | u8 (CR 5-8 for 4/5-4/8) |
| 06 | RADIO_STATE | 0 off, 1 on |
| 08 | DETECT | 73 asks, 46 answers |
| 0A | LEAVE | FF: the host has gone |
| 0B / 0C | ST_ALOCK / LT_ALOCK | air-time limit over about 15 s / one hour, hundredths of a percent, u16, 0 = off |
| 25 | STAT_CHTM | from the RNode: air time and channel use; bytes 2-3 are its air time over the last hour |
| 47 / 48 / 49 / 50 | BOARD / PLATFORM / MCU / FW_VERSION | asked with 00; FW_VERSION answers major, minor |
| 90 | ERROR | from the RNode: 1 radio did not start, 2 send failed, 3 settings memory locked, 4 send queue full, 5 out of memory, 6 radio chip timeout |

What SHTF OS does:

* Connect: send `C0 08 73 C0 50 00 C0 48 00 C0 49 00 C0` (Reticulum's detect) and wait 0.5 s for DETECT 46, the firmware version and the platform. Only if no answer comes is the SHTF HELLO sent. An SHTF modem drops the RNode bytes (bad CRC); an RNode would read a HELLO as a frequency command, which is why it goes second, and the full settings below replace it before the radio is switched on. Up to 8 tries. Then BOARD is asked, to name the board; older firmware may not answer.
* Firmware older than 1.52 is refused, as Reticulum refuses it.
* Settings, in Reticulum's order: frequency, bandwidth, power, SF, CR, ST_ALOCK 0, LT_ALOCK at the band's duty cap, RADIO_STATE 1. The RNode answers each with the value it now holds. Frequency must come back within 100 Hz and the others exactly, as Reticulum checks, and the locks within one unit (the firmware stores them as a float). If any differs, nothing is sent until the settings are applied again. The firmware will not switch the radio on before frequency, bandwidth, power and SF are set.
* Only settings that pass `checkConfig` are sent: the same bands, power cap and duty caps as the SHTF modem. The RNode sets its own sync word (0x12, the private LoRa sync word Reticulum also uses) and preamble, so the sync and preamble settings are not used and RNodes cannot hear SHTF modems.
* The rest after each packet is kept by SHTF OS, `air time x (1000 - duty) / duty` as on the SHTF modem, from the moment the packet is handed over. A packet during the rest is not sent and stays in the Outbox. The rest is not cleared by disconnecting or changing settings.
* Air time is worked out as the RNode sends: one header byte per LoRa packet, a preamble of 24 ms but at least 18 symbols, and low data rate optimisation only when a symbol lasts over 16 ms. The firmware's own count (`add_airtime`) does not round up and leaves out about 4 symbols, so it is slightly lower than the Semtech formula used here; `test_js.mjs` checks that SHTF OS never counts less than the firmware for any allowed setting. The RNode's one-hour lock therefore never holds back a packet SHTF OS would have allowed within the limit, and still stops the board if more is ever sent.
* The short-term lock is off because the per-packet rest is stricter than any 15-second average. The one-hour lock is the period the 868 MHz duty rule is measured over. When a lock is reached the firmware keeps packets queued and does not send them.
* Received DATA frames go to Messenger. The RSSI and SNR frames the RNode sends before each one are not used.
* Disconnect: RADIO_STATE 0, then LEAVE FF, as Reticulum's detach does. With its radio off the firmware sends nothing, including anything still queued.
