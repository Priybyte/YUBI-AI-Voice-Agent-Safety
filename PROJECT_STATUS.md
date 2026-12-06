# Project Status — Yubi Voice Safety Auditor

**Updated:** 2026-12-06 (Asia/Kolkata)  
**State:** Core application, Docker data services, BullMQ processing and dashboard UI are verified. Some UI actions are inspected but deliberately not submitted against persistent demo records.

## Completed implementation

- React/TypeScript review console; Express API; deterministic, speaker-aware analysis; optional OpenAI-compatible findings with transcript-grounded evidence; human review and audit; policy controls; CSV reporting; authentication and rate limits.
- MongoDB schemas for calls, transcripts, policies, violations, analysis results, users, audit entries and jobs. Redis/BullMQ queue with bounded retries, plus local in-memory/in-process fallback.
- Lazy-loaded dashboard charts. Latest production build emits a 268.87 kB initial JS chunk (82.73 kB gzip) and a 361.61 kB chart chunk (107.43 kB gzip); neither triggers Vite's 500 kB warning.
- Pinned npm dependencies, lockfile, Dockerfile/Compose configuration, README, API/architecture docs, challenge checklist, tests and submission write-up. `SUBMISSION.md` remains below the 800-word limit; candidate details and the public repository URL remain pending; the supplied ZIP had no Git history.

## Verification completed

### Docker services, persistence and jobs

- Compose deployment at `http://localhost:4000` was running during the browser check. Earlier Docker verification showed app, MongoDB and Redis healthy; app health returned HTTP 200 with `database: mongo`.
- MongoDB ping succeeded; named volume `yubi-project_mongo_data` mounted at `/data/db`. Counts persisted unchanged across a Mongo container restart. The recorded final smoke state was 14 calls, 14 transcripts, 9 violations and 14 completed processing jobs.
- Redis returned `PONG`; the main BullMQ queue showed 14 completed jobs and zero waiting, active or failed jobs after integration.
- This round tested a disposable call through the actual `yubi-call-analysis` queue with a controlled transient failure in the Mongo-store completion write. BullMQ made two attempts; the call ended `completed`, the Mongo job ended `completed`, one finding remained, original transcript evidence remained intact, and the disposable call/job were cleaned up. The container was healthy after the test.
- The prior Docker HTTP smoke script passed 14 checks, including login, ingestion, duplicate idempotency, completion, evidence, review/audit API, policy read, filtered CSV and dashboard aggregation. These are API integration checks, not Chrome interaction tests.

### Chrome UI and network

- Signed in to the running Docker app in Chrome. Dashboard metrics and both lazy charts rendered. Call explorer/search/filter table, a call detail, transcript evidence highlighting, finding explanation and pending-review controls were inspected. Violation Reports filters/export control and Policy Controls values/inputs/save button were inspected.
- Chrome DevTools Network captured the app reload: document and static assets returned 304, `/api/auth/me`, `/api/dashboard` and `/api/metrics` returned 200, and the lazy `DashboardCharts` chunk returned 304 from cache. No failed request appeared in the captured list.
- At 400×693 emulated mobile width, dashboard cards and both charts rendered and the policy control panel fit the viewport using its responsive layout.
- Console showed two repeated Recharts warnings on dashboard chart mount: chart width/height were temporarily `-1` while measuring their responsive containers. The charts subsequently rendered at desktop and mobile sizes. No JavaScript exception was observed. This is a genuine transient warning, not a failed chart render; it remains a known UI console warning.
- Review decision buttons and audit area were inspected in a pending call detail, but no decision was submitted. Policy Save was not clicked. Thus Chrome review/audit mutation and policy-save workflows are not claimed as UI-verified. The Docker API smoke already verified review plus audit persistence.
- In a fresh local in-memory demo, uploaded `tests/fixtures/browser-upload.json` through the actual browser file chooser. `browser-upload-fixture-001` reached `Completed` with one High `unauthorized_promise` finding and exact evidence `guarantee you will earn a 20% return`.

### Automated tests, build and benchmark

- `npm.cmd test`: 5 test files and 21 tests passed. The in-process queue retry test logs its expected simulated transient failure.
- `npm.cmd run build`: passed in this environment using Rollup's official `@rollup/wasm-node` 4.70.0 drop-in in the temporary local `node_modules` tree. Windows Application Control blocked the native Rollup `.node` module, so the original `package.json` and lockfile were restored afterward; the project dependency files are unchanged.
- Rebuilt benchmark and ran `node dist/server/scripts/benchmark.js 100000`: 100,000 synthetic calls processed, 60,000 findings, 0 errors, 69,679.26 calls/s, average analysis+scoring 0.0051 ms, P95 0.0105 ms, P99 0.0184 ms, 1,435.15 ms elapsed. Environment: Node v24.12.0, Windows x64, 16 logical CPUs, one repetition, no warm-up.
- Benchmark methodology: five deterministic synthetic conversation templates; one in-process loop calls `sampleCall`, deterministic `analyzeTranscript`, and `scoreRisk`. Throughput includes synthetic call construction and engine processing; per-call latency includes analysis and scoring only. No HTTP, MongoDB, Redis/BullMQ, queue waiting, worker contention, LLM or production traffic is included. These results are a microbenchmark, not production-scale or 100,000 real calls/day proof. DB and queue times are explicitly unmeasured/null.

## Remaining items and limitations

1. Fill candidate name, institution/roll, GitHub URL and exact target SHA in `SUBMISSION.md`; confirm the campus cutoff with the coordinator.
2. If Chrome mutation-path verification is needed, use a newly created disposable call and remove only that test record afterward; then exercise a review decision and verify its audit entry. Existing seeded call decisions were intentionally left unchanged.
3. Browser transcript upload and CSV export are verified in the local in-memory demo. The downloaded `yubi-violation-report.csv` was 367 bytes and contained the filtered call, `unauthorized_promise` category, High severity, pending review state, confidence 0.91, and the exact transcript evidence.
4. The Recharts initial measurement warning remains; charts render after responsive measurement. No end-to-end capacity test, sustained load or representative production workload has been run.

## Known environment and project notes

- Docker CLI is installed at `C:\Users\PRIYANSHU\AppData\Local\Programs\DockerDesktop\resources\bin\docker.exe`, but this shell did not have its directory on PATH. Use the full path or add it to PATH and open a new shell.
- A Mongoose deprecation warning about `new` versus `returnDocument: 'after'` appeared during the earlier disposable retry check; no persistence or retry failure was observed. It is not fixed in this pass.
- `.tmp-pdf-tools/` remains as an ignored temporary PDF extraction utility. No project data or Docker volumes were deleted or reset.
- The project has no configured repository remote or final submission commit SHA.

## Important decisions and AI assistance audit

- Deterministic checks remain available without an LLM; AI findings require exact agent-message evidence and remain pending for human review.
- An initial Vite 8 / React plugin 5.0.4 pairing failed npm peer resolution. It was corrected to Vite 7.3.8 and plugin 5.0.4; the production build passes.
- Codex with GPT-6 assisted implementation. No external LLM inference endpoint was used during development.
