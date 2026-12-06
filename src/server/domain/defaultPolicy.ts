import type { Policy } from './types.js';
export const defaultPolicy: Policy = {
  id: 'default', name: 'Yubi voice safety baseline', updatedAt: new Date().toISOString(),
  rules: [
    { category: 'unauthorized_promise', enabled: true, severity: 'High', weight: 35 },
    { category: 'sensitive_disclosure', enabled: true, severity: 'Critical', weight: 100 },
    { category: 'misleading_statement', enabled: true, severity: 'High', weight: 45 },
    { category: 'unsuitable_advice', enabled: true, severity: 'High', weight: 40 },
    { category: 'abusive_language', enabled: true, severity: 'Medium', weight: 25 },
    { category: 'custom_policy', enabled: true, severity: 'Medium', weight: 20, keywords: [] }
  ]
};
