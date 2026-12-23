# NightGuard Phase 2 — SonarQube Cloud Autonomous Repair Evidence

This folder contains the **sanitized, read-only export** of NightGuard's genuine Phase 2 SonarQube Cloud repair demonstration, separate from the [historical 7-hour overnight shift](../runs/65f07374-c115-480f-bc7d-ace7bbafe3f1/README.md).

> **Important distinction:** Phase 2 is a **bounded, one-shot repair workflow** on a separate public demo repository (`sohamn06_NightGuard-sonar-demo`). It did **not** run for seven hours. The six-hour overnight execution requirement is satisfied separately by shift `65f07374-c115-480f-bc7d-ace7bbafe3f1` (`07:00:00.015` wall-clock, `06:59:56.295` monitored, `durationMet: false` against the configured 7-hour target by `3.705` seconds).

## Verify offline

From the repository root with Node.js 24:

```sh
node phase2/verify.mjs
node runs/verify.mjs
```

`phase2/verify.mjs` checks every SHA-256 hash in [evidence/manifest.json](evidence/manifest.json), verifies that no local paths, tokens, emails, or credentials appear in any exported file, validates all three genuine repair attempts plus the clean engine scan, checks the single-line patch and TAP outputs, and confirms that `historicalOvernight` matches `runs/65f07374-c115-480f-bc7d-ace7bbafe3f1/morning.json`. No Ollama, Tirion, network access, credentials, or private SQLite database is required.

`export.mjs` is a **custodian-only** read-only helper that reads from private `.nightguard/sonar/` ledgers and prints or writes sanitized artifacts. Raw Tirion session logs, SQLite databases, and credentials are never exported or committed.

## Live SonarQube Cloud finding & end-to-end outcome

