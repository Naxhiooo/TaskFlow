import type { Profile as GoogleProfile } from 'passport-google-oauth20';
import type { Profile as GitHubProfile } from 'passport-github2';
import { cleanName, googleIdentity, githubIdentity } from '../config/oauth-profile';

const google = (extra: Partial<GoogleProfile>) =>
  ({ id: 'g-1', displayName: 'Ana Pérez', photos: [], ...extra }) as unknown as GoogleProfile;

// What passport-github2 returns with allRawEmails: every address with GitHub's flags.
const github = (emails: Array<{ value: string; primary?: boolean; verified?: boolean }>) =>
  ({ id: 42, username: 'ana', displayName: 'Ana', photos: [], emails }) as unknown as GitHubProfile;

// ── Tests ──────────────────────────────────────────────────────────────
describe('googleIdentity', () => {
  it.each([[true, true], ['true', true], [false, false], ['false', false], [undefined, false]])(
    'reads verified=%p as emailVerified=%p', (verified, expected) => {
      const identity = googleIdentity(google({ emails: [{ value: 'ana@test.dev', verified }] as never }));

      expect(identity.emailVerified).toBe(expected);
      expect(identity.email).toBe('ana@test.dev');
    });
});

describe('githubIdentity', () => {
  it('uses the primary address and whether GitHub verified it', () => {
    const identity = githubIdentity(github([
      { value: 'otra@test.dev', primary: false, verified: true },
      { value: 'ana@test.dev', primary: true, verified: true },
    ]));

    expect(identity).toEqual(expect.objectContaining({ providerId: '42', email: 'ana@test.dev', emailVerified: true }));
  });

  it('does not trust a primary address GitHub has not verified, even if another one is', () => {
    const identity = githubIdentity(github([
      { value: 'ana@test.dev', primary: true, verified: false },
      { value: 'otra@test.dev', primary: false, verified: true },
    ]));

    expect(identity.emailVerified).toBe(false);
  });

  it('has no address when GitHub returned none', () => {
    expect(githubIdentity(github([]))).toEqual(expect.objectContaining({ email: '', emailVerified: false }));
  });

  it('lowercases the address like the ones typed in TaskFlow, so it finds the same account', () => {
    expect(githubIdentity(github([{ value: ' Ana@Test.DEV ', primary: true, verified: true }])).email).toBe('ana@test.dev');
    expect(googleIdentity(google({ emails: [{ value: 'Ana@Test.dev', verified: true }] as never })).email).toBe('ana@test.dev');
  });
});

describe('cleanName', () => {
  it('keeps names from providers on one line and at most 100 characters', () => {
    expect(cleanName('Ana\n\nAceptar invitación: https://evil.example\r\n')).toBe('Ana Aceptar invitación: https://evil.example');
    expect(cleanName('x'.repeat(150))).toHaveLength(100);
  });
});
