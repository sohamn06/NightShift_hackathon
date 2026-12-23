<div align="center">
  <img src="dashboard/public/shield.svg" width="72" alt="NightGuard shield logo" />
  <h1>NightGuard</h1>
  <p><strong>Autonomous overnight code reliability.</strong></p>
  <p>Detect. Repair. Verify. Recover.</p>
  <p>Two collaborating AI agents, a local repair engine, and an auditable morning report.</p>

  <a href="https://github.com/sohamn06/NightShift_hackathon/actions/workflows/ci.yml"><img alt="NightGuard CI" src="https://github.com/sohamn06/NightShift_hackathon/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="https://sonarcloud.io/dashboard?id=sohamn06_NightShift_hackathon"><img alt="SonarQube quality gate" src="https://sonarcloud.io/api/project_badges/measure?project=sohamn06_NightShift_hackathon&metric=alert_status"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/License-MIT-blue.svg"></a>
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white">
  <img alt="Local inference with Ollama" src="https://img.shields.io/badge/Inference-Local%20Ollama-334155">

  <p>
    <a href="https://nightguard-beta.vercel.app/"><strong>Live Dashboard</strong></a> ·
    <a href="#quick-start">Quick Start</a> ·
    <a href="#architecture">Architecture</a> ·
    <a href="#results-and-evidence">Evidence</a> ·
    <a href="#team">Team</a>
  </p>
  <p>Built for the <a href="https://www.wemakedevs.org/hackathons/nightshift">WeMakeDevs Night Shift Hackathon 2026</a> with Sonar Tirion and Future AGI Omega.</p>
</div>

---

## Overview

Developers spend time investigating regression failures, preparing fixes and checking whether changes introduce new problems. NightGuard automates a deliberately scoped version of this recurring maintenance work while keeping repairs reviewable.

**Scout** discovers defects using regression tests or genuine SonarQube Cloud findings. **Tirion** proposes a repair using a local LLM. **Guardian** independently checks the candidate using scope validation and deterministic tests. Durable SQLite checkpoints allow interrupted work to resume, and the morning report makes each outcome inspectable.

The current release is a local-first prototype with three separately verified demonstrations. It is not an unrestricted code repair platform: unsupported findings are logged, unsafe proposals are rejected, and publication and merging remain human-controlled.

## Results and evidence

