"""Browser acceptance checks. Inject exact assets for offline test environments.
Requires Playwright and Chromium; CHROMIUM_PATH can specify a local executable.
This does not verify file:// or deployed URL navigation.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import sys

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'web'
sys.path.insert(0, str(ROOT))


def open_page(browser, width=1366, height=900):
    page = browser.new_page(viewport={'width': width, 'height': height}, accept_downloads=True)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    html = (WEB/'index.html').read_text(encoding='utf-8')
    html = re.sub(r'<script\b[^>]*>\s*</script>', '', html)
    html = re.sub(r'<link\b[^>]*rel="stylesheet"[^>]*>', '', html)
    page.set_content(html)
    page.add_style_tag(content=(WEB/'css/visualiser.css').read_text(encoding='utf-8'))
    for script in ('sample-trace.js','wav-decoder.js','visualiser.js'):
        page.add_script_tag(content=(WEB/'js'/script).read_text(encoding='utf-8'))
    return page, errors


def run(browser):
    page, errors = open_page(browser)
    expect(page.locator('#name')).to_have_text('ASTEROID')
    expect(page.locator('#blocks')).to_have_text('9')
    expect(page.locator('#crc')).to_have_text('18 / 18')
    expect(page.locator('#bytes')).to_have_text('2,236')
    expect(page.locator('#lines')).to_have_text('78')
    expect(page.locator('#bits .bit')).to_have_count(10)
    expect(page.locator('#hex')).to_have_text('&2A')
    expect(page.locator('#wave polyline')).to_have_count(1)
    expect(page.locator('#download')).to_be_disabled()
    print('PASS: sample metrics, real waveform and framed sync byte')

    page.locator('#next').click()
    expect(page.locator('#hex')).to_have_text('&0D')
    expect(page.locator('#position-label')).to_have_text('2 / 169')
    page.locator('#prev').click()
    expect(page.locator('#hex')).to_have_text('&2A')
    page.locator('#speed').select_option('130')
    page.locator('#play').click()
    expect(page.locator('#play')).to_have_text('Pause')
    page.wait_for_timeout(450)
    page.locator('#play').click()
    paused = page.locator('#position').input_value()
    assert int(paused) > 0
    page.wait_for_timeout(300)
    assert page.locator('#position').input_value() == paused
    page.locator('#reset').click()
    expect(page.locator('#hex')).to_have_text('&2A')
    print('PASS: play, pause, step, previous, speed, reset')

    page.locator('[data-stage=block]').click()
    expect(page.locator('#block-label')).to_have_text('1 / 9')
    expect(page.locator('#block-status')).to_contain_text('Header CRC passed')
    page.locator('#block-list button').nth(8).click()
    expect(page.locator('#block-status')).to_contain_text('Final block')
    page.locator('#raw-bytes button').nth(20).click()
    expect(page.locator('#wave-caption')).to_contain_text('No synthetic waveform')
    print('PASS: block selection, CRC status, arbitrary byte inspection')

    page.locator('[data-stage=basic]').click()
    expect(page.locator('#current-line')).to_have_text('10 REM ASTEROID STORM')
    expect(page.locator('#token-detail')).to_contain_text('11110100 → &F4 → "REM"')
    expect(page.locator('#wave polyline')).to_have_count(1)
    page.locator('#token-map button').nth(2).click()
    expect(page.locator('#token-detail')).to_contain_text('"A"')
    page.locator('#next').click()
    expect(page.locator('#source-count')).to_have_text('2 / 78 lines')
    page.locator('#position').evaluate('(e)=>{e.value=e.max;e.dispatchEvent(new Event("input"))}')
    expect(page.locator('#source-count')).to_have_text('78 / 78 lines')
    expect(page.locator('#download')).to_be_enabled()
    with page.expect_download() as download:
        page.locator('#download').click()
    assert hashlib.sha256(Path(download.value.path()).read_bytes()).hexdigest() == 'fda088ef16b0c6d6633b5ba65e1878716f871e23802aeeba0e10973f915c12c1'
    print('PASS: token-to-frame mapping, progressive source and original listing hash')

    raw = (WEB/'js/sample-trace.js').read_text(encoding='utf-8').split('window.ASTEROID_TRACE = ',1)[1].strip().removesuffix(';')
    with tempfile.TemporaryDirectory() as directory:
        path=Path(directory)/'trace.json';path.write_text(raw,encoding='utf-8')
        page.locator('#trace-file').set_input_files(path)
        expect(page.locator('#hex')).to_have_text('&2A')
        expect(page.locator('#source-count')).to_have_text('0 / 78 lines')
        page.locator('[data-stage=basic]').click()
        malformed=json.loads(raw);malformed['blocks'][0]['frame_boundaries'][0][0]=-1
        bad=Path(directory)/'bad.json';bad.write_text(json.dumps(malformed),encoding='utf-8')
        page.locator('#trace-file').set_input_files(bad)
        expect(page.locator('#error')).to_contain_text('Invalid frame boundaries')
        expect(page.locator('#current-line')).to_have_text('10 REM ASTEROID STORM')
        page.locator('#sample').click()
        expect(page.locator('#error')).to_be_hidden()
        # A new recording must replace the previous program, not just its audio.
        import wave
        from test_wav_to_basic import write_wav, cassette_block, PROGRAM
        audio=Path(directory)/'test.wav'
        write_wav(audio,cassette_block(PROGRAM))
        page.locator('#audio-file').set_input_files(audio)
        expect(page.locator('#name')).to_have_text('TEST')
        expect(page.locator('#audio')).to_be_visible()
        expect(page.locator('#source-count')).to_have_text('0 / 1 lines')
        expect(page.locator('#download')).to_be_disabled()
        page.locator('[data-stage=basic]').click()
        expect(page.locator('#current-line')).to_have_text('10 PRINT ""')
        page.locator('#position').evaluate('(e)=>{e.value=e.max;e.dispatchEvent(new Event("input"))}')
        with page.expect_download() as download:
            page.locator('#download').click()
        assert Path(download.value.path()).read_bytes() == b'10 PRINT ""\n'
        page.locator('#reset').click()
        expect(page.locator('#name')).to_have_text('TEST')
        expect(page.locator('#source-count')).to_have_text('0 / 1 lines')
        expect(page.locator('#download')).to_be_disabled()
        second=Path(directory)/'second.wav'
        second_program=bytes([13,0,20,9,0xf1,32,34,88,34,13,255])
        write_wav(second,cassette_block(second_program,name=b'SECOND'),rate=48000,width=2)
        page.locator('#audio-file').set_input_files(second)
        expect(page.locator('#name')).to_have_text('SECOND')
        expect(page.locator('#lines')).to_have_text('1')
        page.locator('[data-stage=basic]').click()
        expect(page.locator('#current-line')).to_have_text('20 PRINT "X"')
        # Reject invalid audio without retaining any previous source or download.
        badwav=Path(directory)/'invalid.wav'
        with wave.open(str(badwav),'wb') as w:
            w.setparams((1,1,44100,4410,'NONE','not compressed'));w.writeframes(bytes([128])*4410)
        page.locator('#audio-file').set_input_files(badwav)
        expect(page.locator('#error')).to_contain_text('No valid Acorn cassette blocks')
        expect(page.locator('#name')).to_have_text('—')
        expect(page.locator('#listing')).to_be_empty()
        expect(page.locator('#download')).to_be_disabled()
        expect(page.locator('#play')).to_be_disabled()
        expect(page.locator('#audio')).to_be_hidden()
        page.locator('#audio-file').set_input_files(second)
        expect(page.locator('#name')).to_have_text('SECOND')
        page.locator('#clear').click()
        expect(page.locator('#name')).to_have_text('—')
        expect(page.locator('#play')).to_be_disabled()
        expect(page.locator('#audio')).to_be_hidden()
        expect(page.locator('#listing')).to_be_empty()
        page.locator('#sample').click()
        expect(page.locator('#name')).to_have_text('ASTEROID')
        expect(page.locator('#error')).to_be_hidden()
    print('PASS: JSON import, WAV conversion, recording replacement, reset, rejection, clear and reload')
    assert not errors, errors
    page.close()
    mobile, errors = open_page(browser, 390, 844)
    assert mobile.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    mobile.locator('[data-stage=basic]').click()
    assert mobile.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    expect(mobile.locator('#current-line')).to_have_text('10 REM ASTEROID STORM')
    assert not errors, errors
    mobile.close()
    print('PASS: mobile-width layout and absence of uncaught browser errors')


if __name__ == '__main__':
    with sync_playwright() as p:
        options = {'headless': True}
        if os.environ.get('CHROMIUM_PATH'):
            options['executable_path'] = os.environ['CHROMIUM_PATH']
        browser = p.chromium.launch(**options)
        try:
            run(browser)
        finally:
            browser.close()
