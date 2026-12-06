# Yubi Voice Safety Auditor

A local-first review console for auditing AI voice-agent conversations against configurable safety policies. Deterministic rules run on every call; an optional OpenAI-compatible endpoint can add contextual suspicions. All findings remain pending until a human reviewer records a decision.

## One-command demo

After installing the pinned dependencies once (`npm ci`), run:

```sh
npm run demo
```

This builds the TypeScript service and React dashboard, starts the service at `http://localhost:4000`, and queues 12 realistic synthetic calls for analysis. MongoDB and Redis are optional for this local demo: without `MONGO_URI` or `REDIS_URL`, it uses an in-memory store and in-process retry queue. The generated local admin password is printed once in the startup log. Login email: `reviewer@yubi.local`. Set `ADMIN_PASSWORD` before launch to choose a known password.

The first start with dependencies already installed builds in seconds on the observed environment. Docker startup and the persistent MongoDB/Redis path are documented below but could not be verified here because Docker is not installed in this environment.

## Run modes

| Mode | Command | Storage and jobs |
|---|---|---|
| Single-command demo | `npm run demo` | In-memory data; in-process asynchronous jobs; seeded sample calls |
| Developer mode | `npm run dev` | Same local defaults; Vite at `http://localhost:5173`, API at port 4000 |
| Persistent stack | `docker compose up --build --wait` | MongoDB 8 and Redis 7; BullMQ worker; dashboard served by Express |

Copy `.env.example` to `.env` to configure secrets and optional services. Set a unique `JWT_SECRET` and a strong `ADMIN_PASSWORD` outside a local demo. Never commit `.env`.

To stop Compose, use `docker compose down`. Data volumes are retained; `docker compose down -v` removes them.

## Architecture and execution flow

`src/client` is a React + TypeScript dashboard built with Vite, Tailwind CSS and Recharts. `src/server` is an Express + TypeScript REST API. Mongoose schemas cover users, calls, transcripts, policies, violations, analysis results, audit logs and processing jobs. MongoDB indexes call IDs, processing state, categories, severity and review state. Redis/BullMQ is enabled when `REDIS_URL` is configured; the local demo uses a bounded in-process retry queue.

1. A reviewer uploads JSON transcript data in the Call Explorer, or a caller submits it to `POST /api/calls`.
2. The service validates speakers, timestamps, message sizes and call identifiers. A unique call ID enforces idempotency.
3. The queue analyzes each agent message with contextual deterministic rules. Customer speech, negated language and quoted statements are handled conservatively. A configured LLM can add findings only when its evidence exactly matches an original agent message.
4. The service persists evidence, message references, confidence, method, severity, risk score and processing status. A call becomes completed only after analysis results and findings are persisted.
5. A reviewer inspects the transcript, confirms/rejects findings or requests another review, and may add a comment. Every decision is appended to the audit log.
6. Dashboard metrics and filtered violation reports are served from indexed queries; reports export to CSV with formula-injection escaping.

## Risk score

For each finding, points are `configured category weight × severity factor × confidence`; confidence is clamped to `[0, 1]`. Severity factors are Critical 1.00, High 0.75, Medium 0.50 and Low 0.25. The call score is the rounded sum, capped at 100. Default weights are 100 for sensitive disclosure, 45 for misleading statements, 40 for unsuitable advice, 35 for unauthorized promises, 25 for abusive language and 20 for custom policy. A Critical disclosure at 0.99 confidence scores 99. Scores prioritize review and are not an automated customer decision.

## Authentication and safety

Passwords are hashed with bcrypt. The API uses short-lived signed bearer tokens, role checks for policy changes, request validation, security headers and rate limits. Transcript text is untrusted input and cannot override analysis instructions. Deterministic safety rules operate without an API key. AI output is schema-checked, its evidence must be an exact substring of an agent message, and its review status remains pending.

## API

All routes except `/api/health` and `/api/auth/login` require `Authorization: Bearer <token>`.

| Method and path | Purpose |
|---|---|
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | Session lifecycle |
| `POST /api/calls` | Validate and enqueue one call; duplicate call IDs are idempotent |
| `POST /api/calls/upload` | Import one JSON call or an array of up to 100 calls |
| `GET /api/calls?page=1&limit=20&q=...` | Search/filter paginated calls |
| `GET /api/calls/:id` | Transcript, findings and audit events |
| `POST /api/calls/:id/retry` | Recover a failed analysis |
| `PATCH /api/calls/:id/violations/:violationId/review` | Record a human decision and comment |
| `GET /api/dashboard`, `GET /api/metrics` | Workspace and processing metrics |
| `GET /api/policies`, `PUT /api/policies` | Read/update policy (admin only for update) |
| `GET /api/reports/violations.csv` | Filtered CSV export |

See [docs/API.md](docs/API.md) for request examples and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for data flow, edge handling and scale limits.

## Tests and benchmark

```sh
npm test
npm run benchmark -- 100000
```

The tests cover rule attribution, negation, prompt injection, quoted and conflicting statements, malformed input, risk scoring, API authentication, duplicate submissions and evidence-backed review audit. The benchmark measures synthetic deterministic analysis in-process. It excludes MongoDB/Redis, HTTP, queue waiting and LLM latency; results must not be presented as an end-to-end 100k-calls/day service benchmark. Actual results and environment assumptions are recorded in `SUBMISSION.md` and `PROJECT_STATUS.md`.

## Production scale boundary

100,000 calls/day averages about 1.16 calls/second, but peak volume, transcript size, LLM latency, MongoDB indexing and reviewer traffic determine required capacity. BullMQ concurrency, retries, call-level idempotency, pagination and database indexes are implemented. Production deployment still needs a replicated MongoDB cluster, highly available Redis, worker autoscaling, durable object storage for large audio/transcripts, monitoring/alerting, secret management and load tests against representative transcripts. This repository has not processed 100,000 real calls.

## Submission

`SUBMISSION.md` follows the PDF’s required header and eight sections and stays below 800 words. Candidate identity, repository URL and commit SHA remain placeholders. The assignment’s hard cutoff is Sunday at 5:00 PM IST; verify the current cycle’s date with your campus coordinator before submitting. The codebase is not pushed or frozen by this local build.
