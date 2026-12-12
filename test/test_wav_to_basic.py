import binascii
import hashlib
import os
from pathlib import Path
import struct
import tempfile
import unittest
import wave

import numpy as np

from wav_to_basic import (Block, DecodeError, TOKENS, assemble, detokenise,
                          parse_block, recover, main)


def crc(data):
    return binascii.crc_hqx(data, 0).to_bytes(2, 'big')


def cassette_block(data, name=b'TEST', number=0, flags=0x80):
    header = name + b'\0' + struct.pack('<IIHHBI', 0xffff0e00, 0xffff8023,
                                      number, len(data), flags, 0)
    return b'*' + header + crc(header) + data + crc(data)


PROGRAM = bytes([13, 0, 10, 8, 0xf1, 32, 34, 34, 13, 255])


def write_wav(path, raw, rate=44100, width=1):
    # Clean synthesized cassette signal: leader, start/data/stop, trailing carrier.
    bits = [1]*240
    for b in raw:
        bits.extend([0] + [(b >> i) & 1 for i in range(8)] + [1, 1])
    bits.extend([1]*240)
    t = np.arange(round(len(bits)*rate/1200)) / rate
    bit = np.minimum((t*1200).astype(int), len(bits)-1)
    # Every bit contains an integer number of cycles, so phase is continuous.
    signal = np.sin(2*np.pi*(t*1200-bit)*(1+np.asarray(bits)[bit])+0.2)
    data = (128+100*signal).astype(np.uint8) if width == 1 else (25000*signal).astype('<i2')
    with wave.open(str(path), 'wb') as w:
        w.setparams((1, width, rate, len(data), 'NONE', 'not compressed'))
        w.writeframes(data.tobytes())


class DecoderTests(unittest.TestCase):
    def test_token_table(self):
        self.assertEqual(len(TOKENS), 128)
        self.assertEqual(TOKENS[0xf1-128], 'PRINT')
        self.assertEqual(TOKENS[0xf4-128], 'REM')

    def test_parse_header_and_data(self):
        block = parse_block(cassette_block(PROGRAM))
        self.assertEqual(block, Block('TEST', 0xffff0e00, 0xffff8023, 0, 0x80, PROGRAM))

    def test_bad_header_crc(self):
        raw = bytearray(cassette_block(PROGRAM)); raw[6] ^= 1
        with self.assertRaisesRegex(DecodeError, 'header CRC'):
            parse_block(raw)

    def test_bad_data_crc(self):
        raw = bytearray(cassette_block(PROGRAM)); raw[-3] ^= 1
        with self.assertRaisesRegex(DecodeError, 'data CRC'):
            parse_block(raw)

    def test_truncated_block(self):
        with self.assertRaisesRegex(DecodeError, 'truncated'):
            parse_block(cassette_block(PROGRAM)[:-3])

    def test_assemble(self):
        a = parse_block(cassette_block(PROGRAM[:4], flags=0))
        b = parse_block(cassette_block(PROGRAM[4:], number=1))
        self.assertEqual(assemble([a,b]), PROGRAM)

    def test_missing_block(self):
        with self.assertRaisesRegex(DecodeError, 'Expected block'):
            assemble([parse_block(cassette_block(PROGRAM, number=1))])

    def test_missing_final_flag(self):
        with self.assertRaisesRegex(DecodeError, 'final block'):
            assemble([parse_block(cassette_block(PROGRAM, flags=0))])

    def test_detokenise(self):
        self.assertEqual(detokenise(PROGRAM), '10 PRINT ""\n')

    def test_missing_end_marker(self):
        with self.assertRaises(DecodeError):
            detokenise(PROGRAM[:-2])

    def test_synthetic_wav(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/'test.wav'
            write_wav(p, cassette_block(PROGRAM))
            self.assertEqual(recover(p)[1:], (PROGRAM, '10 PRINT ""\n'))

    def test_synthetic_16bit_wav(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/'test.wav'
            write_wav(p, cassette_block(PROGRAM), rate=48000, width=2)
            self.assertEqual(recover(p)[1], PROGRAM)

    def test_cli_does_not_overwrite(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/'test.wav'; out = p.with_suffix('.bas')
            out.write_text('keep me')
            self.assertEqual(main([str(p)]), 1)
            self.assertEqual(out.read_text(), 'keep me')

    @unittest.skipUnless(os.environ.get('ASTEROID_WAV'), 'Set ASTEROID_WAV to the original archived recording')
    def test_original_asteroid(self):
        blocks, binary, listing = recover(Path(os.environ['ASTEROID_WAV']))
        self.assertEqual((blocks[0].name, len(blocks), len(binary), len(listing.splitlines())),
                         ('ASTEROID', 9, 2236, 78))
        self.assertEqual(hashlib.sha256(binary).hexdigest(),
                         '39272cbc95582d0c8da70b32c088beeca0a69573eba9b0979ff345734c1e74cb')
        self.assertEqual(hashlib.sha256(listing.encode('latin-1')).hexdigest(),
                         'fda088ef16b0c6d6633b5ba65e1878716f871e23802aeeba0e10973f915c12c1')


if __name__ == '__main__':
    unittest.main()
