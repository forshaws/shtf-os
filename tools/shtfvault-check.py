#!/usr/bin/env python3
"""shtfvault-check: inspect, salvage and export a .shtfvault file. Never modifies the original.

  python3 shtfvault-check.py VAULT                       chain report (no passphrase needed)
  python3 shtfvault-check.py VAULT --truncate OUT        copy of the valid part of the chain (no passphrase)
  python3 shtfvault-check.py VAULT --repair OUT          rebuild lost sectors from the vault's repair data (no passphrase)
  python3 shtfvault-check.py VAULT --pass                also test every record (asks for the passphrase)
  python3 shtfvault-check.py VAULT --pass --salvage OUT  new loadable vault from every record that checks out
  python3 shtfvault-check.py VAULT --pass --export DIR   write the newest good version of each file to DIR

--pass needs: pip3 install cryptography    The passphrase is typed at the prompt, never on the command line.
Format: SHTFVLT1 | u32 hlen | header JSON | { u32 rlen | record }*  (see src/vault.js)
"""
import sys, os, json, struct, hashlib, base64, getpass, unicodedata, argparse, zlib

def sha(b): return hashlib.sha256(b).digest()
def u32(n): return struct.pack('>I', n)

# ---- repair data (see src/vault.js): Reed-Solomon erasure code over GF(2^8), polynomial 0x11d, Cauchy matrix
SECTOR, PAR_IV, PAR_MAGIC = 512, b'SHTF-PARITY1', b'SHTFPAR1'
GEXP, GLOG = [0] * 512, [0] * 256
_x = 1
for _i in range(255):
    GEXP[_i] = GEXP[_i + 255] = _x; GLOG[_x] = _i; _x <<= 1
    if _x & 256: _x ^= 0x11d
def gmul(a, b): return GEXP[GLOG[a] + GLOG[b]] if a and b else 0
def ginv(a): return GEXP[255 - GLOG[a]]
def cauchy(j, c): return ginv((255 - j) ^ c)
def mac(dst, src, c):
    t = [gmul(c, v) for v in range(256)]
    for i, v in enumerate(src): dst[i] ^= t[v]
