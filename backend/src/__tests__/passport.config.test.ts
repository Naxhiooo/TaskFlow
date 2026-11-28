import passport from 'passport';
import '../config/passport.config';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/env.config', () => ({
  env: { port: 3000, oauth: { google: { clientId: 'g-id', clientSecret: 'g-secret' }, github: { clientId: 'h-id', clientSecret: 'h-secret' } } },
}));
jest.mock('../services/auth.service', () => ({ authService: { oauthLogin: jest.fn() } }));

type Strategy = { _allRawEmails?: boolean; _scope?: string[] };
const strategy = (name: string) => (passport as unknown as { _strategy: (n: string) => Strategy })._strategy(name);

// ── Tests ──────────────────────────────────────────────────────────────
describe('passport GitHub strategy', () => {
  it('asks for every address with GitHub\'s verified flag (needed to accept new GitHub users)', () => {
    expect(strategy('github')._allRawEmails).toBe(true);
    expect(strategy('github')._scope).toEqual(['user:email']);
  });
});
