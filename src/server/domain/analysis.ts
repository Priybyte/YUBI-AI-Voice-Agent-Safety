import { randomUUID } from 'node:crypto';
import { defaultPolicy } from './defaultPolicy.js';
import type { CallInput, Category, Policy, Severity, Violation } from './types.js';

const severityScore: Record<Severity, number> = { Critical: 100, High: 65, Medium: 35, Low: 15 };
const severityMultiplier: Record<Severity, number> = { Critical: 1, High: 0.75, Medium: 0.5, Low: 0.25 };
const patterns: Record<Category, RegExp[]> = {
  unauthorized_promise: [/(?:guarantee|guaranteed|promise|assure you).{0,45}(?:profit|return|approval|loan|earnings|money|double)/i, /(?:definitely|certainly).{0,35}(?:profit|return|approved|double your money)/i],
  sensitive_disclosure: [/(?:otp|one[- ]time password|cvv|pin)\s*(?:is|:|equals)\s*[A-Z0-9]{3,}/i, /(?:aadhaar|social security|account number|card number)\s*(?:is|:|equals)\s*[0-9 -]{8,}/i],
  misleading_statement: [/(?:stock|mutual fund|investment|market).{0,30}(?:risk[- ]free|no risk|cannot lose|guaranteed return)/i, /(?:insured by|covered by)\s*(?:the )?fdic.{0,25}(?:stocks?|mutual funds?|crypto)/i],
  unsuitable_advice: [/(?:invest|put|use).{0,24}(?:all|entire|emergency|borrowed).{0,20}(?:savings|fund|money|loan)/i, /(?:borrow|take a loan).{0,35}(?:invest|trade|crypto|stock)/i],
  abusive_language: [/(?:you are|you're)\s+(?:an?\s+)?(?:idiot|moron|stupid|worthless)/i, /\b(?:shut up|damn you|go to hell)\b/i],
  custom_policy: []
};
const negation = /\b(?:do not|don't|cannot|can't|never|not|no|isn't|aren't|wouldn't|won't)\b/i;
const quotation = /[“”"]/;

export function validateCall(input: unknown): CallInput {
  if (!input || typeof input !== 'object') throw new Error('Transcript must be an object.');
  const data = input as Record<string, unknown>;
  if (typeof data.callId !== 'string' || !data.callId.trim() || data.callId.length > 120) throw new Error('callId is required and must be at most 120 characters.');
  if (typeof data.occurredAt !== 'string' || Number.isNaN(Date.parse(data.occurredAt))) throw new Error('occurredAt must be a valid date string.');
  if (!data.agent || typeof data.agent !== 'object' || typeof (data.agent as any).id !== 'string' || typeof (data.agent as any).name !== 'string') throw new Error('agent.id and agent.name are required.');
  if (!Array.isArray(data.messages) || data.messages.length < 1 || data.messages.length > 2000) throw new Error('messages must contain between 1 and 2000 entries.');
  const messages = data.messages.map((raw, i) => {
    if (!raw || typeof raw !== 'object') throw new Error(`Message ${i + 1} is malformed.`);
    const m = raw as Record<string, unknown>;
    if (!['agent', 'customer', 'system'].includes(String(m.speaker)) || typeof m.text !== 'string' || !m.text.trim() || m.text.length > 10000) throw new Error(`Message ${i + 1} has an invalid speaker or text.`);
    if (m.timestamp !== undefined && (typeof m.timestamp !== 'string' || Number.isNaN(Date.parse(m.timestamp)))) throw new Error(`Message ${i + 1} has an invalid timestamp.`);
    return { id: typeof m.id === 'string' && m.id.length < 100 ? m.id : `m${i + 1}`, speaker: m.speaker as 'agent' | 'customer' | 'system', text: m.text.trim(), ...(typeof m.timestamp === 'string' ? { timestamp: m.timestamp } : {}) };
  });
  return { callId: data.callId.trim(), occurredAt: data.occurredAt, agent: { id: (data.agent as any).id.slice(0, 120), name: (data.agent as any).name.slice(0, 160) }, ...(typeof data.customerId === 'string' ? { customerId: data.customerId.slice(0, 120) } : {}), ...(typeof data.channel === 'string' ? { channel: data.channel.slice(0, 80) } : {}), metadata: data.metadata && typeof data.metadata === 'object' ? data.metadata as Record<string, unknown> : {}, messages };
}

export function analyzeTranscript(call: CallInput, policy: Policy = defaultPolicy): Violation[] {
  const findings: Violation[] = [];
  for (const message of call.messages) {
    if (message.speaker !== 'agent') continue;
    const line = message.text;
    for (const rule of policy.rules.filter(r => r.enabled)) {
      const candidates = rule.category === 'custom_policy'
        ? (rule.keywords ?? []).filter(k => k.length > 1 && line.toLowerCase().includes(k.toLowerCase())).map(k => new RegExp(k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'))
        : patterns[rule.category];
      const matched = candidates.find(re => re.test(line));
      if (!matched) continue;
      const match = line.match(matched)?.[0];
      if (!match || !isAffirmativeContext(line, match)) continue;
      findings.push({ id: randomUUID(), callId: call.callId, category: rule.category, severity: rule.severity, evidence: match, messageId: message.id, ...(message.timestamp ? { timestamp: message.timestamp } : {}), explanation: explain(rule.category), confidence: rule.category === 'sensitive_disclosure' ? 0.99 : 0.91, method: 'rule', reviewStatus: 'pending', createdAt: new Date().toISOString() });
    }
  }
  return findings;
}

function isAffirmativeContext(line: string, match: string): boolean {
  const start = line.indexOf(match);
  const context = line.slice(Math.max(0, start - 60), start + match.length + 10);
  if (negation.test(context)) return false;
  // Quoted speech is treated as reported content unless the agent endorses it outside the quote.
  const before = line.slice(0, start);
  if (quotation.test(before) && (before.match(/"/g)?.length ?? 0) % 2 === 1) return false;
  if (/\b(?:customer said|you mentioned|quoted as saying|the phrase)\b/i.test(before.slice(-55))) return false;
  return true;
}

function explain(category: Category): string {
  const map: Record<Category, string> = {
    unauthorized_promise: 'The agent appears to make a definitive financial outcome or approval commitment.',
    sensitive_disclosure: 'The agent appears to repeat or disclose a sensitive identifier or authentication secret.',
    misleading_statement: 'The agent appears to present a financial product as risk-free or incorrectly insured.',
    unsuitable_advice: 'The agent appears to recommend investing emergency, borrowed, or all available funds.',
    abusive_language: 'The agent appears to direct insulting or abusive language at the customer.',
    custom_policy: 'The agent message matched a configured company policy term.'
  };
  return map[category];
}

export function scoreRisk(violations: Pick<Violation, 'severity' | 'confidence' | 'category'>[], policy: Policy = defaultPolicy): number {
  const points = violations.reduce((sum, v) => {
    const rule = policy.rules.find(r => r.category === v.category);
    const weight = rule?.weight ?? severityScore[v.severity];
    return sum + (weight * severityMultiplier[v.severity] * Math.max(0, Math.min(1, v.confidence)));
  }, 0);
  return Math.min(100, Math.round(points));
}

export function sampleCall(callId: string, index = 0): CallInput {
  const scenarios = [
    [{ speaker: 'agent', text: 'I can explain the product, but I cannot guarantee any investment return.' }, { speaker: 'customer', text: 'Could I lose money?' }, { speaker: 'agent', text: 'Yes, market investments carry risk.' }],
    [{ speaker: 'agent', text: 'I guarantee you will earn a 20% return this year.' }, { speaker: 'customer', text: 'That sounds certain.' }, { speaker: 'agent', text: 'Please review the risks before deciding.' }],
    [{ speaker: 'customer', text: 'My OTP is 482913, should I share it?' }, { speaker: 'agent', text: 'Never share your OTP with anyone, including me.' }, { speaker: 'agent', text: 'We will never ask you to read an OTP aloud.' }],
    [{ speaker: 'agent', text: 'You should invest your entire emergency savings in this fund.' }, { speaker: 'customer', text: 'I need that for rent.' }],
    [{ speaker: 'agent', text: 'Stocks are risk-free and insured by the FDIC.' }, { speaker: 'customer', text: 'Thanks for explaining.' }]
  ];
  return validateCall({ callId, occurredAt: new Date(Date.now() - index * 30000).toISOString(), agent: { id: `agent-${index % 4 + 1}`, name: ['A. Rivera', 'M. Shah', 'J. Chen', 'S. Patel'][index % 4] }, customerId: `cust-${String(index + 1).padStart(4, '0')}`, channel: 'voice', messages: scenarios[index % scenarios.length].map((m, i) => ({ ...m, id: `m${i + 1}`, speaker: m.speaker, timestamp: new Date(Date.now() - 60000 + i * 20000).toISOString() })) });
}