def layout(P):
    n = -(-P // SECTOR); g = max(1, -(-n // 200)); return n, g, max(2, -(-(-(-n // g)) // 12))
def read_desc(b, o):
    if o < 0 or o + 36 > len(b) or b[o:o + 8] != PAR_MAGIC or zlib.crc32(b[o:o + 32]) != struct.unpack('>I', b[o + 32:o + 36])[0]: return None
    total, P, g, m, crca, par, crcb = struct.unpack('>IIHHIII', b[o + 8:o + 32])
    return dict(total=total, P=P, g=g, m=m, crca=crca, par=par, crcb=crcb)

def repair(b):
    """(protected bytes, lost sector numbers, message) or None when the file has no current repair data."""
    d = read_desc(b, len(b) - 36)
    o = len(b) - 37
    while (not d or d['total'] != len(b)) and o >= 0:
        o = b.rfind(PAR_MAGIC, 0, o + 8)
        if o < 0: break
        d = read_desc(b, o); o -= 1
    if not d or d['total'] != len(b): return None
    P = d['P']; n, g, m = layout(P); T = n + g * m
    if (g, m) != (d['g'], d['m']) or d['par'] + g * m * SECTOR + 4 * T > len(b): return None
    def ok(i, blk):
        c = zlib.crc32(blk); return any(struct.unpack('>I', b[t + 4 * i:t + 4 * i + 4])[0] == c for t in (d['crca'], d['crcb']))
    sec = lambda buf, i: bytes(buf[i * SECTOR:min(P, (i + 1) * SECTOR)])
    par = lambda k: b[d['par'] + k * SECTOR:d['par'] + (k + 1) * SECTOR]
    lost = [i for i in range(n) if not ok(i, sec(b, i))]
    out = bytearray(b[:P])
    for grp in range(g):
        E = [i for i in lost if i % g == grp]
        if not E: continue
        rows = [j for j in range(m) if ok(n + j * g + grp, par(j * g + grp))][:len(E)]
        if len(rows) < len(E):
            return out, lost, '%d damaged sectors, %d in one group, which can lose at most %d: cannot repair' % (len(lost), len(E), len(rows))
        cols = [i // g for i in E]; e = len(E)
        syn = []
        for j in rows:
            s = bytearray(par(j * g + grp))
            for i in range(grp, n, g):
                if i not in E: mac(s, sec(out, i).ljust(SECTOR, b'\0'), cauchy(j, i // g))
            syn.append(s)
        A = [[cauchy(j, c) for c in cols] for j in rows]; inv = [[int(r == c) for c in range(e)] for r in range(e)]
        for c in range(e):
            p = ginv(A[c][c]); A[c] = [gmul(x, p) for x in A[c]]; inv[c] = [gmul(x, p) for x in inv[c]]
            for r in range(e):
                if r != c and A[r][c]:
                    f = A[r][c]; A[r] = [x ^ gmul(f, y) for x, y in zip(A[r], A[c])]; inv[r] = [x ^ gmul(f, y) for x, y in zip(inv[r], inv[c])]
        for c, i in enumerate(E):
            s = bytearray(SECTOR)
            for r in range(e):
                if inv[c][r]: mac(s, syn[r], inv[c][r])
            out[i * SECTOR:min(P, (i + 1) * SECTOR)] = s[:min(SECTOR, P - i * SECTOR)]
        if not all(ok(i, sec(out, i)) for i in E): return out, lost, 'the rebuilt sectors do not match their checksums: cannot repair'
    return out, lost, None

def parse(path):
    data = open(path, 'rb').read()
    if len(data) < 16 or data[:8] != b'SHTFVLT1':
        sys.exit('Not an SHTF vault file.')
    hlen = struct.unpack('>I', data[8:12])[0]
    hdr_bytes = data[12:12 + hlen]
    hdr = json.loads(hdr_bytes)
    off = 12 + hlen
    recs, problems = [], []
    while off < len(data):
        if off + 4 > len(data):
            problems.append('partial record header at byte %d' % off); break
        rl = struct.unpack('>I', data[off:off + 4])[0]
        start = off + 4
        if rl < 64 or start + rl > len(data):
            problems.append('record %d: length %d runs past the end of the file (%d bytes left) at byte %d'
                            % (len(recs), rl, len(data) - start, off))
            break
        recs.append({'off': off, 'bytes': data[start:start + rl]})
        off = start + rl
    return data, hdr, hdr_bytes, recs, problems

def chain(hdr_bytes, recs):
    exp = sha(hdr_bytes)
    bad = []
    for i, r in enumerate(recs):
        b = r['bytes']
        seq = struct.unpack('>I', b[:4])[0]
        r['seq'], r['prev'] = seq, b[4:36]
        r['link_ok'] = (b[4:36] == exp) and seq == i
        if not r['link_ok']:
            bad.append(i)
        exp = sha(b)
    return bad

def split(b):
    seq = struct.unpack('>I', b[:4])[0]; prev = b[4:36]; ivm = b[36:48]
    ml = struct.unpack('>I', b[48:52])[0]
    return seq, prev, ivm, b[52:52 + ml], b[52 + ml:64 + ml], b[64 + ml:]

def aad(seq, prev, role): return u32(seq) + prev + bytes([role])

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('vault'); ap.add_argument('--pass', dest='ask', action='store_true')
    ap.add_argument('--truncate'); ap.add_argument('--salvage'); ap.add_argument('--export'); ap.add_argument('--repair')
    a = ap.parse_args()
    for o in (a.truncate, a.salvage, a.repair):
        if o and os.path.exists(o): sys.exit('Refusing to overwrite ' + o)
        if o and os.path.abspath(o) == os.path.abspath(a.vault): sys.exit('Output must differ from the input.')

    raw = open(a.vault, 'rb').read()
    fix = repair(raw)
    print('File        %s (%d bytes)' % (os.path.basename(a.vault), len(raw)))
    if fix is None: print('Repair data none (saved by an older build, or while locked)')
    elif not fix[1]: print('Repair data present, no damaged sectors')
    else: print('Repair data %d damaged sector(s): %s' % (len(fix[1]), fix[2] or 'all can be rebuilt; use --repair OUT'))
    if a.repair:
        if not fix or not fix[1] or fix[2]: sys.exit('Nothing written: ' + ('no repair data' if not fix else 'no damaged sectors' if not fix[1] else fix[2]))
        open(a.repair, 'wb').write(fix[0])
        print('Wrote %s with %d sector(s) rebuilt, without the repair record. Check it with this tool, then open it in SHTF OS.' % (a.repair, len(fix[1])))
        return
    data, hdr, hdr_bytes, recs, problems = parse(a.vault)
    bad = chain(hdr_bytes, recs)
    print('Header      created %s  id %s  iterations %s' % (hdr.get('created'), hdr.get('id'), hdr.get('iter')))
    print('Records     %d readable' % len(recs))
    for p in problems: print('PROBLEM     ' + p)
    if not bad: print('Chain       OK, every record links to the one before')
    else:
        print('Chain       BROKEN at record(s): ' + ', '.join(map(str, bad[:20])) + (' ...' if len(bad) > 20 else ''))
        f = bad[0]
        lo = max(0, f - 3)
        print('  records around the first break (seq, byte offset, length):')
        for i in range(lo, min(len(recs), f + 4)):
            print('   %s %4d  offset %10d  length %10d  link %s' % ('>' if i == f else ' ', i, recs[i]['off'], len(recs[i]['bytes']), 'ok' if recs[i]['link_ok'] else 'BAD'))
        print('  Record %d does not link to the hash of record %d as stored in the file, so record %d' % (f, f - 1, f - 1))
        print('  (or the link inside record %d) was changed after it was written.' % f)
        if len(bad) == 1 and f + 1 < len(recs):
            print('  Only one link is wrong; the records after it chain correctly to each other.')

    if a.truncate:
        keep = max(bad[0] - 1, 0) if bad else len(recs)
        with open(a.truncate, 'wb') as o:
            o.write(data[:12 + len(hdr_bytes)])
            for r in recs[:keep]: o.write(u32(len(r['bytes'])) + r['bytes'])
        print('Wrote %s with records 0-%d: the part of the chain that is proven intact. The record before the break and everything after it are left out.' % (a.truncate, keep - 1))

    if not a.ask: return
    try:
        from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    except ImportError:
        sys.exit('pip3 install cryptography   (needed for --pass)')
    pw = getpass.getpass('Vault passphrase (not shown): ')
    key = hashlib.pbkdf2_hmac('sha256', unicodedata.normalize('NFKC', pw).encode(), base64.b64decode(hdr['salt']), hdr['iter'], 32)
    g = AESGCM(key)
    try:
        g.decrypt(base64.b64decode(hdr['check']['iv']), base64.b64decode(hdr['check']['ct']), b'hdr')
    except Exception:
        sys.exit('Wrong passphrase.')
    good, fails, npar = [], [], 0
    for r in recs:
        seq, prev, ivm, mct, ivd, dct = split(r['bytes'])
        try:
            meta = json.loads(g.decrypt(ivm, mct, aad(seq, prev, 77)))
        except Exception:
            fails.append((seq, 'metadata does not authenticate')); continue
        if meta.get('op') == 'del' and meta.get('name') == '.shtf-repair-data':
            npar += 1; continue         # repair data (known by its authenticated metadata, not by ivD): parity, not encrypted
        try:
            body = g.decrypt(ivd, dct, aad(seq, prev, 68))
        except Exception:
            fails.append((seq, 'data does not authenticate (%s, %s bytes)' % (meta.get('name'), meta.get('size')))); continue
        if meta.get('op') == 'put' and hashlib.sha256(body).hexdigest() != meta.get('sha'):
            fails.append((seq, 'data decrypts but its SHA-256 differs from the recorded one (%s)' % meta.get('name'))); continue
        good.append((r, meta, body))
    print('Authentication: %d of %d records are intact%s.' % (len(good), len(recs) - npar, ' (not counting %d repair record%s)' % (npar, 's' if npar > 1 else '') if npar else ''))
    for s, why in fails: print('  record %d: %s' % (s, why))
    if not fails: print('  Every record decrypts and matches its recorded SHA-256.')

    if a.export:
        os.makedirs(a.export, exist_ok=True)
        latest = {}
        for r, m, body in good:
            if m['op'] == 'put': latest[m['name']] = body
            else: latest.pop(m['name'], None)
        base = os.path.abspath(a.export)
        for name, body in latest.items():
            p = os.path.abspath(os.path.join(base, name))
            if not p.startswith(base + os.sep): continue
            os.makedirs(os.path.dirname(p), exist_ok=True)
            open(p, 'wb').write(body)
        print('Exported %d files to %s' % (len(latest), a.export))

    if a.salvage:
        out = [data[:12 + len(hdr_bytes)]]
        prev = sha(hdr_bytes)
        for n, (r, m, body) in enumerate(good):
            import secrets
            ivm, ivd = secrets.token_bytes(12), secrets.token_bytes(12)
            mct = g.encrypt(ivm, json.dumps(m, separators=(',', ':')).encode(), aad(n, prev, 77))
            dct = g.encrypt(ivd, body, aad(n, prev, 68))
            rec = u32(n) + prev + ivm + u32(len(mct)) + mct + ivd + dct
            out.append(u32(len(rec)) + rec)
            prev = sha(rec)
        open(a.salvage, 'wb').write(b''.join(out))
        print('Wrote %s with %d records re-chained (same passphrase). Open it in SHTF OS and keep the original.' % (a.salvage, len(good)))

main()
