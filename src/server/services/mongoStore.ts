import mongoose from 'mongoose';
import type { AuditEntry, CallInput, CallRecord, Policy, ReviewStatus, Violation } from '../domain/types.js';
import { defaultPolicy } from '../domain/defaultPolicy.js';
import { AnalysisResultModel, AuditLogModel, CallModel, PolicyModel, ProcessingJobModel, TranscriptModel, UserModel, ViolationModel } from '../models/index.js';
import type { Store } from './store.js';

const idQuery = (id: string) => mongoose.Types.ObjectId.isValid(id) ? { _id: id } : { callId: id };
const asCall = (d: any, transcript: any = { messages: [] }): CallRecord => ({ id: String(d._id), callId: d.callId, occurredAt: new Date(d.occurredAt).toISOString(), agent: d.agent, customerId: d.customerId, channel: d.channel, metadata: d.metadata ?? {}, messages: transcript.messages ?? [], status: d.status, riskScore: d.riskScore ?? 0, violationCount: d.violationCount ?? 0, createdAt: d.createdAt.toISOString(), updatedAt: d.updatedAt.toISOString(), ...(d.error ? { error: d.error } : {}), ...(d.durationMs != null ? { durationMs: d.durationMs } : {}) });
const asViolation = (d: any): Violation => ({ id: String(d._id), callId: String(d.callId), category: d.category, severity: d.severity, evidence: d.evidence, messageId: d.messageId, ...(d.timestamp ? { timestamp: new Date(d.timestamp).toISOString() } : {}), explanation: d.explanation, confidence: d.confidence, method: d.method, reviewStatus: d.reviewStatus, ...(d.reviewerComment ? { reviewerComment: d.reviewerComment } : {}), createdAt: d.createdAt.toISOString() });
const asPolicy = (d: any): Policy => ({ id: String(d._id), name: d.name, rules: d.rules, updatedAt: d.updatedAt.toISOString() });

