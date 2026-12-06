# Submission Header: Problem 4 - AI Voice Agent Safety & Invariant Verification

Candidate Name: Priyanshu Chakraborty

Institution & Roll Identifier: VIT Bhopal University | 23BCE11642

GitHub Repository Link: https://github.com/Priybyte/YUBI-AI-Voice-Agent-Safety


Target Commit Hash: 7c0fc20415764ceb9c3559d70ba51d45d0d9e9cc

## 1. Problem Definition

Autonomous voice agents need continuous review for unsafe financial promises, sensitive disclosures, misleading statements, unsuitable advice, abuse and configurable company policies. The system must preserve exact transcript evidence, resist adversarial inputs, and support human accountability at a target scale of 100,000 calls per day.

## 2. Solution Approach with usecase

1. A reviewer uploads JSON transcripts or a producer submits them through the REST API. Validation rejects malformed speakers, timestamps, identifiers and oversized messages. Unique call IDs make ingestion idempotent.
2. An asynchronous worker applies deterministic, speaker-aware contextual rules. Negation, quotations and customer speech are treated separately. Optional OpenAI-compatible analysis can add contextual suspicions, but evidence must exactly match an original agent message.
3. Reviewers inspect the transcript, evidence, explanation and risk score, then confirm, reject or request further review with an optional note.
4. Search, filters and CSV export support follow-up and reporting.

Deterministic checks keep critical detection available without paid model access. AI context adds breadth but is never treated as a human decision.

## 3. User Interface Design

The React console provides an overview dashboard with processing and risk charts, paginated call search, transcript evidence highlighting, severity filters, review controls, an audit trail, editable policy weights and CSV export. Loading, error and empty states are included.

## 4. System Architecture & Technical Approach

The TypeScript MERN service uses Express, Mongoose and MongoDB. Calls, transcripts, policies, violations, analysis results, users, audit logs and processing jobs have separate schemas and indexes. Redis/BullMQ provides durable asynchronous work and bounded retries; the local one-command demo uses in-memory storage and an in-process queue. Call-level job IDs and unique database keys support idempotency. Risk is `min(100, round(sum(category_weight × severity_factor × clamp(confidence, 0, 1))))`, with severity factors Critical 1.00, High 0.75, Medium 0.50 and Low 0.25. AI outputs are validated and remain pending.

## 5. Invariants, Concurrency & Edge Conditions

Duplicate call IDs do not create duplicate records. A call is marked completed only after findings and analysis results persist. Confirmed violations require exact transcript evidence and a valid message reference. AI output never sets human review status. Every review action is audited. Tests cover duplicate submissions, negation, quotation, speaker attribution, prompt injection, conflicting statements, missing/malformed fields, evidence mismatch, policy bounds, CSV formula injection and transient job retry.

## 6. Empirical Benchmarks & Performance Metrics

On Node v24.12.0, Windows x64, 16 logical CPUs, one run processed 100,000 synthetic calls (five deterministic templates): 69,679.26 calls/second, average analysis and scoring 0.0051 ms, P95 0.0105 ms, P99 0.0184 ms, 0 errors, 60,000 findings, 1,435.15 ms elapsed. Throughput includes synthetic call construction; latency measures analysis and scoring only. There was no warm-up or repeated run. This in-process microbenchmark excludes HTTP, MongoDB, Redis/BullMQ, queue waiting, worker contention and LLM latency. Database and queue timings were not measured. It is not evidence of production-scale capacity or 100,000 real calls/day.

## 7. Trade-Off Analysis & Scalability Limits

The local fallback favors a quick, reproducible demo over durability. MongoDB and Redis/BullMQ provide the persistent path; Compose health, Mongo persistence across a container restart, Redis connectivity, API ingestion and an application-level BullMQ retry were verified locally. At 10x traffic, likely pressure points are transcript storage/index writes, queue age and LLM quotas. Production remediation is worker autoscaling on queue lag, object storage for large transcripts/audio, provider rate controls and profiling before sharding. No production-scale workload is claimed.

## 8. AI Assistance Audit Log

Codex with GPT-6 assisted implementation; no external inference model was used during development. An initial generated dependency pairing pinned Vite 8 with React plugin 5.0.4. npm exposed the incompatible peer range (`ERESOLVE`). The mismatch was diagnosed and corrected, then the compatible Vite 7.3.8/plugin 5.0.4 pair was build-tested. No other AI debugging incident is claimed.
