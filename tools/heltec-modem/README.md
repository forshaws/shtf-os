# SHTF modem firmware for the Heltec WiFi LoRa 32 V3

Turns the board into a USB LoRa modem for the SHTF OS Messenger. It moves sealed packets only. Keys and plain text stay in SHTF OS.
Protocol: `test/modem/README.md`. This firmware has not been compiled by its author's test setup (no access to PlatformIO there); the protocol core is tested on a PC, the board code is built the first time on your machine.

## Before you flash

This replaces whatever is on the board (for example MeshCore). To go back later, use MeshCore's own web flasher.

## Build and flash (Mac or Linux)

```
python3 -m pip install --user platformio
cd tools/heltec-modem
pio run -t upload
```

Plug the board in with a USB-C data cable first. A port such as `/dev/cu.usbserial-0001` should appear. If none does, install Silicon Labs' CP210x driver.
If the upload cannot connect: hold the PRG button, tap RST, release PRG, then run the command again.

PlatformIO downloads the ESP32 tools and the RadioLib library on the first build. That needs internet and a few minutes.

## The board's screen

The OLED shows what the modem is doing. The board has one usable button, PRG (RST only restarts it). A short press shows the next screen. Holding PRG for 1.5 seconds runs the action named at the bottom of the screen: **hold:test** on Home sends the test message to the Messenger, **hold:clear** on Activity resets the counters, **hold:on/off** on Relay switches relay mode. The bottom line also shows the page number. The screen sleeps after a minute and wakes on a press or any radio activity.

1. Home: link to the Messenger, frequency and spreading factor, ready or resting (with a bar for the duty-cycle rest), packets sent and heard
2. Radio settings in use, with the air time of a message
3. Duty cycle: the limit, the rest after a message, a bar for the rest still to run, and a warning if the override is on
4. Activity: last packet sent and heard, signal strength (RSSI, SNR), totals, damaged packets
5. Relay: on or off, and packets relayed and skipped (see `docs/RADIO_MODEM.md`, "Hilltop relay")
6. Three help pages: buttons, how to connect, the radio rules
7. About: firmware version, board, licence

The Messenger polls the board every 5 seconds, so "linked to Messenger" appears a few seconds after you connect.

## Test at home, one board

1. Open SHTF OS in Chrome (not Safari or Firefox), unlock the vault, open Messenger, press **Radio**, then **Connect radio** and choose the `usbserial` port. It should say Connected with the board and firmware version.
2. Hold the PRG button for about 1.5 seconds. The LED lights and the Messenger shows "Radio board test: SHTF radio test OK (from the board, not over the air)". This proves the USB link and the protocol. No radio signal is involved.
3. Send a message to a contact. The LED blinks and the message shows "handed over". A second message straight away is held back with "The radio is resting" (the duty-cycle limit).
4. To see the signal, tune an SDR to 869.525 MHz, receive only. You will see a short burst of LoRa. Do not transmit with the HackRF on this band.
5. A real receive test needs a second board running this firmware. MeshCore and Meshtastic boards use other settings and will not hear it.

## Make a file for the website

```
./make-release.sh
```

It builds, then joins bootloader, partition table, boot_app0 and the app into one image at `release/shtf-modem-heltec-v3-<version>.bin`, with a `.sha256` beside it. The flasher page (`flasher/`) can carry both images and ask which band you want: `node build-flash.mjs <868-image> <version> <tag> --us <915-image>`.

Flash that single file at address 0 (`docs/RADIO_MODEM.md`) on a board, check it boots and connects, and only then publish it.

## North America (902-928 MHz) build

The same firmware also builds for the 902-928 MHz band: `./make-release.sh us` (or `pio run -e heltec_v3_us`) writes `release/shtf-modem-heltec-v3-us-<version>.bin`. It differs only in the channels it accepts (902-928 MHz, 14 dBm at most, no duty-cycle rest) and in telling SHTF OS which band it is (capability bit 16 in the HELLO reply). The 868 MHz image refuses 915 MHz channels and the 915 MHz image refuses 868 MHz channels. SHTF OS reads the bit and offers the matching settings: one 500 kHz channel at 915.000 MHz, SF10 standard, SF11 long range, SF8 fast.

Use a board sold for the 915 MHz band, with a matching antenna. This is licence-free use under FCC Part 15 (US) and ISED RSS-247 (Canada); the person using it is responsible for meeting those rules. Sealed messages must never go out on amateur-radio frequencies or under amateur privileges, and the 33 cm amateur band overlaps 902-928 MHz.

Status: the settings and the code are tested against the protocol rules on a PC. The 915 MHz image has not been built or run on a board, and the 500 kHz LoRa channel has not been measured against the 6 dB bandwidth rule. It needs a North American tester before it is released.

## Tests on a PC

```
python3 tools/heltec-modem/test/test_core.py     # firmware core against the reference protocol, and relay mode (needs g++)
```

## Files

* `src/modem_core.hpp` protocol, duty cycle and band rules (no hardware code)
* `src/main.cpp` board code: SX1262 through RadioLib, USB serial, PRG button, LED
* Pins (Heltec V3): NSS 8, SCK 9, MOSI 10, MISO 11, RST 12, BUSY 13, DIO1 14, LED 35, PRG 0. The SX1262 uses a 1.8 V TCXO and DIO2 as the antenna switch.

## Releasing

Keep the source in the repo. Do not commit the built `.bin`; attach it to a GitHub Release for the same tag instead, so every binary matches a commit.

1. Set the version in `src/modem_core.hpp` (`FW_MAJOR`, `FW_MINOR`, `FW_PATCH`) and tag the commit.
2. `./make-release.sh`
3. Name it `shtf-modem-heltec-v3-<version>.bin`. Make `shasum -a 256` of it and put the hash in the release notes (or a `.sha256` file next to it).
4. Upload both to the release. Link the release from the SHTF OS website. A website copy can be the same file, with the hash shown beside it.

The image contains Arduino-ESP32 (LGPL-2.1), RadioLib (MIT) and U8g2 (BSD-2-Clause) next to this code (Apache-2.0). See `NOTICE.md`.
