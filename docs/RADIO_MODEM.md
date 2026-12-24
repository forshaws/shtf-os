# SHTF radio modem (Heltec WiFi LoRa 32 V3)

Turns a Heltec WiFi LoRa 32 V3 board into a USB LoRa modem for the Messenger app in SHTF OS. Messages are sealed in SHTF OS before they reach the board. The board only sends and receives packets.

## What you need

* A Heltec WiFi LoRa 32 V3 with its antenna fitted. Never transmit without an antenna.
* A USB-C data cable (some cables only charge).
* Chrome or Edge on a computer. Safari and Firefox cannot talk to USB radios.
* SHTF OS v0.12.1 or later.
* For two-way tests, a second board with the same firmware, and the same radio settings on both.

## 1. Get the firmware

From the SHTF OS release page, download these two files:

* `shtf-modem-heltec-v3-<version>.bin`
* `shtf-modem-heltec-v3-<version>.bin.sha256`

Check the download. On a Mac or Linux machine:

```
shasum -a 256 shtf-modem-heltec-v3-<version>.bin
```

The result must match the text in the `.sha256` file. On Windows: `certutil -hashfile shtf-modem-heltec-v3-<version>.bin SHA256`.

## 2. Flash it

This replaces whatever is on the board (MeshCore, Meshtastic, anything). To go back, use that project's own flasher.

Plug the board in with the USB-C cable.

**Option A, in the browser.** Open Espressif's web flasher at `https://espressif.github.io/esptool-js/` in Chrome or Edge. Set the baud rate to 460800, press Connect and choose the board's serial port (on a Mac: `usbserial`). Add the file with the flash address `0x0`, then press Program. Wait for it to finish, then press the RST button on the board.

**Option B, command line.**

```
python3 -m pip install --user esptool
python3 -m esptool --chip esp32s3 --baud 460800 write_flash 0x0 shtf-modem-heltec-v3-<version>.bin
```

If it cannot connect: hold the PRG button, tap RST, release PRG, then try again. If no serial port appears at all, install the Silicon Labs CP210x driver for your system.

After a successful flash the screen shows the SHTF OS splash, then the Home screen.

## 3. Connect from SHTF OS

1. Open SHTF OS in Chrome or Edge, unlock your vault and open **Messenger** (Communications).
2. Press **Radio**, then **Connect radio**, and choose the board's port (`usbserial` on a Mac, `COM` on Windows). Two ports may appear for the same board; either works.
3. The dialog shows **Connected**, the firmware version and the radio settings. The board's Home screen shows "USB: linked to Messenger" a few seconds later.
4. Send a message to a contact. The LED flashes and the message shows "handed over". When the other end receives it and answers, it shows "delivered ✓".

Both ends need the same radio settings. The standard preset is 869.525 MHz, SF9, 125 kHz, 14 dBm. A message takes about 0.6 to 1.2 seconds on air.

## The board's buttons and screens

* The board has one usable button, PRG. RST only restarts the board.
* PRG, short press: next screen (Home, Radio settings, Duty cycle, Activity, Relay, three Help pages, About). The page number is at the bottom right.
* PRG, hold for 1.5 seconds: the action named at the bottom left. On Home ("hold:test") it sends a test message to Messenger, "SHTF radio test OK". It comes from the board over USB and does not use the radio, and it proves the USB link. On Activity ("hold:clear") it resets the counters. On Relay ("hold:on/off") it switches relay mode (next section).
* The screen sleeps after a minute and wakes on a press or radio activity.

## Hilltop relay

A board on high ground can repeat messages between people who cannot hear each other, for example two valleys on either side of a ridge. It needs firmware 0.4.0 or later, power (a USB power bank or a small solar panel with a battery) and no computer.

1. Connect the board to Messenger once, with the radio settings your group uses, so it learns them. It keeps them in its flash. Without this step it uses the standard preset of its band: 869.525 MHz, SF9, 125 kHz, 14 dBm on the 868 MHz image, 915.000 MHz, SF10, 500 kHz, 14 dBm on the 915 MHz image.
2. On the board, press PRG until the **Relay** screen shows, then hold PRG for 1.5 seconds. The screen shows "RELAY ON". The choice is kept after a power cut.
3. Put the board where it can see both sides, with its antenna upright and clear of metal. Unplug it from the computer: while Messenger is linked over USB, the board is a normal modem and does not relay.

How it behaves:

