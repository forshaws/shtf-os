#!/usr/bin/env python3
# SHTF OS — © 2026 Scot D Forshaw. SPDX-License-Identifier: Apache-2.0
"""Rebuild the Chinese telegraph code tables in src/lib-ctc.js from the Unicode Han Database.

    python3 tools/ctc-table.py Unihan_OtherMappings.txt

The file is in Unihan.zip (https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip). Fields used: kMainlandTelegraph and
kTaiwanTelegraph. Each book is one string: the characters in code order from 0001, as differences between neighbouring
code points. The books run in radical and stroke order, as Unicode mostly does, so the differences are small.

Numbers are written with 88 printable ASCII characters: below 28 in one, below 28 + 14 * 88 in two, the rest in three.
0, n     n + 1 codes with no character
1, n     n + 1 codes with the same character as the mainland book (Taiwan book only)
other    code point = previous one + d, where the number is 2d + 2 for d >= 0 and -2d + 1 for d < 0
"""
import pathlib, re, sys

DIGITS = ''.join(chr(c) for c in range(33, 127) if chr(c) not in '\\\'`"<$')
ONE, TWO = 28, 14
LIB = pathlib.Path(__file__).resolve().parent.parent / 'src/lib-ctc.js'

def number(n):
    B = len(DIGITS)
    if n < ONE: return DIGITS[n]
    n -= ONE
    if n < TWO * B: return DIGITS[ONE + n // B] + DIGITS[n % B]
    n -= TWO * B
    assert n < (B - ONE - TWO) * B * B
    return DIGITS[ONE + TWO + n // B // B] + DIGITS[n // B % B] + DIGITS[n % B]

def pack(book, base):
    out, prev, code, last = '', 0x4E00, 1, max(book)
    while code <= last:
        kind = lambda c: 0 if c not in book else 1 if book[c] == base.get(c) else 2
        k, run = kind(code), 1
        if k < 2:
            while code + run <= last and kind(code + run) == k: run += 1
            out += number(k) + number(run - 1)
            if k: prev = book[code + run - 1]
        else:
            d = book[code] - prev; prev = book[code]; out += number(2 * d + 2 if d >= 0 else -2 * d + 1)
        code += run
    return out

def main():
    books = {'kMainlandTelegraph': {}, 'kTaiwanTelegraph': {}}
    for line in open(sys.argv[1], encoding='utf-8'):
        f = line.rstrip('\n').split('\t')
        if len(f) == 3 and f[1] in books:
            for code in f[2].split(): books[f[1]][int(code)] = int(f[0][2:], 16)
    mainland, taiwan = books.values()
    src = LIB.read_text(encoding='utf-8')
    for name, text in (('MAINLAND', pack(mainland, {})), ('TAIWAN', pack(taiwan, mainland))):
        src, n = re.subn(rf"const {name} = '[^']*';", lambda _: f"const {name} = '{text}';", src); assert n == 1
        print(name, len(text), 'bytes')
    LIB.write_text(src, encoding='utf-8')

main()
