import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const execFile = vi.hoisted(() => vi.fn());
vi.mock('node:child_process', () => ({ execFile }));

import { auditLog } from '@/lib/security/audit-log';
import { sendToSyslog } from '@/lib/security/syslog';

const originalFacility = process.env.SECURITY_SYSLOG_FACILITY;
const originalTag = process.env.SECURITY_SYSLOG_TAG;

beforeEach(() => {
  execFile.mockReset();
  for (const level of ['info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation(() => {});
  }
  delete process.env.SECURITY_SYSLOG_FACILITY;
  delete process.env.SECURITY_SYSLOG_TAG;
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const [key, value] of [
    ['SECURITY_SYSLOG_FACILITY', originalFacility],
    ['SECURITY_SYSLOG_TAG', originalTag],
  ] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

describe('sendToSyslog', () => {
  it('does nothing when no facility is configured', () => {
    sendToSyslog('[security] x', 'info');
    expect(execFile).not.toHaveBeenCalled();
  });

  it('passes the line to logger with the facility, level and default tag', () => {
    process.env.SECURITY_SYSLOG_FACILITY = 'authpriv';
    sendToSyslog('[security] x', 'warning');
    expect(execFile).toHaveBeenCalledWith(
      'logger',
      ['-t', 'llmhub', '-p', 'authpriv.warning', '--', '[security] x'],
      { timeout: 5000 },
      expect.any(Function),
    );
  });

  it('uses SECURITY_SYSLOG_TAG when set', () => {
    process.env.SECURITY_SYSLOG_FACILITY = 'local0';
    process.env.SECURITY_SYSLOG_TAG = 'llmhub-deltaai';
    sendToSyslog('[security] x', 'info');
    expect(execFile.mock.calls[0][1].slice(0, 4)).toEqual([
      '-t',
      'llmhub-deltaai',
      '-p',
      'local0.info',
    ]);
  });

  it('never throws when logger fails or cannot start', () => {
    process.env.SECURITY_SYSLOG_FACILITY = 'authpriv';
    execFile.mockImplementation((_cmd, _args, _opts, callback) => callback(new Error('ENOENT')));
    expect(() => sendToSyslog('[security] x', 'info')).not.toThrow();
    expect(console.error).toHaveBeenCalled();

    execFile.mockImplementation(() => {
      throw new Error('spawn failed');
    });
    expect(() => sendToSyslog('[security] x', 'info')).not.toThrow();
  });
});

describe('auditLog', () => {
  it('sends the same line it logs to syslog, mapping warn to warning and error to err', () => {
    process.env.SECURITY_SYSLOG_FACILITY = 'authpriv';
    auditLog('warn', 'auth.mapfile_denied', { eppn: 'x@ncsa.illinois.edu' });
    auditLog('error', 'deployment.owner_grant_failed');

    const logged = vi.mocked(console.warn).mock.calls[0][0] as string;
    expect(execFile.mock.calls[0][1]).toEqual(['-t', 'llmhub', '-p', 'authpriv.warning', '--', logged]);
    expect(execFile.mock.calls[1][1][3]).toBe('authpriv.err');
  });

  it('keeps a newline in a value inside the one JSON line', () => {
    auditLog('warn', 'auth.mapfile_denied', { eppn: 'a@b.edu\n[security] fake' });
    const logged = vi.mocked(console.warn).mock.calls[0][0] as string;
    expect(logged).not.toContain('\n');
  });
});
