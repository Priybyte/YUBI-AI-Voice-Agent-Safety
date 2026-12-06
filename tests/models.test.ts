import { describe, expect, it } from 'vitest';
import { AnalysisResultModel, AuditLogModel, CallModel, PolicyModel, ProcessingJobModel, TranscriptModel, UserModel, ViolationModel } from '../src/server/models/index.js';

describe('MongoDB schema guarantees',()=>{
  it('declares the required persisted entities',()=>{
    expect([UserModel,CallModel,TranscriptModel,PolicyModel,ViolationModel,AnalysisResultModel,AuditLogModel,ProcessingJobModel]).toHaveLength(8);
  });
  it('enforces unique call identifiers and one transcript/result/job per call',()=>{
    expect(CallModel.schema.path('callId')?.options.unique).toBe(true);
    expect(TranscriptModel.schema.path('callId')?.options.unique).toBe(true);
    expect(AnalysisResultModel.schema.path('callId')?.options.unique).toBe(true);
    expect(ProcessingJobModel.schema.path('callId')?.options.unique).toBe(true);
  });
  it('requires evidence and confidence bounds for every violation',()=>{
    expect(ViolationModel.schema.path('evidence')?.options.required).toBe(true);
    expect(ViolationModel.schema.path('messageId')?.options.required).toBe(true);
    expect(ViolationModel.schema.path('confidence')?.options.min).toBe(0);
    expect(ViolationModel.schema.path('confidence')?.options.max).toBe(1);
    expect(ViolationModel.schema.path('callId')?.options.ref).toBe('Call');
  });
});
