import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { createReadStream, existsSync } from 'node:fs';
import { join } from 'node:path';
import pino from 'pino';
import { validateCall } from './domain/analysis.js';
import { defaultPolicy } from './domain/defaultPolicy.js';
import type { AnalysisMetrics, Policy, ReviewStatus } from './domain/types.js';
import type { Store } from './services/store.js';
import type { AnalysisQueue } from './services/queue.js';

const logger = pino();
declare global { namespace Express { interface Request { user?: { id: string; email: string; role: string } } } }
const reviewSchema = z.object({ action: z.enum(['confirmed', 'rejected', 'needs_review']), comment: z.string().max(2000).optional() });
const policySchema = z.object({ name: z.string().min(2).max(120), rules: z.array(z.object({ category: z.enum(['unauthorized_promise', 'sensitive_disclosure', 'misleading_statement', 'unsuitable_advice', 'abusive_language', 'custom_policy']), enabled: z.boolean(), severity: z.enum(['Critical', 'High', 'Medium', 'Low']), weight: z.number().min(0).max(100), keywords: z.array(z.string().min(2).max(80)).max(50).optional() })).length(6) });

export interface AppOptions { store: Store; queue: AnalysisQueue; jwtSecret: string; startedAt: number; getMetrics: () => Promise<AnalysisMetrics> }
export function createApp({ store, queue, jwtSecret, startedAt, getMetrics }: AppOptions) {
  const app = express(); app.disable('x-powered-by'); app.set('trust proxy', 1);
  app.use(helmet()); app.use(cors({ origin: process.env.CORS_ORIGIN?.split(',') ?? false, credentials: true }));
  app.use(express.json({ limit: '5mb' }));
  app.use('/api', rateLimit({ windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS ?? 60_000), limit: Number(process.env.RATE_LIMIT_MAX ?? 120), standardHeaders: 'draft-8', legacyHeaders: false }));
  app.get('/api/health', (_req, res) => res.json({ ok: true, database: store.mode, uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) }));
  app.post('/api/auth/login', rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false }), async (req, res) => {
    const parsed = z.object({ email: z.string().email().max(254), password: z.string().min(1).max(256) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Valid email and password are required.' });
    const user = await store.findUser(parsed.data.email); if (!user || !(await bcrypt.compare(parsed.data.password, user.passwordHash))) return res.status(401).json({ error: 'Invalid email or password.' });
    const token = jwt.sign({ sub: user.id, email: user.email, role: user.role }, jwtSecret, { expiresIn: '8h' });
    return res.json({ token, user: { id: user.id, email: user.email, name: user.name, role: user.role } });
  });
  const auth = (req: Request, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.replace(/^Bearer\s+/i, '');
    if (!token) return res.status(401).json({ error: 'Authentication required.' });
    try { const payload = jwt.verify(token, jwtSecret) as jwt.JwtPayload; req.user = { id: String(payload.sub), email: String(payload.email), role: String(payload.role) }; next(); }
    catch { return res.status(401).json({ error: 'Session is invalid or expired.' }); }
  };
  const admin = (req: Request, res: Response, next: NextFunction) => req.user?.role === 'admin' ? next() : res.status(403).json({ error: 'Administrator role required.' });
  const api = express.Router(); api.use(auth);
  api.get('/auth/me', async (req, res) => { const user = await store.findUser(req.user!.email); return user ? res.json({ id: user.id, email: user.email, name: user.name, role: user.role }) : res.status(401).json({ error: 'User no longer exists.' }); });
  api.post('/auth/logout', (_req, res) => res.status(204).end());
  api.get('/dashboard', async (_req, res) => res.json(await store.dashboard()));
  api.get('/metrics', async (_req, res) => res.json(await getMetrics()));
  api.get('/calls', async (req, res) => {
    const page = Math.max(1, Number(req.query.page ?? 1) || 1); const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 20) || 20));
    const result = await store.listCalls({ page, limit, q: stringQ(req.query.q), status: stringQ(req.query.status), severity: stringQ(req.query.severity), category: stringQ(req.query.category), reviewStatus: stringQ(req.query.reviewStatus), from: stringQ(req.query.from), to: stringQ(req.query.to) });
    return res.json({ ...result, page, limit, pages: Math.ceil(result.total / limit) });
  });
  const ingest = async (raw: unknown) => {
    const input = validateCall(raw); const result = await store.createCall(input);
    if (!result.duplicate) await queue.enqueue(input.callId);
    return result;
  };
  api.post('/calls', async (req, res) => {
    try { const result = await ingest(req.body); return res.status(result.duplicate ? 200 : 202).json({ call: result.call, duplicate: result.duplicate }); }
    catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Invalid transcript.' }); }
  });
  api.post('/calls/upload', async (req, res) => {
    try {
      const payload = req.body; const entries = Array.isArray(payload) ? payload : Array.isArray(payload?.calls) ? payload.calls : [payload];
      if (entries.length > 100) return res.status(413).json({ error: 'Upload limit is 100 calls per request.' });
      const outcomes = [];
      for (const entry of entries) { try { const result = await ingest(entry); outcomes.push({ callId: result.call.callId, status: result.duplicate ? 'duplicate' : 'queued' }); } catch (error) { outcomes.push({ status: 'invalid', error: error instanceof Error ? error.message : 'Invalid call.' }); } }
      return res.status(202).json({ accepted: outcomes.filter(x => x.status === 'queued').length, duplicate: outcomes.filter(x => x.status === 'duplicate').length, rejected: outcomes.filter(x => x.status === 'invalid').length, results: outcomes });
    } catch { return res.status(400).json({ error: 'Upload must contain a JSON call or array of calls.' }); }
  });
  api.get('/calls/:id', async (req, res) => { const detail = await store.getCallDetail(req.params.id); return detail ? res.json(detail) : res.status(404).json({ error: 'Call not found.' }); });
  api.post('/calls/:id/retry', async (req, res) => { const call = await store.getCall(req.params.id); if (!call) return res.status(404).json({ error: 'Call not found.' }); if (call.status !== 'failed') return res.status(409).json({ error: 'Only failed calls can be retried.' }); if (!(await store.retryCall(req.params.id))) return res.status(409).json({ error: 'Call state changed; refresh and retry.' }); await queue.enqueue(call.callId); return res.status(202).json({ status: 'queued' }); });
  api.patch('/calls/:id/violations/:violationId/review', async (req, res) => {
    const parsed = reviewSchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: 'Review action or comment is invalid.' });
    try { const finding = await store.review(req.params.id, req.params.violationId, req.user!.id, parsed.data.action as Exclude<ReviewStatus, 'pending'>, parsed.data.comment); return finding ? res.json(finding) : res.status(404).json({ error: 'Violation not found.' }); }
    catch (error) { return res.status(400).json({ error: error instanceof Error ? error.message : 'Review could not be saved.' }); }
  });
  api.get('/policies', async (_req, res) => res.json(await store.getPolicy()));
  api.put('/policies', admin, async (req, res) => {
    const parsed = policySchema.safeParse(req.body); if (!parsed.success) return res.status(400).json({ error: 'Policy must contain exactly six valid policy rules.' });
    const rules = defaultPolicy.rules.map(base => parsed.data.rules.find(r => r.category === base.category) ?? base); const policy: Policy = { id: 'default', name: parsed.data.name, rules, updatedAt: new Date().toISOString() };
    return res.json(await store.savePolicy(policy));
  });
  api.get('/reports/violations.csv', async (req, res) => {
    const rows = await store.exportViolations({ q: stringQ(req.query.q), severity: stringQ(req.query.severity), category: stringQ(req.query.category), reviewStatus: stringQ(req.query.reviewStatus), from: stringQ(req.query.from), to: stringQ(req.query.to) });
    const columns = ['callId','occurredAt','agent','category','severity','reviewStatus','confidence','method','evidence','messageId','timestamp','explanation'];
    const csv = [columns.join(','), ...rows.map(row => columns.map(key => csvCell(row[key])).join(','))].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8'); res.setHeader('Content-Disposition', 'attachment; filename="yubi-violation-report.csv"'); return res.send(csv);
  });
  app.use('/api', api);
  const clientDist = join(process.cwd(), 'dist/client');
  if (existsSync(clientDist)) { app.use(express.static(clientDist)); app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(clientDist, 'index.html'))); }
  app.use((error: any, _req: Request, res: Response, _next: NextFunction) => { logger.error({ err: error }, 'Unhandled API error'); return res.status(500).json({ error: 'Unexpected server error.' }); });
  return app;
}
function stringQ(v: unknown) { return typeof v === 'string' && v.length <= 200 ? v : undefined; }
function csvCell(value: unknown) { let text = String(value ?? ''); if (/^[\s]*[=+@\-]/.test(text)) text = `'${text}`; return `"${text.replace(/"/g, '""')}"`; }
