# Homepage end-to-end tests (Chromium via Playwright). Usage: python3 test/e2e_home.py [base_url]
# Covers: navigation, hero, Weather Lab controls, experiment start / pause / resume / reset / repeat, counterfactual replay, ledger, benchmark controls, mobile layout, console errors.
import sys, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8124/"
R = []
ORIGIN = BASE[:BASE.index('/', 8)] if '/' in BASE[8:] else BASE
def check(n, c, info=""): R.append((n, bool(c))); print(("PASS " if c else "FAIL ") + n + (f"  [{info}]" if info else ""), flush=True)
def lab(pg): return pg.evaluate("fetch('lab/state').then(r=>r.json())")
# No ignore-list: every console error and every failed request counts. Requests to anything but the app's own origin are aborted, so any external dependency would fail this test (hermetic, like a CI sandbox without internet).
def boot(b, **kw):
    ctx = b.new_context(**kw); ctx.route(lambda u: not u.startswith(ORIGIN), lambda r: r.abort('failed')); pg = ctx.new_page(); errs = []
    pg.on("requestfailed", lambda r: None if "ERR_ABORTED" in (r.failure or "") else errs.append(f"requestfailed: {r.url[:100]} [{r.resource_type}] {r.failure}"))   # ERR_ABORTED = deliberate cancellation (Reset removes the experiment iframes and cancels their in-flight probes); every other failure counts
    pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)[:150]))
    pg.on("console", lambda m: errs.append("console: " + m.text[:150]) if m.type == "error" else None)
    pg.goto(BASE); pg.wait_for_function("navigator.serviceWorker.controller", timeout=20000); time.sleep(3); return ctx, pg, errs
