import { randomUUID } from 'node:crypto';
import type { AuditEntry, CallInput, CallRecord, Policy, ReviewStatus, Violation } from '../domain/types.js';

export interface Store {
  readonly mode: 'memory' | 'mongo';
  ensureUser(email: string, name: string, passwordHash: string): Promise<void>;
  findUser(email: string): Promise<{ id: string; email: string; name: string; passwordHash: string; role: string } | null>;
  createCall(input: CallInput): Promise<{ call: CallRecord; duplicate: boolean }>;
  markProcessing(idOrCallId: string): Promise<boolean>;
  retryCall(idOrCallId: string): Promise<boolean>;
  getCall(idOrCallId: string): Promise<CallRecord | null>;
  listCalls(opts: { page: number; limit: number; q?: string; status?: string; severity?: string; category?: string; reviewStatus?: string; from?: string; to?: string }): Promise<{ calls: CallRecord[]; total: number }>;
  getCallDetail(idOrCallId: string): Promise<{ call: CallRecord; violations: Violation[]; messages: CallInput['messages']; audit: AuditEntry[] } | null>;
  completeAnalysis(idOrCallId: string, violations: Violation[], riskScore: number, durationMs: number): Promise<void>;
  failCall(idOrCallId: string, message: string): Promise<void>;
  review(idOrCallId: string, violationId: string, userId: string, action: Exclude<ReviewStatus, 'pending'>, comment?: string): Promise<Violation | null>;
  getPolicy(): Promise<Policy>;
  savePolicy(policy: Policy): Promise<Policy>;
  dashboard(): Promise<Record<string, unknown>>;
  exportViolations(opts: { q?: string; severity?: string; category?: string; reviewStatus?: string; from?: string; to?: string }): Promise<Array<Record<string, unknown>>>;
}

