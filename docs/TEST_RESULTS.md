# Test report (real output, generated in this session)

Environment: Node 22, Chromium via Playwright, repository served on localhost. Nothing is skipped or hidden. Run the commands in README "Reproduce" to regenerate.

## What is and is not covered
Covered: engine state machine, forecasting hygiene (no future leakage, determinism, missing probes), budget guarantees (critical priority, monotone shrinkage, limits respected, failure releases, distinct lifecycle states, no recovery bursts), self-distrust gate, ledger records, every homepage control, experiment start/pause/resume/reset/repeat, replay determinism, tablet and mobile layout, console errors, offline reload, IndexedDB persistence across reload and tab close, idempotent delivery.
**Not covered:** browsers other than Chromium; Service Worker *update* flow; conflict resolution (not implemented); partial-sync failure mid-batch; real network (everything is simulated); visual regression.

## Defects found and fixed by these tests
1. Experiment Reset left a running timer that threw about 90 uncaught errors per 90 s and let a second run overlap the first (reproduced before the fix).
2. Planner could start up to 29 transfers in one second (Prepare) and 8-10 on recovery; added per-state start cap and in-flight cap.
3. Forced-outage checkbox stayed checked after choosing a named scenario; manual sliders did not apply until a second click.
4. Service worker kept one global engine mode, so the page and the experiment iframes overwrote each other's mode (now per client).
5. `ui.js` and `core/sim.js` were missing from the offline shell cache.
7. The page loaded Google Fonts from an external host; where the network is blocked (CI) that request failed with `net::ERR_FAILED` and failed the console-error test. Fonts are now self-hosted in `fonts/` (OFL); the test blocks all non-local traffic and no longer has an ignore-list.
6. Scenario changes silently zeroed the backend's applied counter (now explicit `reset`).

## Unit tests (`npm test`)
```
ok    healthy link stays Healthy and risk is low
ok    rising RTT + falling bandwidth raises risk before the link is weak
ok    outage -> Offline -> Recovering -> not instantly Healthy
ok    forecast exposes no latency trajectory (only what the engine computes)
ok    shared allocation: selected prefetches never exceed ANY of the four budgets
ok    cached jobs and in-flight prefetches are not selected again; pending bytes are committed against the budget
ok    a failed job is a candidate again after cooldown, but is deferred while cooling
ok    request capacity is a separate budget: high RTT shrinks it and defers prefetch
ok    every planned action carries cost, benefit, priority, eligibility, rule, decision and a reason
ok    edits: gzip is planned only off a healthy link and when CPU budget allows; offline defers
ok    compute placement follows bandwidth and respects the CPU budget
ok    offline rejects prefetch and defers sync; healthy link keeps full photo quality
ok    time-to-degradation is null (not an invented number) when risk never crosses 0.5; planning horizon is labelled separately
ok    Need: prior alone predicts n+1 and is labelled prior
ok    Need: after a route change the learned offset overrides the prior
ok    Need: clearing the prior removes only the prior
       coverage ACI 0.900 vs fixed 0.903 (target 0.900)
ok    ACI keeps lower-bound coverage near 90% on a noisy stationary series; fixed quantile is reported alongside
       0.065 ms per second of engine work
ok    engine cost: one tick + 31 forecasts is far below a frame budget (worker not needed)
ok    budget: a queued user edit (critical) is always planned, even when the link cannot afford any speculative prefetch
ok    budget: with room for only one job, the higher-criticality job wins over a more probable low-criticality one
ok    budget: speculative prefetch shrinks monotonically as the link worsens
ok    budget: a larger foreground reserve never increases what prefetch may spend
ok    budget: prefetch bytes never exceed (window x safe bandwidth x (1 - reserve)) even with unlimited candidates
ok    budget: a failed prefetch releases its reserved bytes (the same budget is available again)
ok    budget: pending, cached, failed and candidate jobs stay distinct and only candidates cost anything
ok    budget: offline never starts a prefetch; recovery does not release an uncontrolled burst
ok    budget: the uncoordinated ablation really is uncoordinated (it can exceed the coordinated budget)
ok    forecast: no future leakage. The first 300 s of a 600 s run are identical to a 300 s run (same seed)
ok    forecast: simulator is deterministic for a given seed and differs across seeds
ok    forecast: ablation switches change exactly what they claim
ok    forecast: missing / failed probes are handled (fail>0 never poisons the bandwidth window, no NaN)
ok    forecast: every outcome metric is within its range on every synthetic scenario (Brier 0..1, ECE 0..1, rates 0..100)
ok    self-distrust: warnings that keep failing to materialise lower the forecast trust score (past data only)
ok    self-distrust: with the gate on, unreliable warnings cannot raise Prepare and the speculative budget shrinks; gate off is unaffected
ok    self-distrust: a trustworthy forecaster keeps its trust (warnings before real outages come true)
ok    ledger: planner decisions are recorded with the real alternatives (log accepts a decision record)
36 passed
```

