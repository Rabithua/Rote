export function isCnComplianceEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.CN_COMPLIANCE_ENABLED?.trim().toLowerCase() === 'true';
}
