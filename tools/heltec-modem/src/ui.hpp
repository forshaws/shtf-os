// SHTF OS - (c) 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
// OLED screens for the Heltec V3 (SSD1306 128x64). The board has one usable button (PRG): a short press shows the next screen,
// holding it 1.5 s runs the action named in the footer of the current screen. The screen sleeps after a minute. RST restarts the board.
#pragma once
#include <Arduino.h>
#include <U8g2lib.h>
#include <stdio.h>
#include "modem_core.hpp"

namespace shtf {

static const int PIN_VEXT = 36, PIN_OLED_SDA = 17, PIN_OLED_SCL = 18, PIN_OLED_RST = 21;
enum Screen { S_HOME, S_RADIO, S_DUTY, S_ACTIVITY, S_RELAY, S_HELP1, S_HELP2, S_HELP3, S_ABOUT, S_COUNT };

class Ui {
 public:
  Ui() : d_(U8G2_R0, PIN_OLED_SCL, PIN_OLED_SDA, PIN_OLED_RST) {}
  void begin() {
    pinMode(PIN_VEXT, OUTPUT); digitalWrite(PIN_VEXT, LOW);   // Vext powers the display
    delay(50);
    d_.begin(); d_.setContrast(180); on_ = true;
    splash();
  }
  void next(uint32_t now) { if (!on_) { wake(now); return; } screen_ = (screen_ + 1) % S_COUNT; wake(now); }
  void wake(uint32_t now) { lastTouch_ = now; if (!on_) { d_.setPowerSave(0); on_ = true; } dirty_ = true; }
  // Hold PRG: the action for the screen being shown. Returns true if an action ran (the LED then blinks).
  bool hold(uint32_t now, Modem& m) {
    if (!on_) { wake(now); return false; }
    wake(now);
    if (screen_ == S_HOME) { note_ = 1; noteAt_ = now; m.buttonTest(); return true; }
    if (screen_ == S_ACTIVITY) { note_ = 2; noteAt_ = now; m.clearCounters(); return true; }
    if (screen_ == S_RELAY) { m.setRelay(!m.relayOn()); note_ = m.relayOn() ? 4 : 5; noteAt_ = now; return true; }
    note_ = 3; noteAt_ = now; return false;
  }
  void activity(uint32_t now) { if (!on_) wake(now); dirty_ = true; }
  void update(uint32_t now, const Modem& m, const char* ledName) {
    (void)ledName;
    if (on_ && (uint32_t)(now - lastTouch_) > 60000UL) { d_.setPowerSave(1); on_ = false; return; }
    if (!on_) return;
    if (!dirty_ && (uint32_t)(now - drawn_) < 500) return;
    drawn_ = now; dirty_ = false;
    d_.clearBuffer(); d_.setFont(u8g2_font_6x10_tf);
    if (noteAt_ && (uint32_t)(now - noteAt_) < 2500) {
      if (note_ == 1) banner("TEST SENT", "to the Messenger,", "not over the air");
      else if (note_ == 2) banner("CLEARED", "counters are", "back to zero");
      else if (note_ == 4) banner("RELAY ON", "repeats packets when", "no Messenger linked");
      else if (note_ == 5) banner("RELAY OFF", "plain modem again,", "kept after restart");
      else banner("NO ACTION", "on this screen.", "Press for next.");
      d_.sendBuffer(); return;
    }
    switch (screen_) {
      case S_HOME: home(now, m); break;
      case S_RADIO: radioScreen(m); break;
      case S_DUTY: dutyScreen(m); break;
      case S_ACTIVITY: activityScreen(now, m); break;
      case S_RELAY: relayScreen(now, m); break;
      case S_HELP1: page("HELP 1/3  Buttons", "PRG short: next page", "PRG hold: the action", "  named at the bottom", "RST: restart board"); break;
      case S_HELP2: page("HELP 2/3  Connect", "In Chrome, SHTF OS:", "Messenger > Radio >", "Connect radio; pick", "usbserial. Same both."); break;
#ifdef SHTF_REGION_US
      case S_HELP3: page("HELP 3/3  Rules", "Sealed messages only", "on the 915 MHz free", "channel, never on ham", "bands. 14 dBm max."); break;
#else
      case S_HELP3: page("HELP 3/3  Rules", "Sealed messages only", "on exempt 868 MHz", "channels, not on ham", "bands. Radio rests."); break;
#endif
      default: about(); break;
    }
    footer();
    d_.sendBuffer();
  }

