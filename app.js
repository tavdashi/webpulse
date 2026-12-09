// PulseDesk client: Sense (probes) -> engine (Forecast+Plan) -> Broker (service worker) + offline edit queue.
import { Pulse, Need } from './core/engine.js';
const QS = new URLSearchParams(location.search), ON = QS.get('engine') !== 'off';
if (QS.get('embed')) document.documentElement.classList.add('embed');
const $ = s => document.querySelector(s), sleep = ms => new Promise(r => setTimeout(r, ms));
const pulse = new Pulse(), need = new Need();
const S = { bid: 0, qbytes: 0, photos: 0, photoBytes: 0, opened: 0, acc: { n: 0, h1: 0, hk: 0 }, ok: 0, fail: 0, saved: 0, sv: new Set(), sent: 0, raw: 0, bg: 0, cur: 0, pref: new Set(), auto: null, hist: [] };
const bus = new EventTarget(), emit = (t, d) => bus.dispatchEvent(new CustomEvent(t, { detail: d }));
const L = new Map();   // preparation lifecycle: requested -> downloading -> cached | failed; 'used' is a flag. Only a CONFIRMED 'cached' job counts as prepared.
const TS0 = { hi: 110000, md: 40000, lo: 10000 }, jobBytes = o => 40000 + TS0[o.tier];
const life = {
  get: (id, t) => L.get(id + t), state: (id, t) => L.get(id + t)?.state, list: () => [...L.values()],
  set(id, t, state, x) { const o = L.get(id + t) || { id: String(id), tier: t }; Object.assign(o, { state }, x); L.set(id + t, o); return o; },
  cooling: (id, t) => { const o = L.get(id + t); return o?.state === 'failed' && performance.now() - o.at < 10000; },
  cachedAny: id => ['hi', 'md', 'lo'].find(t => L.get(id + t)?.state === 'cached'),
  bytes: sts => [...L.values()].filter(o => sts.includes(o.state)).reduce((a, o) => a + jobBytes(o), 0),
  counts() { const c = { requested: 0, downloading: 0, cached: 0, failed: 0, used: 0 }; for (const o of L.values()) { c[o.state]++; if (o.used) c.used++; } return c; },
};
const TS = { hi: 110000, md: 40000, lo: 10000 };
for (let i = 0; i < 400; i++) need.hint(i + '', i + 1 + '');   // app hint: jobs are usually visited in route order
$('#mode').textContent = ON ? 'WebPulse on' : 'Baseline: reactive PWA';
const post = m => navigator.serviceWorker.controller?.postMessage(m);
if (!('serviceWorker' in navigator)) { $('#job').innerHTML = '<h2>This browser can’t run WebPulse</h2><p>It needs service workers, which require HTTPS and a current browser.</p>'; throw 0; }
await navigator.serviceWorker.register('sw.js'); await navigator.serviceWorker.ready;
if (!navigator.serviceWorker.controller) await Promise.race([new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })), sleep(3000)]);
if (!navigator.serviceWorker.controller && !sessionStorage.wp) { sessionStorage.wp = 1; location.reload(); await sleep(9e9); }

