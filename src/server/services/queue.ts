import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import type { Store } from './store.js';
import { analyzeTranscript, scoreRisk } from '../domain/analysis.js';
import { analyzeWithLlm } from './llm.js';
import type { AnalysisMetrics } from '../domain/types.js';
import pino from 'pino';

const logger = pino(); const QUEUE_NAME = 'yubi-call-analysis';
export class AnalysisQueue {
  private bullQueue?: Queue;
  private worker?: Worker;
  private redis?: Redis;
  private times: number[] = [];
  private processed = 0;
  private failed = 0;
  readonly mode: 'bullmq' | 'in-process';
  constructor(private store: Store) { this.mode = process.env.REDIS_URL ? 'bullmq' : 'in-process'; }
  async start() {
    if (this.mode === 'bullmq') {
      this.redis = new Redis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
      this.bullQueue = new Queue(QUEUE_NAME, { connection: this.redis });
      this.worker = new Worker(QUEUE_NAME, async (job: Job<{ callId: string }>) => this.process(job.data.callId), { connection: this.redis, concurrency: Math.max(1, Number(process.env.WORKER_CONCURRENCY ?? 8)) });
      this.worker.on('failed', (job, error) => { if (job && job.attemptsMade >= Number(job.opts.attempts ?? 1)) { this.failed++; void this.store.failCall(job.data.callId, error.message); } logger.error({ callId: job?.data.callId, err: error }, 'Analysis job failed'); });
    }
  }
  async enqueue(callId: string) {
    if (this.bullQueue) {
      const existing = await this.bullQueue.getJob(callId);
      if (existing) {
        const state = await existing.getState();
        if (state === 'failed') await existing.remove();
        else return;
      }
      await this.bullQueue.add('analyze', { callId }, { jobId: callId, attempts: 4, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: 1000, removeOnFail: false });
    }
    else setTimeout(() => { void this.process(callId).catch(error => this.retryInProcess(callId, error, 1)); }, 0);
  }
  private async retryInProcess(callId: string, error: Error, attempt: number) {
    logger.error({ callId, attempt, err: error }, 'In-process analysis attempt failed');
    if (attempt < 4) setTimeout(() => { void this.process(callId).catch(next => this.retryInProcess(callId, next, attempt + 1)); }, Math.min(8000, 250 * 2 ** attempt));
    else { this.failed++; await this.store.failCall(callId, error.message); }
  }
  private async process(callId: string) {
    const claimed = await this.store.markProcessing(callId); if (!claimed) return;
    const started = performance.now(); const call = await this.store.getCall(callId); if (!call) throw new Error('Call not found for queued analysis.');
    const policy = await this.store.getPolicy(); const rules = analyzeTranscript(call, policy);
    const ai = await analyzeWithLlm(call, policy).catch(error => { logger.warn({ callId, err: error }, 'LLM analysis unavailable; deterministic checks retained'); return []; });
    const unique = new Map<string, typeof rules[number]>();
    for (const v of [...rules, ...ai]) unique.set(`${v.category}:${v.messageId}:${v.evidence.toLowerCase()}`, v);
    const violations = [...unique.values()]; const elapsed = Math.round(performance.now() - started);
    await this.store.completeAnalysis(callId, violations, scoreRisk(violations, policy), elapsed);
    this.times.push(elapsed); if (this.times.length > 10000) this.times.splice(0, this.times.length - 10000); this.processed++;
  }
  async metrics(uptimeSeconds: number): Promise<AnalysisMetrics> {
    const sorted = [...this.times].sort((a,b) => a - b); const percentile = (p: number) => sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] : 0;
    return { processed: this.processed, failed: this.failed, averageMs: sorted.length ? Math.round(sorted.reduce((a,b) => a+b, 0) / sorted.length * 10) / 10 : 0, p95Ms: percentile(.95), p99Ms: percentile(.99), uptimeSeconds, queueMode: this.mode, llmMode: process.env.LLM_MODE === 'openai-compatible' ? 'openai-compatible' : 'deterministic' };
  }
  async close() { await Promise.allSettled([this.worker?.close(), this.bullQueue?.close()]); await this.redis?.quit(); }
}
