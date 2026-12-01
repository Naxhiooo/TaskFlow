import passport from 'passport';
import '../config/passport.config';

// ── Mocks ──────────────────────────────────────────────────────────────
// Google without credentials: before, creating its strategy threw while importing, and the API did not start.
jest.mock('../config/env.config', () => ({
  env: {
    app: { url: 'https://taskflow.ejemplo.dev' },
    oauth: {
      google: { clientId: '', clientSecret: '', enabled: false },
      github: { clientId: 'h-id', clientSecret: 'h-secret', enabled: true },
    },
  },
}));
jest.mock('../services/auth.service', () => ({ authService: { oauthLogin: jest.fn() } }));

const strategy = (name: string) => (passport as unknown as { _strategy: (n: string) => unknown })._strategy(name);

// ── Tests ──────────────────────────────────────────────────────────────
describe('passport strategies without credentials', () => {
  it('exist only for the providers that have them', () => {
    expect(strategy('google')).toBeUndefined();
    expect(strategy('github')).toBeDefined();
  });
});
