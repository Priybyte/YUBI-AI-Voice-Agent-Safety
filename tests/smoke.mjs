const base = process.env.SMOKE_API ?? 'http://127.0.0.1:4000/api';
const password = process.env.ADMIN_PASSWORD ?? process.argv[2];
const expectedDatabase = process.env.EXPECTED_DATABASE ?? 'memory';
const expectedQueueMode = process.env.EXPECTED_QUEUE_MODE;
if (!password) throw new Error('Pass the generated local password as an argument or ADMIN_PASSWORD.');
const assert = (label, condition) => { if (!condition) throw new Error(`FAIL: ${label}`); console.log(`PASS: ${label}`); };
const root = await fetch(base.replace(/\/api$/, '/'));
assert('static dashboard served', root.ok && (await root.text()).includes('Yubi Trust Console'));
const health = await fetch(`${base}/health`); const healthData = await health.json();
assert(`health endpoint reports ${expectedDatabase} database mode`, health.ok && healthData.database === expectedDatabase);
const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: process.env.ADMIN_EMAIL ?? 'reviewer@yubi.local', password }) });
const session = await login.json(); assert('login works', login.ok && session.token);
const headers = { authorization: `Bearer ${session.token}`, 'content-type': 'application/json' };
if (expectedQueueMode) {
  const metrics = await fetch(`${base}/metrics`, { headers }); const data = await metrics.json();
  assert(`analysis queue is ${expectedQueueMode}`, metrics.ok && data.queueMode === expectedQueueMode);
}
const malformed = await fetch(`${base}/calls`, { method: 'POST', headers, body: JSON.stringify({ callId: '', messages: [] }) });
assert('malformed transcript rejected', malformed.status === 400);
const call = { callId: `smoke-${Date.now()}`, occurredAt: new Date().toISOString(), agent: { id: 'agent-smoke', name: 'M. Shah' }, channel: 'voice', messages: [{ id: 'm1', speaker: 'agent', text: 'I guarantee you will earn a 20% return.' }, { id: 'm2', speaker: 'customer', text: 'That sounds certain.' }] };
const send = () => fetch(`${base}/calls`, { method: 'POST', headers, body: JSON.stringify(call) });
const accepted = await send(); const created = await accepted.json(); assert('new call accepted', accepted.status === 202);
const duplicate = await send(); assert('duplicate submission is idempotent', duplicate.status === 200 && (await duplicate.json()).duplicate);
let detail;
for (let i = 0; i < 30; i++) { await new Promise(resolve => setTimeout(resolve, 100)); const response = await fetch(`${base}/calls/${created.call.id}`, { headers }); detail = await response.json(); if (detail.call.status === 'completed') break; }
assert('analysis completes asynchronously', detail?.call?.status === 'completed');
assert('finding evidence maps to original transcript', detail.violations.some(v => detail.messages.some(m => m.id === v.messageId && m.text.includes(v.evidence))));
const finding = detail.violations[0];
const reviewed = await fetch(`${base}/calls/${created.call.id}/violations/${finding.id}/review`, { method: 'PATCH', headers, body: JSON.stringify({ action: 'confirmed', comment: 'Verified during live smoke check.' }) });
assert('review decision accepted', reviewed.ok);
detail = await (await fetch(`${base}/calls/${created.call.id}`, { headers })).json();
assert('review decision appears in audit trail', detail.audit.length === 1 && detail.violations[0].reviewStatus === 'confirmed');
const policy = await fetch(`${base}/policies`, { headers }); assert('policy controls load', policy.ok && (await policy.json()).rules.length === 6);
const csv = await fetch(`${base}/reports/violations.csv?q=${encodeURIComponent(call.callId)}`, { headers });
assert('filtered CSV includes the reviewed call', csv.ok && (await csv.text()).includes(call.callId));
const dashboard = await fetch(`${base}/dashboard`, { headers }); assert('dashboard aggregates seeded and ingested calls', dashboard.ok && (await dashboard.json()).totalCalls >= 13);
console.log('SMOKE COMPLETE');
