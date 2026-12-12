#!/usr/bin/env python3
"""Recover a single BBC BASIC program from Acorn 1200-baud cassette audio."""
import argparse
import binascii
from dataclasses import dataclass
from pathlib import Path
import struct
import sys
import wave

import numpy as np
from scipy.signal import butter, sosfiltfilt

VERSION = '0.1.0'
TOKENS = ('AND DIV EOR MOD OR ERROR LINE OFF STEP SPC TAB( ELSE THEN '
          'LINE_NUMBER OPENIN PTR PAGE TIME LOMEM HIMEM ABS ACS ADVAL ASC ASN '
          'ATN BGET COS COUNT DEG ERL ERR EVAL EXP EXT FALSE FN GET INKEY '
          'INSTR( INT LEN LN LOG NOT OPENUP OPENOUT PI POINT( POS RAD RND SGN '
          'SIN SQR TAN TO TRUE USR VAL VPOS CHR$ GET$ INKEY$ LEFT$( MID$( '
          'RIGHT$( STR$ STRING$( EOF AUTO DELETE LOAD LIST NEW OLD RENUMBER '
          'SAVE EDIT PTR PAGE TIME LOMEM HIMEM SOUND BPUT CALL CHAIN CLEAR '
          'CLOSE CLG CLS DATA DEF DIM DRAW END ENDPROC ENVELOPE FOR GOSUB '
          'GOTO GCOL IF INPUT LET LOCAL MODE MOVE NEXT ON VDU PLOT PRINT PROC '
          'READ REM REPEAT REPORT RESTORE RETURN RUN STOP COLOUR TRACE UNTIL '
          'WIDTH OSCLI').split()


class DecodeError(ValueError):
    """The recording or program did not pass validation."""


@dataclass(frozen=True)
class Block:
    name: str
    load: int
    execute: int
    number: int
    flags: int
    data: bytes


def read_wav(path):
    """Read uncompressed mono or stereo 8/16-bit PCM WAV; use first channel."""
    with wave.open(str(path), 'rb') as wav:
        rate = wav.getframerate()
        width = wav.getsampwidth()
        channels = wav.getnchannels()
        if width not in (1, 2) or channels not in (1, 2) or rate < 22050:
            raise DecodeError('Use 8- or 16-bit PCM, mono or stereo, at 22,050 Hz or higher.')
        samples = np.frombuffer(wav.readframes(wav.getnframes()),
                                dtype=np.uint8 if width == 1 else '<i2')
    x = samples.reshape(-1, channels)[:, 0].astype(float)
    if width == 1:
        x -= 128
    if len(x) < rate // 10:
        raise DecodeError('Recording is too short.')
    return x, rate


def decode_frames(x, rate):
    """Yield byte sequences following carrier tone, using half-cycle lengths."""
    filtered = sosfiltfilt(butter(2, [650, 3500], btype='bandpass',
                                  fs=rate, output='sos'), x)
    crossings = np.flatnonzero(np.diff(filtered > 0))
    # Scale the thresholds of the original 44.1 kHz Asteroid decoder.
    d = np.diff(crossings) * (44100 / rate)
    k = np.where(d < 5, -1, np.where(d < 14, 1, np.where(d < 25, 0, -1)))

    def read_byte(j):
        bits = []
        for _ in range(10):
            if j >= len(k):
                return None
            value = int(k[j])
            n = 4 if value == 1 else 2
            if value < 0 or j + n > len(k) or not np.all(k[j:j+n] == value):
                return None
            bits.append(value)
            j += n
        if bits[0] != 0 or bits[9] != 1:
            return None
        return sum(b << i for i, b in enumerate(bits[1:9])), j

    for i in np.flatnonzero((k[1:] == 0) & (k[:-1] == 1)) + 1:
        if i < 100 or not np.all(k[i-100:i] == 1):
            continue
        out = bytearray()
        j = i
        while j < len(k):
            result = read_byte(j)
            if result is None:
                break
            b, j = result
            out.append(b)
            start = j
            while j < len(k) and k[j] == 1 and j-start < 60:
                j += 1
            if j-start >= 60:
                break
        if out.startswith(b'*'):
            yield bytes(out)