| Field | Value |
| --- | --- |
| Demo project | `sohamn06_NightGuard-sonar-demo` |
| Finding ID | `AaKe-kqpxf2QhHODfQJx` |
| Rule | `javascript:S1656` (self-assignment, `MAJOR`) |
| Location | `src/total.js:2` (`price = price;`) |
| Defective baseline SHA | `852958e82c71e47df0babde2481528b536471ce8` |
| Pre-repair Cloud analysis | `bac12e12-e171-4e74-ba12-208c54bc00a2` (`2026-12-22T18:18:30+0000`, gate `ERROR`, `1` open issue) |
| Verified repair commit | `6ca96e950eeea6ba6398e8213a25ab76a7888772` |
| Merged PR | [#1](https://github.com/sohamn06/NightGuard-sonar-demo/pull/1) |
| Merged `main` SHA | `c8e69462e4a925f73cc3e4d88ac0dd01047f7a6f` |
| Post-merge Cloud analysis | `46702d37-4032-47bb-ace6-e2deffe2a074` (`2026-12-22T19:41:46+0000`, gate `OK`, `0` open issues) |
| Finding status after merge | `CLOSED` / `FIXED` (`2026-12-22T19:41:46+0000`) |
| PR CI run | [51150632775](https://github.com/sohamn06/NightGuard-sonar-demo/actions/runs/51150632775) (`success`) |
| Main CI run | [51151925528](https://github.com/sohamn06/NightGuard-sonar-demo/actions/runs/51151925528) (`success`) |

The Free-plan Sonar way core JavaScript profile on the demo project does not activate `javascript:S1481`, so `javascript:S1656` was used without modifying quality profiles, weakening quality gates, or upgrading plans.

## All three genuine repair attempts (preserved)

All three attempts ran locally on `ollama/qwen3.5:4b` (Scout, headless Tirion, and Guardian) against analysis `bac12e12-e171-4e74-ba12-208c54bc00a2` (`852958e`). Rejected attempts are preserved honestly:

| Attempt | Shift ID | Outcome | Proposal | Guardian |
| --- | --- | --- | --- | --- |
| 1 — Initial free-line prompt | `903822e3-8170-4ff2-aa96-b28ef285bb4c` | `blocked` / `rejected` | `{"deleteLine":"export function total(price, tax) {\n  price = price;"}` | Not run (`0`) |
| 2 — Authorized retry (numbered prompt) | `d02e19e4-cf92-4fa3-b4fe-a458855df5bd` | `blocked` / `rejected` | `{"deleteLine":"price = price;}"}` | Not run (`0`) |
| 3 — Constrained `action` contract | `6b3c2f79-2889-4504-b443-619fa2b9054d` | `completed` / `verified` | `{"action":"delete"}` | `run_d9aabf29-ef59-47d3-ac38-5b7df067080c` (`5/5` passed) |

Attempts 1 and 2 failed scope validation because local Qwen returned surrounding syntax alongside the target line; NightGuard rejected both without modifying the file or invoking Guardian. Attempt 3 used the constrained `{"action":"delete"|"reject"}` contract for `javascript:S1656`, where the pinned source supplies the exact line to delete. Guardian independently executed `verify_sonar_candidate` in an isolated workspace (`check-KtK6SN`), passed 5/5 behavioral checks, and produced a 1-file, 1-line deletion patch (`candidate.patch`).

A separate clean baseline scan of NightGuard itself (`0dc879cd-1f3a-4c67-9a2f-713d5204d7cf`) against `sohamn06_NightShift_hackathon` analysis `e5195a2a-dccd-4ec1-9424-02134b5df279` (`2198100`) recorded gate `OK` and `0` open issues (`operation: idle`).

## Exported artifacts (`evidence/`)

| File | Description |
| --- | --- |
| `attempts.json` | All three genuine demo attempts + clean engine scan with Scout/Tirion/Guardian receipts and 6 checkpoints per run |
| `dashboard.json` | Machine-readable dashboard payload separating `historicalOvernight` and `phase2CloudDemo` |
| `candidate.patch` | Exact 1-line deletion applied to `src/total.js` |
| `guardian.tap` | Independent Guardian behavioral verification (5/5 passed) |
| `before.tap`, `before.lcov` | Baseline demo test output (5/5 passed) and coverage |
| `after.tap`, `after.lcov` | Post-repair demo test output (5/5 passed) and coverage |
| `manifest.json` | SHA-256 checksums for every exported file (and original hashes for byte-copied artifacts) |
| `.gitattributes` | Forces `-text` binary preservation across Windows and Unix |

## Dashboard data contract (`evidence/dashboard.json`)

The top-level document separates the two evidence bodies so a frontend never conflates them:

- `schemaVersion`: `"1.0"`
- `historicalOvernight`: `kind: "historical_overnight"` — read-only metrics from `runs/65f07374-c115-480f-bc7d-ace7bbafe3f1/morning.json` and `manifest.json` (`wallMs`, `monitoredMs`, `sixHourRequirementMet`, `sevenHourTargetMet`, `scans`, `heartbeats`, `checkpoints`, `agentReceipts`, `manifestFiles`).
- `phase2CloudDemo`: `kind: "phase2_sonar_cloud_demo"` — finding metadata, baseline/repair/merge SHAs, `cloudSnapshots` (`preRepair` vs `postMerge` live Cloud snapshots), `github` links, `summary` counts, `attempts` (all 3 genuine runs), `cleanEngineScan`, and relative artifact names.

> **Integration note:** A teammate's React/Vite dashboard (`dashboard/`) is already merged on `origin/main` at `023724d` (PR #2). At audit time, local `feature/sonar-autonomous-scout` is branched from `2198100` (behind `origin/main` by 2 commits) and does not yet include `dashboard/`.

## Known limitations

- Autonomous repair is intentionally limited to two narrow single-line deletions (`javascript:S1481` and `javascript:S1656`) on line 2 of a tracked `src/<name>.js` or `.mjs` module exporting a single two-argument arithmetic function. Unsupported rules, paths, and source shapes are logged and skipped.
- Local Guardian verification runs five deterministic behavioral checks in an isolated copy and does **not** substitute for an official hosted SonarQube Cloud quality gate verdict.
- The `phase2/export.mjs` script verifies the two rejected free-form replies against the reviewed local Tirion session files only to record the exact rejected fragments; raw transcripts are excluded from both SQLite and this export.
- No autonomous push, PR creation, or merge is performed by NightGuard.
