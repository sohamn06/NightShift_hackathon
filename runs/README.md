# NightGuard submission evidence

[Formal overnight shift — audit, receipts and reports](65f07374-c115-480f-bc7d-ace7bbafe3f1/README.md)

**Duration:** 07:00:00.015 elapsed, 06:59:56.295 monitored. The six-hour monitoring threshold was exceeded by 00:59:56.295. The configured seven-hour monitored target was missed by 3.705 seconds; the original `durationMet: false` is retained.

## Verify without running a shift

From the project root with Node.js 24, run `node runs/verify.mjs`. It checks the exported SHA-256 values, timeline, heartbeat credit, agent receipts, handoff, checkpoints, patch and all TAP results. It does not require npm installation, Ollama, Tirion, GitHub credentials or the private database.

`export.mjs` is a read-only helper for the evidence custodian, not a command judges need to run. It prints one selected sanitized artifact from the original shift to stdout. `node runs/verify.mjs --original` checks the original files against the same manifest on the collector machine. Do not regenerate, reformat or edit the submitted records. Keep `.nightguard/`, `.omega/`, credentials and machine-specific logs private.

## GitHub and SonarQube Cloud handoff

At audit time, local `main` had no commit or remote. The [existing workflow](../.github/workflows/ci.yml) and [scanner settings](../sonar-project.properties) were checked locally. No hosted scan, quality gate or branch protection status is claimed.

1. Review the submission files and the 29 application, test and configuration fingerprints in `workspaceAtAuditSha256`. These are hashes of local bytes at audit time, not a run-time commit ID. Include `runs/.gitattributes` to preserve the evidence bytes. Never force-add ignored state. Record the first published commit separately from the original run.
2. Create or select the intended GitHub repository and bind it to SonarQube Cloud. Use CI-based analysis, not concurrent automatic analysis. Before pushing `main`, set GitHub Actions repository variables `SONAR_ORGANIZATION` and `SONAR_PROJECT_KEY`, and repository secret `SONAR_TOKEN`. Do not put the token in a file, log or command argument.
3. On a clean checkout with Node 24, run `npm ci`, `npm run typecheck`, `npm run coverage` and `node runs/verify.mjs`. Keep the resulting `lcov.info` out of Git. These are separate checks, not part of the overnight record.
4. After authorized publication, verify the exact `main` commit in GitHub Actions and SonarQube Cloud. Confirm the scanner ingested `lcov.info` and the official quality gate passed. Save the commit SHA, workflow run and analysis links separately. A local test pass is not a hosted verdict.
5. Configure branch protection using the actual reported check names. Pull requests currently run the offline checks only; the token-bearing scan runs on pushes to `main`. Do not treat this as a pre-merge SonarQube gate.