| Demonstration | Verified outcome | Inspect |
| --- | --- | --- |
| Overnight regression monitoring | 6h 59m 56.295s monitored; 138 scans; 3 verified defect repairs; regression tests 6/9 → 9/9 | [Report](runs/65f07374-c115-480f-bc7d-ace7bbafe3f1/morning.md) · [Execution log](runs/65f07374-c115-480f-bc7d-ace7bbafe3f1/events.jsonl) · [Audit](runs/65f07374-c115-480f-bc7d-ace7bbafe3f1/README.md) |
| SonarQube Cloud repair | 1 genuine S1656 issue resolved; 3 attempts, 2 rejected and 1 verified; quality gate ERROR → OK after reviewed merge | [Phase 2 evidence](phase2/README.md) · [Merged PR](https://github.com/sohamn06/NightGuard-sonar-demo/pull/1) |
| Final-engine recovery | Forced worker termination; identical checkpoint restored; 0 duplicate repair requests; 9/9 regression tests on rescan | [Recovery report](recovery/evidence/REPORT.md) · [Receipts](recovery/evidence/recovery.json) |

The historical overnight shift recorded **6,134 timestamped events, 5,021 heartbeats, 828 durable checkpoints and 139 Omega agent receipts**. The six-hour challenge threshold was exceeded. Its wall-clock duration was 7h 00m 00.015s; the configured seven-hour *monitored* target was missed by 3.705s, so `durationMet` remains false.

The later Cloud repair and recovery runs are separate demonstrations, not part of the seven-hour shift. Local backend verification reported 57 passing tests; see [GitHub Actions](https://github.com/sohamn06/NightShift_hackathon/actions) and the [SonarQube main-branch quality gate](https://sonarcloud.io/dashboard?id=sohamn06_NightShift_hackathon&branch=main) for current hosted results.

## Dashboard

[**Open the live NightGuard dashboard**](https://nightguard-beta.vercel.app/)

| Overnight Shift | SonarQube Repair | Recovery |
| --- | --- | --- |
| Scan history and monitored duration | Real Cloud issue and verified patch | Interruption and restart timeline |
| Three regression repairs and test results | All three repair attempts and agent receipts | Checkpoint identity and request counts |
| Morning report and execution log | Before/after quality gates and PR links | Recovery evidence and offline verification |
| [View report](https://nightguard-beta.vercel.app/?view=overnight) | [View Cloud repair](https://nightguard-beta.vercel.app/?view=sonar) | [View recovery](https://nightguard-beta.vercel.app/#recovery) |

The React/Vite dashboard has light and dark themes, evidence inspection, and downloads. It is a static, read-only website deployed on Vercel; it does **not** host the agents or launch new repository jobs. Users run the engine locally. No LLM, login or API key is required to view the published reports.

## Features

- **Two collaborating Omega agents:** Scout detects and selects supported defects; Guardian independently verifies candidate repairs.
- **Local-first inference:** Headless Tirion uses Ollama `qwen3.5:4b` by default; no paid LLM subscription is required for the demonstrated local runtime.
- **Constrained repair proposals:** The model cannot directly edit files. Deterministic validators limit the scope and reject malformed or unapproved changes.
- **Crash-safe checkpoints:** SQLite persists state, decisions, receipts and completed steps. Uncertain external requests are quarantined rather than automatically replayed.
- **SonarQube Cloud integration:** Read real findings and analysis metadata; verify supported repairs locally, then use a reviewed PR and hosted analysis for official closure.
- **Auditable reports:** UTC events, TAP test artifacts, actual patches, agent receipts and SHA-256 evidence manifests.

## Architecture

```mermaid
flowchart TD
    A["Regression tests"] --> S["Omega Scout"]
    B["SonarQube Cloud findings"] --> S
    S --> Q{"Supported defect?"}
    Q -->|No| L["Record / continue monitoring"]
    Q -->|Yes| T["Headless Tirion + Ollama Qwen"]
    T --> V["Deterministic scope validator"]
    V -->|Reject| L
    V -->|Valid| G["Omega Guardian"]
    G --> C{"Independent tests pass?"}
    C -->|No| L
    C -->|Yes| P["Verified candidate patch"]
    P --> H["Human-reviewed publication"]
    H --> CI["GitHub Actions + SonarQube"]
    S -. checkpoint .-> DB[("SQLite")]
    T -. checkpoint .-> DB
    G -. checkpoint .-> DB
    DB --> R["Morning report / evidence"]
    L --> R
    P --> R
    CI -. hosted results .-> R
    R --> D["Read-only dashboard"]
```

The hosted PR and reanalysis steps are separate, authorized operations. NightGuard itself never pushes or merges changes automatically.

### Technology stack

| Layer | Technology |
| --- | --- |
| Agent framework | Future AGI Omega SDK 1.9.0 |
| Repair worker | Sonar Tirion CLI |
| Runtime model | Qwen 3.5 4B via Ollama |
| Engine | Node.js 24, TypeScript, SQLite |
| Code quality | SonarQube Cloud, GitHub Actions |
| Dashboard | React, TypeScript, Vite, Lucide |
| Deployment | Vercel (static dashboard) |
| Evidence | JSONL, JSON, Markdown, TAP, SHA-256 |

## Quick start

### 1. Prerequisites

Install Node.js 24 (Node 24.21 was tested), npm, Git, [Ollama](https://ollama.com/) and [Tirion](https://www.tirioncode.com/) CLI (0.5.0.983 was tested). Use a trusted local environment and allow Tirion to write its own session data. For the engine, Git must be installed in the trusted system location described in the [technical reference](#technical-reference).

### 2. Clone and install

```bash
git clone https://github.com/sohamn06/NightShift_hackathon.git
cd NightShift_hackathon
npm ci
```

Start Ollama if it is not already running (in another terminal):

```bash
ollama serve
```

Download and verify the runtime model:

```bash
ollama pull qwen3.5:4b
ollama list
tirion --version
```

### 3. Test and run a real recovery pilot

```bash
npm run typecheck
npm test
npm run preflight -- --duration 5m
npm run repair
npm run pilot
npm run status
npm run report
```

The repair probe is expected to improve 2/3 tests to 3/3. The pilot uses the seeded regression target, deliberately terminates a worker after a durable proposal checkpoint, resumes it and expects 6/9 → 9/9 tests. Real inference can fail; do not bypass the validators. `npm test` uses offline adapters, whereas `repair` and `pilot` exercise real inference.

> Windows PowerShell: substitute `npm.cmd` for `npm` if script execution policy requires it.

### 4. Run an overnight shift

These commands operate only on the bundled parcel-dispatch demonstration, in a fresh isolated repository.

```bash
npm run preflight -- --duration 7h
npm start -- --duration 7h --interval 3m
```

Proceed only if preflight reports readiness. Keep the computer awake and connected to AC. The duration is a scheduling budget; monitored time must be read from the resulting report.

From a second terminal, inspect progress with `npm run status`. Use `npm run resume` only to continue an interrupted shift. Generate the final report with `npm run report`. Local reports and evidence are under the ignored `.nightguard/` directory.

### Command reference

| Command | Description |
| --- | --- |
| `npm run preflight -- --duration 5m` | Check environment readiness without starting a shift |
| `npm run scout` | Run the standalone Scout integration probe |
| `npm run repair` | Run the standalone live Tirion repair probe |
| `npm run recovery` | Run the standalone checkpoint recovery probe |
| `npm run pilot` | Run a short real repair and forced-recovery demonstration |
| `npm run rehearsal` | Run the separate 30-minute monitored rehearsal |
| `npm start -- --duration 7h --interval 3m` | Start the supervised overnight demo |
| `npm run status` | Inspect the latest shift |
| `npm run resume` | Resume an interrupted shift |
| `npm run report` | Generate the latest morning report |
| `npm run sonar -- --report` | Read the latest SonarQube workflow report |

## SonarQube Cloud Scout

NightGuard can read findings from a configured SonarQube Cloud project and inspect a trusted local checkout matching its analyzed revision.

```bash
npm run sonar -- --project YOUR_PROJECT_KEY --target /path/to/your/repo
npm run sonar -- --report
```

For example, inspect NightGuard's own Cloud project from the matching checkout:

```bash
npm run sonar -- --project sohamn06_NightShift_hackathon --target .
```

Public projects can be queried anonymously. For private projects, supply a Browse-access `SONAR_TOKEN` through the launching environment; never place it in source, prompts or command arguments.

The current workflow handles at most one eligible finding per invocation. Its automatic repair support is intentionally narrow:

| Rule | Supported repair |
| --- | --- |
| `javascript:S1656` | Remove an eligible parameter self-assignment |
| `javascript:S1481` | Remove an eligible unused integer constant |

Both require the exact supported module shape and a matching committed revision. Other findings are recorded rather than changed. Target code is not automatically pushed or merged. Guardian's local checks do not substitute for a new official Cloud analysis.

### Genuine repair example

In the [separate demo repository](https://github.com/sohamn06/NightGuard-sonar-demo), SonarQube reported a redundant self-assignment (finding `AaKe-kqpxf2QhHODfQJx`):

```diff
 export function total(price, tax) {
-  price = price;
   return price + tax;
 }
```

NightGuard rejected two malformed proposals. With a constrained proposal contract, the third local Qwen attempt passed independent Guardian verification (5/5 behavioral checks). The verified candidate was published through a reviewed PR. SonarQube reanalysis confirmed the issue was closed and the quality gate passed.

[View the demo Cloud project](https://sonarcloud.io/dashboard?id=sohamn06_NightGuard-sonar-demo) · [Inspect the actual patch](phase2/evidence/candidate.patch) · [Read all three attempts](phase2/README.md)

## Final-engine recovery demonstration

The separate final-engine test (engine commit `f282c66`, December 23, 2026 UTC) verified a real checkpoint-boundary recovery:

| Step | Observed result |
| --- | --- |
| Scout baseline | 6/9 passed |
| Tirion repair | Validated proposal persisted |
| Forced interruption | Worker terminated after checkpoint |
| Resume | New worker loaded the identical checkpoint; Guardian next |
| Repair requests | 1 total, 0 duplicates |
| Guardian and independent rescan | 9/9 passed each |

The first separate recovery attempt was blocked before interruption and remains recorded. The successful recovery ran 8m 05.107s wall-clock and 6m 33.206s monitored. This is not a claim of recovery from a host power outage or exactly-once processing of interrupted external calls.

[Full recovery report and timeline](recovery/evidence/REPORT.md)

## Verify the published evidence

Run these commands from the repository root with Node.js 24. No credentials, private database, npm dependencies or model execution are required.

```bash
node runs/verify.mjs
node phase2/verify.mjs
node recovery/verify.mjs
```

The standalone verifiers check the public artifacts, SHA-256 manifests and recorded-result consistency. They do not replay the original inference or independently reconstruct private checkpoint bytes.

## Develop and run the dashboard

From the full repository checkout:

```bash
cd dashboard
npm ci
npm run dev
```

To verify and preview a production build:

```bash
npm run typecheck
npm run lint
npm run build
npm test
npm run preview
```

The build synchronizes only reviewed public evidence. For Vercel settings and evidence publishing safeguards, see [dashboard deployment documentation](dashboard/DEPLOYMENT.md).

## Repository structure

```text
NightShift_hackathon/
├── src/                 # Agents, repair validation, orchestration and persistence
├── tests/               # Automated engine and security tests
├── demo/                # Seeded parcel-dispatch regression target
├── fixtures/            # Standalone integration probe inputs
├── sonar-demo/           # Controlled SonarQube fixture
├── dashboard/           # React/Vite evidence dashboard
├── runs/                # Historical overnight evidence and verifier
├── phase2/              # Genuine Cloud repair evidence and verifier
├── recovery/            # Final-engine interruption evidence and verifier
├── .github/workflows/   # CI and required SonarQube analysis
├── sonar-project.properties
├── package.json
└── LICENSE
```

## Limitations and safety

- Overnight monitoring currently targets the controlled parcel-dispatch fixture; the SonarQube workflow is a separate bounded job.
- Only narrow validated repair patterns are supported; arbitrary repository repair and arbitrary test execution are not implemented.
- The deployed dashboard displays verified historical data, not live jobs or a multi-user service.
- Recovery guarantees demonstrated resumption between completed steps, not exactly-once external operations. An uncertain request is quarantined.
- Local validation is not official hosted quality-gate approval. Human review and separate Cloud analysis remain necessary.
- No automated push, merge, token exposure or unrestricted model-directed file editing. Do not publish raw runtime databases or provider session logs.

## Team

Built for WeMakeDevs Night Shift Hackathon 2026 by:

| Team members |
| --- |
| Akshit Agarwal |
| Tanvi Jadhav |
| Tejal Jadhav |
| Soham Nangare |

### AI development tool disclosure

Sonar **Tirion** (GPT Astra) was the primary development tool for the engine, integrations, debugging and verification. Google **Gemini via Antigravity** assisted with Phase 2 evidence export, documentation, dashboard integration and final fixes. **ChatGPT** assisted with architectural planning, technical guidance and submission preparation. Runtime inference for the demonstrated agent executions uses local Ollama Qwen; neither Astra nor Gemini is required for the default local runtime.

Thanks to [WeMakeDevs](https://www.wemakedevs.org/), [Sonar](https://www.sonarsource.com/) and [Future AGI](https://github.com/future-agi/omega) for the hackathon and its technology ecosystem.

## Technical reference

The detailed configuration and reproducibility notes below retain the original engine documentation.

<details>
<summary><strong>Trusted environment and Git executable requirements</strong></summary>

No ChatGPT subscription, hosted model key or GitHub account is required for the local demo. Install Node.js 24 (tested on 24.21), npm, Git, Ollama and the Tirion CLI (tested on 0.5.0.983). Use the project root. Start Ollama locally at `http://localhost:11434` (run `ollama serve` in another terminal if the Ollama app is not already running). The initial model and npm downloads need internet access.

NightGuard runs Git directly from `C:\Program Files\Git\cmd\git.exe` on Windows or `/usr/bin/git` on Linux. Install Git in that system location, not just on `PATH`. The executable must be a regular file at its canonical path. On Linux, the file, `/usr/bin` and `/usr` must be root-owned and not writable by group or others. On Windows, protect the installation with the standard Program Files permissions. Preflight blocks the shift if that Git cannot be used. Other prerequisites, including Ollama and Tirion, still require a trusted `PATH`.

```sh
ollama pull qwen3.5:4b
ollama list
tirion --version
npm ci
npm run typecheck
npm test
npm run preflight -- --duration 5m
npm run repair
npm run pilot
npm run status
```

On Windows PowerShell, use `npm.cmd` if script execution policy prevents `npm` from launching. Use a normal terminal where Tirion can write its own session data. No changes to the default interactive Tirion provider are needed. The repair probe should go from 2/3 to 3/3 tests. The short pilot should go from 6/9 to 9/9, restart once, and finish with a clean second scan. Check `.nightguard/<shift-id>/events.jsonl` for `repair.proposed` with provider `ollama`, effective model `qwen3.5:4b`, and separate Scout and Guardian receipts. `npm test` uses offline adapters; `repair` and `pilot` run real inference.

</details>

<details>
<summary><strong>Repair provider configuration and optional hosted overrides</strong></summary>

With no NightGuard overrides, the headless child receives `TIRION_BUILD_PROVIDER_PROFILE=ollama`, `TIRION_BUILD_BASE_MODEL=qwen3.5:4b`, `OLLAMA_NUM_CTX=16384` and `TIRION_OFFLINE=1`. Tirion can reach loopback, not hosted models. There is no automatic fallback. Scout and Guardian always use the local Qwen model through Omega. The child uses Ask mode, denies all tools, disables subagents and memory auto-save, and fails on permission requests. No model can apply its own patch. For local inference it uses `src/repair-instructions.txt` and `--reasoning-effort off`. The local reply must contain only the requested keys and one of `inclusive` or `exclusive` per key. The adapter preserves the comparison direction and never substitutes a different choice. Extra code, unchanged operators and missing keys fail validation. A syntactically valid but incorrect proposal still has to pass the unchanged test suite.

**Hosted repair is optional.** Configure and authenticate a provider in your own Tirion installation first. Set both `NIGHTGUARD_REPAIR_PROVIDER` (Tirion provider profile identifier matching its receipt) and `NIGHTGUARD_REPAIR_MODEL` (exact model ID) in the launching environment. Hosted execution sends fixture source and tests to that provider, may cost money, and requires Tirion CLI schema support. It does not override an existing offline policy. Never put secrets into these variables. Example for an already authenticated Astra route in PowerShell:

```powershell
$env:NIGHTGUARD_REPAIR_PROVIDER = 'openai_codex'
$env:NIGHTGUARD_REPAIR_MODEL = 'gpt-6.3-astra'
try { npm.cmd run repair } finally {
  Remove-Item Env:NIGHTGUARD_REPAIR_PROVIDER, Env:NIGHTGUARD_REPAIR_MODEL
}
```

For POSIX shells use `NIGHTGUARD_REPAIR_PROVIDER=openai_codex NIGHTGUARD_REPAIR_MODEL=gpt-6.3-astra npm run repair`. No settings file is edited. Remove both overrides to restore the local default. A mismatched provider or model, incomplete response, invalid JSON or unexpected field is rejected. If a live run fails, check `ollama list`, available memory and the CLI version; never bypass verification or permission checks.

</details>

<details>
<summary><strong>SonarQube workflow internals and controlled Cloud reproduction</strong></summary>

Use the local quick-start prerequisites above. This is a bounded job, **not** `npm start`. Run from NightGuard, passing the path of a trusted local Git checkout of the configured project's analyzed default branch (defaults to the current directory).

```sh
npm run sonar -- --project sohamn06_NightShift_hackathon --target .
npm run sonar -- --report
```

`SONAR_PROJECT_KEY` supplies the project if `--project` is omitted. The fixed `sonarcloud.io` endpoint uses anonymous HTTPS GETs unless `SONAR_TOKEN` is present. For private projects inject a token with Browse access through the launching environment, never a CLI argument, repository file or model prompt. No redirect following, remote writes, free-form issue messages, provider transcripts or raw HTTP errors. The token is removed from the Tirion environment. No GitHub credentials are needed. Use only an operator-trusted checkout, Git configuration, PATH and private `.nightguard` directory.

- Omega Scout must call `scan_sonar_findings`. Its tool reads the latest analysis, that analysis's gate, and open/confirmed issues; it rechecks the analysis ID before returning. It ranks by severity then ID, inspects at most eight matching targets, logs each decision, and selects at most one eligible finding per invocation. Further eligible issues can be processed on subsequent invocations. A prior request for the same project, analysis and issue is never automatically repeated, even after rejection or uncertainty.
- Two rule-specific deletions are supported on line 2 of a tracked `src/<name>.js` or `.mjs` module. `javascript:S1656` must be a direct self-assignment of one of the two parameters, as in `sonar-demo/src/total.js`. Writes to globals, properties or other parameters are rejected. `javascript:S1481` still requires an unused integer `const`. In both cases the rest of the module must be one exported two-argument function, a single arithmetic return (`+`, `-`, `*`) of both parameters and a closing brace. Require a full matching Git HEAD SHA, committed content and isolated regular files. Other rules and source shapes are not auto-fixed. No external test scripts or dependencies from the target run.
- Headless Tirion always uses local offline Ollama `qwen3.5:4b`, regardless of hosted repair overrides. For S1656 it chooses `delete` or `reject` for the flagged statement. Only the validated, revision-pinned source supplies the line; the model cannot choose a different path, line or replacement. For S1481 it proposes the exact declaration to delete or rejects it. An independent Omega Guardian tool checks the refreshed finding and pinned source, permits only that deletion and tests five before/after inputs in a fresh isolated workspace. Inspect the saved patch and TAP; the original checkout stays untouched. This is local verification, **not** a new Cloud verdict. A non-OK baseline gate still returns nonzero, as do blocked repairs and failed scans.
- `.nightguard/sonar/shifts.db` holds checkpoints and events separately from the overnight ledger. See `.nightguard/sonar/<id>/morning.md`, `morning.json` and `events.jsonl`. `npm run sonar -- --resume --target .` resumes an interrupted job with its original target and 15-minute scheduling deadline. A request interrupted before its receipt is quarantined. Read requests have 10-second timeouts and up to two retries for transient failures, at most 10 pages of 100 issues and 1 MiB per response. A failed or incomplete read is not a clean scan. Recoverable workflow steps have at most two retries. An in-flight step can outlive the scheduling deadline.

### Controlled Cloud demonstration

If the real project is clean, **do not seed it**. Create a separate CI-based SonarQube Cloud project on the EU instance with JavaScript `S1656` enabled (included in the demo's Sonar way core profile), and install [SonarScanner CLI](https://docs.sonarsource.com/sonarqube-cloud/analyzing-source-code/scanners/sonarscanner-cli). Set `DEMO_PROJECT_KEY` to the separate project's key and `SONAR_ORGANIZATION` to its organization. Use a fresh directory and a scanner token supplied privately as `SONAR_TOKEN`. The following PowerShell preparation is manual: the scanner uploads only the separate target, not NightGuard.

```powershell
if (!$env:DEMO_PROJECT_KEY -or $env:DEMO_PROJECT_KEY -eq 'sohamn06_NightShift_hackathon' -or !$env:SONAR_ORGANIZATION) { throw 'Configure the separate demo project' }
$target = Join-Path $env:TEMP ('nightguard-sonar-' + [guid]::NewGuid())
Copy-Item -Recurse ./sonar-demo $target
Push-Location $target
try {
  git init -b main
  git add -- src/total.js sonar-project.properties .gitignore
  git commit -m 'Seed isolated S1656 demonstration'
  if ($LASTEXITCODE) { throw 'Commit the demo baseline before scanning' }
  sonar-scanner "-Dsonar.projectKey=$env:DEMO_PROJECT_KEY" "-Dsonar.organization=$env:SONAR_ORGANIZATION"
} finally { Pop-Location }
```

Confirm Cloud processed the commit and emitted a real open `javascript:S1656` on `src/total.js:2`. The following command starts the repair workflow; do not run it during baseline verification. A failing gate is possible and must be reported, not bypassed. Remove the scanner token for anonymous reads or replace it privately with Browse-only credentials. Then run:

```powershell
npm.cmd run sonar -- --project $env:DEMO_PROJECT_KEY --target $target
npm.cmd run sonar -- --report
```

A real demonstration requires a Cloud issue ID, analysis ID, local agent receipts, exact deletion and verification results. Offline tests use synthetic issue metadata and do not prove a Cloud repair. Only a separate authorized rescan of a reviewed fix can establish issue closure.

### Verified Phase 2 evidence & dashboard contract

See [phase2/README.md](phase2/README.md) for the sanitized Phase 2 export, all three genuine local `ollama/qwen3.5:4b` attempts on `sohamn06_NightGuard-sonar-demo` (`AaKe-kqpxf2QhHODfQJx`, `javascript:S1656`, `src/total.js:2`: two rejected free-line proposals followed by the verified constrained `{"action":"delete"}` run `6b3c2f79-2889-4504-b443-619fa2b9054d`), the live pre-repair (`bac12e12-e171-4e74-ba12-208c54bc00a2`, gate `ERROR`) and post-merge (`46702d37-4032-47bb-ace6-e2deffe2a074`, gate `OK`, `CLOSED`/`FIXED`, PR #1) Cloud snapshots, the clean NightGuard engine scan (`0dc879cd-1f3a-4c67-9a2f-713d5204d7cf`), and the `phase2/evidence/dashboard.json` schema separating `historicalOvernight` from `phase2CloudDemo`. Verify offline with:

```sh
node phase2/verify.mjs
node runs/verify.mjs
```

</details>

<details>
<summary><strong>Shift scheduling, recovery semantics and troubleshooting</strong></summary>

The only overnight target is the trusted `demo/` parcel dispatch project. Each new shift seeds a fresh isolated Git repository under `.nightguard/<shift-id>/repo`. Its nine tests exercise pickup cutoff, van capacity and retry limits. The three seeded failures are intentional.

```sh
npm run preflight -- --duration 7h
npm run rehearsal
npm run pilot
npm start -- --duration 5m --interval 30s
npm run status
npm run resume
npm run report
```

These are alternative operations, not a sequence to run together. `pilot` makes real model calls and stops after two successful scans within a five-minute scheduling window. A supervisor kills its own worker after the proposal checkpoint, then resumes in another process. Guardian also submits a deliberately unsafe line to the validator as a negative test, distinct from the actual provider response. A pass requires one repair request, verified recovery, rejection of that line and nine passing tests on rescan.

If the pilot stops before the proposal checkpoint, use `npm run status` and the shift’s `events.jsonl`. `repair.uncertain` means the provider call or its response could not be confirmed; `repair.rejected` means the proposal failed scope validation. Models can produce invalid answers. Check `npm run repair` in a normal terminal first, then use a new pilot after investigating. Do not edit the ledger, reuse a rejected proposal or relax the scope checks.

`preflight` checks local tools, Ollama model availability, storage, SQLite health, worker availability and (on Windows) the active sleep and hibernation policy. It does not start a shift, test provider authentication or check future quota. An unsafe or unknown Windows power timeout blocks startup. It never changes power settings. Keep the host awake and connected to AC, including when the lid is closed.

`rehearsal` uses the normal supervisor with one deliberate worker kill at the saved proposal checkpoint. It targets 30 monitored minutes within a 32-minute wall-clock limit, with three minutes between cycles. This is a live run, not a report viewer; skip it for the short demo.

`start` runs in the foreground; durations accept positive integers with `s`, `m` or `h` up to 24 hours. Defaults are five minutes and a 30-second delay after each scan. The supervisor restarts interrupted workers up to twice and watches for heartbeats stale by more than 90 seconds. A normal `start` has no intentional kill. New scans and repair requests stop at the deadline; already-started work may finish later. `status` and `report` use the latest shift. If the supervisor or host itself stops, `resume` continues the interrupted shift with its original deadline and pinned template digest, not a fresh budget.

SQLite holds a single-worker lock, shift state, checkpoints and UTC events. Heartbeats target five seconds; only same-worker intervals of 0–15 seconds count toward `monitoredMs`. Startup, late intervals and restarts are not credited. A normal `--duration` is a wall-clock budget, not a guarantee of that many monitored hours. Compare `monitoredMs`, `unmonitoredMs`, `heartbeatGaps` and `durationMet` rather than relying on `state: completed` alone. The JSONL log is exported from SQLite on report generation and completion, alongside `morning.md`, `morning.json`, TAP files and the actual Git diff. A missing heartbeat is not backfilled. Review evidence before sharing. No provider transcripts are stored in the ledger.

One batch per shift handles all failing rules; deduplication is by test name within that shift and pinned revision. Only operator changes in the affected functions are accepted. Verified rescans use `candidate/`, never the seed. Unknown files, source drift or changed tests fail closed. Recovery reuses the saved proposal and checks an existing candidate against it. If interrupted during the external request, the operation is marked `uncertain` for human review rather than sent twice. A rejected or uncertain batch is not automatically retried. Recoverable workflow failures get at most two retries with backoff. This is not a general-purpose sandbox or exactly-once remote execution.

</details>

<details>
<summary><strong>Independent agent, repair and recovery probes</strong></summary>

Use the local prerequisites above. No API keys belong in this repository.

```sh
npm ci
npm run typecheck
npm test
npm run scout
npm run recovery
npm run repair
```

The probes are independent. A successful probe exits 0; an absent integration is not a pass. `npm test` runs local guard checks without a provider. `fixtures/expiry.mjs` deliberately mishandles equality. Its three boundary cases in `fixtures/regression.mjs` are the baseline oracle, not a failing project test.

- **Scout:** the Omega SDK runs a local Qwen agent via the native Ollama provider. Only its `run_regression` tool can run the fixed test command. The probe requires one actual tool execution with the expected failure, not a text prediction.
- **Recovery:** the parent launches an Omega workflow in a child process. A checkpoint callback commits the serialized checkpoint into SQLite and intentionally exits with code 86 after the baseline step. A new child reloads it and resumes at the report step. The command checks that the original failure survived and the probe ran only once. This demonstrates restart at a completed step, not exactly-once execution for an interrupted tool. No external write should rely on this guarantee.
- **Repair:** the worker copies only the two fixture files into a new OS temp directory. It runs the baseline before invoking `tirion --mode ask --format result-json --prompt-permission-mode fail-on-ask` for a JSON proposal. This Tirion build rejects `--output-schema` for native Ollama, so NightGuard parses the entire `final_text` locally as one JSON object, optionally enclosed in a single JSON or unlabelled code fence. It rejects surrounding prose and multiple blocks. Hosted routes still use `--output-schema` and require full replacement lines in `structured_output`. Both paths require exactly the specified string fields and feed the same scope validator. NightGuard checks the receipt, model steps and replacement, writes it to a second, fresh temporary copy, and runs the unchanged oracle there. Tirion does not need direct edit permission. The original fixture stays broken for reproducibility. The verifier rejects new files, changed tests, linked files, no-ops and edits beyond the comparison operator before running the candidate. A correct patch must pass all three tests. This narrow validator is not a sandbox for arbitrary repositories.

</details>

<details>
<summary><strong>Private runtime evidence and CI configuration</strong></summary>

`.nightguard/events.jsonl` stores UTC events with process IDs. `.nightguard/state.db` holds the latest checkpoint per workflow and probe invocations. Repair artifacts live in `.nightguard/<fixture-id>/` (`before.tap`, and when produced, `candidate.patch` and `after.tap`). Temp fixtures remain available for inspection. Do not publish raw local logs without reviewing paths and metadata. `.omega/` is private machine state and is not an input to these probes.

### CI and SonarQube Cloud

`.github/workflows/ci.yml` runs `npm ci`, strict type checking and `npm run coverage` for PRs to `main` and pushes to `main`. Offline tests use named test adapters instead of live model calls and isolated disposable ledgers. The Node LCOV reporter covers loaded modules, so its aggregate is not a SonarQube verdict. `src/` is application code; `tests/`, `demo/` and `fixtures/` are tests and test inputs.

Bind the repository to SonarQube Cloud using CI-based analysis. Set Actions variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY` and secret `SONAR_TOKEN`. Pushes to `main` and same-repository PRs targeting `main` require analysis and a passing quality gate. Missing configuration, a failed scan or a failed gate fails `verify`. Fork PRs fail before checkout or any secret-bearing step. Keep fork secrets disabled in GitHub; review external changes before placing them on a trusted repository branch. Configure branch protection separately to require `verify` before merging.

</details>

## License

Distributed under the [MIT License](LICENSE).

<div align="center">
  <strong>NightGuard · Detect. Repair. Verify. Recover.</strong>
</div>
