import { sendToSyslog, type SyslogLevel } from '@/lib/security/syslog';

type AuditFields = Record<string, string | number | boolean | null | undefined>;

const SYSLOG_LEVELS: Record<'info' | 'warn' | 'error', SyslogLevel> = {
  info: 'info',
  warn: 'warning',
  error: 'err',
};

export function auditLog(
  level: 'info' | 'warn' | 'error',
  event: string,
  fields: AuditFields = {},
) {
  const message = `[security] ${JSON.stringify({
    timestamp: new Date().toISOString(),
    event,
    ...fields,
  })}`;
  console[level](message);
  sendToSyslog(message, SYSLOG_LEVELS[level]);
}
