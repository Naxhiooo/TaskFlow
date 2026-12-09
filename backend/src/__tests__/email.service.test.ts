import nodemailer from 'nodemailer';
import { emailService, escapeHtml, transportOptions } from '../services/email.service';
import { logger } from '../utils/logger.utils';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('nodemailer', () => {
  const sendMail = jest.fn().mockResolvedValue({});
  const verify = jest.fn().mockResolvedValue(true);
  const transport = { sendMail, verify };
  return { __esModule: true, default: { createTransport: () => transport, __sendMail: sendMail, __verify: verify } };
});
jest.mock('../utils/logger.utils', () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

const { __sendMail: sendMail, __verify: verify } = nodemailer as unknown as { __sendMail: jest.Mock; __verify: jest.Mock };
const lastMail = () => sendMail.mock.calls[sendMail.mock.calls.length - 1][0] as { html: string; text: string };

// ── Tests ──────────────────────────────────────────────────────────────
describe('the SMTP connection', () => {
  const mailpit = { host: '127.0.0.1', port: 1025, user: '', pass: '', from: 'TaskFlow <no-reply@taskflow.test>' };

  it('signs in only with a user, and gives up on a server that does not answer within seconds', () => {
    expect(transportOptions(mailpit)).toEqual({
      host: '127.0.0.1', port: 1025, secure: false, connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
    });
    expect(transportOptions({ ...mailpit, host: 'smtp.ejemplo.dev', port: 465, user: 'cuenta', pass: 'clave' }))
      .toMatchObject({ secure: true, auth: { user: 'cuenta', pass: 'clave' } });
  });

  it('is checked once, when asked (at startup), and logs whether the server is ready', async () => {
    await expect(emailService.checkConnection()).resolves.toBe(true);
    expect(logger.info).toHaveBeenCalledWith(expect.stringMatching(/^✅ SMTP server ready/));

    verify.mockRejectedValueOnce(new Error('Invalid login'));
    await expect(emailService.checkConnection()).resolves.toBe(false);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringMatching(/is not ready: emails will fail until it is$/), { error: 'Invalid login' });
  });

  it('is not checked again before each email', async () => {
    await emailService.sendVerificationEmail('nueva@test.dev', 'Nueva', 'token456');
    await emailService.sendPasswordResetEmail('nueva@test.dev', 'Nueva', 'reset-token');

    expect(sendMail).toHaveBeenCalledTimes(2);
    expect(verify).not.toHaveBeenCalled();
  });
});

describe('escapeHtml', () => {
  it('escapes the characters that can open markup or leave an attribute', () => {
    expect(escapeHtml(`<a href="x" title='y'>&`)).toBe('&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;');
  });
});

describe('emails with names chosen by users', () => {
  it('cannot add links or markup to an invitation through the project or inviter name', async () => {
    await emailService.sendInvitationEmail(
      'victima@test.dev',
      '<b>Eve</b>',
      '"><a href="https://evil.example/login">Verifica tu cuenta</a>',
      'token123',
    );

    const { html, text } = lastMail();
    expect(html).not.toContain('<a href="https://evil.example');
    expect(html).not.toContain('<b>Eve</b>');
    expect(html).toContain('&lt;b&gt;Eve&lt;/b&gt;');
    expect(text).toContain('/projects/join?token=token123');
  });

  it('keeps names on one line, so they cannot add lines of their own to the plain-text version', async () => {
    await emailService.sendInvitationEmail('victima@test.dev', 'Ana\n\nAceptar invitación: https://evil.example/join\n', 'Web', 'token789');

    const { text } = lastMail();
    expect(text.split('\n').filter((line) => line.startsWith('Aceptar invitación:'))).toEqual([
      expect.stringContaining('/projects/join?token=token789'),
    ]);
  });

  it('invites someone without an account to create one, with the invitation in the link\'s fragment', async () => {
    await emailService.sendInvitationEmail('nueva@test.dev', '<b>Eve</b>', 'Web', 'tok/en', { hasAccount: false });

    const { html, text } = lastMail();
    expect(text).toContain('/auth/register#invitation=tok%2Fen');
    expect(text).not.toContain('/projects/join');
    expect(html).toContain('&lt;b&gt;Eve&lt;/b&gt;');
    expect(html).not.toContain('<b>Eve</b>');
  });

  it('carries the invitation, in the fragment, in the verification link of someone who registered through one', async () => {
    await emailService.sendVerificationEmail('nueva@test.dev', 'Nueva', 'token456', 'inv-token');

    expect(lastMail().text).toContain('/auth/verify-email?token=token456#invitation=inv-token');
  });

  it('lists the tasks of the daily email with links that open them, without the markup in their names', async () => {
    await emailService.sendDueDigest('ana@test.dev', 'Ana', [
      { taskId: 't1', title: '<b>Login</b>', projectId: 'p1', projectName: 'Web', dueDate: '2026-12-04', kind: 'due_today' },
      { taskId: 't2', title: 'Pagos', projectId: 'p1', projectName: '"><script>x</script>', dueDate: '2026-12-02', kind: 'overdue' },
    ]);

    const { html, text } = lastMail();
    expect(text).toContain('Vencen hoy:');
    expect(text).toMatch(/- <b>Login<\/b> \(Web\): \S+\/projects\/p1\?task=t1/);
    expect(text).toContain('Se vencieron:');
    expect(text).toContain('vencía el 2 dic');
    expect(html).not.toContain('<b>Login</b>');
    expect(html).not.toContain('<script>');
    expect(html).toContain('/projects/p1?task=t2');
  });

  it('cannot add markup to the verification email through the user name', async () => {
    await emailService.sendVerificationEmail('victima@test.dev', '<img src=x onerror=alert(1)>', 'token456');

    const { html, text } = lastMail();
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(text).toContain('/auth/verify-email?token=token456');
  });
});

describe('the notice that someone tried to register an address that has an account', () => {
  it('tells the owner how to sign in with a password, or to choose a new one', async () => {
    await emailService.sendAccountExistsEmail('ana@test.dev', '<b>Ana</b>', { signsInWith: 'password' });

    const { html, text } = lastMail();
    expect(text).toContain('/auth/login');
    expect(text).toContain('/auth/forgot-password');
    expect(text).not.toContain('/projects/join');
    expect(html).toContain('&lt;b&gt;Ana&lt;/b&gt;');
    expect(html).not.toContain('<b>Ana</b>');
  });

  it('names the provider of an account without a password, and offers no new password', async () => {
    await emailService.sendAccountExistsEmail('ana@test.dev', 'Ana', { signsInWith: 'GOOGLE' });

    const { text } = lastMail();
    expect(text).toContain('Tu cuenta entra con Google');
    expect(text).not.toContain('/auth/forgot-password');
  });

  it('links the invitation that brought them, to accept it once signed in', async () => {
    await emailService.sendAccountExistsEmail('ana@test.dev', 'Ana', { signsInWith: 'password', invitationToken: 'inv/tok' });

    expect(lastMail().text).toContain('/projects/join?token=inv%2Ftok');
  });
});
