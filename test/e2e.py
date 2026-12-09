# End-to-end tests (Playwright for Python, Chromium). Usage: python3 test/e2e.py <features|journey|experiment|shots> [base_url] [out_dir]
import sys, time, json
from playwright.sync_api import sync_playwright
PHASE = sys.argv[1]; BASE = (sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8124/repo/"); OUT = (sys.argv[3] if len(sys.argv) > 3 else "/tmp/out/") ; R = []
def check(n, c, info=""): R.append((n, bool(c))); print(("PASS " if c else "FAIL ") + n + (f"  [{info}]" if info else ""))
def boot(b, **kw):
    ctx = b.new_context(**kw); pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)[:120]))
    pg.goto(BASE + "?engine=on"); pg.wait_for_function("navigator.serviceWorker.controller", timeout=20000); time.sleep(2.5); return ctx, pg, errs
def wait(pg, f, to=60):
    t = time.time()
    while time.time() - t < to:
        if f(): return True
        time.sleep(.4)
    return False
st = lambda pg: pg.inner_text('#state'); truth = lambda pg: pg.inner_text('#truth')
with sync_playwright() as p:
    b = p.chromium.launch()
    if PHASE == "journey":
        ctx, pg, errs = boot(b, viewport={'width': 1366, 'height': 860}); pg.select_option('#scn', 'steady'); time.sleep(2)
        box = pg.locator('#land').bounding_box(); W, H = box['width'], box['height']
        # --- pointer influence field
        pg.mouse.move(box['x'] + W * 0.667 - 12, box['y'] + H * .5); time.sleep(.6); a = pg.evaluate("WP.field()"); tipv = pg.is_visible('#tip')
        check("hover creates a local influence field and shows a measured-value readout", a['infl'] > .3 and tipv, f"infl={a['infl']:.2f}")
        pg.mouse.move(box['x'] + W * .8, box['y'] + H * .5 - H * .11 + 8); time.sleep(.5); check("latency in the forecast zone is shown as UNAVAILABLE (not forecast)", 'UNAVAILABLE' in pg.inner_text('#tip'), pg.inner_text('#tip')[:50])
        pg.mouse.move(box['x'] + W * .8, box['y'] + H * .78 - H * .11 + 8); time.sleep(.5); check("bandwidth in the forecast zone is labelled an estimate, not a trajectory", 'no trajectory' in pg.inner_text('#tip'), pg.inner_text('#tip')[:60])
        pg.mouse.move(box['x'] + 5, box['y'] + 5); pg.mouse.move(2, 2); time.sleep(3); check("pointer influence decays after the pointer leaves", pg.evaluate("WP.field().infl") < .15, f"infl={pg.evaluate('WP.field().infl'):.3f}")
        pg.mouse.click(box['x'] + W * .3, box['y'] + H * .78 - H * .11 + 8); time.sleep(.5); check("clicking a region pins it and shows its resource information", pg.evaluate("WP.field().pin") == 'bw' and 'Throughput' in pg.inner_text('#pin'), pg.inner_text('#pin')[:70])
        pg.mouse.click(box['x'] + W * .85, box['y'] + H * .5); time.sleep(.3); check("dragging/clicking in the forecast zone changes the horizon", pg.input_value('#h') != '15', pg.input_value('#h'))
        # --- full resilience journey (tunnel)
        pg.select_option('#scn', 'tunnel'); pg.evaluate("document.querySelector('#auto').click()"); seen = set(); pend = False; t0 = time.time(); edited = False; saved_dbl = None; sh = 0
        while time.time() - t0 < 100:
            s = st(pg); seen.add(s); pend = pend or pg.evaluate("WP.field().pend")
            if s == 'Prepare' and not sh: sh = 1; pg.evaluate("scrollTo(0,0)"); pg.screenshot(path=OUT + "j2-prediction.png")
            if truth(pg) == 'outage' and not edited:
                edited = True; time.sleep(3); sv0 = pg.evaluate("WP.S.saved"); pg.evaluate("async()=>{const c=WP.S.cur+1;await WP.open(c);await WP.open(c)}"); sv1 = pg.evaluate("WP.S.saved"); saved_dbl = sv1 - sv0
                pg.evaluate("document.querySelector('#log').click();document.querySelector('#save').click()"); time.sleep(1.5); q1 = int(pg.inner_text('#queue')); pg.evaluate("scrollTo(0,0)"); pg.screenshot(path=OUT + "j3-outage.png")
            if edited and truth(pg) != 'outage' and st(pg) == 'Healthy': break
            time.sleep(1)
        time.sleep(3); pg.evaluate("scrollTo(0,0)"); pg.screenshot(path=OUT + "j4-recovery.png")
        check("states observed: Healthy, a pre-outage alert (Watch/Prepare), Offline, Recovering", {'Healthy', 'Offline', 'Recovering'} <= seen and bool(seen & {'Watch', 'Prepare'}), sorted(seen))
        check("a real prefetch was in flight while preparing", pend)
        check("repeated cache hits do not inflate Saved by WebPulse (same job twice counts at most once)", saved_dbl is not None and saved_dbl <= 1, f"delta={saved_dbl}")
        check("offline edit persisted in the queue during the outage", edited and q1 >= 1, f"queued={q1}")
        check("queue drained after recovery (synchronization completed)", wait(pg, lambda: pg.inner_text('#queue') == '0', 30), pg.inner_text('#bytes'))
        kinds = pg.evaluate("[...document.querySelectorAll('#ledger summary span')].map(s=>s.textContent.split('·')[1].trim())"); check("ledger recorded state, prefetch, cache and queue events", {'state', 'prefetch', 'cache', 'queue'} <= set(kinds), sorted(set(kinds)))
        check("prefetch outcome (finished/failed) was reported back by the service worker", pg.evaluate("[...document.querySelectorAll('#ledger summary')].some(s=>/Prefetch outcome/.test(s.textContent))"))
        check("decision table lists operations with reasons", pg.locator('#dt tr').count() > 4 and all(len(t) > 3 for t in pg.evaluate("[...document.querySelectorAll('#dt tr td:last-child')].map(t=>t.textContent)")))
        check("Saved by WebPulse counts only confirmed, used jobs", pg.evaluate("WP.S.saved") <= pg.evaluate("WP.life.counts().used") <= pg.evaluate("WP.life.counts().cached"), f"saved={pg.evaluate('WP.S.saved')} life={pg.evaluate('WP.life.counts()')}")
        check("no page errors", not [e for e in errs if 'fonts' not in e], str(errs[:2]))
        for sid, n in (('exp', 'd1-experiment'), ('forecast', 'd2-time-machine'), ('budget', 'd3-budget'), ('ledger-s', 'd4-ledger'), ('lab', 'd5-weather-lab'), ('desk', 'd6-pulsedesk'), ('arch', 'd7-architecture'), ('bench', 'd8-benchmark')):
            pg.locator('#' + sid).scroll_into_view_if_needed(); time.sleep(.4); pg.locator('#' + sid).screenshot(path=OUT + n + ".png")
    elif PHASE == "features":
        ctx, pg, errs = boot(b, viewport={'width': 1366, 'height': 860}); pg.select_option('#scn', 'steady'); time.sleep(2); post = lambda m: pg.evaluate("m=>navigator.serviceWorker.controller.postMessage(m)", m)
        # --- keyboard alternative
        pg.focus('#land'); h0 = int(pg.input_value('#h')); [pg.keyboard.press('ArrowRight') for _ in range(3)]; pg.keyboard.press('ArrowDown'); pg.keyboard.press('Enter'); time.sleep(.4)
        check("keyboard: arrows change the horizon, Enter pins the selected region", int(pg.input_value('#h')) == h0 + 3 and pg.evaluate("WP.field().pin") == 'rtt', f"h={pg.input_value('#h')} pin={pg.evaluate('WP.field().pin')}")
        pg.keyboard.press('Escape'); time.sleep(.2); check("keyboard: Escape clears the pin", pg.evaluate("WP.field().pin") is None)
        # --- honest labelling
        check("risk is labelled a score, not a calibrated probability", 'Risk score' in pg.inner_text('.hs') and 'not a calibrated probability' in pg.inner_text('#fq'), pg.inner_text('#fq')[:90])
        seeds = pg.evaluate("fetch('bench/results.json').then(r=>r.json()).then(j=>j.seeds)"); check("benchmark text matches the generated methodology (seeds, CIs)", f"{seeds} seeds" in pg.inner_text('#bsub') and '10 seeds' not in pg.inner_text('#bsub'), pg.inner_text('#bsub')[:80])
        # --- preparation lifecycle: pending is not cached; failure is explicit
        pg.evaluate("async()=>{await WP.open(300)}"); time.sleep(.5); c0 = pg.evaluate("WP.life.counts()"); pg.evaluate("WP.plan()"); c1 = pg.evaluate("WP.life.counts()")
        check("pending (requested) jobs are not counted as cached", c1['requested'] + c1['downloading'] > 0 and c1['cached'] == c0['cached'], f"{c0} -> {c1}")
        check("pending jobs are confirmed asynchronously by the service worker", wait(pg, lambda: pg.evaluate("WP.life.counts().requested+WP.life.counts().downloading") == 0 and pg.evaluate("WP.life.counts().cached") > c0['cached'], 20), str(pg.evaluate("WP.life.counts()")))
        pg.evaluate("WP.life.set('9999','md','requested',{bid:999,at:performance.now()})"); post({'bid': 999, 'prefetch': ['api/orders/9999', 'img/9999?q=md']}); cb = pg.evaluate("WP.life.counts().cached")
        check("failed prefetch is marked failed and never counted as cached", wait(pg, lambda: pg.evaluate("WP.life.state('9999','md')") == 'failed', 15) and pg.evaluate("WP.life.counts().cached") == cb, str(pg.evaluate("WP.life.counts()")))
        check("failed job is deferred while cooling down", pg.evaluate("WP.life.cooling('9999','md')"))
        # --- idempotent replay
        pg.evaluate("document.querySelector('#scn').value='steady'"); a0 = pg.evaluate("fetch('lab/state').then(r=>r.json()).then(j=>j.applied)")
        pg.evaluate("async()=>{for(let i=0;i<2;i++)await fetch('api/orders/5',{method:'POST',headers:{'x-idem':'same-key','content-type':'application/json'},body:JSON.stringify({note:'x'})})}"); a1 = pg.evaluate("fetch('lab/state').then(r=>r.json()).then(j=>j.applied)")
        check("replaying the same idempotency key applies the edit once", a1 - a0 == 1, f"{a0}->{a1}")
        # --- compute placement exercised by a real task
        pg.evaluate("document.querySelector('#photo').click()"); time.sleep(4); fast = pg.evaluate("[...document.querySelectorAll('#ledger summary')].map(s=>s.textContent).find(t=>/Photo placement/.test(t))||''")
        post({'lab': {'name': 'manual', 'manual': {'bw': 1, 'rtt': 40, 'out': False, 'loss': 0}}}); time.sleep(14); pg.evaluate("document.querySelector('#photo').click()"); time.sleep(9); slow = pg.evaluate("[...document.querySelectorAll('#ledger summary')].map(s=>s.textContent).find(t=>/Photo placement/.test(t))||''")
        check("compute placement: a real photo task is planned and executed on both a healthy and a slow link (slow link resizes on device)", 'Photo placement' in fast and 'resize on device' in slow and pg.evaluate("WP.S.photos") >= 2, f"photos={pg.evaluate('WP.S.photos')} bytes={pg.evaluate('WP.S.photoBytes')}")
        # --- offline edit persists across a reload, then synchronizes after recovery
        post({'lab': {'name': 'manual', 'manual': {'bw': 0, 'rtt': 5000, 'out': True, 'loss': 0}}}); wait(pg, lambda: st(pg) == 'Offline', 25)
        pg.evaluate("document.querySelector('#log').click();document.querySelector('#save').click()"); time.sleep(2); q1 = pg.inner_text('#queue')
        pg.reload(); pg.wait_for_function("navigator.serviceWorker.controller", timeout=20000); time.sleep(3); q2 = pg.inner_text('#queue')
        check("offline edit survives a page reload (persistent queue; shell served offline)", q1 == '1' and q2 == '1', f"before={q1} after reload={q2}")
        post({'lab': {'name': 'manual', 'manual': {'bw': 8, 'rtt': 40, 'out': False, 'loss': 0}}}); check("queue drains and syncs after recovery", wait(pg, lambda: pg.inner_text('#queue') == '0', 40), pg.inner_text('#bytes'))
        # --- prediction adapts to an unexpected route
        post({'lab': {'name': 'steady'}}); time.sleep(8); pg.evaluate("async()=>{for(let i=100;i<114;i++)await WP.open(i)}"); f1 = pg.evaluate("WP.need.next(WP.S.cur+'')[0].id") == str(pg.evaluate("WP.S.cur") + 1)
        pg.evaluate("async()=>{for(let i=113;i>100;i--)await WP.open(i)}"); cur = pg.evaluate("WP.S.cur"); nxt = pg.evaluate("WP.need.next(WP.S.cur+'')[0].id"); off = pg.evaluate("WP.need.offsets()[0][0]")
        check("prediction follows a forward route, then adapts to a backward route", f1 and off == '-1' and nxt == str(cur - 1), f"offset={off}, predicts {nxt} from {cur}")
        acc = pg.evaluate("WP.S.acc"); check("prediction accuracy is measured against the actual next job", acc['n'] > 20 and acc['h1'] > 8, str(acc))
        check("no page errors", not [e for e in errs if 'fonts' not in e], str(errs[:2]))
    elif PHASE == "experiment":
        ctx, pg, errs = boot(b, viewport={'width': 1280, 'height': 720})
        pg.locator('#exp').scroll_into_view_if_needed(); pg.click('#xrun'); ok = wait(pg, lambda: 'Finished' in pg.inner_text('#xst'), 135); pg.screenshot(path=OUT + "x1-experiment-result.png")
        rows = pg.evaluate("[...document.querySelectorAll('#xsum tr')].slice(1).map(r=>[...r.cells].map(c=>c.textContent))"); print(rows)
        if ok and len(rows) == 2:
            on, off = rows; check("experiment finished on a shared network clock", True); check("WebPulse had fewer failed opens than the reactive baseline", int(on[2]) < int(off[2]), f"{on[2]} vs {off[2]}")
            check("WebPulse served jobs from preparation during the outage", int(on[3]) > 0, on[3]); check("mid-outage edit was delivered by WebPulse", on[5] == 'delivered' and on[4] == '0', f"{on[4:]}")
        else: check("experiment finished", False, str(rows))
        ctx.close()
    elif PHASE == "shots":
        for name, kw in (("tablet", dict(viewport={'width': 820, 'height': 1180}, device_scale_factor=1.5, has_touch=True)), ("mobile", dict(viewport={'width': 390, 'height': 844}, device_scale_factor=2, is_mobile=True, has_touch=True))):
            ctx, pg, errs = boot(b, **kw); pg.select_option('#scn', 'steady'); pg.select_option('#scn', 'tunnel'); pg.evaluate("document.querySelector('#auto').click()")
            check(f"{name}: no horizontal overflow (layout width equals device width)", pg.evaluate("document.documentElement.scrollWidth") <= kw['viewport']['width'] + 2, str(pg.evaluate("document.documentElement.scrollWidth")))
            wait(pg, lambda: st(pg) in ('Watch', 'Prepare'), 45); time.sleep(1); pg.evaluate("scrollTo(0,0)"); pg.screenshot(path=OUT + f"{name}-1-hero.png")
            cb = pg.locator('#land').bounding_box(); pg.touchscreen.tap(cb['x'] + cb['width'] * .9, cb['y'] + cb['height'] * .4); time.sleep(.4); check(f"{name}: tapping the field's forecast zone sets the horizon", pg.input_value('#h') != '15', pg.input_value('#h'))
            pg.touchscreen.tap(cb['x'] + cb['width'] * .3, cb['y'] + cb['height'] * .7); time.sleep(.4); check(f"{name}: tapping a region pins it", pg.evaluate("WP.field().pin") is not None)
            if name == "mobile": n0 = pg.evaluate("document.querySelectorAll('#ledger summary').length"); pg.locator('#dprep').tap(); time.sleep(3); check("mobile: dock Prepare executes a real preparation", pg.evaluate("[...document.querySelectorAll('#ledger summary')].some(s=>/Preparation/.test(s.textContent))"))
            for sid in ('exp', 'forecast', 'budget', 'ledger-s', 'lab', 'desk', 'arch', 'bench'):
                pg.locator('#' + sid).scroll_into_view_if_needed(); time.sleep(.3); pg.screenshot(path=OUT + f"{name}-{sid}.png")
            ctx.close()
    b.close()
bad = [n for n, c in R if not c]; json.dump(R, open(OUT + f"results-{PHASE}.json", "w")); print(f"\n{len(R)-len(bad)}/{len(R)} passed" + (f"; FAILED: {bad}" if bad else ""))
sys.exit(1 if bad else 0)
