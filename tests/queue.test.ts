import { describe, expect, it } from 'vitest';
import { sampleCall } from '../src/server/domain/analysis.js';
import { defaultPolicy } from '../src/server/domain/defaultPolicy.js';
import { AnalysisQueue } from '../src/server/services/queue.js';
import { MemoryStore } from '../src/server/services/store.js';

class TransientStore extends MemoryStore {
  attempts = 0;
  override async completeAnalysis(id:string,violations:Parameters<MemoryStore['completeAnalysis']>[1],risk:number,duration:number) {
    this.attempts++;
    if(this.attempts===1)throw new Error('simulated transient write failure');
    return super.completeAnalysis(id,violations,risk,duration);
  }
}
describe('in-process job recovery',()=>{
  it('retries transient failures and completes only after persistence succeeds',async()=>{
    const store=new TransientStore(defaultPolicy);const input=sampleCall('queue-retry',0);await store.createCall(input);const queue=new AnalysisQueue(store);
    await queue.enqueue(input.callId);
    const started=Date.now();let call=await store.getCall(input.callId);
    while(Date.now()-started<4000&&call?.status!=='completed'){await new Promise(resolve=>setTimeout(resolve,50));call=await store.getCall(input.callId);}
    expect(store.attempts).toBe(2);expect(call?.status).toBe('completed');expect((await queue.metrics(1)).processed).toBe(1);
  });
});
