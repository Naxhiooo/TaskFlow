import jwt from 'jsonwebtoken';
import {
  passwordResetMatches, readPasswordResetToken, signAccessToken, signPasswordResetToken,
  signRefreshToken, verifyAccessToken, verifyRefreshToken,
} from '../utils/jwt.utils';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/env.config', () => ({
  env: { jwt: { accessSecret: 'a'.repeat(40), refreshSecret: 'r'.repeat(40), accessExpiresIn: '15m', refreshExpiresIn: '7d' } },
}));

// ── Tests ──────────────────────────────────────────────────────────────
describe('password reset links', () => {
  afterEach(() => jest.useRealTimers());

  it('say whose account they are for, and stop matching once its password changes', () => {
    const token = signPasswordResetToken('user-1', 'hash-actual');
    const link = readPasswordResetToken(token);

    expect(link?.userId).toBe('user-1');
    expect(passwordResetMatches(link!.fingerprint, 'hash-actual')).toBe(true);
    expect(passwordResetMatches(link!.fingerprint, 'hash-nuevo')).toBe(false);
    expect(Buffer.from(token.split('.')[1], 'base64url').toString()).not.toContain('hash-actual');
  });

  it('also serve an account without a password (Google or GitHub), until it has one', () => {
    const link = readPasswordResetToken(signPasswordResetToken('user-1', null));

    expect(passwordResetMatches(link!.fingerprint, null)).toBe(true);
    expect(passwordResetMatches(link!.fingerprint, 'hash-nuevo')).toBe(false);
  });

  it('are not session tokens, and session tokens are not reset links', () => {
    const reset = signPasswordResetToken('user-1', 'hash');

    expect(() => verifyAccessToken(reset)).toThrow();
    expect(() => verifyRefreshToken(reset)).toThrow();
    expect(readPasswordResetToken(signAccessToken({ sub: 'user-1', email: 'a@test.dev' }))).toBeNull();
    expect(readPasswordResetToken(signRefreshToken({ sub: 'user-1', email: 'a@test.dev' }))).toBeNull();
  });

  it('expire after an hour', () => {
    jest.useFakeTimers({ now: Date.parse('2026-11-30T12:00:00Z') });
    const token = signPasswordResetToken('user-1', 'hash');

    jest.setSystemTime(Date.parse('2026-11-30T12:59:00Z'));
    expect(readPasswordResetToken(token)).not.toBeNull();
    jest.setSystemTime(Date.parse('2026-11-30T13:01:00Z'));
    expect(readPasswordResetToken(token)).toBeNull();
  });

  it('refuse a modified token, one signed with another key, and anything else', () => {
    const [header, , signature] = signPasswordResetToken('user-1', 'hash').split('.');
    const otherUser = Buffer.from(JSON.stringify({ sub: 'user-2', purpose: 'password-reset', pwd: 'x' })).toString('base64url');

    expect(readPasswordResetToken(`${header}.${otherUser}.${signature}`)).toBeNull();
    expect(readPasswordResetToken(jwt.sign({ sub: 'user-1', purpose: 'password-reset', pwd: 'x' }, 'otra-clave'))).toBeNull();
    expect(readPasswordResetToken('no-es-un-token')).toBeNull();
  });
});