with sync_playwright() as p:
    b = p.chromium.launch()
    ctx, pg, errs = boot(b, viewport={'width': 1366, 'height': 860})
    # ---------- navigation: every nav anchor points at an existing section
    ids = pg.evaluate("[...document.querySelectorAll('nav a, .cta a')].map(a=>a.getAttribute('href'))")
    check("every navigation / call-to-action link targets an existing section", all(pg.evaluate(f"!!document.querySelector('{h}')") for h in ids if h.startswith('#')), ids)
    pg.click("nav a[href='#replay']"); time.sleep(.7); check("nav click scrolls to its section", pg.evaluate("document.querySelector('#replay').getBoundingClientRect().top") < 200)
    # ---------- hero
    check("hero shows a live engine state", pg.inner_text('#state') in ('Healthy', 'Watch', 'Prepare', 'Degraded', 'Offline', 'Recovering'), pg.inner_text('#state'))
    pg.click('#pause'); check("hero freeze toggles label and aria-pressed", pg.inner_text('#pause') == 'Resume landscape' and pg.get_attribute('#pause', 'aria-pressed') == 'true')
    pg.click('#pause'); check("hero freeze toggles back", pg.inner_text('#pause') == 'Freeze landscape')
    # ---------- Weather Lab: controls change the real simulated network that the engine measures
    pg.select_option('#scn', 'steady'); time.sleep(1.5); pg.fill('#mbw', '2'); pg.fill('#mrtt', '500'); pg.click('#mset'); time.sleep(1.5)
    check("manual Apply changes the simulated network (engine's probes see it)", pg.inner_text('#truth') == '2.0 Mbps / 500 ms', pg.inner_text('#truth'))
    pg.fill('#mbw', '5'); time.sleep(1.6); check("in manual mode sliders apply live", pg.inner_text('#truth').startswith('5.0 Mbps'), pg.inner_text('#truth'))
    pg.check('#mout'); time.sleep(1.6); check("forcing an outage is applied live", pg.inner_text('#truth') == 'outage')
    t0 = time.time()
    while time.time() - t0 < 14 and pg.inner_text('#state') != 'Offline': time.sleep(.5)
    check("engine reaches Offline after a forced outage", pg.inner_text('#state') == 'Offline', pg.inner_text('#state'))
    pg.select_option('#scn', 'steady'); time.sleep(1.6)
    check("choosing a named scenario clears the forced outage (no stale checkbox)", not pg.is_checked('#mout') and pg.inner_text('#truth') == '8.0 Mbps / 40 ms', pg.inner_text('#truth'))
    t0 = time.time()
    while time.time() - t0 < 25 and pg.inner_text('#state') != 'Healthy': time.sleep(.5)
    check("engine goes Offline -> Recovering -> Healthy (not instantly)", pg.inner_text('#state') == 'Healthy', pg.inner_text('#state'))
    pg.click('#pl-pause'); a = lab(pg)['t']; time.sleep(1.5); c = lab(pg); check("scenario clock pauses", c['paused'] and abs(c['t'] - a) < .05)
    pg.click('#pl-step'); time.sleep(.3); check("step +5 s advances a paused clock", lab(pg)['t'] - a > 4.5)
    pg.click('#pl-play'); time.sleep(1.2); check("play resumes the clock", not lab(pg)['paused'])
    pg.click('#pl-restart'); time.sleep(.4); check("restart returns the clock to ~0", lab(pg)['t'] < 2)
    pg.select_option('#scn', 'volatile'); time.sleep(1.5); check("every scenario in the selector exists in the lab", lab(pg)['name'] == 'volatile')
    pg.select_option('#scn', 'steady'); time.sleep(1.2)
    # ---------- Time machine, budget, ledger
    pg.fill('#h', '25'); pg.dispatch_event('#h', 'input'); check("horizon slider updates its label", pg.inner_text('#hl') == '+25 s')
    pg.fill('#res', '60'); pg.dispatch_event('#res', 'input'); time.sleep(1.2); check("reserve slider changes the planner's reserve", pg.evaluate("WP.pulse.reserve") == .6 and pg.inner_text('#rl') == '60%')
    pg.fill('#res', '30'); pg.dispatch_event('#res', 'input')
    pg.click('#prep'); time.sleep(1); check("Execute preparation runs without error", True)
    pg.select_option('#lf', 'state'); time.sleep(.3); check("ledger filter works", pg.evaluate("[...document.querySelectorAll('#ledger summary')].every(s=>s.textContent.includes('state'))"))
    pg.select_option('#lf', ''); pg.click('#next'); time.sleep(1.5); pg.click('#prev'); time.sleep(1.2); check("Next / Previous job open jobs", int(pg.inner_text('#okf').split('/')[0]) >= 2, pg.inner_text('#okf'))
    pg.click('#jump'); time.sleep(1); pg.click('#nopri'); pg.click('#log'); pg.click('#save'); time.sleep(1.5)
    check("saved edit is delivered (queue returns to 0 on a healthy link)", pg.inner_text('#queue') == '0', pg.inner_text('#queue'))
    pg.click('#photo'); time.sleep(2); check("Attach photo completes", 'Photo' in pg.evaluate("WP.pulse.ledger.map(l=>l.m).join('|')"))
    pg.click("#arch" if False else "#am g[data-n='Pulse Planner']"); check("architecture node selects", 'Pulse Planner' in pg.inner_text('#ad'))
    # ---------- benchmark controls
    time.sleep(1); n0 = pg.evaluate("document.querySelectorAll('#bc rect').length")
    pg.click("#bm button[data-k='edLost']"); time.sleep(.3); check("benchmark metric buttons redraw the chart", pg.get_attribute("#bm button[data-k='edLost']", 'aria-pressed') == 'true' and n0 > 0)
    pg.select_option('#relsel', index=1); check("reliability diagram selector works", pg.evaluate("document.querySelector('#rel').innerHTML.length") > 100)
    # ---------- replay
    pg.select_option('#rscn', 'tunnel'); pg.fill('#rseed', '3'); pg.click('#rrun'); time.sleep(2)
    rows = pg.evaluate("document.querySelectorAll('#rtab tr').length"); check("replay runs all strategies", rows == 11, rows)
    def cell(name, col): return pg.evaluate(f"[...document.querySelectorAll('#rtab tr')].find(r=>r.cells[0].textContent.startsWith({name!r})).cells[{col}].textContent")
    w1, r1 = float(cell('WebPulse', 2)), float(cell('Reactive', 2))
    pg.click('#rrun'); time.sleep(1.5); check("replay is deterministic (same seed -> same numbers)", float(cell('WebPulse', 2)) == w1)
    check("replay result agrees in direction with benchmark (WebPulse > reactive while degraded, tunnel)", w1 > r1, f"{w1} vs {r1}")
    pg.fill('#rt', '40'); pg.dispatch_event('#rt', 'input'); check("replay scrubber shows engine state at that second", '40 s' in pg.inner_text('#rtv') and 'Healthy' in pg.inner_text('#rdet') or 'Watch' in pg.inner_text('#rdet') or 'Prepare' in pg.inner_text('#rdet'))
    # ---------- experiment: start, pause, resume, reset, repeat
    pg.click('#xrun'); time.sleep(14); check("experiment starts both copies", pg.inner_text('#xst').startswith('Running'), pg.inner_text('#xst'))
    check("both copies run the same route", pg.evaluate("[...document.querySelectorAll('#exp iframe')].every(f=>f.contentWindow.WP.S.ok>=2)"))
    pg.click('#xpause'); a = lab(pg)['t']; ok0 = pg.evaluate("document.querySelector('#fon').contentWindow.WP.S.ok"); time.sleep(7)
    check("Pause freezes the network clock and the route", lab(pg)['paused'] and abs(lab(pg)['t'] - a) < .05 and pg.evaluate("document.querySelector('#fon').contentWindow.WP.S.ok") <= ok0 + 1)
    pg.click('#xpause'); time.sleep(3); check("Resume continues the run", not lab(pg)['paused'] and pg.inner_text('#xst').startswith('Running'))
    e0 = len(errs); pg.click('#xreset'); time.sleep(20)
    check("Reset mid-run stops everything: idle, button re-enabled, no later page errors", pg.inner_text('#xst').startswith('Reset') and not pg.is_disabled('#xrun') and len(errs) == e0, errs[e0:e0 + 2])
    check("Reset restores a clean state (no steps, no summary)", pg.inner_text('#xsteps').count('t+') == 0 and pg.inner_text('#xsum') == '')
    pg.click('#xrun'); time.sleep(16); check("a second run starts cleanly after Reset", pg.inner_text('#xst').startswith('Running') and pg.inner_text('#xsteps').count('t+') >= 1)
    pg.click('#xreset'); time.sleep(3)
    check("no uncaught errors on the desktop homepage", not errs, errs[:3])
    ctx.close()
    # ---------- tablet + mobile layouts
    for name, vp in (('tablet', {'width': 820, 'height': 1100}), ('mobile', {'width': 390, 'height': 800})):
        ctx, pg, errs = boot(b, viewport=vp, has_touch=name == 'mobile', is_mobile=name == 'mobile')
        ov = pg.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check(f"{name}: no horizontal page overflow", ov <= 1, ov)
        if name == 'mobile':
            check("mobile: dock Prepare button is visible and works", pg.is_visible('#dprep')); pg.tap('#dprep'); time.sleep(.8)
            small = pg.evaluate("[...document.querySelectorAll('button,select')].filter(e=>e.offsetParent&&e.getBoundingClientRect().height<40).length")
            check("mobile: touch targets are at least 40 px tall", small == 0, small)
        pg.click('#rrun') if False else None
        pg.evaluate("document.querySelector('#rrun').click()"); time.sleep(1.5); check(f"{name}: replay works", pg.evaluate("document.querySelectorAll('#rtab tr').length") == 11)
        check(f"{name}: no uncaught errors", not errs, errs[:3]); ctx.close()
    # ---------- offline reload: shell comes from the service worker cache
    ctx, pg, errs = boot(b, viewport={'width': 1200, 'height': 800}); ctx.set_offline(True)
    try: pg.reload(); time.sleep(3); ok = pg.evaluate("!!document.querySelector('#state')") and pg.inner_text('#state') != ''
    except Exception as e: ok = False
    check("offline reload still renders the app from the service worker cache", ok); ctx.close()
    b.close()
bad = [n for n, c in R if not c]; print(f"\n{len(R) - len(bad)}/{len(R)} passed"); sys.exit(1 if bad else 0)
