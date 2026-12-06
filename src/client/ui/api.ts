export interface User { id: string; email: string; name: string; role: string }
export interface Call { id: string; callId: string; occurredAt: string; agent: { id: string; name: string }; customerId?: string; channel?: string; status: 'queued'|'processing'|'completed'|'failed'; riskScore: number; violationCount: number; durationMs?: number; error?: string }
export interface Violation { id: string; callId: string; category: string; severity: 'Critical'|'High'|'Medium'|'Low'; evidence: string; messageId: string; timestamp?: string; explanation: string; confidence: number; method: 'rule'|'ai'; reviewStatus: 'pending'|'confirmed'|'rejected'|'needs_review'; reviewerComment?: string; createdAt: string }
export interface Message { id: string; speaker: 'agent'|'customer'|'system'; text: string; timestamp?: string }
export interface Audit { id: string; action: string; userId: string; comment?: string; createdAt: string }
export interface Policy { id: string; name: string; rules: Array<{category:string;enabled:boolean;severity:Violation['severity'];weight:number;keywords?:string[]}> }
export interface Dashboard { totalCalls:number; callsWithViolations:number; violationRate:number; criticalViolations:number; riskDistribution:Record<string,number>; categories:Record<string,number>; statuses:Record<string,number>; recentCalls:Call[] }
export interface Metrics { processed:number; failed:number; averageMs:number; p95Ms:number; p99Ms:number; uptimeSeconds:number; queueMode:string; llmMode:string }
let token = sessionStorage.getItem('yubi-token');
export function setToken(value: string | null) { token = value; if (value) sessionStorage.setItem('yubi-token', value); else sessionStorage.removeItem('yubi-token'); }
export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers); if (token) headers.set('Authorization', `Bearer ${token}`); if (init.body && !(init.body instanceof FormData)) headers.set('Content-Type', 'application/json');
  const response = await fetch(`/api${path}`, { ...init, headers });
  if (!response.ok) { const body = await response.json().catch(() => ({})); throw new Error(body.error || `Request failed (${response.status})`); }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
export async function login(email: string, password: string) { const result = await api<{token:string;user:User}>('/auth/login', { method:'POST', body:JSON.stringify({email,password}) }); setToken(result.token); return result.user; }
export async function logout() { try { await api('/auth/logout',{method:'POST'}); } finally { setToken(null); } }
export async function downloadReport(filters: Record<string,string>) {
  const query = new URLSearchParams(Object.entries(filters).filter(([,v])=>v)); const headers = new Headers(); if(token) headers.set('Authorization',`Bearer ${token}`);
  const response = await fetch(`/api/reports/violations.csv?${query}`,{headers}); if(!response.ok) throw new Error('Could not export report.');
  const blob = await response.blob(); const url=URL.createObjectURL(blob); const a=document.createElement('a'); a.href=url; a.download='yubi-violation-report.csv'; a.click(); URL.revokeObjectURL(url);
}
