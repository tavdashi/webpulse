# WebPulse architecture

```
Weather Lab (simulated network + backend, inside sw.js)
   │ probes, responses
Pulse Sense (app.js)  →  Pulse Forecast (core/engine.js: Forecaster)  →  Pulse Planner (Pulse: state machine, budget, allocate)
                                                                              │ prefetch commands, tier, sync cadence
Page / PulseDesk  ⇄  Service Worker Broker (sw.js: cache-first when at risk, prefetch, replay)
```

- **Boundaries.** Sensing (`app.js`), forecasting and planning (`core/engine.js`, pure functions of samples, shared with the benchmark and tests), execution (`sw.js`), visual layer (`ui.js`, read-only consumer of engine state and a bus of real events).
- **Events.** `app.js` emits `sense`, `forecast`, `plan`, `prefetch`, `prefetched`, `prefetchfail`, `cache`, `queue`, `sync`. The Resilience Field and the Architecture map animate only on these. Prefetch outcomes come back from the service worker.
- **Resource model.** Bytes, cache memory and CPU milliseconds have separate budgets (`Pulse.allocate`). An operation must fit every budget it touches. No unit conversion.
- **Forecast outputs.** `P(degraded within h)` for any h, a pessimistic (ACI-calibrated lower quantile) and median bandwidth estimate. There is no latency or throughput trajectory forecast.
- **Worker decision.** The engine costs ~0.07 ms per second; moving it to a Web Worker is not justified by measurement.

## Update: preparation lifecycle and planner
- Lifecycle per job: candidate → selected → requested → downloading → confirmed in cache | failed → used. The page owns the state machine; the service worker acknowledges start and reports per-URL success. A job is *prepared* only when both its detail and image are confirmed.
- `Pulse.planAll(ctx)` evaluates sync, queued-edit replay (raw or gzip), photo placement, media tier and prefetch in one pass against four separate budgets, after deducting cached and in-flight work. The page executes from `pulse.lastPlan`.
- Not coordinated: the service worker's cache-strategy switch, and cache eviction.

## Update (v2): shared simulator, six limits, counterfactual replay
```
network trace f(t) ──► core/sim.js (runTrace) ◄── same code ──► bench/run.js (Node, 30 seeds)  and  ui.js Counterfactual Replay (browser)
                              │
 user-demand forecast (Need) ─┼─► Pulse.planAll ◄─ network forecast (Forecaster: regime chain + precursor + ACI bound)
                              │      six limits: network bytes · cache memory · CPU · requests · starts per tick · in flight
                              │      deducts cached + in-flight work first; failures release reservations
                              └─► optional self-distrust gate (trust from the engine's own resolved warnings)
```
- `core/sim.js` is the single simulator for benchmark and site. `SYSTEMS` defines every strategy and ablation.
- The service worker keeps engine mode **per client**, so the page and each experiment iframe cannot overwrite one another.
- The Decision Ledger entry for a prefetch stores the planner's real record: chosen jobs, held-back alternatives with reasons, limits and use, reserve, trust.
- Backend simulation applies a POST before its response is paced, so a mid-request outage loses the reply but not the write (lost-ACK); the retry is de-duplicated and counted in `dedup`.
