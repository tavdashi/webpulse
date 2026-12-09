# Feature-to-evidence table

| Innovation / feature | Where implemented | Measurable benefit (honest) | Verification |
|---|---|---|---|
| Dual forecast (network risk + user demand) drives one decision | `core/engine.js` `Forecaster`, `Need`, `Pulse.planAll` | Big gain vs reactive PWA (degraded-period success, all traces). Network half adds gain only on ramps (synthetic); none on real traces | `docs/ABLATIONS.md` rows "no network forecast", "no demand prediction"; Replay section |
| Coordinated budget with six limits (bytes, memory, CPU, requests, starts per tick, in flight) | `Pulse.planAll` | Fewer bytes and less waste than uncoordinated prefetch on all 9 traces; higher success on volatile and T-Mobile | the "budget: ..." unit tests; ablation row "no coordinated allocation" |
| Critical work cannot be starved by speculation | `planAll` priority + reserve | Queued edits always planned; higher-criticality job wins a scarce budget | unit tests "queued user edit (critical)...", "higher-criticality job wins" |
| No uncontrolled bursts on recovery | per-state start cap, in-flight cap | Recovery starts at most 2 transfers per tick; fix for a defect (up to 29 starts/s) found by a new test | unit test "recovery does not release an uncontrolled burst" |
| Failed work releases reservations; distinct lifecycle states | `planAll`, `app.js` lifecycle | n/a (correctness) | unit tests "failed prefetch releases...", "pending, cached, failed and candidate stay distinct" |
| Uncertainty: pessimistic bound + ACI | `Forecaster` | Saves a few MB, no success gain; ACI changes coverage only | unit ACI coverage test; ablations "no uncertainty handling", "no ACI" |
| Self-distrust gate (experimental, off by default) | `Pulse.scoreWarnings`, `opts.trust` | Mixed: saves bytes, small degraded-success loss on commute/congested | 3 unit tests; ablation row "+ self-distrust gate" |
| Counterfactual Replay | `core/sim.js`, site section `#replay` | Reproducible controlled comparison of 10 strategies | `e2e_home.py` (determinism, 11 rows, scrubber); same code as the benchmark |
| Decision Ledger with real planner records | `app.js plan()` -> `pulse.log(.., detail)`, `ui.js ledger()` | Alternatives considered, budgets and trust are the planner's own record | unit test "ledger: planner decisions are recorded..." |
| No future leakage; deterministic simulator | `core/sim.js` | n/a | unit tests "no future leakage", "deterministic" |
| Forecast quality reporting (Brier, ECE, recall, precision, lead time, coverage) | `core/sim.js`, `bench/run.js` | Risk score is **not** calibrated (mean ECE 0.244) and is labelled a score | `bench/results.md` section 3 |
| Offline durability and idempotent sync | `app.js` (IndexedDB queue), `sw.js` | Edit survives reload and tab close; applied once; replays suppressed | `test/e2e_offline.py` (12 checks) |
| Homepage experiment: start, pause, resume, reset, repeat | `ui.js` run token, `sw.js` reset | Fixes orphaned timer (90 errors/90 s after Reset) and overlapping runs | `test/e2e_home.py` (47 checks) |
| Per-page engine mode in the service worker | `sw.js` `modes` map | Experiment iframes no longer overwrite each other's mode | e2e experiment checks |
