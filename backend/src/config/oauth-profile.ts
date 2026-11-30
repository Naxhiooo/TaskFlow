import type { Profile as GoogleProfile } from 'passport-google-oauth20';
import type { Profile as GitHubProfile } from 'passport-github2';

// What TaskFlow takes from a Google or GitHub profile. The address is only trusted for linking or
// creating accounts when `emailVerified` is true (see authService.oauthLogin), and it is lowercased like
// the addresses typed in TaskFlow, so Ana@x.com from GitHub finds the account of ana@x.com.
export interface OAuthIdentity {
  providerId:    string;
  email:         string;
  emailVerified: boolean;
  name:          string;
  avatarUrl:     string | null;
}

const MAX_NAME = 100;

/** Names from providers follow the same rules as names typed in TaskFlow: one line, at most 100 characters. */
export const cleanName = (name: string): string =>
  name.replace(/\p{Cc}+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

const cleanEmail = (email: string | undefined): string => (email ?? '').trim().toLowerCase();

/** Google's userinfo includes email_verified, which passport exposes as `verified`. */
export const googleIdentity = (profile: GoogleProfile): OAuthIdentity => {
  const email   = profile.emails?.[0];
  const address = cleanEmail(email?.value);
  return {
    providerId:    profile.id,
    email:         address,
    emailVerified: String(email?.verified) === 'true',
    name:          cleanName(profile.displayName || address.split('@')[0]) || 'Usuario',
    avatarUrl:     profile.photos?.[0]?.value ?? null,
  };
};

type GitHubEmail = { value: string; primary?: boolean; verified?: boolean };

/** Needs the strategy's `allRawEmails` option, which keeps GitHub's `primary` and `verified` flags. */
export const githubIdentity = (profile: GitHubProfile): OAuthIdentity => {
  const emails  = (profile.emails ?? []) as GitHubEmail[];
  const primary = emails.find((e) => e.primary) ?? emails[0];
  return {
    providerId:    String(profile.id),
    email:         cleanEmail(primary?.value),
    emailVerified: primary?.verified === true,
    name:          cleanName(profile.displayName || profile.username || '') || 'GitHub User',
    avatarUrl:     profile.photos?.[0]?.value ?? null,
  };
};
