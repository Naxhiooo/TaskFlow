import passport from 'passport';
import '../config/passport.config';

// ── Mocks ──────────────────────────────────────────────────────────────
jest.mock('../config/env.config', () => ({
  env: {
    app: { url: 'https://taskflow.ejemplo.dev' },
    oauth: {
      google: { clientId: 'g-id', clientSecret: 'g-secret', enabled: true },
      github: { clientId: 'h-id', clientSecret: 'h-secret', enabled: true },
    },
  },
}));
jest.mock('../services/auth.service', () => ({ authService: { oauthLogin: jest.fn() } }));

type Strategy = { _allRawEmails?: boolean; _scope?: string[]; _callbackURL?: string };
const strategy = (name: string) => (passport as unknown as { _strategy: (n: string) => Strategy })._strategy(name);

// ── Tests ──────────────────────────────────────────────────────────────
describe('passport GitHub strategy', () => {
  it('asks for every address with GitHub\'s verified flag (needed to accept new GitHub users)', () => {
    expect(strategy('github')._allRawEmails).toBe(true);
    expect(strategy('github')._scope).toEqual(['user:email']);
  });
});

describe('passport strategies', () => {
  it('build the callback URLs on APP_URL, not on localhost', () => {
    expect(strategy('google')._callbackURL).toBe('https://taskflow.ejemplo.dev/api/v1/auth/google/callback');
    expect(strategy('github')._callbackURL).toBe('https://taskflow.ejemplo.dev/api/v1/auth/github/callback');
  });
});
