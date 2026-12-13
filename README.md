# Acorn WAV to BASIC

A Python command-line utility and browser application that recover tokenised BBC BASIC programs directly from Acorn cassette WAV recordings, without an intermediate UEF file or emulator.

Developed in December 2026 by Bond & Pollard Ltd using AI-assisted software engineering. The first successful recovery was Ian Bond's 1985 Asteroid game. The recovered listing was subsequently run successfully in an Acorn emulator by the author.

## From Sound to Software — v0.2.0

**[Run From Sound to Software online](https://bondandpollard.github.io/acorn-wav-to-basic/web/)**

An interactive browser application decodes supported WAV recordings locally and replays the actual cassette-decoding trace, from PCM waveform and serial bits to validated blocks and recovered BBC BASIC source. Use the online application above, or open [web/index.html](web/index.html) locally, keeping its CSS and JavaScript files together. The built-in sample was generated from the original Asteroid WAV; it needs no Python installation or audio file to explore. The revised direct-WAV application was accepted by the developer on Windows on 13 December 2026. GitHub Pages deployment succeeded on 13 December 2026 and the developer confirmed that the hosted application was accessible. Full hosted regression and acceptance testing has not been separately recorded.

Select **Load WAV file** to decode a new recording. The previous conversion is cleared immediately, and playback is enabled only after successful validation. Use Play, Pause, Step, Previous, Reset playback, the speed selector and stage buttons. Inspect any decoded cassette byte or BASIC token and download the complete recovered source after playback. Clear recording removes the current program and audio; Reset playback restarts the current recording. The audio player lets the user hear the selected recording separately from the slowed visual replay. No files are sent to a server.

The browser decoder supports the initial single-file 1200-baud BBC BASIC scope, with 8/16-bit PCM, one or two channels (first channel), 22,050–192,000 Hz, up to 32 MiB and 16 million sample frames. Python remains available for command-line conversion and as the regression reference.

Alternatively generate a trace from another supported recording using the Python decoder, for example from the repository root in Git Bash:

```sh
mkdir -p trace
python wav_to_basic.py wav/starwars_iab.wav -o trace/starwars_recovered.bas --trace trace/starwars.json
```

Open `trace/starwars.json` with the browser's **Open JSON trace** control. As with other outputs, the decoder refuses to overwrite an existing trace file. See [VISUALISER.md](VISUALISER.md) for the trace format, implementation and testing. The Python decoder and its file-format restrictions remain unchanged.

## Python installation (optional for command-line use)

The browser application needs no Python installation. For the command-line converter, install Python 3.10 or later, then clone or download this repository. From its root directory:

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

The reusable version produces exactly the same binary and text as the original experimental decoder. The author also successfully converted the original Star Wars WAV recording; its output has not yet been incorporated into the automated historical-recording regression tests. The Python utility supports uncompressed 8-bit or 16-bit PCM WAV, mono or stereo (first channel), at sample rates of 22,050 Hz or higher. The real-world acceptance test used a 44,100 Hz, 8-bit mono recording; a 48,000 Hz, 16-bit synthetic recording also passed. Other formats, noisy or damaged tapes, recordings containing more than one file, non-BASIC data and later BASIC dialects are not validated by this release. This is a strict decoder, not an audio repair or general-purpose cassette recovery tool. CRC checks establish recovered block integrity, not BASIC program semantics.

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

The original v0.1.0 suite comprised 14 tests, including SHA-256 verification of the complete recovered BASIC text and binary. Version 0.2.0 adds four trace tests. With the original Asteroid WAV provided, all 18 tests passed in the development environment on 13 December 2026, including both real-recording tests; without it, 16 tests run and two are skipped. The developer also reported 16 passing Windows tests and two optional skips (0.180 s) before the direct-WAV browser enhancement, successful local playback of the original visualiser and Python recovery of Star Wars (22 blocks, 44 CRCs, 5,541 bytes, 323 lines). Following the correction to WAV loading and recording replacement, the developer accepted the revised direct-WAV browser application on Windows on 13 December 2026. The JavaScript reference comparisons and six browser check groups passed in the development environment; see [VISUALISER.md](VISUALISER.md) for instructions, results and remaining verification limits.

| Original recording | Cassette blocks | CRC checks passed | Tokenised bytes | BASIC lines |
| --- | ---: | ---: | ---: | ---: |
| Asteroid | 9 | 18 | 2,236 | 78 |
| Star Wars | 22 | 44 | 5,541 | 323 |

These figures are recorded Python recovery results. Asteroid also passed the automated JavaScript/Python comparison. No separate byte-for-byte JavaScript comparison of Star Wars or Cockpit has been recorded.

## Recovery guide and related projects

For the complete Acorn tape recovery workflow, including UEF conversion and use of recovered software in emulators or on original hardware, start with the [BBC BASIC archive](https://github.com/bondandpollard/bbc-basic) and its Markdown [Acorn Software Recovery and Preservation guide](https://github.com/bondandpollard/bbc-basic/blob/main/RECOVERY.md). This project provides the direct WAV-to-BASIC route and its educational visualisation. The planned [Acorn Converter](https://github.com/bondandpollard/acorn-converter) will cover the remaining conversion directions; integration into the Bond & Pollard website is deferred until that wider application is developed.

- [Asteroid](https://github.com/bondandpollard/asteroid) — original BASIC listing and faithful browser restoration.
- [Acorn Tape Reader](https://github.com/bondandpollard/acorn-tape-reader) — existing cassette recovery utility, independently developed by Dominic Ford (GPL v3).
- [acorn-wav-to-uef](https://github.com/bondandpollard/acorn-wav-to-uef) — working installation of Acorn Tape Reader for WAV-to-UEF conversion.
- [acorn-uef-to-wav](https://github.com/bondandpollard/acorn-uef-to-wav) — FreeUEF, a third-party UEF-to-audio utility.

## Licence

Copyright (c) 2026 Bond & Pollard Ltd.

Released under the MIT Licence. See [LICENSE](LICENSE) for details. The utility does not grant rights over the contents of recordings supplied to it.