export class MongoStore implements Store {
  readonly mode = 'mongo' as const;
  async ensureUser(email: string, name: string, passwordHash: string) { await UserModel.updateOne({ email: email.toLowerCase() }, { $setOnInsert: { name, email: email.toLowerCase(), passwordHash, role: 'admin' } }, { upsert: true }); }
  async findUser(email: string) { const d = await UserModel.findOne({ email: email.toLowerCase() }).lean(); return d ? { id: String(d._id), email: d.email, name: d.name, passwordHash: d.passwordHash, role: d.role } : null; }
  async createCall(input: CallInput) {
    try {
      const doc = await CallModel.create({ callId: input.callId, occurredAt: new Date(input.occurredAt), agent: input.agent, customerId: input.customerId, channel: input.channel, metadata: input.metadata, status: 'queued' });
      try { await TranscriptModel.create({ callId: doc._id, messages: input.messages }); await ProcessingJobModel.create({ callId: doc._id, state: 'queued', attempts: 0 }); }
      catch (error) { await Promise.all([CallModel.deleteOne({ _id: doc._id }), TranscriptModel.deleteOne({ callId: doc._id }), ProcessingJobModel.deleteOne({ callId: doc._id })]); throw error; }
      return { call: asCall(doc, { messages: input.messages }), duplicate: false };
    } catch (error: any) {
      if (error?.code !== 11000) throw error;
      const doc = await CallModel.findOne({ callId: input.callId }).lean();
      if (!doc) throw error;
      const transcript = await TranscriptModel.findOne({ callId: doc._id }).lean();
      return { call: asCall(doc, transcript), duplicate: true };
    }
  }
  async getCall(id: string) { const d = await CallModel.findOne(idQuery(id)).lean(); if (!d) return null; const t = await TranscriptModel.findOne({ callId: d._id }).lean(); return asCall(d, t); }
  async markProcessing(id: string) { const d = await CallModel.findOneAndUpdate({ ...idQuery(id), status: { $in: ['queued', 'failed', 'processing'] } }, { $set: { status: 'processing' } }, { new: true }); if (!d) return false; await ProcessingJobModel.updateOne({ callId: d._id }, { $set: { state: 'processing', startedAt: new Date() }, $inc: { attempts: 1 } }, { upsert: true }); return true; }
  async retryCall(id: string) { const d = await CallModel.findOneAndUpdate({ ...idQuery(id), status: 'failed' }, { $set: { status: 'queued', error: null } }, { new: true }); if (!d) return false; await ProcessingJobModel.updateOne({ callId: d._id }, { $set: { state: 'queued', lastError: null, attempts: 0 }, $unset: { finishedAt: 1 } }, { upsert: true }); return true; }
  async listCalls(opts: Parameters<Store['listCalls']>[0]) {
    const base: any = {};
    if (opts.q) base.$or = [{ callId: { $regex: escapeRegex(opts.q), $options: 'i' } }, { 'agent.name': { $regex: escapeRegex(opts.q), $options: 'i' } }, { customerId: { $regex: escapeRegex(opts.q), $options: 'i' } }];
    if (opts.status) base.status = opts.status;
    if (opts.from || opts.to) base.occurredAt = { ...(opts.from ? { $gte: new Date(opts.from) } : {}), ...(opts.to ? { $lte: new Date(opts.to) } : {}) };
    if (opts.severity || opts.category || opts.reviewStatus) {
      const vf: any = {}; if (opts.severity) vf.severity = opts.severity; if (opts.category) vf.category = opts.category; if (opts.reviewStatus) vf.reviewStatus = opts.reviewStatus;
      const ids = await ViolationModel.distinct('callId', vf); base._id = { $in: ids };
    }
    const [docs, total] = await Promise.all([CallModel.find(base).sort({ occurredAt: -1 }).skip((opts.page - 1) * opts.limit).limit(opts.limit).lean(), CallModel.countDocuments(base)]);
    const transcripts = await TranscriptModel.find({ callId: { $in: docs.map(d => d._id) } }).lean(); const map = new Map(transcripts.map(t => [String(t.callId), t]));
    return { calls: docs.map(d => asCall(d, map.get(String(d._id)))), total };
  }
  async getCallDetail(id: string) {
    const d = await CallModel.findOne(idQuery(id)).lean(); if (!d) return null;
    const [t, vs, logs] = await Promise.all([TranscriptModel.findOne({ callId: d._id }).lean(), ViolationModel.find({ callId: d._id }).sort({ createdAt: 1 }).lean(), AuditLogModel.find({ callId: d._id }).sort({ createdAt: -1 }).lean()]);
    const call = asCall(d, t); const audit: AuditEntry[] = logs.map(a => ({ id: String(a._id), callId: call.callId, violationId: String(a.violationId), userId: a.userId, action: a.action, ...(a.comment ? { comment: a.comment } : {}), createdAt: a.createdAt.toISOString() }));
    return { call, violations: vs.map(asViolation), messages: t?.messages ?? [], audit };
  }
  async completeAnalysis(id: string, violations: Violation[], riskScore: number, durationMs: number) {
    const d = await CallModel.findOne(idQuery(id)); if (!d) throw new Error('Call not found');
    const job = await ProcessingJobModel.findOne({ callId: d._id });
    if (d.status === 'completed') return;
    await ViolationModel.deleteMany({ callId: d._id });
    if (violations.length) await ViolationModel.insertMany(violations.map(v => ({ callId: d._id, category: v.category, severity: v.severity, evidence: v.evidence, messageId: v.messageId, timestamp: v.timestamp ? new Date(v.timestamp) : undefined, explanation: v.explanation, confidence: v.confidence, method: v.method, reviewStatus: v.reviewStatus })), { ordered: true });
    await AnalysisResultModel.updateOne({ callId: d._id }, { $set: { completedAt: new Date(), durationMs, riskScore, detectorVersion: '1.0.0' } }, { upsert: true });
    await CallModel.updateOne({ _id: d._id }, { $set: { status: 'completed', riskScore, violationCount: violations.length, durationMs, error: null } });
    if (job) await ProcessingJobModel.updateOne({ _id: job._id }, { $set: { state: 'completed', finishedAt: new Date() } });
  }
  async failCall(id: string, message: string) {
    const d = await CallModel.findOne(idQuery(id)); if (!d) return;
    await Promise.all([CallModel.updateOne({ _id: d._id }, { $set: { status: 'failed', error: message.slice(0, 500) } }), ProcessingJobModel.updateOne({ callId: d._id }, { $set: { state: 'failed', lastError: message.slice(0, 500), finishedAt: new Date() }, $inc: { attempts: 1 } }, { upsert: true })]);
  }
  async review(id: string, violationId: string, userId: string, action: Exclude<ReviewStatus, 'pending'>, comment?: string) {
    const d = await CallModel.findOne(idQuery(id)); if (!d) return null;
    const v = await ViolationModel.findOne({ _id: violationId, callId: d._id }); if (!v) return null;
    if (action === 'confirmed') {
      const t = await TranscriptModel.findOne({ callId: d._id }).lean();
      if (!v.evidence || !v.messageId || !t?.messages.some((m: { id: string; text: string }) => m.id === v.messageId && m.text.includes(v.evidence))) throw new Error('Confirmed findings require evidence traceable to the original transcript.');
    }
    v.reviewStatus = action; v.reviewerComment = comment?.slice(0, 2000); await v.save();
    await AuditLogModel.create({ callId: d._id, violationId: v._id, userId, action, comment: comment?.slice(0, 2000) });
    return asViolation(v);
  }
  async getPolicy() { const d = await PolicyModel.findOne().sort({ createdAt: 1 }).lean(); return d ? asPolicy(d) : defaultPolicy; }
  async savePolicy(policy: Policy) { const d = await PolicyModel.findOneAndUpdate({}, { $set: { name: policy.name, rules: policy.rules } }, { upsert: true, new: true, sort: { createdAt: 1 } }); return asPolicy(d); }
  async dashboard() {
    const [totalCalls, callsWithViolations, criticalViolations, severityAgg, categoryAgg, statusAgg, recent] = await Promise.all([
      CallModel.countDocuments(), CallModel.countDocuments({ violationCount: { $gt: 0 } }), ViolationModel.countDocuments({ severity: 'Critical' }),
      ViolationModel.aggregate([{ $group: { _id: '$severity', count: { $sum: 1 } } }]), ViolationModel.aggregate([{ $group: { _id: '$category', count: { $sum: 1 } } }]), CallModel.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]), CallModel.find().sort({ occurredAt: -1 }).limit(8).lean()
    ]);
    const riskDistribution = { Critical: 0, High: 0, Medium: 0, Low: 0 }; for (const r of severityAgg) (riskDistribution as any)[r._id] = r.count;
    const statuses = { queued: 0, processing: 0, completed: 0, failed: 0 }; for (const r of statusAgg) (statuses as any)[r._id] = r.count;
    return { totalCalls, callsWithViolations, violationRate: totalCalls ? Math.round(callsWithViolations / totalCalls * 1000) / 10 : 0, criticalViolations, riskDistribution, categories: Object.fromEntries(categoryAgg.map((r: any) => [r._id, r.count])), statuses, recentCalls: recent.map(d => asCall(d)) };
  }
  async exportViolations(opts: Parameters<Store['exportViolations']>[0]) {
    const q: any = {}; if (opts.severity) q.severity = opts.severity; if (opts.category) q.category = opts.category; if (opts.reviewStatus) q.reviewStatus = opts.reviewStatus;
    const docs = await ViolationModel.find(q).sort({ createdAt: -1 }).limit(10000).lean(); const callIds = docs.map(v => v.callId);
    const callQ: any = { _id: { $in: callIds } }; if (opts.from || opts.to) callQ.occurredAt = { ...(opts.from ? { $gte: new Date(opts.from) } : {}), ...(opts.to ? { $lte: new Date(opts.to) } : {}) };
    if (opts.q) callQ.$or = [{ callId: { $regex: escapeRegex(opts.q), $options: 'i' } }, { 'agent.name': { $regex: escapeRegex(opts.q), $options: 'i' } }];
    const calls = await CallModel.find(callQ).lean(); const map = new Map(calls.map(c => [String(c._id), c]));
    return docs.filter(v => map.has(String(v.callId))).map(v => ({ ...asViolation(v), callId: map.get(String(v.callId))!.callId, agent: map.get(String(v.callId))!.agent.name, occurredAt: new Date(map.get(String(v.callId))!.occurredAt).toISOString() }));
  }
}
function escapeRegex(text: string) { return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').slice(0, 100); }
