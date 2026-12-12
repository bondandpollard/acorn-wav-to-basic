# Acorn WAV to BASIC

A Python command-line utility that recovers tokenised BBC BASIC programs directly from Acorn cassette WAV recordings, without an intermediate UEF file or emulator.

Developed in December 2026 by Bond & Pollard Ltd using AI-assisted software engineering. The first successful recovery was Ian Bond's 1985 Asteroid game. The recovered listing was subsequently run successfully in an Acorn emulator by the author.

## Installation

Install Python 3.10 or later, then clone or download this repository. From its root directory:

```sh
python -m pip install -r requirements.txt
```

No Acorn emulator or existing cassette conversion software is required for decoding.

## Usage

```sh
python wav_to_basic.py asteroid_iab.wav -o asteroid_recovered.bas
```

The input WAV can be anywhere on your computer. Quote paths containing spaces. If `-o` is omitted, the output is created beside the WAV with a `.bas` extension. To retain the original tokenised binary as well:

```sh
python wav_to_basic.py asteroid_iab.wav -o asteroid_recovered.bas --binary asteroid_tokenised.bin
```

Existing files are not overwritten. The utility validates the complete recording before writing the recovered listing. A non-zero exit status indicates failure.

## How it works

1. Read PCM WAV samples and apply a band-pass filter.
2. Classify zero-crossing intervals to distinguish the 1,200 Hz and 2,400 Hz cassette tones.
3. Decode asynchronous serial frames and locate cassette block headers after carrier tones.
4. Check the header and data CRC-16 values for every block.
5. Reassemble the sequential blocks, checking the filename, addresses and final-block flag.
6. Expand classic BBC BASIC tokens and encoded line-number references into a text listing, checking the stored line structure and end marker.

## Initial release — v0.1.0

The first real recording tested was `asteroid_iab.wav`, recovered from the author's original cassette:

| Check | Result |
| --- | --- |
| Internal filename | ASTEROID |
| Load address | &FFFF0E00 |
| Execution address | &FFFF8023 |
| Cassette blocks | 9 |
| Header and data CRC checks | 18/18 passed |
| Tokenised program | 2,236 bytes |
| BASIC listing | 78 lines |
| Emulator acceptance | Passed (author-confirmed, original recovered listing) |

The reusable version produces exactly the same binary and text as the original experimental decoder. The author also successfully converted the original Star Wars WAV recording; its output has not yet been incorporated into the automated historical-recording regression tests. The utility supports uncompressed 8-bit or 16-bit PCM WAV, mono or stereo (first channel), at sample rates of 22,050 Hz or higher. The real-world acceptance test used a 44,100 Hz, 8-bit mono recording; a 48,000 Hz, 16-bit synthetic recording also passed. Other formats, noisy or damaged tapes, recordings containing more than one file, non-BASIC data and later BASIC dialects are not validated by this release. This is a strict decoder, not an audio repair or general-purpose cassette recovery tool. CRC checks establish recovered block integrity, not BASIC program semantics.

## Regression tests

```sh
python -m unittest discover -s test -v
```

The test suite checks block parsing, CRC rejection, incomplete recordings, BASIC token expansion, synthetic audio and protection against overwriting files. It includes an optional real-recording regression test using the original Asteroid WAV. The recording is not duplicated in this repository; obtain [asteroid_iab.wav](https://github.com/bondandpollard/bbc-basic/blob/main/wav/asteroid_iab.wav) from the [BBC BASIC archive](https://github.com/bondandpollard/bbc-basic).

In Git Bash (adjust the path):

```sh
ASTEROID_WAV="/path/to/asteroid_iab.wav" python -m unittest discover -s test -v
```

In PowerShell:

```powershell
$env:ASTEROID_WAV = "C:\path\to\asteroid_iab.wav"
python -m unittest discover -s test -v
```

With the original WAV provided, all 14 tests passed, including SHA-256 verification of the complete recovered BASIC text and binary. Without it, 13 tests run and the real-recording test is skipped.

## Related projects

- [BBC BASIC archive](https://github.com/bondandpollard/bbc-basic) — original software and recordings.
- [Acorn Software Recovery and Preservation](https://github.com/bondandpollard/bbc-basic/blob/main/RECOVERY.md) — established WAV–UEF–BASIC method and direct conversion instructions.
- [Asteroid](https://github.com/bondandpollard/asteroid) — original BASIC listing and faithful browser restoration.
- [Acorn Tape Reader](https://github.com/bondandpollard/acorn-tape-reader) — existing cassette recovery utility, independently developed by Dominic Ford (GPL v3).
- [acorn-wav-to-uef](https://github.com/bondandpollard/acorn-wav-to-uef) — working installation of Acorn Tape Reader and illustrated guide.
- [acorn-uef-to-wav](https://github.com/bondandpollard/acorn-uef-to-wav) — FreeUEF, a third-party UEF-to-audio utility.

## Licence

Copyright (c) 2026 Bond & Pollard Ltd.

Released under the MIT Licence. See [LICENSE](LICENSE) for details. The utility does not grant rights over the contents of recordings supplied to it.
