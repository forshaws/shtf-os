# Drives the firmware core (compiled host harness) with the reference protocol implementation.
import os, subprocess, sys, tempfile, json
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.abspath(os.path.join(here, '..', '..', '..'))
sys.path.insert(0, os.path.join(root, 'test', 'modem')); import shtf_modem as m
exe = os.path.join(tempfile.mkdtemp(), 'sim')
subprocess.check_call(['g++', '-std=c++11', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, os.path.join(here, 'sim.cpp')])
n = bad = 0
def ok(c, s):
    global n, bad; n += 1
    if not c: bad += 1; print('FAIL', s)
class Sim:
    def __init__(s): s.p = subprocess.Popen([exe], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True); s.seq = 0
    def run(s, lines):
        out = s.p.communicate('\n'.join(lines) + '\n')[0].splitlines(); s.p = None; return out
def frames(out):
    res = []; buf = b''
    for l in out:
        if l.startswith('OUT '): buf += bytes.fromhex(l[4:])
    f, bad_ = m.decode_stream(buf); assert bad_ == 0, 'modem produced a bad frame'; return f
def H(t, seq, pl=b''): return 'H ' + m.encode(t, seq, pl).hex()
std = dict(freqKHz=869525, bw=1, sf=9, cr=5, power=14, sync=0x5A, preamble=8, duty=10)
# hello
f = frames(Sim().run([H(1, 5, b'\x01')])); ok(f == [(0x81, 5, bytes([1, 0, 4, 0, 1, 0, 7, 255]))], 'hello ack')
f = frames(Sim().run([H(1, 5, b'')])); ok(f[0][0] == 0x8F and f[0][2][0] == 2, 'hello wrong length')
# config, then tx within duty; second tx refused until rest has passed
fr = bytes(range(117)); air = round(m.airtime_ms(std, 117)); rest = m.rest_ms(air, 10)
out = Sim().run(['T 1000', H(2, 1, m.cfg_bytes(std)), 'T 1010', H(3, 2, fr), 'T 1020', H(3, 3, fr), 'T %d' % (1010 + air + rest + 5), H(3, 4, fr), H(4, 5)])
f = frames(out); ok([x[0] for x in f] == [0x82, 0x83, 0x84, 0x83, 0x85], 'sequence ' + str([hex(x[0]) for x in f]))
ok(f[0][2] == m.cfg_bytes(std), 'config echo')
ok(int.from_bytes(f[1][2][:4], 'big') in (air, air + 1, air - 1) and int.from_bytes(f[1][2][4:], 'big') == m.rest_ms(int.from_bytes(f[1][2][:4], 'big'), 10), 'tx done numbers')
ok(f[2][2][0] == 1 and 0 < int.from_bytes(f[2][2][1:], 'big') <= air + rest, 'refused for duty with wait')
ok(sum(1 for l in out if l.startswith('AIR ')) == 2 and 'AIR ' + fr.hex() in out, 'two packets on air, exact bytes')
st = f[4][2]; ok(st[0] == 1 and st[1] == 1 and int.from_bytes(st[2:6], 'big') == 2, 'status tx count 2')
# refusal conditions
f = frames(Sim().run([H(3, 1, b'abc')])); ok(f[0] == (0x84, 1, bytes([3, 0, 0, 0, 0])), 'tx before config')
s = Sim(); f = frames(s.run([H(2, 1, m.cfg_bytes(std)), H(3, 2, b''), H(3, 3, bytes(256))])); ok(f[1][2][0] == 2 and f[2][2][0] == 2, 'size refused')
# illegal configs are refused and never reach the radio
for name, d, code in [('freq', dict(freqKHz=915000), 4), ('sf', dict(sf=6), 5), ('power', dict(power=20), 5), ('sync', dict(sync=0x34), 6), ('bw', dict(bw=3), 4), ('duty0', dict(duty=0), 5)]:
    out = Sim().run([H(2, 1, m.cfg_bytes(dict(std, **d)))]); f = frames(out)
    ok(f[0][0] == 0x8F and f[0][2][0] == code and not any(l.startswith('CFG') for l in out), 'refuse ' + name)
