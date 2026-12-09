// WebPulse service worker = Weather Lab (simulated network + backend) underneath + Pulse Broker (the engine's executor) on top.
// Everything lives here so the app is fully static and runs from GitHub Pages.
importScripts('core/scenarios.js');
const SCN = globalThis.WP_SCN, BASE = new URL(self.registration.scope).pathname, C = 'pulse-v10', LC = 'lab-v1';
const SHELL = ['./', 'index.html', 'app.js', 'ui.js', 'core/engine.js', 'core/scenarios.js', 'core/sim.js', 'bench/results.json', 'fonts/fonts.css', 'fonts/space-grotesk-latin-500-normal.woff2', 'fonts/space-grotesk-latin-700-normal.woff2', 'fonts/inter-latin-400-normal.woff2', 'fonts/inter-latin-500-normal.woff2', 'fonts/ibm-plex-mono-latin-400-normal.woff2', 'fonts/ibm-plex-mono-latin-500-normal.woff2', 'bench/results.md', 'manifest.webmanifest', 'icon.svg'];
const modes = new Map(); let L = null, fn = SCN.tunnel; const stats = { in: 0, raw: 0, applied: 0, dedup: 0 }   // dedup = replays suppressed by the idempotency key
, seen = new Set();
const cn = on => (on ? 'pulse-on-v8' : 'pulse-off-v8');   // separate caches: baseline never benefits from WebPulse's prefetching
const enc = s => new TextEncoder().encode(s);
const sleep = (ms, sig) => new Promise((res, rej) => { const t = setTimeout(res, ms); sig?.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('aborted', 'AbortError')); }); });

