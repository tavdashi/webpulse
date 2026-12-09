# Demonstration script (about 3 minutes)

1. **Problem (15 s).** Top of the page: "The network changes. Your application doesn't have to break." Point at the landscape and the state readout.
2. **Run the experiment (60 s).** *Live experiment*, press **Run repeatable experiment**. Two copies of the same app share one simulated tunnel: WebPulse left, a reactive PWA right. Watch the 13 steps light up from real events (forecast, prefetch confirmed, outage, served offline, edit queued, synchronized). Use **Pause** to freeze the network clock while you talk; **Reset** returns to a clean state.
3. **Controlled comparison (45 s).** *Counterfactual replay*: pick **tunnel**, press **Replay all strategies**. Same trace, same user: show the rows (Naive, Reactive, WebPulse and the ablations). Drag the "Inspect second" slider into the outage and point out what each strategy had prepared.
4. **Change the weather (30 s).** *Weather Lab*: pick **commute**, or move the Bandwidth slider after Apply and tick **Force outage**. The state machine moves Healthy, Watch/Prepare, Offline, Recovering, Healthy.
5. **See the decisions (20 s).** *Resilience Budget* and *Decision ledger*: open an entry to see the alternatives the planner held back and the budgets at that moment.
6. **Honest evidence (10 s).** *Benchmark*: choose "Success, degraded %" and "Transferred MB". Say the cost out loud: about 3x the bytes; the network forecast helps on ramps, not on abrupt outages or the real traces.