 private:
  static const char* dots(uint32_t now) { static const char* f[4] = { ".  ", ".. ", "...", "   " }; return f[(now / 400) & 3]; }
  void splash() {
    d_.clearBuffer();
    d_.setFont(u8g2_font_logisoso20_tr); d_.drawStr(8, 28, "SHTF OS");
    d_.setFont(u8g2_font_6x10_tf); d_.drawStr(8, 44, "LoRa radio modem"); char v[24]; snprintf(v, sizeof v, "firmware %u.%u.%u", FW_MAJOR, FW_MINOR, FW_PATCH); d_.drawStr(8, 58, v);
    d_.sendBuffer(); delay(1500);
  }
  void title(const char* t) { d_.setFont(u8g2_font_6x10_tf); d_.drawBox(0, 0, 128, 11); d_.setDrawColor(0); d_.drawStr(3, 9, t); d_.setDrawColor(1); }
  void line(int row, const char* t) { d_.drawStr(0, 22 + row * 10, t); }
  void page(const char* t, const char* a, const char* b, const char* c, const char* e) { title(t); line(0, a); line(1, b); line(2, c); line(3, e); }
  void banner(const char* a, const char* b, const char* c) { d_.setFont(u8g2_font_logisoso20_tr); d_.drawStr(8, 26, a); d_.setFont(u8g2_font_6x10_tf); d_.drawStr(8, 42, b); d_.drawStr(8, 54, c); }
  void footer() {
    const char* h = screen_ == S_HOME ? "next | hold:test" : screen_ == S_ACTIVITY ? "next | hold:clear" : screen_ == S_RELAY ? "next | hold:on/off" : "next page";
    d_.drawHLine(0, 53, 128); d_.drawStr(0, 63, h);
    char b[8]; snprintf(b, sizeof b, "%u/%u", screen_ + 1, (unsigned)S_COUNT); d_.drawStr(128 - 6 * (int)strlen(b), 63, b);
  }
  void home(uint32_t now, const Modem& m) {
    char b[32]; title("SHTF OS radio modem");
    line(0, m.hostLinked(now) ? "USB: Messenger linked" : "USB: waiting for host");
    if (m.configured()) { const Config& c = m.config(); snprintf(b, sizeof b, "%u.%03u MHz SF%u BW%s", (unsigned)(c.freqKHz / 1000), (unsigned)(c.freqKHz % 1000), c.sf, c.bw == 0 ? "62" : c.bw == 1 ? "125" : c.bw == 2 ? "250" : "500"); line(1, b); }
    else line(1, "Radio: not set up yet");
    uint32_t w = m.waitMs();
    if (!m.configured()) line(2, "Connect in Messenger");
    else if (m.config().noDuty) line(2, "DUTY LIMIT OFF (test)");
    else if (w) { snprintf(b, sizeof b, "Resting %lus (duty)", (unsigned long)((w + 999) / 1000)); line(2, b); }
    else if (m.relayOn() && !m.hostLinked(now)) line(2, "RELAY: repeating");
    else line(2, m.rxOn() ? "Ready: listening" : "Ready: receive off");
    snprintf(b, sizeof b, "sent %lu  heard %lu", (unsigned long)m.txCount(), (unsigned long)m.rxCount()); line(3, b);
  }
  void radioScreen(const Modem& m) {
    char b[32]; title("Radio settings");
    if (!m.configured()) { line(0, "Not set up yet."); line(1, "Messenger > Radio >"); line(2, "Connect radio"); return; }
    const Config& c = m.config();
    snprintf(b, sizeof b, "Freq %u.%03u MHz", (unsigned)(c.freqKHz / 1000), (unsigned)(c.freqKHz % 1000)); line(0, b);
    snprintf(b, sizeof b, "SF%u CR4/%u %s kHz", c.sf, c.cr - 4, c.bw == 0 ? "62.5" : c.bw == 1 ? "125" : c.bw == 2 ? "250" : "500"); line(1, b);
    snprintf(b, sizeof b, "Power %d dBm sync %02X", c.power, c.sync); line(2, b);
    snprintf(b, sizeof b, "117 B = %lu ms on air", (unsigned long)airtimeMs(c, 117)); line(3, b);
  }
  void dutyScreen(const Modem& m) {
    char b[32]; title("Duty cycle");
    if (!m.configured()) { line(0, "Not set up yet."); line(1, "Messenger > Radio >"); line(2, "Connect radio"); return; }
    const Config& c = m.config();
    snprintf(b, sizeof b, "Limit %u.%u %% airtime", c.duty / 10, c.duty % 10); line(0, b);
    if (c.noDuty) { line(1, "OVERRIDE ON: no rest"); line(2, "Testing only!"); }
    else {
      line(1, "Rest after each send:"); snprintf(b, sizeof b, "117 B -> %lu s", (unsigned long)((restMs(airtimeMs(c, 117), c.duty) + 999) / 1000)); line(2, b);
      uint32_t w = m.waitMs();
      if (w) { d_.drawFrame(0, 43, 128, 7); uint32_t tot = m.lastRestMs(); if (tot < w) tot = w; d_.drawBox(1, 44, (int)(126UL * (tot - w) / tot), 5); }
      else line(3, "Ready to send");
    }
  }
  void activityScreen(uint32_t now, const Modem& m) {
    char b[32]; title("Activity");
    if (m.haveTx()) { snprintf(b, sizeof b, "TX %uB %lus ago", m.lastTxLen(), (unsigned long)((now - m.lastTxAt()) / 1000)); line(0, b); } else line(0, "TX: nothing sent yet");
    if (m.haveRx()) { snprintf(b, sizeof b, "RX %uB %lus ago", m.lastRxLen(), (unsigned long)((now - m.lastRxAt()) / 1000)); line(1, b); snprintf(b, sizeof b, "RSSI %d  SNR %d dB", (int)m.lastRssi(), (int)m.lastSnr()); line(2, b); } else line(1, "RX: nothing heard yet");
    snprintf(b, sizeof b, "tx%lu rx%lu bad%lu", (unsigned long)m.txCount(), (unsigned long)m.rxCount(), (unsigned long)m.damaged()); line(3, b);
  }
  void relayScreen(uint32_t now, const Modem& m) {
    char b[32]; title(m.relayOn() ? "Relay: ON" : "Relay: OFF");
    if (!m.relayOn()) { line(0, "Repeats every packet"); line(1, "once, when no Messen-"); line(2, "ger is linked. For a"); line(3, "board on high ground."); return; }
    line(0, m.hostLinked(now) ? "Paused: Messenger on" : m.configured() ? "Repeating packets" : "Radio not set up");
    snprintf(b, sizeof b, "relayed %lu", (unsigned long)m.relayed()); line(1, b);
    snprintf(b, sizeof b, "skipped %lu", (unsigned long)m.relaySkipped()); line(2, b);
    snprintf(b, sizeof b, "heard %lu", (unsigned long)m.rxCount()); line(3, b);
  }
  void about() {
    char b[32]; title("About");
    line(0, "SHTF OS radio modem"); snprintf(b, sizeof b, "FW %u.%u.%u  proto %u", FW_MAJOR, FW_MINOR, FW_PATCH, PROTO); line(1, b);
#ifdef SHTF_REGION_US
    line(2, "Region: 902-928 MHz");
#endif
    line(2, "Heltec LoRa 32 V3"); line(3, "Apache-2.0  SHTF OS");
  }
  U8G2_SSD1306_128X64_NONAME_F_SW_I2C d_;
  uint8_t screen_ = 0; bool on_ = false, dirty_ = true; uint32_t lastTouch_ = 0, drawn_ = 0, noteAt_ = 0; uint8_t note_ = 0;
};

}  // namespace shtf
