export const MASKED_VALUE = "••••••";
const SENSITIVE_PATTERN = /(TOKEN|PASSWORD|SECRET|KEY|AUTH)/i;

export function isSensitiveKey(key: string): boolean {
  return SENSITIVE_PATTERN.test(key);
}

export function maskValue(key: string, value: string): string {
  if (!isSensitiveKey(key)) return value;
  return value === "" ? "" : MASKED_VALUE;
}

export function maskEnvRecord(env: Record<string, string>): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    next[k] = maskValue(k, v);
  }
  return next;
}