# duty clamp in the 0.1% sub-band
c = dict(std, freqKHz=869000, duty=100); out = Sim().run([H(2, 1, m.cfg_bytes(c))]); f = frames(out); ok(f[0][0] == 0x82 and int.from_bytes(f[0][2][10:], 'big') == 1, 'duty clamped to 0.1%')
# override: the 'no rest' flag is echoed, nothing is refused for duty, no rest is reported
ov = dict(std, noDuty=True)
out = Sim().run(['T 1000', H(2, 1, m.cfg_bytes(ov)), 'T 1010', H(3, 2, fr), 'T 1020', H(3, 3, fr), H(4, 4)]); f = frames(out)
ok([x[0] for x in f] == [0x82, 0x83, 0x83, 0x85], 'override: back-to-back sends ' + str([hex(x[0]) for x in f]))
ok(f[0][2] == m.cfg_bytes(ov) and f[0][2][10] & 0x80, 'override flag echoed')
ok(int.from_bytes(f[1][2][4:], 'big') == 0 and int.from_bytes(f[3][2][18:], 'big') == 0, 'override: no rest reported')
out = Sim().run([H(2, 1, m.cfg_bytes(dict(ov, duty=0)))]); f = frames(out); ok(f[0][0] == 0x8F, 'override still checks the other fields')
out = Sim().run([H(2, 1, m.cfg_bytes(dict(ov, freqKHz=915000)))]); f = frames(out); ok(f[0][0] == 0x8F and f[0][2][0] == 4, 'override never opens other bands')
# receive
out = Sim().run([H(2, 1, m.cfg_bytes(std)), 'R %s -87.5 -3.25' % b'hello radio'.hex(), 'T 5']); f = frames(out)
rx = [x for x in f if x[0] == 0x90]; ok(len(rx) == 1 and rx[0][2][3:] == b'hello radio' and int.from_bytes(rx[0][2][:2], 'big', signed=True) == -875 and rx[0][2][2] == 0xF3, 'rx event')
out = Sim().run(['R aa -50 1', 'T 5']); ok(frames(out) == [], 'no rx before config')
out = Sim().run([H(2, 1, m.cfg_bytes(std)), H(5, 2, b'\x00'), 'R aa -50 1', 'T 5']); f = frames(out); ok([x[0] for x in f] == [0x82, 0x80] , 'rx off')
# button test event: never on air
out = Sim().run(['B']); f = frames(out); ok(f[0][0] == 0x91 and f[0][2][4:] == b'SHTF radio test OK' and not any(l.startswith('AIR') for l in out), 'button test event')
# transmitter failure
out = Sim().run([H(2, 1, m.cfg_bytes(std)), 'F', H(3, 2, b'xyz'), H(3, 3, b'xyz')]); f = frames(out); ok(f[1][0] == 0x8F and f[1][2][0] == 3 and f[2][0] == 0x83, 'tx fault reported, next ok')
# corrupt / unknown / noise
w = bytearray(m.encode(1, 1, b'\x01')); w[2] ^= 1
out = Sim().run(['H ' + bytes(w).hex(), 'H c0c0c0', H(0x77, 9), H(1, 2, b'\x01')]); f = frames(out); ok([x[0] for x in f] == [0x8F, 0x81] and f[0][2] == bytes([1, 0x77]), 'corrupt dropped, unknown cmd errors, recovers')
# clock wrap: duty wait must still work across 2^32 ms
out = Sim().run(['T 4294967000', H(2, 1, m.cfg_bytes(std)), H(3, 2, b'xyz'), 'T 4294967100', H(3, 3, b'xyz'), 'T 70000', H(3, 4, b'xyz')]); f = frames(out)
ok([x[0] for x in f] == [0x82, 0x83, 0x84, 0x83], 'clock wrap ' + str([hex(x[0]) for x in f]))
# ---- relay (no host): repeat each packet once, after a delay, within the duty cycle
std100 = dict(std, duty=100)                               # the standard preset the relay uses
def airs(out): return [l[4:] for l in out if l.startswith('AIR ')]
def relay_stats(out): return [tuple(map(int, l.split()[1:])) for l in out if l.startswith('RELAY ')][-1]
sealed = lambda t: (b'\x01' + t.ljust(116, b'.')).hex()   # shaped like a sealed message: format byte 1, 117 bytes
pk = sealed(b'sealed packet one'); pk2 = sealed(b'sealed packet two')
out = Sim().run(['L 1', 'C', 'T 1000', 'R %s -90 5' % pk, 'T 1001', 'T 1299', 'S', 'T 3001', 'S', 'T 9000', 'S'])
ok('LOCAL 1' in out and 'CFG 869525 1 9 5 14 90 8' in out, 'relay: radio set up locally with the standard preset')
st = [tuple(map(int, l.split()[1:])) for l in out if l.startswith('RELAY ')]
ok(st[0] == (0, 0, 0) and st[1] == (1, 0, 1) and st[2] == (1, 0, 1) and airs(out) == [pk], 'relay: nothing before the delay, then sent once, byte for byte ' + str(st))
out = Sim().run(['L 1', 'C', 'R %s -90 5' % pk, 'T 1000', 'R %s -80 5' % pk, 'T 1100', 'T 5000', 'S'])
ok(airs(out) == [] and relay_stats(out)[1] == 1, 'relay: heard again from another relay while waiting, so not sent')
out = Sim().run(['L 1', 'C', 'R %s -90 5' % pk, 'T 1000', 'T 3000', 'R %s -90 5' % pk, 'T 60000', 'T 63000', 'R %s -90 5' % pk, 'T 200000', 'T 203000', 'S'])
ok(airs(out) == [pk, pk], 'relay: the same packet within 2 minutes is not repeated; later it is (an Outbox resend)')
air = round(m.airtime_ms(std100, 117)); rest = m.rest_ms(air, 100)
out = Sim().run(['L 1', 'C', 'R %s -90 5' % pk, 'R %s -90 5' % pk2, 'T 1000', 'T 3000', 'S', 'T %d' % (3000 + air + rest - 50), 'S', 'T %d' % (3000 + air + rest + 50), 'S'])
st = [tuple(map(int, l.split()[1:])) for l in out if l.startswith('RELAY ')]
ok([x[0] for x in st] == [1, 1, 2] and sorted(airs(out)) == sorted([pk, pk2]), 'relay: second packet waits for the duty-cycle rest (%d ms air, %d ms rest) %s' % (air, rest, st))
out = Sim().run(['L 1', 'C'] + ['R %s -90 5' % sealed(b'p%02d' % i) for i in range(10)] + ['T %d' % t for t in range(1000, 100000, 500)] + ['S'])
ok(len(airs(out)) == 8 and relay_stats(out)[:2] == (8, 2) and sealed(b'p00') not in airs(out) and sealed(b'p01') not in airs(out) and sealed(b'p09') in airs(out), 'relay: queue of 8, the two heard first are dropped ' + str(relay_stats(out)))
out = Sim().run(['L 1', 'T 1000', H(1, 1, b'\x01'), H(2, 2, m.cfg_bytes(std)), 'R %s -90 5' % pk, 'T 1001', 'T 3000', 'T 9000'])
f = frames(out); ok(airs(out) == [] and any(x[0] == 0x90 for x in f), 'relay: with the Messenger linked the board is a plain modem (no repeat, packet to the host)')
out = Sim().run(['L 1', 'T 1000', H(2, 1, m.cfg_bytes(std)), 'R %s -90 5' % pk, 'T 13500', 'T 16500', 'S'])
ok(airs(out) == [pk], 'relay: starts once the host has been silent for 12 s, on the settings the host chose')
out = Sim().run(['L 1', 'T 1000', H(2, 1, m.cfg_bytes(dict(std100, noDuty=True))), 'R %s -90 5' % pk, 'R %s -90 5' % pk2, 'T 13500', 'T 16000', 'T 16500', 'S'])
ok(len(airs(out)) == 1, "relay: keeps the duty-cycle rest even when the host had switched it off for testing")
out = Sim().run(['C', 'R %s -90 5' % pk, 'T 1000', 'T 5000'])
ok(airs(out) == [], 'relay off: nothing is repeated')
out = Sim().run(['L 1', 'C', 'R %s -90 5' % (b'\x02' + b'x' * 116).hex(), 'R %s -90 5' % (b'\x01' + b'short').hex(), 'T 1000', 'T 3000', 'T 9000', 'S'])
ok(airs(out) == [] and relay_stats(out) == (0, 0, 0), 'relay: packets no Messenger would take (other format byte, under 100 bytes) are not repeated')
out = Sim().run(['L 1', 'C'] + ['R %s -90 5' % (b'\x02' + bytes([i]) * 116).hex() for i in range(20)] + ['R %s -90 5' % pk, 'T 1000', 'T 3000', 'S'])
ok(airs(out) == [pk], 'relay: other traffic does not push a sealed message out of the queue')
out = Sim().run(['L 1', 'C', 'R %s -90 5' % pk, 'T 1000', 'L 0', 'L 1', 'T 5000'])
ok(airs(out) == [], 'relay: switching it off drops what was waiting')
# 915 MHz build: caps bit 16 selects the US band table, in the firmware core and the reference code alike
class SimUS(Sim):
    def __init__(s, caps=23):
        s.p = subprocess.Popen([exe, str(caps)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True); s.seq = 0
us = dict(freqKHz=915000, bw=3, sf=10, cr=5, power=14, sync=0x5A, preamble=8, duty=1000)
f = frames(SimUS().run([H(1, 5, b'\x01')])); ok(f[0][2][5:7] == bytes([0, 23]), 'US hello reports the region bit')
f = frames(SimUS().run([H(2, 1, m.cfg_bytes(us))])); ok(f[0][0] == 0x82, 'US config accepted by the 915 MHz firmware')
f = frames(Sim().run([H(2, 1, m.cfg_bytes(us))])); ok(f[0][0] == 0x8F and f[0][2][0] == 4, '915 MHz config refused by the 868 MHz firmware (freq error)')
f = frames(SimUS().run([H(2, 1, m.cfg_bytes(std))])); ok(f[0][0] == 0x8F and f[0][2][0] == 4, '868 MHz config refused by the 915 MHz firmware (freq error)')
f = frames(SimUS().run([H(2, 1, m.cfg_bytes(dict(us, freqKHz=902100)))])); ok(f[0][0] == 0x8F and f[0][2][0] == 4, '500 kHz channel too close to the band edge refused')
fr = bytes(range(117)); f = frames(SimUS().run(['T 1000', H(2, 1, m.cfg_bytes(us)), 'T 1010', H(3, 2, fr), 'T 1011', H(3, 3, fr)]))
ok([x[0] for x in f] == [0x82, 0x83, 0x83], 'US firmware allows back-to-back sends (no rest): ' + str([hex(x[0]) for x in f]))
ok(m.check_config(us, True)[0] is True and not m.check_config(us) and not m.check_config(std, True), 'reference check_config follows the region')

# relay on the 915 MHz build: set up on the band's own standard preset, never on 868 MHz
out = SimUS(55).run(['L 1', 'C'])
ok('LOCAL 1' in out and 'CFG 915000 3 10 5 14 90 8' in out and not any(l.startswith('CFG 869') for l in out), 'US relay: radio set up locally on 915.000 MHz, 500 kHz, SF10')
air_us = round(m.airtime_ms(us, 117)); t2 = 3000 + air_us + 50
out = SimUS(55).run(['L 1', 'C', 'R %s -90 5' % pk, 'R %s -90 5' % pk2, 'T 1000', 'T 3000', 'S', 'T %d' % t2, 'S'])
st = [tuple(map(int, l.split()[1:])) for l in out if l.startswith('RELAY ')]
out_eu = Sim().run(['L 1', 'C', 'R %s -90 5' % pk, 'R %s -90 5' % pk2, 'T 1000', 'T 3000', 'S', 'T %d' % t2, 'S'])
st_eu = [tuple(map(int, l.split()[1:])) for l in out_eu if l.startswith('RELAY ')]
ok([x[2] for x in st] == [1, 2] and [x[2] for x in st_eu] == [1, 1], 'US relay: second packet goes %d ms after the first (no rest); the 868 MHz build still rests %s %s' % (air_us + 50, st, st_eu))
out = SimUS(55).run(['L 1', 'T 1000', H(2, 1, m.cfg_bytes(us)), 'R %s -90 5' % pk, 'T 13500', 'T 16500', 'S'])
ok(airs(out) == [pk], 'US relay: starts after 12 s of host silence on the 915 MHz settings the host chose')
out = SimUS(55).run(['L 1', 'T 1000', H(2, 1, m.cfg_bytes(std)), 'R %s -90 5' % pk, 'T 13500', 'T 16500', 'S'])
ok(airs(out) == [], 'US relay: an 868 MHz setting from a host is refused, so nothing goes out on 868 MHz')

print(('%d FAILED of %d' % (bad, n)) if bad else '%d checks passed' % n); sys.exit(1 if bad else 0)