* Every sealed message it hears is sent again once, byte for byte. Other traffic on the channel (anything a Messenger would not accept) is ignored, so it cannot fill the relay's queue or use up its airtime. Messages stay sealed: the relay cannot read them and holds no keys. Receipts are relayed the same way, so "delivered" still works across the relay.
* It waits 0.3 to 2 seconds (random) before sending, so the sender's radio is listening again and two relays do not send at the same moment. If it hears another relay send the same packet while it waits, it does not send it.
* It remembers each packet for 2 minutes and never repeats it twice in that time, so relays that hear each other cannot pass a packet back and forth. A message that Messenger sends again later from its Outbox is relayed again.
* Its own sends count against the duty cycle like any other, always with the rest, even if a host had switched the rest off for testing. A relay therefore uses its own share of the band's airtime. At most 8 packets wait; if more arrive, the ones heard first are dropped.
* Messenger shows a relayed copy of a message it already has as "already received", and ignores relayed copies of its own messages.
* The Relay screen counts packets relayed and skipped (heard from another relay first, or dropped from a full queue).
* The board is not power-optimised: its processor stays awake to listen. Measure the current of your board before sizing a battery or solar panel.

## North America (915 MHz)

For 902-928 MHz use the 915 MHz image (`shtf-modem-heltec-v3-us-<version>.bin`) on a board sold for that band; on the flasher page choose **North America**. The 868 MHz and 915 MHz images each refuse the other band's channels. Messenger sees which one is connected and offers the matching settings. This build is not yet tested on a board.

## Rules the board enforces

* Only licence-exempt channels in 868.0 to 868.6 MHz (1 % duty), 868.7 to 869.2 MHz (0.1 %) and 869.4 to 869.65 MHz (10 %). Anything else is refused.
* Power at most 14 dBm.
* A duty-cycle rest after every packet. A message sent during the rest stays in the Outbox with a note saying how long to wait. The standard preset uses 10 %, the most the 869.4 to 869.65 MHz band allows: a message of 0.6 s on air is followed by a rest of about 6 s.
* For bench testing, **Messenger > Radio** has a box, "Switch the rest between messages off (testing only)" (firmware 0.2.0 or later). The duty-cycle limit is a legal limit, so with the box ticked you are responsible for keeping to it. Frequency, power and band limits still apply. It switches itself off when you disconnect or unplug the board, and it is not saved.
* These limits are for the UK and EU. Other regions are not supported: the firmware will not tune to 915 MHz or other bands.

Sealed messages must never be sent on amateur-radio frequencies. Check the rules for licence-exempt devices where you are.

## Boards with RNode firmware

Messenger also works with a board running RNode firmware (the firmware Reticulum uses), version 1.52 or later: for example a LilyGO T-Deck, T3-S3 or T-Beam, a Heltec V3 or V4, or a RAK4631. Nothing needs to be flashed if RNode firmware is already on it, and SHTF OS changes nothing stored on the board. **Connect radio** finds out which firmware the board has and shows the board and firmware version.

* An RNode only talks to other RNodes. The firmware fixes its sync word, so it cannot hear boards with the SHTF modem firmware and they cannot hear it. Both ends need RNode firmware and the same settings.
* The RNode sends whatever it is told, so SHTF OS keeps the limits itself. Settings outside the bands and power cap above are never sent to the board. After each message SHTF OS keeps the same rest the SHTF modem keeps, worked out from the air time the RNode really uses.
* As a second guard, SHTF OS sets the RNode's own one-hour air-time limit to the band's share (10 % for the standard preset), so the board itself holds packets back if more is ever sent. The Radio dialog shows the air time the RNode has counted over the last hour.
* The rest carries on across a disconnect, a reconnect or a change of settings.
* **Disconnect** switches the RNode's radio off and tells it the host has gone, as Reticulum does. Anything still queued in the board is not sent.
* The bench-testing box and the PRG test message belong to the SHTF modem and are not shown for an RNode.
* Reticulum uses the same sync word. Reticulum nodes on the same channel and settings receive these packets but cannot read them, and Messenger counts Reticulum packets as "not for you" and throws them away. To keep the two apart, use a channel your local Reticulum network does not use.
* A board built for 915 MHz (such as the 915 MHz T3-S3) tunes to 868 MHz, but its antenna and filter are matched for 915 MHz, so it reaches less far. SHTF OS still only uses the 868 MHz channels.

The protocol details are in `test/modem/README.md`.

## Troubleshooting

| Problem | What to try |
|---|---|
| No port in the chooser | Another cable. Close other programs that use the port (Arduino IDE, a serial monitor). Install the CP210x driver. |
| "That device did not answer as an SHTF radio modem or an RNode" | The firmware is not on the board, or it is still starting. Reflash, press RST, try again. |
| "This RNode firmware is older than 1.52" | Update the RNode firmware with `rnodeconf --update`. |
| "The RNode did not take the radio settings" | The board answered with another value than SHTF OS sent, so it is not used. `rnodeconf --info` shows what the board supports. |
| Connected, but nothing is received | Both boards need the same settings and the same firmware. Check the Radio dialog on both. Boards running MeshCore or Meshtastic use other settings and will not hear this. |
| "The radio is resting" | The duty-cycle limit. Wait the time shown. |
| Browser has no Radio button | Radio needs Chrome or Edge. |

## What this is not

It is new and experimental. The sealing has not had an independent security review, there is no forward secrecy, and the radio link is a broadcast: anyone in range sees that a packet was sent and how big it was, though not what is in it.
