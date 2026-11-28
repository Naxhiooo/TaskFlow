import { signAccessToken, signRefreshToken, verifyRefreshToken } from '../utils/jwt.utils';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/env.config', () => ({
  env: { jwt: { accessSecret: 'a-secret', refreshSecret: 'r-secret', accessExpiresIn: '15m', refreshExpiresIn: '7d' } },
}));

// ── Tests ──────────────────────────────────────────────────────────────
describe('jwt utils', () => {
  it('never issues the same token twice, even for the same user in the same second', () => {
    const payload = { sub: 'user-1', email: 'u@test.dev' };

    expect(signRefreshToken(payload)).not.toBe(signRefreshToken(payload));
    expect(signAccessToken(payload)).not.toBe(signAccessToken(payload));
  });

  it('keeps the user in the payload', () => {
    const token = signRefreshToken({ sub: 'user-1', email: 'u@test.dev' });

    expect(verifyRefreshToken(token)).toEqual(expect.objectContaining({ sub: 'user-1', email: 'u@test.dev', jti: expect.any(String) }));
  });
});
