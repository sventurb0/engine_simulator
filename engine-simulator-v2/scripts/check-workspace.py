"""Browser smoke test. Run after npm run build with Python Playwright and Chromium installed."""
import functools
import http.server
import os
from pathlib import Path
import re
import threading
from playwright.sync_api import sync_playwright, expect

root = Path(__file__).resolve().parents[1]
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(root / 'dist'))
with http.server.ThreadingHTTPServer(('127.0.0.1', 0), handler) as server, sync_playwright() as runtime:
    threading.Thread(target=server.serve_forever, daemon=True).start()
    browser = runtime.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),
                                     args=['--enable-unsafe-swiftshader'])
    page = browser.new_page(viewport={'width': 1366, 'height': 768})
    page.set_default_timeout(60000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(os.getenv('SIMULATOR_TEST_URL', f'http://127.0.0.1:{server.server_port}'))

    def button(name):
        return page.get_by_role('button', name=name, exact=isinstance(name, str))

    def click(name):
        button(name).click()

    click('Pause simulation')
    expect(page.locator('.ew-canvas canvas')).to_have_count(1)
    for width, height in [(1920, 911), (1024, 768), (390, 844), (1366, 768)]:
        page.set_viewport_size({'width': width, 'height': height})
        for selector in ['.plot', '.numbers', '.cursor-bar', '.run']:
            expect(page.locator(selector)).to_be_in_viewport(ratio=.99)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        print('Viewport passed', width, height)

    click('Pin as baseline')
    click('Tune')
    click('Boost')
    assert page.locator('.settings').evaluate('element => element.clientHeight') >= 500
    page.get_by_role('slider', name='Boost control').press('ArrowLeft')
    expect(page.locator('.stat').nth(1)).to_contain_text('336 hp')
    expect(page.locator('.stat').nth(2)).not_to_contain_text('0.0 hp')
    click('Undo')
    expect(page.locator('.stat').nth(2)).to_contain_text('0.0 hp')
    click('Close panel')
    click('Clear baseline')
    click('Diagnostics')
    expect(page.get_by_label('Left axis')).to_be_visible()
    click('Power')
    click('Inspect 3D')
    click('Exploded')
    click('Camera')
    click('Save view')
    click('Parts')
    stage = page.locator('.ew-stage')
    height = stage.bounding_box()['height']
    click('Inspect cylinder 1')
    expect(page.locator('.ew-ci-detail')).to_be_visible()
    assert abs(stage.bounding_box()['height'] - height) < 1
    camera = page.locator('.ew-canvas canvas').get_attribute('data-camera-position')
    click('Dyno')
    click('Inspect 3D')
    expect(button('Exploded')).to_have_attribute('aria-pressed', 'true')
    expect(button('Inspect cylinder 1')).to_have_attribute('aria-pressed', 'true')
    assert camera == page.locator('.ew-canvas canvas').get_attribute('data-camera-position')
    click('Dyno')
    click(re.compile('^Choose engine'))
    page.get_by_label('Find an engine').fill('B234R')
    click(re.compile('^B234R'))
    expect(page.locator('.chooser')).to_contain_text('B234R')
    click('Drive')
    expect(page.get_by_role('slider', name=re.compile('Throttle'))).to_have_count(1)
    page.locator('summary').filter(has_text='Road load').click()
    load = page.get_by_label('Engine load')
    load.select_option('4')
    expect(page.get_by_label('Hold RPM')).to_be_disabled()
    click('Shift up')
    expect(load).to_have_value('5')
    load.select_option('-1')
    expect(page.get_by_label('Hold RPM')).to_be_enabled()
    page.locator('summary').filter(has_text='Temperature and rev limiter').click()
    click('Cold engine')
    expect(page.get_by_text('Coolant', exact=True)).to_be_visible()
    click('Sound settings')
    expect(page.get_by_label('Sound model')).to_have_value('gas-v3')
    click('Close panel')
    click('Run dyno')
    click('Stop dyno')
    expect(page.locator('.pull-status')).to_contain_text('Pull stopped')
    assert not errors, errors
    browser.close()
    server.shutdown()
    print('PASS workspace, tuning, graph, camera, inspection, engine choice and Drive')
