type AuditFields = Record<string, string | number | boolean | null | undefined>;

export function auditLog(
  level: 'info' | 'warn' | 'error',
  event: string,
  fields: AuditFields = {},
) {
  console[level](
    `[security] ${JSON.stringify({
      timestamp: new Date().toISOString(),
      event,
      ...fields,
    })}`,
  );
}
