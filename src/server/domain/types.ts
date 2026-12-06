export type Speaker = 'agent' | 'customer' | 'system';
export type Severity = 'Critical' | 'High' | 'Medium' | 'Low';
export type ReviewStatus = 'pending' | 'confirmed' | 'rejected' | 'needs_review';
export type CallStatus = 'queued' | 'processing' | 'completed' | 'failed';
export type Category = 'unauthorized_promise' | 'sensitive_disclosure' | 'misleading_statement' | 'unsuitable_advice' | 'abusive_language' | 'custom_policy';

export interface TranscriptMessage { id: string; speaker: Speaker; timestamp?: string; text: string }
export interface CallInput { callId: string; occurredAt: string; agent: { id: string; name: string }; customerId?: string; channel?: string; metadata?: Record<string, unknown>; messages: TranscriptMessage[] }
export interface Violation { id: string; callId: string; category: Category; severity: Severity; evidence: string; messageId: string; timestamp?: string; explanation: string; confidence: number; method: 'rule' | 'ai'; reviewStatus: ReviewStatus; reviewerComment?: string; createdAt: string }
export interface PolicyRule { category: Category; enabled: boolean; severity: Severity; weight: number; keywords?: string[] }
export interface Policy { id: string; name: string; rules: PolicyRule[]; updatedAt: string }
export interface CallRecord extends CallInput { id: string; status: CallStatus; riskScore: number; createdAt: string; updatedAt: string; error?: string; durationMs?: number; violationCount: number }
export interface AuditEntry { id: string; callId: string; violationId: string; userId: string; action: ReviewStatus; comment?: string; createdAt: string }
export interface AnalysisMetrics { processed: number; failed: number; averageMs: number; p95Ms: number; p99Ms: number; uptimeSeconds: number; queueMode: 'bullmq' | 'in-process'; llmMode: 'deterministic' | 'openai-compatible' }
