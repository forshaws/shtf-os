// Host harness: runs modem_core.hpp against a fake radio. Line protocol on stdin/stdout, for test_core.py.
//   T <ms>  set clock and poll      H <hex>  bytes from the host      R <hex> <rssi> <snr>  a packet arrives
//   B       button long-press       F        next transmit fails
//   L <0|1> relay off/on            C        set the radio up locally with the standard preset (as a relay does at power-up)
//   S       print "RELAY <relayed> <skipped> <tx count>"
// Output: "OUT <hex>" (bytes to host), "AIR <hex>" (packet sent over the radio), "CFG <freq> <bw> <sf> <cr> <pw> <sync> <pre>"
#include "../src/modem_core.hpp"
#include <cstdio>
#include <deque>
#include <string>
#include <vector>
using namespace shtf;
static std::string hexs(const uint8_t* d, size_t n) { std::string s; char b[3]; for (size_t i = 0; i < n; i++) { snprintf(b, 3, "%02x", d[i]); s += b; } return s; }
struct Pkt { std::vector<uint8_t> d; float rssi, snr; };
struct FakeRadio : Radio {
  std::deque<Pkt> q; bool fail = false;
  bool configure(const Config& c) override { printf("CFG %u %u %u %u %d %u %u\n", c.freqKHz, c.bw, c.sf, c.cr, c.power, c.sync, c.preamble); return true; }
  bool transmit(const uint8_t* d, size_t n) override { if (fail) { fail = false; return false; } printf("AIR %s\n", hexs(d, n).c_str()); return true; }
  void listen() override {}
  bool receive(uint8_t* d, size_t& n, float& rssi, float& snr) override { if (q.empty()) return false; Pkt p = q.front(); q.pop_front(); n = p.d.size(); memcpy(d, p.d.data(), n); rssi = p.rssi; snr = p.snr; return true; }
};
struct Out : Sink { void write(const uint8_t* d, size_t n) override { printf("OUT %s\n", hexs(d, n).c_str()); } };
static std::vector<uint8_t> unhex(const std::string& s) { std::vector<uint8_t> v; for (size_t i = 0; i + 1 < s.size(); i += 2) v.push_back((uint8_t)strtoul(s.substr(i, 2).c_str(), nullptr, 16)); return v; }
int main(int argc, char** argv) {
  FakeRadio r; Out o; const uint16_t caps = argc > 1 ? (uint16_t)atoi(argv[1]) : 7; Modem m(r, o, caps); char line[4096];
  while (fgets(line, sizeof line, stdin)) {
    char c = line[0]; char h[2048] = ""; float a = 0, b = 0; unsigned long t = 0;
    if (c == 'T') { sscanf(line + 1, "%lu", &t); m.poll((uint32_t)t); }
    else if (c == 'H') { sscanf(line + 1, "%2047s", h); for (uint8_t x : unhex(h)) m.feed(x); }
    else if (c == 'R') { sscanf(line + 1, "%2047s %f %f", h, &a, &b); r.q.push_back({ unhex(h), a, b }); }
    else if (c == 'B') m.buttonTest();
    else if (c == 'F') r.fail = true;
    else if (c == 'L') m.setRelay(line[2] == '1');
    else if (c == 'C') printf("LOCAL %d\n", m.configureLocal(standardConfig((caps & CAP_REGION_US) != 0)) ? 1 : 0);
    else if (c == 'S') printf("RELAY %u %u %u\n", m.relayed(), m.relaySkipped(), m.txCount());
    fflush(stdout);
  }
}
