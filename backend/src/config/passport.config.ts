import passport from 'passport';
import { Strategy as GoogleStrategy, Profile as GoogleProfile } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy, Profile as GitHubProfile } from 'passport-github2';
import { env } from './env.config';
import { authService } from '../services/auth.service';
import { googleIdentity, githubIdentity } from './oauth-profile';

// Where the provider sends the user back after they sign in, on the API's public address. It must be one of the
// callback URLs registered with the provider (Google Cloud console, GitHub OAuth app).
const callbackUrl = (provider: 'google' | 'github'): string => `${env.app.url}/api/v1/auth/${provider}/callback`;

// Only the providers with credentials get a strategy: the strategies refuse to be created without them, which
// stopped the API from starting. The routes of the others send the browser back (requireProvider).
if (env.oauth.google.enabled) {
  passport.use(
    new GoogleStrategy(
      {
        clientID:     env.oauth.google.clientId,
        clientSecret: env.oauth.google.clientSecret,
        callbackURL:  callbackUrl('google'),
      },
      async (_accessToken, _refreshToken, profile: GoogleProfile, done) => {
        try {
          done(null, await authService.oauthLogin({ provider: 'GOOGLE', ...googleIdentity(profile) }));
        } catch (err) {
          done(err as Error);
        }
      }
    )
  );
}

if (env.oauth.github.enabled) {
  passport.use(
    new GitHubStrategy(
      {
        clientID:     env.oauth.github.clientId,
        clientSecret: env.oauth.github.clientSecret,
        callbackURL:  callbackUrl('github'),
        scope:        ['user:email'],
        // Keep every address with its `primary` and `verified` flags; by default the strategy keeps only
        // the primary address and drops whether GitHub verified it.
        allRawEmails: true,
      },
      async (_accessToken: string, _refreshToken: string, profile: GitHubProfile, done: (err: Error | null, user?: unknown) => void) => {
        try {
          done(null, await authService.oauthLogin({ provider: 'GITHUB', ...githubIdentity(profile) }));
        } catch (err) {
          done(err as Error);
        }
      }
    )
  );
}

export default passport;