// ---------- Weather Lab: scenario clock, persisted so it survives worker restarts ----------
function build() { fn = L.manual ? (() => L.manual) : L.trace ? (t => { const bw = L.trace[Math.floor(t) % L.trace.length] / 1000; return { bw, rtt: Math.min(3000, 40 + 300 / (bw + .05)), out: bw < .05 }; }) : (SCN[L.name] || SCN.tunnel); }
async function loadLab() { if (L) return; const m = await (await caches.open(LC)).match('lab'); L = m ? await m.json() : { name: 'tunnel', t0: Date.now() }; build(); }
async function setLab(o) { L = { name: o.name, t0: Date.now(), trace: o.trace, manual: o.manual }; build(); await (await caches.open(LC)).put('lab', new Response(JSON.stringify(L))); }
const now = () => L.pausedAt ?? Date.now(), cur = () => fn((now() - L.t0) / 1000);
const saveLab = async () => (await caches.open(LC)).put('lab', new Response(JSON.stringify(L)));
async function playback(a) { if (a === 'pause' && !L.pausedAt) L.pausedAt = Date.now(); else if (a === 'play' && L.pausedAt) { L.t0 += Date.now() - L.pausedAt; L.pausedAt = null; } else if (a === 'restart') { L.t0 = Date.now(); L.pausedAt = null; } else if (a === 'step') L.t0 -= 5000; await saveLab(); }
const fail = () => new TypeError('network unreachable');
async function paced(buf, type, sig) {                          // latency, then bytes at the scenario's bandwidth; outage drops the connection
  let n = cur(); await sleep(n.out ? 4000 : n.rtt, sig); if (cur().out) throw fail(); if (cur().loss > Math.random()) throw fail();   // packet loss: request-level failure
  let i = 0;
  const body = new ReadableStream({ async pull(c) {
    n = cur(); if (n.out) return c.error(fail()); if (i >= buf.length) return c.close();
    const k = Math.max(1500, Math.floor(n.bw * 12500)); c.enqueue(buf.subarray(i, i + k)); i += k; if (i >= buf.length) return c.close(); await sleep(100);
  } });
  return new Response(body, { headers: { 'content-type': type, 'cache-control': 'no-store' } });
}
// ---------- Simulated backend ----------
const KIND = ['Chiller service', 'Boiler inspection', 'Lift audit', 'Panel rewire', 'Pump swap'];
const ORD = Array.from({ length: 400 }, (_, i) => ({ id: i, title: `WO-${1000 + i} ${KIND[i % 5]}`, site: `Site ${String.fromCharCode(65 + i % 26)}-${i % 9 + 1}`, note: '', ver: 0 }));
const detail = o => enc(JSON.stringify({ ...o, history: Array.from({ length: 500 }, (_, k) => `Visit ${k + 1}: checked ${KIND[(k + o.id) % 5].toLowerCase()} readings, within tolerance, filter replaced.`) }));
const SZ = { hi: 110000, md: 40000, lo: 10000 };
const img = (id, q) => { const h = id * 37 % 360, hd = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 160"><defs><linearGradient id="a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(${h} 30% 24%)"/><stop offset="1" stop-color="hsl(${h} 25% 12%)"/></linearGradient></defs><rect width="320" height="160" fill="url(#a)"/><rect y="118" width="320" height="42" fill="#0b0f1a"/><rect x="22" y="34" width="70" height="92" rx="10" fill="hsl(${h} 18% 46%)"/><rect x="108" y="58" width="150" height="10" rx="5" fill="#9aa7b8"/><rect x="108" y="82" width="190" height="10" rx="5" fill="#7d8aa0"/><path d="M258 63h26v47" stroke="#9aa7b8" stroke-width="9" fill="none"/><circle cx="57" cy="64" r="20" fill="#e9e6de"/><path d="M57 64l12-10" stroke="#c4432f" stroke-width="3"/><circle cx="57" cy="64" r="3" fill="#101523"/><text x="12" y="150" fill="#e9e6de" font-size="11" font-family="monospace">Illustrative image · ${q.toUpperCase()} · WO-${1000 + id}</text><!--`; return enc(hd + '.'.repeat(Math.max(0, (SZ[q] || SZ.hi) - hd.length - 9)) + '--></svg>'); };
async function labFetch(req, sig) {                             // the simulated origin server behind the simulated network
  await loadLab(); const u = new URL(req.url), p = '/' + u.pathname.slice(BASE.length), q = u.searchParams; let m;
  if (p === '/pulse/ping') return paced(enc('1'), 'text/plain', sig);
  if (p === '/pulse/probe') return paced(new Uint8Array(Math.min(+q.get('b') || 40000, 2e6)), 'application/octet-stream', sig);
  if (p === '/api/summary') return paced(enc(JSON.stringify({ jobs: 400, at: Date.now() })), 'application/json', sig);
  if (p === '/api/photo' && req.method === 'POST') { const n = (await req.arrayBuffer()).byteLength; stats.photos = (stats.photos || 0) + 1; stats.photoBytes = (stats.photoBytes || 0) + n; return paced(enc(JSON.stringify({ ok: 1, bytes: n })), 'application/json', sig); }
  if ((m = p.match(/^\/api\/orders\/(\d+)$/))) {
    const o = ORD[+m[1]]; if (!o) return new Response('', { status: 404 });
    if (req.method === 'POST') {
      let b = new Uint8Array(await req.arrayBuffer()); stats.in += b.length;
      if (req.headers.get('content-encoding') === 'gzip') b = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      stats.raw += b.length; const k = req.headers.get('x-idem');
      if (!seen.has(k)) { seen.add(k); o.note = JSON.parse(new TextDecoder().decode(b)).note; o.ver++; stats.applied++; } else stats.dedup++;   // idempotent replay. The edit is applied BEFORE the paced response, so an outage mid-request loses the reply but not the write (lost-ACK fault); the retry is then de-duplicated
      return paced(enc(JSON.stringify({ ok: 1, ver: o.ver })), 'application/json', sig);
    }
    return paced(detail(o), 'application/json', sig);
  }
  if ((m = p.match(/^\/img\/(\d+)$/))) return paced(img(+m[1], q.get('q') || 'hi'), 'image/svg+xml', sig);
  return new Response('', { status: 404 });
}
// ---------- Pulse Broker ----------
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(SHELL))); });
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('message', e => {
  const d = e.data; if (d.mode && e.source) modes.set(e.source.id, d.mode);   // engine state is per page: the parent page and each experiment iframe have their own
  if (d.reset) { seen.clear(); for (const o of ORD) { o.note = ''; o.ver = 0; } stats.in = stats.raw = stats.applied = stats.dedup = 0; }
  e.waitUntil((async () => {
    await loadLab(); if (d.lab) await setLab(d.lab); if (d.play) await playback(d.play);
    if (d.prefetch) { for (const c of await clients.matchAll()) c.postMessage({ started: { bid: d.bid } }); const res = await Promise.all(d.prefetch.map(async u => {
      try { const url = new URL(u, self.registration.scope), r = await labFetch(new Request(url, { headers: { 'x-pulse': 'on' } }), AbortSignal.timeout(8000)); if (!r.ok) throw new Error('http ' + r.status); await (await caches.open(cn(true))).put(url.href, r); return [u, 1]; } catch { return [u, 0]; }
    }));
      for (const c of await clients.matchAll()) c.postMessage({ prefetched: { bid: d.bid, ok: res.filter(x => x[1]).length, total: res.length, okUrls: res.filter(x => x[1]).map(x => x[0]), failed: res.filter(x => !x[1]).map(x => x[0]) } }); }
  })());
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (u.origin !== location.origin || !u.pathname.startsWith(BASE)) return;
  const p = '/' + u.pathname.slice(BASE.length);
  if (p.startsWith('/lab/')) return e.respondWith(labApi(u, p));
  if (p.startsWith('/pulse/') || r.method !== 'GET' && /^\/(api|img)\//.test(p)) return e.respondWith(labFetch(r, r.signal));
  if (/^\/(api|img)\//.test(p)) return e.respondWith(data(r, u, e.clientId));
  if (r.method === 'GET') e.respondWith(shell(r));
});
async function labApi(u, p) {
  await loadLab();
  if (p === '/lab/scenario') { const n = u.searchParams.get('name'); if (SCN[n]) await setLab({ name: n }); }
  return new Response(JSON.stringify({ name: L.name, t: (now() - L.t0) / 1000, paused: !!L.pausedAt, ...cur(), ...stats }), { headers: { 'content-type': 'application/json' } });
}
async function hit(u, on) {
  const c = await caches.open(cn(on)); let m = await c.match(u.href);
  if (!m && u.pathname.includes('/img/')) for (const q of ['hi', 'md', 'lo']) { m = await c.match(u.origin + u.pathname + '?q=' + q); if (m) break; }
  return m;
}
const cached = m => { const h = new Headers(m.headers); h.set('x-from-cache', '1'); return new Response(m.body, { status: 200, headers: h }); };
async function net(r, ms, on) {
  const x = await labFetch(r, AbortSignal.timeout(ms)); (await caches.open(cn(on))).put(r.url, x.clone()).catch(() => {}); return x;
}
async function data(r, u, cid) {                                     // x-pulse: off = a good reactive PWA (network-first with timeout, cache fallback)
  const on = r.headers.get('x-pulse') === 'on';
  if (on && ['Prepare', 'Degraded', 'Offline'].includes(modes.get(cid) ?? 'Healthy')) { const m = await hit(u, on); if (m) return cached(m); }   // cache-first once risk is high
  try { return await net(r, on ? 3500 : 3000, on); } catch { const m = await hit(u, on); return m ? cached(m) : new Response('offline', { status: 503 }); }
}
async function shell(r) {
  const c = await caches.open(C), m = await c.match(r, { ignoreSearch: true });
  const f = fetch(r).then(x => { if (x.ok) c.put(r, x.clone()); return x; }).catch(() => m);
  return m || f;
}
