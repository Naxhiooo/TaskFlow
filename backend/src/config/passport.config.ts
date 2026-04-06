import passport from 'passport';
import { Strategy as GoogleStrategy, Profile as GoogleProfile } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy, Profile as GitHubProfile } from 'passport-github2';
import { env } from './env.config';
import { authService } from '../services/auth.service';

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
        const email     = profile.emails?.[0]?.value ?? '';
        const name      = profile.displayName ?? email.split('@')[0];
        const avatarUrl = profile.photos?.[0]?.value ?? null;

        const result = await authService.oauthLogin({
          provider:   'GOOGLE',
          providerId: profile.id,
          email,
          name,
          avatarUrl,
        });

        done(null, result);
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
    },
    async (_accessToken: string, _refreshToken: string, profile: GitHubProfile, done: (err: Error | null, user?: unknown) => void) => {
      try {
        const email     = profile.emails?.[0]?.value ?? `${profile.username}@github.local`;
        const name      = profile.displayName ?? profile.username ?? 'GitHub User';
        const avatarUrl = profile.photos?.[0]?.value ?? null;

        const result = await authService.oauthLogin({
          provider:   'GITHUB',
          providerId: String(profile.id),
          email,
          name,
          avatarUrl,
        });

        done(null, result);
      } catch (err) {
        done(err as Error);
      }
    }
  )
);

export default passport;