async function api(url, ms = 4000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { const r = await fetch(url, { signal: c.signal, headers: { 'x-pulse': ON ? 'on' : 'off' } }); if (!r.ok) throw 0; return r; } finally { clearTimeout(t); }
}
async function open(id) {
  id = Math.max(0, Math.min(399, id));
  if (S.opened++ > 0 && id !== S.cur) { S.acc.n++; if (need.next(S.cur + '')[0]?.id === id + '') S.acc.h1++; if (need.ahead(S.cur + '', 8).some(x => x.id === id + '')) S.acc.hk++; }   // measured against what was predicted BEFORE this navigation
  const tier = ON ? pulse.tier() : 'hi';
  try {
    const [d, im] = await Promise.all([api(`api/orders/${id}`), api(`img/${id}?q=${tier}`)]);
    const o = await d.json(), url = URL.createObjectURL(await im.blob()), fc = d.headers.get('x-from-cache');
    $('#job').innerHTML = `<img alt="Site photo" src="${url}"><h2>${o.title}</h2><p>${o.site}. Photo quality ${tier}${fc ? ', loaded from cache' : ''}.</p>`;
    $('#note').value = o.note; S.ok++;
    if (fc) {   // 'Saved by WebPulse' = a CONFIRMED prepared job served while the link was at risk, counted once per job
      const k = life.cachedAny(id), o = k && life.get(id, k), risk = ON && ['Prepare', 'Degraded', 'Offline'].includes(pulse.state); if (o) o.used = true;
      if (o && risk && !o.counted) { o.counted = true; S.saved++; pulse.log(`Job ${id} served from confirmed preparation while ${pulse.state}`, 'cache'); } emit('cache', { id, prepared: !!o });
    }
  } catch { S.fail++; $('#job').innerHTML = '<h2>Couldn’t load this job</h2><p>There’s no connection right now. Try again when you’re back online.</p>'; }
  S.cur = id; need.see(id + ''); stat();
  const o = need.offsets()[0]; if (o && o[0] !== S.off) { if (S.off !== undefined && S.opened > 6) pulse.log(`Navigation pattern changed: predicted next-job offset is now ${o[0] > 0 ? '+' : ''}${o[0]} (learned from your navigation)`, 'prefetch'); S.off = o[0]; }
}
// Offline edit queue (IndexedDB; one database per mode and embed so copies never flush each other's edits) with idempotency keys; gzip when the link is at risk
const idb = new Promise(r => { const q = indexedDB.open('pulse-' + (ON ? 'on' : 'off') + (QS.get('embed') ? '-emb' : ''), 1); q.onupgradeneeded = () => q.result.createObjectStore('q', { keyPath: 'k' }); q.onsuccess = () => r(q.result); });
const tx = async (m, f) => { const d = await idb; return new Promise(r => { const q = f(d.transaction('q', m).objectStore('q')); q.onsuccess = () => r(q.result); }); };
const editGz = n => { const a = pulse.lastPlan?.actions.find(x => x.kind === 'edit'); return a ? a.variant === 'gzip' : pulse.shouldCompress(n); };   // the planner's decision, with a fallback before the first plan
let busy = 0;
async function flush() {
  if (busy) return; busy = 1;
  try {
    for (const r of await tx('readonly', s => s.getAll())) {
      const raw = new TextEncoder().encode(JSON.stringify({ note: r.note })); let body = raw; const h = { 'x-idem': r.k, 'content-type': 'application/json' };
      if (ON && editGz(raw.length) && window.CompressionStream) {
        const tc = performance.now(); body = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()); h['content-encoding'] = 'gzip'; pulse.learnCpu(raw.length, performance.now() - tc);
      }
      const c = new AbortController(), t = setTimeout(() => c.abort(), 4000);
      const x = await fetch(`api/orders/${r.id}`, { method: 'POST', body, headers: h, signal: c.signal }); clearTimeout(t);
      if (!x.ok) throw 0; await tx('readwrite', s => s.delete(r.k)); S.sent += body.length; S.raw += raw.length; pulse.log(`Queued edit replayed: ${raw.length} B raw, ${body.length} B on the wire`, 'queue'); emit('sync');
    }
  } catch {}
  busy = 0; stat();
}
$('#save').onclick = async () => { await tx('readwrite', s => s.put({ k: crypto.randomUUID(), id: S.cur, note: $('#note').value })); pulse.log('Edit added to persistent queue', 'queue'); emit('queue'); stat(); flush(); };
$('#photo').onclick = attachPhoto;
$('#log').onclick = () => { $('#note').value = Array.from({ length: 60 }, (_, i) => `Reading ${i + 1}: pressure 4.${i % 9} bar, temperature stable, no leaks found.`).join('\n'); };
$('#prev').onclick = () => open(S.cur - 1); $('#next').onclick = () => open(S.cur + 1);
const step = () => { const v = $('#dir')?.value; return v === 'r' ? Math.floor(Math.random() * 400) - S.cur : +(v || 1); };
$('#auto').onclick = () => { if (S.auto) { clearInterval(S.auto); S.auto = null; $('#auto').textContent = 'Start technician route'; } else { open(S.cur + step()); S.auto = setInterval(() => open(S.cur + step()), 5000); $('#auto').textContent = 'Stop technician route'; } };
$('#scn').onchange = () => { const v = $('#scn').value; $('#mout').checked = false; if (v === 'manual') return $('#mset').click(); fetch('lab/scenario?name=' + v); };   // a named scenario replaces any forced outage; 'manual' re-applies the sliders

