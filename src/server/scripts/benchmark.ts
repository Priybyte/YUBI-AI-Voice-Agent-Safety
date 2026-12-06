import { performance } from 'node:perf_hooks';
import { analyzeTranscript, sampleCall, scoreRisk } from '../domain/analysis.js';
import { defaultPolicy } from '../domain/defaultPolicy.js';

const count = Math.max(1, Math.min(1_000_000, Number(process.argv[2] ?? 5000)));
const latency: number[] = []; const started = performance.now(); let violations = 0; let processed = 0; let errors = 0;
for (let i = 0; i < count; i++) {
  try {
    const call = sampleCall(`bench-${i}`, i); const t = performance.now();
    const found = analyzeTranscript(call, defaultPolicy); scoreRisk(found, defaultPolicy); violations += found.length;
    latency.push(performance.now() - t); processed++;
  } catch { errors++; }
}
const elapsed = performance.now() - started; latency.sort((a,b) => a-b);
const p = (v: number) => latency.length ? Math.round(latency[Math.min(latency.length - 1, Math.ceil(v * latency.length) - 1)] * 10000) / 10000 : 0;
console.log(JSON.stringify({ benchmark: 'deterministic-analysis-in-process', iterations: count, callsProcessed: processed, errors, violationsFound: violations, throughputCallsPerSecond: Math.round(processed / elapsed * 1000 * 100) / 100, throughputScope: 'Synthetic call construction plus deterministic analysis and risk scoring in one process; no I/O.', averageAnalysisMs: latency.length ? Math.round(latency.reduce((a,b) => a+b, 0) / latency.length * 10000) / 10000 : 0, p95AnalysisMs: p(.95), p99AnalysisMs: p(.99), latencyScope: 'Analysis and risk scoring only; excludes synthetic call construction and all I/O.', queueWaitingMs: null, queueNote: 'Not measured: this microbenchmark calls the analysis engine directly without Redis/BullMQ.', databaseOperationMs: null, databaseNote: 'Not measured: database persistence is excluded from this engine benchmark.', errorRatePercent: Math.round(errors / count * 10000) / 100, warmupIterations: 0, repetitions: 1, elapsedMs: Math.round(elapsed * 100) / 100, environment: { node: process.version, platform: process.platform, arch: process.arch, cpus: (await import('node:os')).cpus().length, database: 'none', llm: 'disabled', scenarioMix: 'five deterministic synthetic conversation templates' } }, null, 2));
