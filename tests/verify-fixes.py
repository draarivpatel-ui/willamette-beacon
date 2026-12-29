#!/usr/bin/env python3
"""Pass-2 verification probe for the Nov 15 audit fixes. Stubbed-network headless checks at
1280x800 and 390x844: 0 console/page errors, no horizontal overflow, and each fix's behavior.
Run: python3 tests/verify-fixes.py  (temporary; not part of the suite)
"""
import json, os, sys, threading
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import dom_429_test as base
from dom_429_test import fixtures, classify, serve, launch
from playwright.sync_api import sync_playwright

def probe(browser, baseurl, w, h, path, wait):
    fx = fixtures()
    ctx = browser.new_context(viewport={'width': w, 'height': h}, service_workers='block')
    page = ctx.new_page(); errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.on('console', lambda m: errors.append('console:' + m.text) if m.type == 'error' else None)
    cors = {'Access-Control-Allow-Origin': '*'}
    def route(r):
        url = r.request.url
        if url.startswith(baseurl): return r.continue_()
        if 'unpkg.com/leaflet' in url:
            if base.LEAFLET: return r.fulfill(status=200, headers=cors, content_type='application/javascript', body=base.LEAFLET)
            return r.continue_()
        k = classify(url)
        if k is None: return r.fulfill(status=204, body='')
        return r.fulfill(status=200, headers=cors, content_type='application/json', body=json.dumps(fx[k]))
    page.route('**/*', route)
    page.goto(baseurl + '/index.html' + path, wait_until='domcontentloaded')
    page.wait_for_function(wait, timeout=25000)
    page.wait_for_timeout(1200)
    o = page.evaluate("""() => ({
        sw: document.documentElement.scrollWidth, iw: window.innerWidth,
        lead: (document.getElementById('lead')||{}).textContent || '',
        leadH: document.getElementById('lead') ? document.getElementById('lead').getBoundingClientRect().height : 0,
        lvlName: document.getElementById('lvlName').textContent.trim(),
        gauges: document.querySelectorAll('#rivers .gauge').length,
        nan: document.body.innerText.includes('NaN'),
        chipH: document.querySelector('.chip') ? document.querySelector('.chip').getBoundingClientRect().height : 0,
        langH: document.querySelector('.lang button') ? document.querySelector('.lang button').getBoundingClientRect().height : 0,
        place: (document.getElementById('placeName')||{}).textContent || ''
    })""")
    o['errors'] = errors
    ctx.close()
    return o

READY = "() => document.getElementById('main') && !document.getElementById('main').hasAttribute('aria-busy') && document.getElementById('lvlNum').textContent.trim() !== ''"

def main():
    for f in ('/tmp/leaflet.js', os.path.join(base.ROOT, 'vendor', 'leaflet.js')):
        if os.path.exists(f): base.LEAFLET = open(f, 'rb').read(); break
    srv = serve(); baseurl = 'http://127.0.0.1:%d' % srv.server_address[1]
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    n, fails = 0, []
    def check(name, cond, extra=''):
        nonlocal n; n += 1
        print(('ok - ' if cond else 'FAIL - ') + name + ('' if cond else '  ' + extra))
        if not cond: fails.append(name)
    with sync_playwright() as p:
        box = {'b': launch(p)}
        def run(*a):
            # Headless Chromium occasionally dies mid-run on this machine; relaunch once rather
            # than fail the suite on an environment crash.
            try:
                return probe(box['b'], *a)
            except Exception:
                box['b'] = launch(p)
                return probe(box['b'], *a)
        for (w, h) in ((1280, 800), (390, 844)):
            o = run(baseurl, w, h, '', READY)
            check('%dpx live: 0 console/page errors' % w, not o['errors'], str(o['errors']))
            check('%dpx live: no horizontal overflow (sw %d <= iw %d)' % (w, o['sw'], o['iw']), o['sw'] <= o['iw'])
            check('%dpx live: gauges rendered, no NaN text' % w, o['gauges'] > 0 and not o['nan'], json.dumps(o)[:300])
            check('%dpx live: chip and lang buttons >= 44px' % w, o['chipH'] >= 44 and o['langH'] >= 44, 'chip %s lang %s' % (o['chipH'], o['langH']))
            # Willamette flood replay with default Zone X fixture: honest lead_none line, box keeps height
            o = run(baseurl, w, h, '?demo=willamette', READY + " && !document.getElementById('leadBoot')")
            check('%dpx replay: honest never-reached-Danger line, no errors' % w, 'never reached Danger' in o['lead'] and not o['errors'], json.dumps(o)[:400])
            check('%dpx replay: lead box holds height, no NaN' % w, o['leadH'] > 30 and not o['nan'], json.dumps(o)[:300])
            check('%dpx replay: no horizontal overflow' % w, o['sw'] <= o['iw'])
            # Shared link into replay preserves live location
            o = run(baseurl, w, h, '?demo=willamette&lat=45.7&lon=-122.5&place=Test%20Spot', READY + " && !document.getElementById('leadBoot')")
            check('%dpx shared-link replay: no errors' % w, not o['errors'], str(o['errors']))
        box['b'].close()
    srv.shutdown()
    print('\n%d checks, %d failed' % (n, len(fails)))
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