// Planner output -> prefetch via the broker
function plan() {
  if (window.WP?.quiet) return;
  const k = { Healthy: 3, Watch: 5, Prepare: 8, Degraded: 8, Recovering: 4, Offline: 0 }[pulse.state], tier = pulse.tier();
  const items = need.ahead(S.cur + '', k || 8).map(x => ({ ...x, crit: 1, size: 40000 + TS[tier], state: life.state(x.id, tier) ?? 'candidate', cooling: life.cooling(x.id, tier) }));
  const pend = life.list().filter(o => o.state === 'requested' || o.state === 'downloading');
  const P = pulse.planAll({ items, cap: pulse.state === 'Healthy' ? 450000 : undefined, pendingBytes: life.bytes(['requested', 'downloading']), heldBytes: life.bytes(['cached']), pendingReq: pend.length * 2, editBytes: S.qbytes || 0 });
  pulse.lastPlan = P;                                         // the displayed decisions ARE the executed decisions
  const pick = !k ? [] : P.actions.filter(a => a.kind === 'prefetch' && a.decision === 'select').map(a => a.item);
  if (pick.length) {
    const bid = ++S.bid; pick.forEach(x => life.set(x.id, tier, 'requested', { bid, at: performance.now() }));
    emit('plan'); emit('prefetch'); post({ bid, prefetch: pick.flatMap(x => [`api/orders/${x.id}`, `img/${x.id}?q=${tier}`]) });
    pulse.log(`Requested preparation of ${pick.length} job(s), about ${Math.round(pick.reduce((a, x) => a + x.size, 0) / 1000)} KB, at ${tier} photo quality (not yet confirmed)`, 'prefetch', {   // the planner's actual record, not a description of it
      chosen: pick.map(x => ({ id: x.id, p: +x.p.toFixed(2) })), considered: P.actions.filter(a => a.kind === 'prefetch' && a.decision !== 'select').slice(0, 5).map(a => ({ op: a.op, decision: a.decision, reason: a.reason })),
      limits: { ...P.limits }, used: { ...P.used }, reserve: pulse.reserve, tier, trust: +pulse.trust.toFixed(2), state: pulse.state });
  }
}
// Sense: 1 Hz probes (RTT) plus a small throughput probe every third tick
async function sense() {
  let fail = 0, bw = 8, n = 0;
  for (;;) {
    const t0 = performance.now(); let rtt = 2500;
    try { const c = new AbortController(), to = setTimeout(() => c.abort(), 2500); await fetch('pulse/ping?' + n, { signal: c.signal, cache: 'no-store' }); clearTimeout(to); rtt = performance.now() - t0; fail = 0; } catch { fail++; }
    if (!fail && n++ % 3 === 0) {
      try { const t1 = performance.now(), c = new AbortController(), to = setTimeout(() => c.abort(), 3000);
        await (await fetch('pulse/probe?b=40000&n=' + n, { signal: c.signal, cache: 'no-store' })).arrayBuffer(); clearTimeout(to);
        bw = Math.min(50, .32 / Math.max(.02, (performance.now() - t1 - rtt) / 1000)); } catch { bw = .1; }
    }
    if (fail) { bw = 0; n = 0; }            // re-measure throughput on the first successful ping after a failure
    pulse.tick({ rtt, bw, fail }); emit('sense'); emit('forecast'); post({ mode: pulse.state }); plan();
    if (['Healthy', 'Watch', 'Prepare', 'Recovering'].includes(pulse.state)) flush();
    S.hist.push(pulse.state); if (S.hist.length > 60) S.hist.shift(); hud();
    await sleep(Math.max(0, 900 - (performance.now() - t0)));
  }
}
async function sync() {                                     // background refresh: cadence set by the planner
  for (;;) {
    const d = pulse.lastPlan?.actions.find(a => a.kind === 'sync'); if (!ON || d?.decision !== 'defer') try { await api('api/summary', 3000); S.bg++; } catch {}   // WebPulse follows the planner's sync decision
    await sleep(ON ? pulse.syncMs() : 5000);
  }
}
async function stat() {
  $('#okf').textContent = `${S.ok} / ${S.fail}`; $('#saved').textContent = S.saved; $('#bg').textContent = S.bg;
  $('#bytes').textContent = `${S.raw} → ${S.sent}`; const q = await tx('readonly', s => s.getAll()); S.qbytes = q.reduce((a, r) => a + (r.note?.length || 0), 0); $('#queue').textContent = q.length;
}
function hud() {
  const i = pulse.info; $('#state').textContent = i.state; $('#state').className = i.state;
  $('#p15').textContent = i.p15.toFixed(2);
  $('#bw').textContent = `${(i.bwP10 ?? 0).toFixed(1)} Mbps / ${Math.round(i.rtt)} ms`;
  $('#strip').innerHTML = S.hist.map(s => `<i class="${s}"></i>`).join('');
}
setInterval(async () => { try { const t = await (await fetch('lab/state')).json(); $('#truth').textContent = t.out ? 'outage' : `${t.bw.toFixed(1)} Mbps / ${Math.round(t.rtt)} ms`; $('#scn').value = t.name in { tunnel: 1, commute: 1, congested: 1, lift: 1, flapping: 1, steady: 1 } ? t.name : $('#scn').value; } catch {} }, 1000);
if (ON) sense(); else $('#state').textContent = 'No forecasting';
sync(); stat();

