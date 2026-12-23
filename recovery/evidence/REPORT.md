# NightGuard local pull-the-plug smoke — PASS

**2026-12-23 UTC · Shift `3c557d88-d47b-4571-83a3-debfd1e2df1b`**

The original worker was killed after Tirion's completed proposal was committed to SQLite, but before Guardian ran. A new worker loaded the same checkpoint and verified the saved proposal. **One repair request, one completed proposal, zero requests after restart, zero duplicates in this shift.** One Guardian execution, one rejected safety canary, two Scout executions and no failed cycles.

## Scope and provenance

- Fetched `origin/main`, fast-forwarded the inactive local `main` by fetch, and switched from the identical feature tree. Local `main`, `origin/main` and live remote `main` matched `f282c660c94f3ede4288811f0a0c916ca4a951f3` after the run (clean, 0 ahead/0 behind). No merge, commit or push.
- Node 24.21.0, Git 2.56.0.windows.3, Tirion 0.5.0.983+a793bae22837, local Ollama `qwen3.5:4b` (`d8b0f5e9760c`). Preflight ready; no provider, model, validator or engine changes. No CI rerun or new SonarQube verdict.
- NightGuard seeded the trusted parcel-dispatch demo in a new isolated `repo/` and prepared a separate `candidate/`. Template SHA-256: `cb4834b53e27673491f18a64950b3f35b965e726356a44707fec575d73af0961`. Only three comparison operators changed. Both trees passed the engine's integrity checks against the original tests and recorded proposal.
- Wall time **8m 05.107s**; credited monitoring **6m 33.206s**; uncredited **1m 31.901s**. Two excluded heartbeat gaps (15.827s late and 75.340s restart), plus startup/rounding. The pilot stopped after its second scan, before its 09:08:57.490 scheduling deadline. `durationMet: false` refers to the full 9-minute target, not the requested 5–10 minute smoke range. This was not an overnight qualification run.

## Timeline and execution receipts (UTC)

| Time | Observed event |
|---|---|
| 08:59:57.490 | Shift began; original PID 10652. |
| 09:00:18.483 | Omega Scout `run_0d39b909-5fb3-4540-8d57-0b208996d410`, `run_regression` ×1, 310 tokens: **6/9**, exit 1. Failures: `pickupClosed offset 0`, `fitsInVan offset 0`, `canRetry offset 0`. |
| 09:00:18.493 | One `repair.requested` covering the three findings. |
| 09:01:12.097 | Headless Tirion receipt: provider `ollama`, effective `qwen3.5:4b`, `completed`, 1 model step. No Tirion session ID is recorded by the engine. |
| 09:01:12.102 | `omega.checkpoint` committed, `after_superstep`, next `guardian`. |
| 09:01:12.123 | External observer read SQLite: `running`, `proposed`, one request, one proposal, zero Guardian handoffs. |
| 09:01:12.124–12.145 | Observer sent `SIGKILL` to its own worker 10652 and observed exit by `SIGKILL`. |
| 09:01:12.150 | Reopened SQLite: same shift, deadline, checkpoint and proposal digests. |
| 09:02:19.875 | `npm.cmd run resume` recorded `shift.resumed` (supervisor 24412). |
| 09:02:24.478 | New worker 8760 recorded `omega.resuming` with the original checkpoint ID. |
| 09:02:24.496 | Validator rejected the pilot's separate unsafe canary. |
| 09:02:45.758–45.767 | Omega Guardian `run_920b8e15-f77d-46c2-95c8-712d1d8b12ae`, `verify_regressions` ×1, 459 tokens: **9/9**, exit 0. |
| 09:08:02.567 | Omega Scout `run_5123e0d0-1a39-4337-a627-a422246b2077`, `run_regression` ×1, 310 tokens: **9/9**, exit 0. |
| 09:08:02.597 | `completed`, operation `verified`. |

All Omega receipts report `ollama/qwen3.5:4b`. The pre-kill and post-exit checkpoint was `workflow_checkpoint_34aeba37-1470-4729-afce-bc4ed1e20c77` (SHA-256 `ed1656f1ce40f5d8a38eddb822abeb73bd88f30238ae859b084a71dcf93b1a6b`). Proposal SHA-256: `15ca86c0a9cb986c34f91ef3119ce5381a7a07fd483f82b1286ff60fe394bf6d`.

This was an externally interrupted worker, not a host power outage. The supervisor's automatic restart counter is zero because the restart was explicit. Omega warned that no durable tool journal was installed. This test demonstrates recovery **between steps**, not exactly-once semantics inside an external request.

## Earlier failed attempt — retained separately

Shift `02da1912-4b51-45ea-be0c-630298cf2e06`, 08:54:01.936–08:55:26.154, **BLOCKED** before fault injection. Scout `run_fc1a3b64-79b3-4964-ba0d-e1bfa932c36b` found the same three failures (6/9). One request, `repair.uncertain`, no confirmed Tirion receipt or Guardian verification. No kill or resume was attempted on it. A separate expiry probe also failed; a non-repair CLI health check exposed a sandbox session-directory access denial. With approved filesystem access the local health check completed. The successful shift used a fresh target and ledger ID, not a replay. Two requests across two distinct shifts; only one confirmed completion.

## Public evidence

[Timeline, observer records, earlier attempt and receipts](recovery.json) · [SHA-256 manifest](manifest.json) · [Candidate diff](candidate.patch) · [Baseline](scan-1.tap) · [Guardian](guardian.tap) · [Rescan](scan-2.tap)

Run `node recovery/verify.mjs` from the repository root with Node 24. This checks the public files only. The timeline omits routine heartbeats and machine preflight details. The baseline TAP omits private locations and stack traces. Original artifact digests in `recovery.json` describe the private capture; the manifest covers these public copies.
