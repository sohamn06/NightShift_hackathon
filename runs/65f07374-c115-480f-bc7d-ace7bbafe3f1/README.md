# NightGuard formal shift · 65f07374-c115-480f-bc7d-ace7bbafe3f1

This is a **post-run audit**, not a new execution. The original morning report says `completed`, `verified`, and `durationMet: false`. These describe different things.

| Measure | Recorded or derived value |
| --- | ---: |
| UTC start | 2026-12-21 20:23:00.242 |
| UTC end | 2026-12-22 03:23:00.257 |
| Wall clock (end minus start) | 07:00:00.015 |
| Heartbeat-supported monitoring | 06:59:56.295 |
| Not credited | 00:00:03.720 |
| Margin above the six-hour duration requirement | 00:59:56.295 |
| Shortfall against the configured seven-hour monitoring target | 00:00:03.705 |

The 5,021 heartbeats form 5,020 consecutive same-worker intervals. None exceeded 15 seconds; the longest was 12.728 seconds. Startup (3.713 s) and the tail after the final heartbeat (0.007 s) were not credited. The **six-hour duration threshold is met**, not seven full monitored hours. Monitoring includes scheduled waits, not seven hours of model inference. This comparison is not an organizer decision or proof of other qualification criteria.

## Execution and verification

- [Full sanitized event log](events.jsonl), [morning report](morning.md), [machine-readable report](morning.json), [hashes](manifest.json).
- Local preflight passed. 138 completed Omega workflows, 828 checkpoint records, no failed cycles, restarts or recoveries. No deliberate interruption or safety canary was run in this formal shift.
- [First Scout scan](scan-1.tap): 6/9 passed. Scout `run_52ec2abb-8eba-47d0-aa97-ad073b663ca9` called `run_regression` once. Three equality cases failed.
- One headless Tirion request. The recorded receipt on [event line 15](events.jsonl#L15) names `ollama`, effective model `qwen3.5:4b`, one model step and status `completed`. The [patch](candidate.patch) changes only three comparisons in `dispatch.mjs`; the original tests and package were unchanged.
- Guardian `run_a4eea7bf-c8e7-48a8-a764-b5b500655685` received that Scout run ID and called `verify_regressions` once. [Guardian](guardian.tap) and all 137 subsequent Scout scans passed 9/9, including the [last scan](scan-138.tap). All 139 Omega receipts have distinct run IDs, positive token counts and one tool call each on `ollama/qwen3.5:4b`.
- The SQLite integrity check passed. The 6,134 ordered history rows (689–6822) matched the original JSONL, JSON event array and Markdown timeline. All 139 TAP files were checked. The original report links `scan-1.tap` twice because it is both the first scan and the handoff artifact; this is not a second scan.

## Provenance and limits

Run `node runs/verify.mjs` from the project root with Node 24. This checks the public files without starting NightGuard or contacting a provider. The local custodian can also run `node runs/verify.mjs --original` against the private files. The private database, working trees, session data and unrelated shifts are not included.

The submitted copies replace local process IDs with stable role labels, omit the free-disk reading and strip absolute path prefixes from the first TAP file. No events, intervals, results or receipts were added or repaired. `manifest.json` records SHA-256 for the original and exported files. Hashes are post-run integrity checks, not signatures or independent provider attestations. The report revision is the digest of the three seeded demo files, **not** an application commit. The separate workspace hashes fingerprint the checkout at audit time only. No GitHub or SonarQube outcome is implied.
