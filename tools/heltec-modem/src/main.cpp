// SHTF OS - (c) 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
// SHTF radio modem for the Heltec WiFi LoRa 32 V3. A dumb, duty-cycle-limited LoRa packet pipe controlled over USB serial.
// It never sees keys or plain text: SHTF OS seals every message before it reaches this board.
// Hold the PRG button for about 1.5 seconds to send a TEST event to the host (nothing goes over the air).
// Relay screen, hold PRG: relay on or off. The choice and the last radio settings a host chose are kept in flash, so a
// relay on a hill starts relaying on its own after a power cut.
#include <Arduino.h>
#include <Preferences.h>
#include <RadioLib.h>
#include "modem_core.hpp"
#include "ui.hpp"

// Heltec WiFi LoRa 32 V3 pins
static const int PIN_NSS = 8, PIN_SCK = 9, PIN_MOSI = 10, PIN_MISO = 11, PIN_RST = 12, PIN_BUSY = 13, PIN_DIO1 = 14;
static const int PIN_BUTTON = 0, PIN_LED = 35;
#ifdef SHTF_REGION_US   // the 902-928 MHz (North America) build: pio run -e heltec_v3_us
static const uint16_t CAPS = 1 /*button test*/ | 4 /*duty cycle enforced*/ | 8 /*host may switch the rest off (testing)*/ | shtf::CAP_REGION_US | shtf::CAP_RELAY;
#else
static const uint16_t CAPS = 1 /*button test*/ | 4 /*duty cycle enforced*/ | 8 /*host may switch the rest off (testing)*/ | shtf::CAP_RELAY;
#endif

static SX1262 lora = new Module(PIN_NSS, PIN_DIO1, PIN_RST, PIN_BUSY);
static volatile bool rxFlag = false;
static void IRAM_ATTR onDio1() { rxFlag = true; }
static uint32_t ledUntil = 0;
static void blink(uint32_t ms) { digitalWrite(PIN_LED, HIGH); ledUntil = millis() + ms; }

struct HeltecRadio : shtf::Radio {
  bool begun = false;
  bool configure(const shtf::Config& c) override {
    int st = lora.begin(c.freqKHz / 1000.0f, shtf::BW_KHZ[c.bw], c.sf, c.cr, c.sync, c.power, c.preamble, 1.8f, false);
    if (st != RADIOLIB_ERR_NONE) return false;
    lora.setDio2AsRfSwitch(true);
    lora.setCurrentLimit(140.0f);
    lora.setCRC(2);
    lora.setDio1Action(onDio1);
    begun = true; return true;
  }
  bool transmit(const uint8_t* d, size_t n) override {
    blink(60);
    int st = lora.transmit(const_cast<uint8_t*>(d), n);
    rxFlag = false;
    return st == RADIOLIB_ERR_NONE;
  }
  void listen() override { if (begun) { rxFlag = false; lora.startReceive(); } }
  bool receive(uint8_t* d, size_t& n, float& rssi, float& snr) override {
    if (!begun || !rxFlag) return false;
    rxFlag = false;
    size_t len = lora.getPacketLength(); if (len > shtf::MAX_FRAME) len = shtf::MAX_FRAME;
    int st = lora.readData(d, len);
    rssi = lora.getRSSI(); snr = lora.getSNR();
    lora.startReceive();
    if (st != RADIOLIB_ERR_NONE || len == 0) return false;   // bad CRC: dropped
    n = len; blink(30); return true;
  }
};
struct SerialSink : shtf::Sink { void write(const uint8_t* d, size_t n) override { Serial.write(d, n); } };

static HeltecRadio radio;
static SerialSink sink;
static shtf::Modem modem(radio, sink, CAPS);
static shtf::Ui ui;
static uint32_t pressedAt = 0; static bool firedThisPress = false;
static Preferences prefs;
static shtf::Config savedCfg;   // what is in flash, so it is written only when it changes (flash wears out)
static bool sameCfg(const shtf::Config& a, const shtf::Config& b) {
  return a.freqKHz == b.freqKHz && a.bw == b.bw && a.sf == b.sf && a.cr == b.cr && a.power == b.power && a.sync == b.sync && a.preamble == b.preamble && a.duty == b.duty;
}

void setup() {
  pinMode(PIN_LED, OUTPUT); pinMode(PIN_BUTTON, INPUT_PULLUP);
  Serial.begin(115200);
  SPI.begin(PIN_SCK, PIN_MISO, PIN_MOSI, PIN_NSS);
  ui.begin();
  prefs.begin("shtf-modem", false);
  const bool us = (CAPS & shtf::CAP_REGION_US) != 0;
  savedCfg = shtf::standardConfig(us);
  if (prefs.getBytesLength("cfg") == sizeof savedCfg) prefs.getBytes("cfg", &savedCfg, sizeof savedCfg);
  if (shtf::checkConfig(savedCfg, us)) savedCfg = shtf::standardConfig(us);   // settings saved by the other band's image
  if (prefs.getBool("relay", false)) { modem.setRelay(true); modem.configureLocal(savedCfg); }
  blink(300);
}
void loop() {
  uint32_t txBefore = modem.txCount(), rxBefore = modem.rxCount();
  while (Serial.available()) modem.feed((uint8_t)Serial.read());
  uint32_t now = millis();
  modem.poll(now);
  if (digitalRead(PIN_BUTTON) == LOW) {
    if (!pressedAt) { pressedAt = now ? now : 1; firedThisPress = false; }
    else if (!firedThisPress && now - pressedAt >= 1500) {
      firedThisPress = true; bool was = modem.relayOn();
      if (ui.hold(now, modem)) blink(400);
      if (modem.relayOn() != was) {
        prefs.putBool("relay", modem.relayOn());
        if (modem.relayOn() && !modem.configured()) modem.configureLocal(savedCfg);
      }
    }
  } else {
    if (pressedAt && !firedThisPress && now - pressedAt >= 40) ui.next(now);   // short press
    pressedAt = 0;
  }
  if (modem.configured() && !sameCfg(modem.config(), savedCfg)) { savedCfg = modem.config(); savedCfg.noDuty = false; prefs.putBytes("cfg", &savedCfg, sizeof savedCfg); }
  if (modem.txCount() != txBefore || modem.rxCount() != rxBefore) ui.activity(now);
  ui.update(now, modem, "");
  if (ledUntil && (int32_t)(now - ledUntil) >= 0) { digitalWrite(PIN_LED, LOW); ledUntil = 0; }
}
