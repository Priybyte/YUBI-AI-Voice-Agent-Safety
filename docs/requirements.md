# Challenge requirement checklist

The attached PDF is authoritative for Problem 4 scope, repository layout, one-command execution, pinned dependencies, adversarial/invariant testing, strict `SUBMISSION.md` structure, deadline and evaluation criteria. The pasted master prompt expands the implementation scope with the full MERN dashboard, authentication, configurable policies, queueing, benchmarking and a handoff status log.

## PDF submission and engineering requirements

- [x] Problem 4: continuously audit autonomous voice agents at target scale of 100,000 daily calls.
- [x] Root repository includes README, SUBMISSION, Dockerfile, `src/` and `tests/`.
- [x] One-command demo builds client/server and starts on sample data (`npm run demo`).
- [x] Exact npm dependency versions and lockfile are provided.
- [x] Tests target invariant correctness and adversarial generalization.
- [x] `SUBMISSION.md` uses the required header and all eight required sections, within 800 words.
- [x] Candidate-specific identity, repository URL and commit hash remain explicit placeholders.
- [x] AI tool use and an observed/corrected implementation mistake are recorded honestly.
- [x] Scalability limits and unverified production infrastructure are disclosed.
- [ ] Verify the active campus-cycle cutoff date and submit repository/commit details with the coordinator (external action by candidate).

## Master prompt functionality

- [x] JSON API ingestion and JSON file import with validation, idempotent call IDs and sample data.
- [x] Deterministic speaker-aware contextual checks, negation/quotation handling and optional OpenAI-compatible analysis.
- [x] Evidence-linked findings, configurable severity/weights and bounded transparent risk score.
- [x] Dashboard, charts, call detail, transcript highlighting, review actions and audit history.
- [x] Search, pagination, date/severity/category/review filters and CSV export.
- [x] bcrypt passwords, signed sessions, admin policy control, rate limits, security headers and structured logs.
- [x] MongoDB models and indexes; BullMQ retries and local in-memory fallbacks.
- [x] Unit/API tests, synthetic seed script, measurable benchmark and API/architecture docs.
- [ ] Run persistent MongoDB/Redis Compose integration and browser workflow where Docker/browser runtime is available.
- [ ] Validate queue/DB latency, large representative transcripts and sustained 10× traffic in production-like infrastructure.
