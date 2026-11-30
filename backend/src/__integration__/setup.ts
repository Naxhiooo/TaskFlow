// The integration tests use a database of their own, named in TEST_DATABASE_URL: it takes the place of DATABASE_URL
// before anything connects, so they never touch the database in .env. Without it, the suites are skipped.
if (process.env.TEST_DATABASE_URL) process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;

// Any secrets do: the tests sign their own tokens with them.
process.env.JWT_ACCESS_SECRET ||= 'integration-access-secret-000000000000000';
process.env.JWT_REFRESH_SECRET ||= 'integration-refresh-secret-00000000000000';
process.env.NODE_ENV = 'test';
