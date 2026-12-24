# shtfvault-check

Checks and recovers `.shtfvault` files without opening them in SHTF OS.

The tool never modifies the vault you give it and refuses to overwrite any output file.

## Requirements

- Python 3
- `pip3 install cryptography` (only needed for `--pass`)

## Usage

```
python3 shtfvault-check.py VAULT
python3 shtfvault-check.py VAULT --truncate OUT
python3 shtfvault-check.py VAULT --repair OUT
python3 shtfvault-check.py VAULT --pass
python3 shtfvault-check.py VAULT --pass --salvage OUT
python3 shtfvault-check.py VAULT --pass --export DIR
```

| Mode | Needs passphrase | What it does |
|---|---|---|
| `VAULT` | No | Reads the file and checks the hash chain. Reports the record count and the first break, if any. |
| `--truncate OUT` | No | Writes a copy that keeps only the records proven intact before the first break. |
| `--repair OUT` | No | Rebuilds lost or changed 512-byte sectors from the repair data that SHTF OS writes at the end of the vault, and writes the repaired vault (without the repair record; the next save in SHTF OS adds it again). Copy a vault off a failing disk with GNU `ddrescue` first, so unreadable sectors become zeros. |
| `--pass` | Yes | Decrypts every record, checking its authentication tag and SHA-256. |
| `--pass --salvage OUT` | Yes | Writes a new vault, re-chained, from every record that authenticates. Same passphrase. |
| `--pass --export DIR` | Yes | Writes the newest good version of each file to `DIR`. |

The passphrase is entered at a hidden prompt. It is never taken from the command line.

## Example output

```
File        vault.shtfvault (17283863 bytes)
Repair data present, no damaged sectors
Header      created 2026-12-14T15:54:48.071Z  id e5a5260cefc71bd2  iterations 600000
Records     147 readable
Chain       OK, every record links to the one before
```

With `--pass`:

```
Authentication: 147 of 147 records are intact.
  Every record decrypts and matches its recorded SHA-256.
```

## If a vault will not open

SHTF OS reports `Hash chain broken at record N` when the bytes it received do not match the chain. That can mean the file is damaged, or that it was read badly from the disk or USB drive.

1. Copy the vault and work on the copy.
2. Run the tool on the copy with no options.
3. If it reports damaged sectors that can all be rebuilt, run `--repair OUT` and open the new file in SHTF OS.
4. If the chain is intact, copy the file again from its source and retry in SHTF OS.
5. If it breaks, run `--pass` to see how many records still authenticate.
6. Run `--pass --salvage OUT` and open the new file in SHTF OS.

## Vault format

```
"SHTFVLT1" | u32 hlen | header JSON | { u32 rlen | record }*
record = u32 seq | 32B prev | 12B ivM | u32 mlen | metaCt | 12B ivD | dataCt
```

- `prev` of record 0 is the SHA-256 of the header bytes. `prev` of record n is the SHA-256 of record n-1.
- Encryption is AES-256-GCM. The associated data is `u32 seq | prev | role byte` (77 for metadata, 68 for data).
- The key comes from PBKDF2-SHA256 over the NFKC-normalised passphrase, with the salt and iteration count from the header.
- A record whose `ivD` is the text `SHTF-PARITY1` is repair data: its data field is not encrypted and holds Reed-Solomon parity and CRC-32 values for the 512-byte sectors before it. Its layout is described at the top of `src/vault.js`. `--pass` does not count it, and `--salvage` and `--export` leave it out.