## Homepage end to end (`python3 test/e2e_home.py`)
```
PASS every navigation / call-to-action link targets an existing section
PASS nav click scrolls to its section
PASS hero shows a live engine state  [Healthy]
PASS hero freeze toggles label and aria-pressed
PASS hero freeze toggles back
PASS manual Apply changes the simulated network (engine's probes see it)  [2.0 Mbps / 500 ms]
PASS in manual mode sliders apply live  [5.0 Mbps / 500 ms]
PASS forcing an outage is applied live
PASS engine reaches Offline after a forced outage  [Offline]
PASS choosing a named scenario clears the forced outage (no stale checkbox)  [8.0 Mbps / 40 ms]
PASS engine goes Offline -> Recovering -> Healthy (not instantly)  [Healthy]
PASS scenario clock pauses
PASS step +5 s advances a paused clock
PASS play resumes the clock
PASS restart returns the clock to ~0
PASS every scenario in the selector exists in the lab
PASS horizon slider updates its label
PASS reserve slider changes the planner's reserve
PASS Execute preparation runs without error
PASS ledger filter works
PASS Next / Previous job open jobs  [2 / 0]
PASS saved edit is delivered (queue returns to 0 on a healthy link)  [0]
PASS Attach photo completes
PASS architecture node selects
PASS benchmark metric buttons redraw the chart
PASS reliability diagram selector works
PASS replay runs all strategies  [11]
PASS replay is deterministic (same seed -> same numbers)
PASS replay result agrees in direction with benchmark (WebPulse > reactive while degraded, tunnel)  [66.0 vs 0.0]
PASS replay scrubber shows engine state at that second
PASS experiment starts both copies  [Running: simulated tunnel on one shared clock, same route in both. Not field data.]
PASS both copies run the same route
PASS Pause freezes the network clock and the route
PASS Resume continues the run
PASS Reset mid-run stops everything: idle, button re-enabled, no later page errors
PASS Reset restores a clean state (no steps, no summary)
PASS a second run starts cleanly after Reset
PASS no uncaught errors on the desktop homepage
PASS tablet: no horizontal page overflow
PASS tablet: replay works
PASS tablet: no uncaught errors
PASS mobile: no horizontal page overflow
PASS mobile: dock Prepare button is visible and works
PASS mobile: touch targets are at least 40 px tall
PASS mobile: replay works
PASS mobile: no uncaught errors
PASS offline reload still renders the app from the service worker cache

47/47 passed
```

## Offline durability and recovery (`python3 test/e2e_offline.py`)
```
PASS link is down and the engine is Offline
PASS offline navigation fails visibly instead of pretending (job not cached -> error)
PASS an offline edit is stored locally and counted as waiting (not as synced)  [1]
PASS pending edit survives a page reload (IndexedDB)  [1]
PASS pending edit survives closing and reopening the tab  [1]
PASS still not claimed as delivered while the link is down
PASS after recovery the edit is delivered and the queue empties only on a confirmed response  [0]
PASS backend applied the offline edit exactly once; any replay of an already-applied edit was suppressed (lost-ACK safe)  [applied=1 dedup=1]
PASS replaying the same idempotency key three times applies once and suppresses two  [{'name': 'steady', 't': 2.546, 'paused': False, 'bw': 8, 'rtt': 40, 'in': 74, 'raw': 74, 'applied': 1, 'dedup': 1} -> 2,3]
PASS full lifecycle observed: Healthy, a pre-outage alert, Offline, Recovering, Healthy  [['Degraded', 'Healthy', 'Offline', 'Prepare', 'Recovering', 'Watch']]
PASS jobs were served offline from confirmed preparation during the tunnel  [7]
PASS no uncaught errors

12/12 passed
```
