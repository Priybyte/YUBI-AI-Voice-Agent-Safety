import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import pino from 'pino';
import { createApp } from './app.js';
import { defaultPolicy } from './domain/defaultPolicy.js';
import { sampleCall } from './domain/analysis.js';
import { MongoStore } from './services/mongoStore.js';
import { MemoryStore } from './services/store.js';
import { AnalysisQueue } from './services/queue.js';
import { PolicyModel } from './models/index.js';

const logger = pino(); const startedAt = Date.now();
const store = process.env.MONGO_URI ? new MongoStore() : new MemoryStore(defaultPolicy);
const jwtSecret = process.env.JWT_SECRET || randomBytes(48).toString('hex');
const queue = new AnalysisQueue(store);
const password = process.env.ADMIN_PASSWORD || randomBytes(18).toString('base64url');
const email = process.env.ADMIN_EMAIL || 'reviewer@yubi.local';
const app = createApp({ store, queue, jwtSecret, startedAt, getMetrics: () => queue.metrics(Math.floor((Date.now() - startedAt) / 1000)) });

async function bootstrap() {
  if (process.env.MONGO_URI) {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 15000 });
    await PolicyModel.updateOne({}, { $setOnInsert: { name: defaultPolicy.name, rules: defaultPolicy.rules } }, { upsert: true });
  }
  const passwordHash = await bcrypt.hash(password, 12); await store.ensureUser(email, 'Safety Reviewer', passwordHash);
  await queue.start();
  if (process.env.SEED_DEMO !== 'false') {
    for (let i = 0; i < 12; i++) { const input = sampleCall(`demo-call-${String(i + 1).padStart(3, '0')}`, i); const created = await store.createCall(input); if (!created.duplicate) await queue.enqueue(input.callId); }
  }
  const port = Number(process.env.PORT ?? 4000);
  const server = app.listen(port, '0.0.0.0', () => {
    logger.info({ port, database: store.mode, queue: queue.mode, demoCalls: process.env.SEED_DEMO === 'false' ? 0 : 12 }, 'Yubi Safety Auditor is ready');
    if (!process.env.ADMIN_PASSWORD) logger.info({ email, password }, 'Generated one-time local demo login; set ADMIN_PASSWORD to make it persistent');
  });
  const shutdown = async () => { server.close(); await queue.close(); await mongoose.disconnect().catch(() => undefined); process.exit(0); };
  process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
}
bootstrap().catch(error => { logger.fatal({ err: error }, 'Startup failed'); process.exit(1); });