export class MemoryStore implements Store {
  readonly mode = 'memory' as const;
  private users = new Map<string, { id: string; email: string; name: string; passwordHash: string; role: string }>();
  private calls = new Map<string, CallRecord>();
  private aliases = new Map<string, string>();
  private violations = new Map<string, Violation[]>();
  private audit: AuditEntry[] = [];
  private policy: Policy;
  constructor(policy: Policy) { this.policy = structuredClone(policy); }
  async ensureUser(email: string, name: string, passwordHash: string) { if (!this.users.has(email.toLowerCase())) this.users.set(email.toLowerCase(), { id: randomUUID(), email: email.toLowerCase(), name, passwordHash, role: 'admin' }); }
  async findUser(email: string) { return this.users.get(email.toLowerCase()) ?? null; }
  async createCall(input: CallInput) {
    const existingId = this.aliases.get(input.callId);
    if (existingId) return { call: structuredClone(this.calls.get(existingId)!), duplicate: true };
    const id = randomUUID(); const now = new Date().toISOString();
    const call: CallRecord = { ...structuredClone(input), id, status: 'queued', riskScore: 0, createdAt: now, updatedAt: now, violationCount: 0 };
    this.calls.set(id, call); this.aliases.set(input.callId, id); this.violations.set(id, []);
    return { call: structuredClone(call), duplicate: false };
  }
  async markProcessing(id: string) { const key = this.aliases.get(id) ?? id; const call = this.calls.get(key); if (!call || call.status === 'completed') return false; call.status = 'processing'; call.updatedAt = new Date().toISOString(); return true; }
  async retryCall(id: string) { const key = this.aliases.get(id) ?? id; const call = this.calls.get(key); if (!call || call.status !== 'failed') return false; call.status = 'queued'; call.error = undefined; call.updatedAt = new Date().toISOString(); return true; }
  async getCall(id: string) { const key = this.aliases.get(id) ?? id; return structuredClone(this.calls.get(key) ?? null); }
  async listCalls(opts: Parameters<Store['listCalls']>[0]) {
    let rows = [...this.calls.values()];
    if (opts.q) { const q = opts.q.toLowerCase(); rows = rows.filter(c => `${c.callId} ${c.agent.name} ${c.customerId ?? ''}`.toLowerCase().includes(q)); }
    if (opts.status) rows = rows.filter(c => c.status === opts.status);
    if (opts.from) rows = rows.filter(c => c.occurredAt >= opts.from!);
    if (opts.to) rows = rows.filter(c => c.occurredAt <= opts.to!);
    if (opts.severity || opts.category || opts.reviewStatus) rows = rows.filter(c => (this.violations.get(c.id) ?? []).some(v => (!opts.severity || v.severity === opts.severity) && (!opts.category || v.category === opts.category) && (!opts.reviewStatus || v.reviewStatus === opts.reviewStatus)));
    rows.sort((a,b) => b.occurredAt.localeCompare(a.occurredAt));
    const total = rows.length; const start = (opts.page - 1) * opts.limit;
    return { calls: structuredClone(rows.slice(start, start + opts.limit)), total };
  }
  async getCallDetail(id: string) {
    const key = this.aliases.get(id) ?? id; const call = this.calls.get(key); if (!call) return null;
    return { call: structuredClone(call), violations: structuredClone(this.violations.get(key) ?? []), messages: structuredClone(call.messages), audit: structuredClone(this.audit.filter(a => a.callId === call.callId)) };
  }
  async completeAnalysis(id: string, violations: Violation[], riskScore: number, durationMs: number) {
    const key = this.aliases.get(id) ?? id; const call = this.calls.get(key); if (!call) throw new Error('Call not found');
    this.violations.set(key, structuredClone(violations)); call.status = 'completed'; call.riskScore = riskScore; call.violationCount = violations.length; call.durationMs = durationMs; call.error = undefined; call.updatedAt = new Date().toISOString();
  }
  async failCall(id: string, message: string) { const key = this.aliases.get(id) ?? id; const call = this.calls.get(key); if (call) { call.status = 'failed'; call.error = message.slice(0, 500); call.updatedAt = new Date().toISOString(); } }
  async review(id: string, violationId: string, userId: string, action: Exclude<ReviewStatus, 'pending'>, comment?: string) {
    const key = this.aliases.get(id) ?? id; const list = this.violations.get(key); const item = list?.find(v => v.id === violationId); if (!item) return null;
    if (action === 'confirmed' && (!item.evidence || !item.messageId || !this.calls.get(key)?.messages.some(m => m.id === item.messageId && m.text.includes(item.evidence)))) throw new Error('Confirmed findings require evidence traceable to the original transcript.');
    item.reviewStatus = action; item.reviewerComment = comment?.slice(0, 2000); this.audit.push({ id: randomUUID(), callId: this.calls.get(key)!.callId, violationId, userId, action, ...(comment ? { comment } : {}), createdAt: new Date().toISOString() }); return structuredClone(item);
  }
  async getPolicy() { return structuredClone(this.policy); }
  async savePolicy(policy: Policy) { this.policy = structuredClone(policy); return this.getPolicy(); }
  async dashboard() {
    const calls = [...this.calls.values()]; const violations = [...this.violations.values()].flat();
    const buckets = { Critical: 0, High: 0, Medium: 0, Low: 0 }; const categories: Record<string, number> = {};
    for (const v of violations) { buckets[v.severity]++; categories[v.category] = (categories[v.category] ?? 0) + 1; }
    return { totalCalls: calls.length, callsWithViolations: calls.filter(c => c.violationCount > 0).length, violationRate: calls.length ? Math.round(calls.filter(c => c.violationCount > 0).length / calls.length * 1000) / 10 : 0, criticalViolations: violations.filter(v => v.severity === 'Critical').length, riskDistribution: buckets, categories, statuses: { queued: calls.filter(c => c.status === 'queued').length, processing: calls.filter(c => c.status === 'processing').length, failed: calls.filter(c => c.status === 'failed').length, completed: calls.filter(c => c.status === 'completed').length }, recentCalls: calls.sort((a,b) => b.occurredAt.localeCompare(a.occurredAt)).slice(0, 8) };
  }
  async exportViolations(opts: Parameters<Store['exportViolations']>[0]) {
    const records: Array<Record<string, unknown>> = [];
    for (const [id, list] of this.violations) { const call = this.calls.get(id)!; for (const v of list) if ((!opts.severity || v.severity === opts.severity) && (!opts.category || v.category === opts.category) && (!opts.reviewStatus || v.reviewStatus === opts.reviewStatus) && (!opts.q || `${call.callId} ${call.agent.name}`.toLowerCase().includes(opts.q.toLowerCase())) && (!opts.from || call.occurredAt >= opts.from) && (!opts.to || call.occurredAt <= opts.to)) records.push({ ...v, agent: call.agent.name, occurredAt: call.occurredAt }); }
    return records;
  }
}
