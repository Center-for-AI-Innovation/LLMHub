import { execFile } from 'node:child_process';

export type SyslogLevel = 'info' | 'warning' | 'err';

/**
 * Sends one line to the host's syslog through `logger` when
 * SECURITY_SYSLOG_FACILITY is set (tag SECURITY_SYSLOG_TAG, default llmhub).
 * Never throws: a syslog problem must not break the request that logged.
 */
export function sendToSyslog(message: string, level: SyslogLevel) {
  const facility = process.env.SECURITY_SYSLOG_FACILITY?.trim();
  if (!facility) {
    return;
  }
  const tag = process.env.SECURITY_SYSLOG_TAG?.trim() || 'llmhub';

  try {
    execFile(
      'logger',
      ['-t', tag, '-p', `${facility}.${level}`, '--', message],
      { timeout: 5000 },
      (error) => {
        if (error) {
          console.error('[security] could not write to syslog:', error.message);
        }
      },
    );
  } catch (error) {
    console.error('[security] could not write to syslog:', error);
  }
}
