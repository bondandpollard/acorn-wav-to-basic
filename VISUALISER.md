# From Sound to Software — Acorn cassette visualiser

**Version:** 0.2.0 — 13 December 2026  
**Project:** acorn-wav-to-basic  
**Status:** Implemented and locally accepted by the developer on Windows on 13 December 2026. Development regression, JavaScript reference and browser harness checks passed. Published on GitHub Pages on 13 December 2026; the developer confirmed hosted availability. Full hosted regression and acceptance testing has not been separately recorded.

## Purpose

Show how a real 1200-baud Acorn cassette recording becomes a tokenised program and then a readable BBC BASIC listing. The visualiser uses recorded decoder output rather than a fabricated bit stream. It illustrates accepted frames and validated blocks, not every failed carrier search or intermediate filter operation. The original Python decoder remains the reference implementation; the browser has a JavaScript port of the same processing stages, including independent CRC validation.

## Operation

**[Run From Sound to Software online](https://bondandpollard.github.io/acorn-wav-to-basic/web/)**

1. Use the online application above, or open `web/index.html` in a modern browser with `web/css/` and `web/js/` intact. No server or installation is required for ordinary local use, subject to browser policy.
2. Explore the built-in Asteroid sample. Play animates the sync frame and first eight payload frames (or fewer for a short block) of each cassette block, followed by the validated blocks and recovered BASIC lines. Pause, step forwards/backwards, change speed, reset, or use the position slider and stage buttons. Playback timing is educational, not the real tape speed.
3. Select a cassette block and any of its decoded bytes to inspect the serial frame. Start and stop bits surround eight data bits in transmission order (least significant first); the conventional byte is shown most significant bit first. The nominal frequencies are 1,200 Hz for a zero and 2,400 Hz for a one.
4. In the BASIC stage, select an emitted token or character to see its actual byte(s), binary and hexadecimal values and the frame for its first byte. The original 1985 Asteroid program begins with `10 REM ASTEROID STORM`; the byte `&F4` expands to `REM`. The associated payload waveform is an actual excerpt of the original recording.
5. Complete playback (or move the slider to its end) to download the entire recovered BASIC listing. The download uses Latin-1 and LF, matching the Python output.
6. Select **Load WAV file** to decode a new recording directly. This clears the previous trace, audio, listing and download state immediately. A failed WAV decode leaves an empty state and an error, never the previous listing. **Clear recording** removes the active recording; **Reset playback** restarts the active trace. Alternatively, generate a JSON trace with `--trace` as shown in the README and open it in the browser. An invalid trace is rejected without replacing the active trace. The browser checks structural consistency, not independent authenticity of the trace or its CRC flags. Input trace size is limited to 30 MiB in the interface.
7. After successfully decoding a WAV, listen to that recording with the browser audio player. Audio playback is independent of the animation and not automatically synchronised. The built-in sample and imported JSON traces do not include the full original WAV recording.

The Python command-line decoder validates the complete recording before creating output; input and output paths must differ and existing output files are not overwritten. A write error can leave earlier outputs from the same invocation in place; the CLI does not promise atomic multi-file output. Use `trace/` for local outputs (ignored by Git).

## Trace format (schema version 1)

The trace is UTF-8 JSON. It is an optional visualisation artefact, not an alternative cassette or emulator format.

| Field | Meaning |
|---|---|
| `schema_version` | Trace schema identifier, currently 1. |
| `decoder_version` | Decoder identifier: Python version or `browser-0.2.0` for direct browser conversion. |
| `recording` | Input leaf filename, sample rate in Hz, first-channel sample count and waveform scale (1000). No absolute input path is recorded. |
| `blocks` | Ordered list of accepted and validated cassette blocks. |
| `program.bytes` | Reassembled tokenised BBC BASIC byte values, including the final end marker. |
| `program.lines` | Stored line number, program byte offset, record length, emitted source line and ordered emitted segments. |
| `program.listing` | Complete recovered listing, including LF line endings. |

Each block contains `number`, `name`, `load`, `execute`, `flags`, `raw_bytes`, `payload_offset`, `payload_length`, `program_offset`, `header_crc_valid`, `data_crc_valid`, `frame_boundaries`, `waveform` and `payload_waveform`. Offsets are zero-based; the raw byte list begins with the sync byte. `program_offset` identifies the position of the block's payload in the assembled program. Only the indicated header and payload CRCs are validated; raw bytes beyond the data CRC, if present, are not part of the validated payload.

Each decoded serial frame has eleven sample boundaries delimiting ten bit intervals, recorded from the filtered signal's zero crossings. These are integer sample positions approximating the crossing locations, not interpolated analogue timestamps. The first eight raw-frame waveform excerpt and first eight payload-frame waveform excerpt contain original first-channel PCM samples normalised to the recording peak and rounded to a scale of ±1000. Short blocks/excerpts use the available number of frames. When a selected frame is outside either excerpt, only real decoded timing and bit classifications are shown; the browser does not invent a replacement waveform. The 1,200/2,400 Hz labels are nominal classifications inferred from the decoded bits, not measured instantaneous frequencies.

A BASIC segment has `offset`, `length`, `kind` (`character`, `token` or `line_reference`) and `text`. Offsets address `program.bytes`, including stored line headers; line number and spacing are rendered from the line record. A token is a single byte; an encoded line reference consumes four bytes. The visualiser maps a segment to the block and frame containing its first byte. This makes the connection from binary to BASIC inspectable even when a line or reference spans cassette blocks.

## Implementation

- `wav_to_basic.py`: optional trace collection within the existing frame decoder and detokeniser. The return values of `recover(path)` and the default CLI output remain unchanged.
- `web/index.html`: layout, controls and explanatory labels.
- `web/css/visualiser.css`: responsive dark theme, staggered bit reveal, line reveal and reduced-motion support.
- `web/js/wav-decoder.js`: independent JavaScript port of PCM reading, order-2 Butterworth band-pass design and forward/backward filtering, serial decoding, CRC validation, block assembly and BASIC detokenisation. It produces schema-1 trace data. Browser input is limited to 32 MiB, 16 million sample frames and PCM sample rates from 22,050 to 192,000 Hz. Processing is synchronous after asynchronous file loading; large recordings may temporarily block the interface.
- `web/js/visualiser.js`: trace validation, playback state, actual waveform rendering, byte/token inspection, local import and downloads.
- `web/js/sample-trace.js`: generated trace from `asteroid_iab.wav`, wrapped as a JavaScript assignment to permit local loading without a fetch request. The source recording remains in the BBC BASIC archive.

To regenerate the sample, generate a trace from the original Asteroid recording with the decoder and wrap its JSON as `window.ASTEROID_TRACE = <JSON>;` in `web/js/sample-trace.js`. Do not hand-edit the sample's decoded values. Retain the copyright of the original program and include only recordings that may be redistributed. The source code and original project documentation use the repository's MIT licence; the sample derives from Ian Bond's original Asteroid program.

## Verification — 13 December 2026

The original decoder and test source were checked against the GitHub blob hashes before instrumentation. In the development environment (Linux, Python 3.13, NumPy 2.3.5, SciPy 1.17.0), all 18 decoder tests passed with `ASTEROID_WAV` set to the original recording, including the original 14 tests and four trace-specific tests. Both previously recorded SHA-256 hashes match. The trace itself contains nine blocks, 18 successful CRC checks, 2,236 program bytes and 78 stored BASIC lines. Trace and non-trace recovery outputs match exactly. Rejected recordings do not produce a trace; existing output files are protected.

Run the decoder suite from the repository root as described in the README. To run the independent browser harness, install the test dependencies once:

```sh
python -m pip install playwright
python -m playwright install chromium
python test/visualiser_browser.py
```

An existing Chromium executable can be selected through the `CHROMIUM_PATH` environment variable. Six check groups passed in the development Chromium environment:

- Real sample summary, actual waveform and framed sync byte.
- Play, Pause, Step, Previous, speed and Reset.
- Block selection, CRC status and arbitrary byte inspection.
- Token-to-frame mapping, progressive source and SHA-256 of the browser download.
- Trace import, malformed-trace rejection and retention, direct WAV decoding of two different synthetic recordings, source replacement, invalid WAV rejection with no stale source, clear and reload.
- Mobile-width layout and absence of uncaught browser errors.

The harness loads the exact HTML, CSS and JavaScript contents into Chromium in dependency order. Local-file navigation is blocked by administrator policy in the development environment. The harness does not establish actual file URL or deployed URL loading, audio output quality, cross-browser compatibility or educational effectiveness.

### Direct WAV reference checks

Run `python test/wav_decoder_reference.py` with Node.js on PATH. The JavaScript decoder matched Python's complete program bytes, BASIC source and token mappings for four synthetic recordings (22,050, 44,100, 48,000 and 96,000 Hz) and the original Asteroid recording. Header and data CRC corruption were independently rejected. All 18 Python tests passed again with Asteroid supplied, and all six revised browser check groups passed. Set `ASTEROID_WAV`, `STARWARS_WAV` or `COCKPIT_WAV` to the corresponding original recordings to extend comparisons. Star Wars and Cockpit were not available for these JavaScript development comparisons; independent byte-for-byte comparison of those recordings remains unrecorded. The developer reported successful Python Star Wars recovery (22 blocks, 44 CRCs, 5,541 bytes, 323 lines) and 16 passing Windows tests with two optional skips (0.180 s) before the direct-WAV enhancement.

### Developer acceptance — Windows, 13 December 2026

The developer opened the original visualiser locally and reported successful regression testing and conversion. During acceptance, selecting a new WAV for audio playback exposed a mismatch: the old Asteroid trace remained active. The revised implementation introduced direct JavaScript WAV decoding, clears the previous conversion when a new recording is selected, and retains independent audio playback. After testing the revised application, the developer accepted it for release. This records overall manual acceptance, not a separate instrumented test result for every control or a new automated comparison of the original Star Wars and Cockpit recordings. The Windows Python test count and timing above refer to the earlier run; no fresh Windows regression timing was supplied for the revised browser files.

## Acceptance checklist

- [x] Preserve the original Python conversion and its historical regression results.
- [x] Generate and verify a real Asteroid trace, including waveform-to-frame and token mappings.
- [x] Implement the browser playback, inspector and import/export interface.
- [x] Pass the decoder and browser harness tests described above.
- [x] Open `web/index.html` on the developer's PC and complete overall local acceptance of the revised direct-WAV application.
- [x] Correct successive WAV selection so the prior trace, audio, listing and download state are replaced.
- [x] Preserve independent cassette audio playback.
- [x] Generate a fresh Python trace from the original Star Wars recording (developer-reported conversion).
- [ ] Record independent JavaScript/Python comparisons for Star Wars and Cockpit if required.
- [x] Commit accepted changes and publish the application on GitHub Pages (successful deployment).
- [x] Confirm that the hosted application is accessible (developer-reported).
- [ ] Record separate full hosted regression and acceptance results, if required.
- [x] Update the BBC BASIC archive README and Markdown recovery guide with the released converter and visualiser references.

## Related documentation and future development

The [BBC BASIC archive](https://github.com/bondandpollard/bbc-basic) and its Markdown [Acorn Software Recovery and Preservation guide](https://github.com/bondandpollard/bbc-basic/blob/main/RECOVERY.md) remain the central references for the broader tape recovery workflow. The browser decoder and visualiser may be reused in the planned [Acorn Converter](https://github.com/bondandpollard/acorn-converter). Website integration is deferred until the full conversion application is developed; no separate website article is planned for this release.

Continuous waveform/audio synchronisation, full recording waveform storage, advanced audio recovery and the other Acorn Converter routes remain outside this release.