def parse_block(raw):
    """Validate one cassette block, including its two CRC-16 checksums."""
    if not raw.startswith(b'*'):
        raise DecodeError('Missing cassette block sync byte.')
    end = raw.find(b'\x00', 1, 12)
    if end <= 1:
        raise DecodeError('Missing or invalid cassette filename.')
    try:
        name = raw[1:end].decode('ascii')
    except UnicodeDecodeError as exc:
        raise DecodeError('Non-ASCII cassette filename.') from exc
    offset = end + 1
    header_end = offset + 17
    if len(raw) < header_end + 2:
        raise DecodeError(f'{name}: truncated header.')
    load, execute, number, size, flags, _ = struct.unpack_from('<IIHHBI', raw, offset)
    if binascii.crc_hqx(raw[1:header_end], 0) != int.from_bytes(raw[header_end:header_end+2], 'big'):
        raise DecodeError(f'{name}: block {number}: header CRC mismatch.')
    start = header_end + 2
    end = start + size
    if not 1 <= size <= 256 or len(raw) < end + 2:
        raise DecodeError(f'{name}: block {number}: invalid size or truncated data.')
    data = raw[start:end]
    if binascii.crc_hqx(data, 0) != int.from_bytes(raw[end:end+2], 'big'):
        raise DecodeError(f'{name}: block {number}: data CRC mismatch.')
    return Block(name, load, execute, number, flags, data)


def assemble(blocks):
    """Accept only a complete, sequential single-file recording."""
    if not blocks:
        raise DecodeError('No valid Acorn cassette blocks found.')
    first = blocks[0]
    for i, block in enumerate(blocks):
        if (block.name, block.load, block.execute) != (first.name, first.load, first.execute):
            raise DecodeError('Multiple files or inconsistent cassette headers; split the recording first.')
        if block.number != i:
            raise DecodeError(f'Expected block {i}, found block {block.number}.')
        if bool(block.flags & 0x80) != (i == len(blocks)-1):
            raise DecodeError('Missing or unexpected final block flag.')
    return b''.join(block.data for block in blocks)


def detokenise(program):
    """Expand classic BBC BASIC tokens, validating the stored line format."""
    lines = []
    i = 0
    previous = -1
    while True:
        if program[i:] == b'\r\xff':
            return '\n'.join(lines) + ('\n' if lines else '')
        if i+4 > len(program) or program[i] != 13:
            raise DecodeError('Invalid BBC BASIC line header or missing end marker.')
        number = int.from_bytes(program[i+1:i+3], 'big')
        length = program[i+3]
        if number <= previous or number > 32767 or length < 4 or i+length > len(program):
            raise DecodeError('Invalid BBC BASIC line number or length.')
        previous = number
        s = program[i+4:i+length]
        i += length
        out = ''
        j = 0
        quoted = False
        literal = None
        while j < len(s):
            a = s[j]
            j += 1
            if a == 34:
                quoted = not quoted
            if a == 58 and literal == 'DATA' and not quoted:
                literal = None
            if a >= 128 and not quoted and literal is None:
                if a == 0x8d:
                    if j+3 > len(s):
                        raise DecodeError('Truncated encoded line reference.')
                    t = s[j] ^ 0x54
                    lo = (s[j+1] & 63) | ((t & 48) << 2)
                    hi = (s[j+2] & 63) | ((t & 12) << 4)
                    j += 3
                    out += str(hi*256+lo)
                else:
                    token = TOKENS[a-128]
                    out += token
                    if token in ('REM', 'DATA'):
                        literal = token
            else:
                out += chr(a)
        lines.append(str(number) + ('' if out.startswith(' ') else ' ') + out)


def recover(path):
    x, rate = read_wav(path)
    blocks = [parse_block(raw) for raw in decode_frames(x, rate)]
    program = assemble(blocks)
    return blocks, program, detokenise(program)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('wav', type=Path, help='input PCM WAV recording')
    parser.add_argument('-o', '--output', type=Path, help='BASIC output (default: input with .bas suffix)')
    parser.add_argument('--binary', type=Path, help='optionally save the original tokenised program')
    parser.add_argument('--version', action='version', version=VERSION)
    args = parser.parse_args(argv)
    output = args.output or args.wav.with_suffix('.bas')
    paths = [args.wav, output] + ([args.binary] if args.binary else [])
    if len({p.resolve() for p in paths}) != len(paths):
        parser.error('Input and output paths must be different.')
    try:
        # Never overwrite existing files; validate the full recording first.
        for p in paths[1:]:
            if p.exists():
                raise DecodeError(f'Output already exists: {p}')
        blocks, program, listing = recover(args.wav)
        with output.open('x', encoding='latin-1', newline='\n') as f:
            f.write(listing)
        if args.binary:
            with args.binary.open('xb') as f:
                f.write(program)
        first = blocks[0]
        print(f'File: {first.name}')
        print(f'Load: &{first.load:08X}; execution: &{first.execute:08X}')
        print(f'Blocks: {len(blocks)}; CRC checks passed: {2*len(blocks)}')
        print(f'Program: {len(program)} bytes, {len(listing.splitlines())} BASIC lines')
        print(f'Saved: {output}')
        if args.binary:
            print(f'Saved: {args.binary}')
    except (DecodeError, OSError, wave.Error, ValueError, EOFError) as exc:
        print(f'Error: {exc}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
