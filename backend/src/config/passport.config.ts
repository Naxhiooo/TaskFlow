import passport from 'passport';
import { Strategy as GoogleStrategy, Profile as GoogleProfile } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy, Profile as GitHubProfile } from 'passport-github2';
import { env } from './env.config';
import { authService } from '../services/auth.service';
import { googleIdentity, githubIdentity } from './oauth-profile';

const BACKEND_URL = `http://localhost:${env.port}`;

passport.use(
  new GoogleStrategy(
    {
      clientID:     env.oauth.google.clientId,
      clientSecret: env.oauth.google.clientSecret,
      callbackURL:  `${BACKEND_URL}/api/v1/auth/google/callback`,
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

passport.use(
  new GitHubStrategy(
    {
      clientID:     env.oauth.github.clientId,
      clientSecret: env.oauth.github.clientSecret,
      callbackURL:  `${BACKEND_URL}/api/v1/auth/github/callback`,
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

export default passport;
