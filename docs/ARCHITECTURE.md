# Architecture and scale notes

## Components

- **React/TypeScript client:** dashboard, call explorer, transcript evidence, reviewer actions, policy configuration and CSV export.
- **Express API:** authentication, validation, pagination, report filtering, rate limiting and structured logs.
- **MongoDB/Mongoose:** separate Call, Transcript, Violation, Policy, AnalysisResult, AuditLog, ProcessingJob and User collections.
- **Redis/BullMQ:** optional durable asynchronous job queue with four exponential-backoff attempts and stable call-ID job IDs. Local demo uses an in-process asynchronous fallback.
- **Analysis engine:** deterministic, speaker-attributed contextual checks plus an optional OpenAI-compatible contextual analyzer.

## Write and analysis path

`POST /api/calls` validates a transcript, inserts a unique call record and transcript, then enqueues the call ID. Repeated call IDs return the existing record and do not enqueue again. A worker claims a non-completed call, loads the active policy, runs deterministic checks and optional AI analysis, validates that AI evidence exactly occurs in an agent message, deduplicates matching findings, calculates risk, writes findings and analysis metadata, and finally marks the call completed. A failed job stays visible with a bounded error and can be retried.

MongoDB stores transcripts separately from call summaries. Review updates require a valid call and violation pair. Confirmed findings require an evidence substring from the referenced transcript message. Each human action is persisted in AuditLog. The in-memory demo store enforces the same interface and evidence check but is not durable.

## Risk formulation

For violation `v`, points are `w(category(v)) × severity_factor(v) × clamp(confidence(v), 0, 1)`. Severity factors are Critical 1.00, High 0.75, Medium 0.50 and Low 0.25. The call score is `min(100, round(sum(points)))`. Category weights are editable. This is a triage score; it does not make an automated lending, eligibility or customer outcome decision.

## Scale assumptions and bottlenecks

At 100,000 calls/day, mean input rate is approximately 1.16 calls/second. Average rate is not a capacity guarantee. Peak bursts, long transcripts, concurrent LLM requests, MongoDB write amplification and read/report fanout need production measurements. BullMQ concurrency is configurable and MongoDB fields used by list/report filters are indexed. For 10× workload, likely bottlenecks are transcript writes/index storage, queue backlog and LLM-provider rate limits. Remediation: partition workers by tenant or time range, autoscale on queue age, batch writes where safe, store large transcript/audio artifacts in object storage, use provider quotas/circuit breakers, and shard only after query/index profiling.

## Local/production boundary

The one-command demo compiles the client and server, uses memory storage and seeds 12 synthetic calls. The benchmark measures the deterministic engine only. Docker Compose defines MongoDB and Redis for persistent integration, but Docker was not available in the implementation environment. Replica sets, multi-region failover, tenant isolation, streaming ingestion, observability dashboards and representative 10× load validation remain production work.
