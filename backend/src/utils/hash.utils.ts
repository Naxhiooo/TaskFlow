import { randomBytes } from 'crypto';
import bcrypt from 'bcrypt';

// Native bcrypt hashes in libuv's thread pool, so the event loop keeps serving other requests meanwhile
// (bcryptjs blocked it for the whole hash). It reads the hashes bcryptjs made ($2a$) as they are.
// Cost 12: about 180 ms per hash on a development machine in December 2026, above OWASP's minimum of 10. Each step
// up doubles the time; a hash made with a lower cost keeps working.
const SALT_ROUNDS = 12;

export const hashPassword = async (password: string): Promise<string> => {
  return bcrypt.hash(password, SALT_ROUNDS);
};

export const comparePassword = async (
  plain: string,
  hashed: string
): Promise<boolean> => {
  return bcrypt.compare(plain, hashed);
};

// A hash of a random password nobody knows, made once, with the same cost as the real ones.
let dummyHash: Promise<string> | undefined;

/**
 * Checks a password against an account's hash. Without a hash (no such account, or one that signs in with Google or
 * GitHub) it compares against a dummy and answers false: the answer takes as long either way, so its timing does
 * not tell which addresses have an account.
 */
export const verifyPassword = async (plain: string, hashed: string | null | undefined): Promise<boolean> => {
  if (hashed) return comparePassword(plain, hashed);
  dummyHash ??= hashPassword(randomBytes(16).toString('hex'));
  await comparePassword(plain, await dummyHash);
  return false;
};
