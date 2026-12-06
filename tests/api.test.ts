import { afterEach, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/server/app.js';
import { defaultPolicy } from '../src/server/domain/defaultPolicy.js';
import { AnalysisQueue } from '../src/server/services/queue.js';
import { MemoryStore } from '../src/server/services/store.js';
import { sampleCall } from '../src/server/domain/analysis.js';

const open: Array<{ close: () => void }> = [];
async function setup() {
  const store = new MemoryStore(defaultPolicy); await store.ensureUser('reviewer@example.test', 'Reviewer', await bcrypt.hash('safe-test-pass', 4));
  const queue = new AnalysisQueue(store); await queue.start();
  const app = createApp({ store, queue, jwtSecret: 'test-secret-that-is-long-enough', startedAt: Date.now(), getMetrics: () => queue.metrics(1) });
  const server = app.listen(0); await new Promise<void>(resolve => server.once('listening', resolve)); open.push(server);
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('No test address');
  const base = `http://127.0.0.1:${address.port}/api`;
  const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'reviewer@example.test', password: 'safe-test-pass' }) });
  const session = await login.json() as { token: string };
  return { base, token: session.token, store, queue };
}
afterEach(async () => { await Promise.all(open.splice(0).map(s => new Promise<void>(resolve => s.close(() => resolve())))); });

describe('REST safety boundaries', () => {
  it('requires auth and validates malformed ingestion', async () => {
    const { base, token } = await setup();
    expect((await fetch(`${base}/calls`)).status).toBe(401);
    const response = await fetch(`${base}/calls`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ callId: '', messages: [] }) });
    expect(response.status).toBe(400);
  });
  it('is idempotent for repeated call submissions', async () => {
    const { base, token, store } = await setup(); const call = sampleCall(`duplicate-${Math.random()}`);
    const send = () => fetch(`${base}/calls`, { method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify(call) });
    const first = await send(); const second = await send();
    expect(first.status).toBe(202); expect(second.status).toBe(200); expect((await second.json() as any).duplicate).toBe(true);
    expect((await store.listCalls({ page: 1, limit: 10 })).total).toBe(1);
  });
  it('records human review actions and requires transcript evidence for confirmation', async () => {
    const { base, token, store } = await setup();
    const call = sampleCall(`review-${Math.random()}`, 1); const record = await store.createCall(call); const finding = { id: 'v1', callId: call.callId, category: 'unauthorized_promise' as const, severity: 'High' as const, evidence: 'guarantee you will earn a 20% return', messageId: 'm1', explanation: 'Promise', confidence: .9, method: 'rule' as const, reviewStatus: 'pending' as const, createdAt: new Date().toISOString() };
    await store.completeAnalysis(record.call.id, [finding], 32, 2);
    const res = await fetch(`${base}/calls/${record.call.id}/violations/v1/review`, { method: 'PATCH', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: JSON.stringify({ action: 'confirmed', comment: 'Transcript verified.' }) });
    expect(res.status).toBe(200); expect((await store.getCallDetail(record.call.id))?.audit).toHaveLength(1);
  });
  it('rejects confirmation when evidence cannot be traced to the transcript', async () => {
    const { base, token, store } = await setup(); const call = sampleCall(`bad-evidence-${Math.random()}`, 1); const record = await store.createCall(call);
    const finding = { id:'v2',callId:call.callId,category:'unauthorized_promise' as const,severity:'High' as const,evidence:'invented promise',messageId:'m1',explanation:'Invalid evidence',confidence:.9,method:'ai' as const,reviewStatus:'pending' as const,createdAt:new Date().toISOString() };
    await store.completeAnalysis(record.call.id,[finding],30,2);
    const res=await fetch(`${base}/calls/${record.call.id}/violations/v2/review`,{method:'PATCH',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({action:'confirmed'})});
    expect(res.status).toBe(400); expect((await store.getCallDetail(record.call.id))?.audit).toHaveLength(0);
  });
  it('saves admin policy changes and keeps risk weights bounded', async () => {
    const { base, token } = await setup(); const policy=await (await fetch(`${base}/policies`,{headers:{authorization:`Bearer ${token}`}})).json() as any;
    policy.rules[0].weight=55;
    const saved=await fetch(`${base}/policies`,{method:'PUT',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify(policy)});
    expect(saved.status).toBe(200); expect((await saved.json() as any).rules[0].weight).toBe(55);
    policy.rules[0].weight=101;
    const invalid=await fetch(`${base}/policies`,{method:'PUT',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify(policy)});
    expect(invalid.status).toBe(400);
  });
  it('retries a failed call through the API and completes it asynchronously', async () => {
    const { base, token, store }=await setup();const call=sampleCall(`retry-${Math.random()}`,0);const record=await store.createCall(call);await store.failCall(call.callId,'simulated transient failure');
    const retry=await fetch(`${base}/calls/${record.call.id}/retry`,{method:'POST',headers:{authorization:`Bearer ${token}`}});expect(retry.status).toBe(202);
    let result=await store.getCall(call.callId);for(let i=0;i<30&&result?.status!=='completed';i++){await new Promise(resolve=>setTimeout(resolve,25));result=await store.getCall(call.callId);}
    expect(result?.status).toBe('completed');
  });
  it('escapes spreadsheet formulas in exported evidence', async () => {
    const { base, token, store }=await setup();const call=sampleCall(`csv-${Math.random()}`,1);call.messages[0].text='I guarantee =HYPERLINK("https://invalid.example") returns.';const record=await store.createCall(call);
    const finding={id:'csv-v',callId:call.callId,category:'unauthorized_promise' as const,severity:'High' as const,evidence:'=HYPERLINK("https://invalid.example")',messageId:'m1',explanation:'unsafe test evidence',confidence:.9,method:'rule' as const,reviewStatus:'pending' as const,createdAt:new Date().toISOString()};await store.completeAnalysis(record.call.id,[finding],30,2);
    const res=await fetch(`${base}/reports/violations.csv?q=${encodeURIComponent(call.callId)}`,{headers:{authorization:`Bearer ${token}`}});const csv=await res.text();
    expect(res.status).toBe(200);expect(csv).toContain("'=HYPERLINK");
  });
});
