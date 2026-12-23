# NightGuard report dashboard

Run these commands from `dashboard/` in a checkout of the full repository. Use Node 24, or Node 22.13+ on the 22.x line, and npm.

```sh
npm ci
npm run dev
```

`predev` synchronizes the public report before Vite starts. Use the address Vite prints. No collector, databases, model, credentials or backend are required. `npm run sync-evidence` refreshes an existing server's artifacts; reload the page afterward.

## Verify and preview

```sh
npm run typecheck
npm run lint
npm run build
npm test
npm run preview
```

`prebuild` validates and prepares the evidence. The tests compare the **built** files with the original public export, check the summary and exercise incomplete and conflicting evidence in memory. Run them after building. The dashboard never replays the overnight tests.

## Vercel

Import the complete Git repository. Use **Root Directory** `dashboard`, **Framework Preset** Vite, **Install Command** `npm ci`, **Build Command** `npm run build`, **Output Directory** `dist` and Node.js 24.x. Enable **Include source files outside of the Root Directory in the Build Step** so that `../runs/` and `../phase2/evidence/` are available during the build. Alternatively keep the repository root, override install with `npm --prefix dashboard ci`, build with `npm --prefix dashboard run build`, and publish `dashboard/dist`. Do not deploy `runs/`, `phase2/` or the repository as the static output. No environment variables, API routes or rewrites are needed.

## Publishing evidence

`public/evidence/` is generated and ignored. Do not put hand-authored files there. Only reviewed sanitized exports may be published. For another compatible export, review its files and manifest for public disclosure, preserve the original bytes across checkouts and add the directory ID and SHA-256 of the reviewed manifest to `approved` in `scripts/sync-evidence.mjs`. Never approve private runtime state. An unknown folder or self-authored manifest alone does not authorize publication. A digest mismatch, unexpected artifact, unsanitized data indicator or inconsistent event history stops the build.

All copied files are public. Only the compact index loads up front. Timelines are excerpts; the full event log, patch, receipts, TAP and Markdown are fetched by user action. The Markdown viewer supports this export's headings, lists and local artifact links as escaped React content. `summary.revision` fingerprints the demo inputs, not a Git commit. The six-hour threshold is the challenge requirement; the configured target comes from the report. Local verification does not establish publication, merge status, a hosted quality gate or an interruption experiment.
