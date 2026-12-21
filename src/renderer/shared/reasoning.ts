export const REASONING_OPTIONS = [
  { value: 'medium', label: '中' },
  { value: 'low', label: '低' },
  { value: 'high', label: '高' },
  { value: 'xhigh', label: '超高' },
  { value: 'max', label: '最高' },
  { value: 'none', label: '关闭思考' },
] as const;
export type ReasoningEffort = (typeof REASONING_OPTIONS)[number]['value'];
export const DEFAULT_REASONING_EFFORTS: ReasoningEffort[] = REASONING_OPTIONS.map(option => option.value);
export function defaultReasoningEffort(efforts: ReasoningEffort[]): ReasoningEffort {
  return efforts.includes('medium') ? 'medium' : (efforts[0] || 'medium');
}
