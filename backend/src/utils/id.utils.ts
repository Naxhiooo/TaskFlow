// Every primary key in the schema is a UUID (@default(uuid())), so a value of any other shape cannot match
// a row. Checking the shape first also keeps values that PostgreSQL rejects outright, such as a NUL byte,
// away from the database.
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' && UUID_PATTERN.test(value);
