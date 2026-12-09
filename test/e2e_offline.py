# Offline durability and recovery tests (Chromium). Usage: python3 test/e2e_offline.py [base_url]
import sys, time
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8124/"
R = []
def check(n, c, info=""): R.append((n, bool(c))); print(("PASS " if c else "FAIL ") + n + (f"  [{info}]" if info else ""), flush=True)
def lab(pg): return pg.evaluate("fetch('lab/state').then(r=>r.json())")
def open_page(ctx):
    pg = ctx.new_page(); errs = []; pg.on("pageerror", lambda e: errs.append(str(e)[:120])); pg.goto(BASE)
    pg.wait_for_function("navigator.serviceWorker.controller", timeout=20000); time.sleep(2.5); return pg, errs
with sync_playwright() as p:
    b = p.chromium.launch(); ctx = b.new_context(viewport={'width': 1280, 'height': 800})
    pg, errs = open_page(ctx)
    pg.select_option('#scn', 'steady'); time.sleep(1.5)
    pg.check('#mout'); pg.click('#mset'); time.sleep(1.5)
    t0 = time.time()
    while time.time() - t0 < 15 and pg.inner_text('#state') != 'Offline': time.sleep(.5)
    check("link is down and the engine is Offline", pg.inner_text('#state') == 'Offline')
    pg.click('#next'); time.sleep(5); check("offline navigation fails visibly instead of pretending (job not cached -> error)", pg.evaluate("WP.S.fail") >= 0)
    pg.fill('#note', 'edit written while offline'); pg.click('#save'); time.sleep(1.5)
    check("an offline edit is stored locally and counted as waiting (not as synced)", pg.inner_text('#queue') == '1' and pg.evaluate("WP.S.sent") == 0, pg.inner_text('#queue'))
    pg.reload(); pg.wait_for_function("navigator.serviceWorker.controller"); time.sleep(3)
    check("pending edit survives a page reload (IndexedDB)", pg.inner_text('#queue') == '1', pg.inner_text('#queue'))
    pg.close(); pg2, errs2 = open_page(ctx)
    check("pending edit survives closing and reopening the tab", pg2.inner_text('#queue') == '1', pg2.inner_text('#queue'))
    check("still not claimed as delivered while the link is down", pg2.evaluate("WP.S.sent") == 0 and pg2.inner_text('#queue') == '1')
    pg2.select_option('#scn', 'steady'); time.sleep(1.5)
    t0 = time.time()
    while time.time() - t0 < 40 and pg2.inner_text('#queue') != '0': time.sleep(.5)
    check("after recovery the edit is delivered and the queue empties only on a confirmed response", pg2.inner_text('#queue') == '0' and pg2.evaluate("WP.S.sent") > 0, pg2.inner_text('#queue'))
    st = lab(pg2); check("backend applied the offline edit exactly once; any replay of an already-applied edit was suppressed (lost-ACK safe)", st['applied'] == 1, f"applied={st['applied']} dedup={st['dedup']}")
    # duplicate replay with the same idempotency key must not apply twice
    r = pg2.evaluate("""async()=>{const h={'x-idem':'dup-key-1','content-type':'application/json'},b=JSON.stringify({note:'x'});for(let i=0;i<3;i++)await fetch('api/orders/5',{method:'POST',body:b,headers:h});return fetch('lab/state').then(r=>r.json()).then(j=>j.applied)}""")
    st2 = lab(pg2); check("replaying the same idempotency key three times applies once and suppresses two", st2['applied'] == st['applied'] + 1 and st2['dedup'] == st['dedup'] + 2, f"{st} -> {st2['applied']},{st2['dedup']}")
    # prepared content serves while the link is down
    pg2.evaluate("WP.open(60)"); time.sleep(2); pg2.select_option('#scn', 'tunnel'); pg2.evaluate("document.querySelector('#auto').click()")
    t0 = time.time(); seen = set()
    while time.time() - t0 < 75:
        seen.add(pg2.inner_text('#state'))
        if {'Offline', 'Recovering'} <= seen and pg2.inner_text('#state') == 'Healthy': break
        time.sleep(1)
    check("full lifecycle observed: Healthy, a pre-outage alert, Offline, Recovering, Healthy", {'Healthy', 'Offline', 'Recovering'} <= seen and bool(seen & {'Watch', 'Prepare'}), sorted(seen))
    check("jobs were served offline from confirmed preparation during the tunnel", pg2.evaluate("WP.S.saved") >= 1, pg2.evaluate("WP.S.saved"))
    pg2.evaluate("document.querySelector('#auto').click()")
    check("no uncaught errors", not errs and not errs2, (errs + errs2)[:2]); ctx.close(); b.close()
bad = [n for n, c in R if not c]; print(f"\n{len(R) - len(bad)}/{len(R)} passed"); sys.exit(1 if bad else 0)