$('#trace').onchange = async e => {                         // replay a real trace: kbps per line, or Riiser et al. HSDPA logs
  const f = e.target.files[0]; if (!f) return;
  const k = (await f.text()).split('\n').filter(Boolean).map(l => { const c = l.trim().split(/\s+/).map(Number); return c.length >= 6 ? c[4] * 8 / c[5] : c[0]; }).filter(Number.isFinite);
  if (k.length < 5) return; post({ lab: { name: 'trace', trace: k } });
  if (![...$('#scn').options].some(o => o.value === 'trace')) $('#scn').add(new Option('your trace', 'trace')); $('#scn').value = 'trace';
};

navigator.serviceWorker.addEventListener('message', e => {   // real outcomes reported by the broker
  const m = e.data || {};
  if (m.started) for (const o of L.values()) if (o.bid === m.started.bid && o.state === 'requested') o.state = 'downloading';
  const r = m.prefetched; if (!r) return;
  const okU = new Set(r.okUrls); let good = 0, bad = 0, bytes = 0;
  for (const o of L.values()) if (o.bid === r.bid && (o.state === 'requested' || o.state === 'downloading')) {
    if (okU.has(`api/orders/${o.id}`) && okU.has(`img/${o.id}?q=${o.tier}`)) { o.state = 'cached'; good++; bytes += jobBytes(o); emit('confirmed', { id: o.id }); } else { o.state = 'failed'; o.at = performance.now(); bad++; }
  }
  if (bad) emit('prefetchfail', r);
  pulse.log(`Prefetch outcome: ${good} job(s) confirmed in cache (${Math.round(bytes / 1000)} KB)${bad ? `, ${bad} failed (retry after cooldown)` : ''}`, 'prefetch'); emit('prefetched', { ...r, good, bad });
});
// Photo attach: a real compute-location decision made by the shared planner (resize on device vs upload the original)
async function attachPhoto() {
  const cvs = document.createElement('canvas'); cvs.width = 1600; cvs.height = 1200; const g = cvs.getContext('2d'), gr = g.createLinearGradient(0, 0, 1600, 1200); gr.addColorStop(0, '#25334C'); gr.addColorStop(1, '#B5F36A'); g.fillStyle = gr; g.fillRect(0, 0, 1600, 1200);
  for (let i = 0; i < 3000; i++) { g.fillStyle = `hsl(${Math.random() * 360} 50% 50% / .5)`; g.fillRect(Math.random() * 1600, Math.random() * 1200, 30, 30); }
  const blob = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q)), raw = await blob(cvs, .95);
  let body = raw, how = 'original', est = '';
  if (ON) {
    const P = pulse.planAll({ photo: { raw: raw.size, small: Math.round(raw.size * (S.ratio ?? .2)), localMs: S.localMs ?? 250 }, editBytes: S.qbytes || 0 }), a = P.actions.find(x => x.kind === 'compute'); est = a.benefit;
    if (a.variant === 'local') { const t0 = performance.now(), s = document.createElement('canvas'); s.width = 800; s.height = 600; s.getContext('2d').drawImage(cvs, 0, 0, 800, 600); body = await blob(s, .6); const ms = performance.now() - t0; S.localMs = S.localMs ? .7 * S.localMs + .3 * ms : ms; S.ratio = body.size / raw.size; how = 'resized on device'; }
    pulse.log(`Photo placement: ${a.op} (${a.reason})`, 'prefetch');
  }
  try { const c = new AbortController(), to = setTimeout(() => c.abort(), 6000); const x = await fetch('api/photo', { method: 'POST', body, signal: c.signal, headers: { 'x-pulse': ON ? 'on' : 'off' } }); clearTimeout(to); if (!x.ok) throw 0; S.photos++; S.photoBytes += body.size; pulse.log(`Photo uploaded: ${how}, ${Math.round(body.size / 1000)} KB${est ? ' (' + est + ')' : ''}`, 'queue'); }
  catch { pulse.log(`Photo upload failed (${how}); photos are not queued in this prototype`, 'queue'); }
  stat();
}
if (!ON) { setInterval(flush, 5000); addEventListener('online', flush); }   // baseline: reactive replay on a timer and on the online event
window.WP = { pulse, S, need, plan, bus, open, life, attachPhoto, quiet: false };
