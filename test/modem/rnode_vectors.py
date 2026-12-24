# Writes rnode_vectors.json: the exact bytes Reticulum's own RNodeInterface sends to an RNode, so src/lib-modem.js can be checked against them.
# Needs Reticulum: python3 -m pip install rns   (the vectors in the repo were made with rns 1.6.2)
import json, os
import RNS
from RNS.Interfaces.RNodeInterface import RNodeInterface, KISS

class Wire:   # stands in for the serial port and keeps what was written
    def __init__(self): self.out = b''
    def write(self, b): self.out += b; return len(b)

BW = [62500, 125000, 250000, 500000]
def host_bytes(freq_khz, bw, sf, cr, power, duty_permille):
    r = RNodeInterface.__new__(RNodeInterface)
    r.serial = Wire(); r.use_ble = False
    r.frequency, r.bandwidth, r.txpower, r.sf, r.cr = freq_khz * 1000, BW[bw], power, sf, cr
    r.st_alock, r.lt_alock = 0.0, duty_permille / 10   # percent, as in a Reticulum config file
    r.initRadio()
    setup = r.serial.out
    r.serial = Wire(); r.detect(); detect = r.serial.out
    r.serial = Wire(); r.leave(); leave = r.serial.out
    return setup, detect, leave

cases = []
for name, cfg in [('standard', dict(freqKHz=869525, bw=1, sf=9, cr=5, power=14, duty=100)),
                  ('far', dict(freqKHz=869525, bw=1, sf=11, cr=5, power=14, duty=100)),
                  ('low-band', dict(freqKHz=868300, bw=1, sf=7, cr=8, power=2, duty=10)),
                  ('mid-band', dict(freqKHz=869000, bw=0, sf=12, cr=6, power=10, duty=1)),
                  ('escapes', dict(freqKHz=868277, bw=1, sf=9, cr=5, power=14, duty=10))]:   # 868277000 Hz = 33 C0 DB 08: both bytes that need escaping
    setup, detect, leave = host_bytes(cfg['freqKHz'], cfg['bw'], cfg['sf'], cfg['cr'], cfg['power'], cfg['duty'])
    cases.append(dict(name=name, cfg=cfg, setup=setup.hex(), detect=detect.hex(), leave=leave.hex()))
data = b''.join(bytes([i % 256]) for i in range(117)) + bytes([0xC0, 0xDB, 0xDC, 0xDD])
frame = bytes([KISS.FEND, KISS.CMD_DATA]) + KISS.escape(data) + bytes([KISS.FEND])   # what RNodeInterface.process_outgoing writes
json.dump(dict(rns=RNS.__version__, min_fw=[RNodeInterface.REQUIRED_FW_VER_MAJ, RNodeInterface.REQUIRED_FW_VER_MIN], cases=cases,
               data=dict(payload=data.hex(), wire=frame.hex())), open(os.path.join(os.path.dirname(__file__), 'rnode_vectors.json'), 'w'), indent=1)
print('rnode vectors written with rns', RNS.__version__)
