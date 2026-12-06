import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { defaultPolicy } from '../domain/defaultPolicy.js';
import { sampleCall } from '../domain/analysis.js';
import { MongoStore } from '../services/mongoStore.js';
import { AnalysisQueue } from '../services/queue.js';
import { PolicyModel } from '../models/index.js';

async function main() {
  if (!process.env.MONGO_URI) throw new Error('Seed requires MONGO_URI so seeded data persists.');
  if (!process.env.ADMIN_PASSWORD) throw new Error('Set ADMIN_PASSWORD before creating the persistent demo administrator.');
  await mongoose.connect(process.env.MONGO_URI);
  const store = new MongoStore(); const queue = new AnalysisQueue(store);
  try {
    await PolicyModel.updateOne({}, { $setOnInsert: { name: defaultPolicy.name, rules: defaultPolicy.rules } }, { upsert: true });
    const email = process.env.ADMIN_EMAIL ?? 'reviewer@yubi.local';
    await store.ensureUser(email, 'Safety Reviewer', await bcrypt.hash(process.env.ADMIN_PASSWORD, 12));
    await queue.start(); let queued = 0;
    for (let i = 0; i < 12; i++) {
      const input = sampleCall(`demo-call-${String(i + 1).padStart(3, '0')}`, i);
      const result = await store.createCall(input);
      if (!result.duplicate) { await queue.enqueue(input.callId); queued++; }
      else if (result.call.status === 'failed' && await store.retryCall(input.callId)) { await queue.enqueue(input.callId); queued++; }
    }
    const deadline = Date.now() + 60_000;
    let states: string[] = [];
    do {
      const calls = await Promise.all(Array.from({ length: 12 }, (_, i) => store.getCall(`demo-call-${String(i + 1).padStart(3, '0')}`)));
      states = calls.map(call => call?.status ?? 'missing');
      if (states.every(state => state === 'completed' || state === 'failed')) break;
      await new Promise(resolve => setTimeout(resolve, 250));
    } while (Date.now() < deadline);
    const completed = states.filter(state => state === 'completed').length;
    const failed = states.filter(state => state === 'failed').length;
    if (completed !== 12) throw new Error(`Seed analysis incomplete: ${completed}/12 completed; ${failed} failed.`);
    console.log(JSON.stringify({ storage: store.mode, queued, callsCompleted: completed, adminEmail: email }, null, 2));
  } finally { await queue.close(); await mongoose.disconnect(); }
}
main().catch(error => { console.error(error); process.exit(1); });
