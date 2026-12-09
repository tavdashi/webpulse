# WebPulse: forecast the network *and* the user, then spend one budget

A client-side engine that combines two forecasts, **what is the network about to do** and **what will the user need next**, and spends a single **Resilience Budget** across prefetching, queued-edit replay, compression, media quality, sync cadence and compute placement. Demo app: **PulseDesk** (field-service jobs). Fully static; runs on GitHub Pages and installs as a PWA. No server.

## Try it (first minute)
1. Open the site (Chrome or Edge). The first load installs the service worker and reloads once.
2. **Live experiment** → *Run repeatable experiment*: WebPulse and a strong reactive PWA face the same simulated tunnel; steps light up from real engine events. Pause / Resume / Reset are all functional and repeatable.
3. **Counterfactual replay** → *Replay all strategies*: ten strategies on one identical trace and seed (same simulator as the benchmark). Drag the slider to inspect each strategy's state at any second.
4. **Weather Lab**: pick a scenario, or set bandwidth / RTT / loss (live once *manual* is active) and force an outage.
5. **Resilience Budget** and **Decision ledger**: every action shows cost, benefit, priority, rule, decision, status and, for prefetch, the alternatives the planner held back and the budgets at that moment.

## What is original (and what is not)
No new algorithm is claimed. CUSUM-style detection, a Markov regime chain, Adaptive Conformal Inference, Service Workers and greedy knapsack are established. The contribution is **system-level**: both forecasts jointly drive one planner with six limits (network bytes, cache memory, CPU, requests, new transfers per tick, transfers in flight; deduct-first accounting; failures release reservations), an experimental self-distrust gate, and a **reproducible evaluation** (shared simulator, ablations, 30 seeds, CIs). Details, prior art and the closest patent family: `docs/NOVELTY.md`, `docs/RELATED_WORK.md`.

## Evidence in one paragraph (synthetic + replayed real traces; no field data)
Against a strong reactive PWA, WebPulse keeps far more opens working while the link is degraded (e.g. tunnel 76% vs 7%; real T-Mobile trace 73% vs 25%), at roughly **3x the bytes**, much of it wasted prefetch. Ablations say which parts earn their keep: the demand forecast and the coordinated budget (fewer bytes and less waste on all nine traces; higher success on the volatile and T-Mobile traces); the network forecast helps on ramp-style degradation (about +22 to +26 points in synthetic tunnel/commute) but **not** on abrupt outages or on the three real traces. ACI changes interval coverage, not task success. The risk output is a **score, not a calibrated probability** (mean ECE 0.244). All numbers: `docs/ABLATIONS.md`, `bench/results.md`; interpretation: `docs/EXPERIMENTS.md`.

## Reproduce
```
npm test                        # 36 unit tests
node bench/fetch-traces.mjs     # optional public cellular traces (not redistributed)
npm run bench                   # ~2 min; writes bench/results.{md,json} and docs/ABLATIONS.md
python3 -m http.server 8124 &   # then, with Playwright installed:
python3 test/e2e_home.py        # 47 homepage checks (desktop, tablet, mobile, offline reload, console errors)
python3 test/e2e_offline.py     # 12 offline-durability and recovery checks
```
Test output: `docs/TEST_RESULTS.md`.

## Layout
`core/engine.js` forecaster, demand predictor, planner · `core/sim.js` shared simulator + system definitions · `sw.js` Weather Lab (simulated network/backend) under the Pulse Broker · `app.js` probes, IndexedDB edit queue, lifecycle · `ui.js` visual layer · `fonts/` self-hosted fonts (no external requests) · `bench/` benchmark · `docs/` analysis.

## Deploy
Push to GitHub → Settings → Pages → branch `main` / root. Open `https://<you>.github.io/<repo>/`.

## Limitations (not hidden)
- **Simulation:** the network and backend are simulated inside the service worker (resets if the browser stops the worker). The benchmark user is synthetic and browses mostly in order, which the app prior predicts well, so demand-forecast gains are an upper bound. Latency for real traces is modelled. No field measurements.
- **Forecast:** abrupt drops with no precursor cannot be forecast. The score is uncalibrated. Latency and cache state are not forecast.
- **Cost:** about 3x the bytes of a reactive PWA; large wasted-prefetch share.
- **Sync:** edits are idempotent (key per edit) and persisted in IndexedDB, and are counted as delivered only after a confirmed response. There is **no conflict resolution** (the demo backend is last-write-wins) and photos are not queued offline.
- **Self-distrust gate:** experimental, off by default; evidence is mixed.
- **Browsers:** tested in Chromium only. Network Information API and Background Sync are not used. Engine runs on the main thread (~0.07 ms per second of work).
- **Service-worker updates:** the shell cache is versioned (`pulse-v9`); update flow beyond `skipWaiting` + `clients.claim` is not tested.
