"""Compare the JavaScript WAV decoder with Python (requires Node.js on PATH)."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from wav_to_basic import recover
from test_wav_to_basic import cassette_block, write_wav, PROGRAM

JS = """
const fs=require('fs');
const decoder=require('./web/js/wav-decoder.js');
const b=fs.readFileSync(process.argv[1]);
try { const result=decoder.decode(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength),process.argv[1]); process.stdout.write(JSON.stringify(result)); }
catch(e){ console.error(e.message);process.exit(1); }
"""

def decode(path):
    return subprocess.run(['node','-e',JS,str(path)],cwd=ROOT,capture_output=True,text=True,encoding='utf-8')


def compare(path):
    trace={};recover(path,trace)
    result=decode(path);assert result.returncode==0,result.stderr
    actual=json.loads(result.stdout)
    assert actual['program']==trace['program'],path
    fields=['name','number','load','execute','flags','payload_offset','payload_length','program_offset','header_crc_valid','data_crc_valid','raw_bytes']
    assert [[b[k] for k in fields] for b in actual['blocks']]==[[b[k] for k in fields] for b in trace['blocks']],path
    print(f'PASS: {path.name}: {len(actual["blocks"])} blocks; program bytes, BASIC lines and token mappings match Python')


if __name__=='__main__':
    with tempfile.TemporaryDirectory() as d:
        for rate,width in [(22050,1),(44100,1),(48000,2),(96000,2)]:
            path=Path(d)/f'test-{rate}-{width}.wav';write_wav(path,cassette_block(PROGRAM),rate,width);compare(path)
        for name,index,message in [('bad-header',6,'header CRC'),('bad-data',-3,'data CRC')]:
            raw=bytearray(cassette_block(PROGRAM));raw[index]^=1
            path=Path(d)/(name+'.wav');write_wav(path,raw)
            r=decode(path);assert r.returncode!=0 and message in r.stderr,r.stderr
            print('PASS: '+name+' rejected')
    for key in ['ASTEROID_WAV','STARWARS_WAV','COCKPIT_WAV']:
        if os.environ.get(key):compare(Path(os.environ[key]))
        else:print('SKIP: '+key+' not set')
