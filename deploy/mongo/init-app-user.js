// Runs once, when the database volume is created. The API connects as this user, which can only read and write the
// activity log database; the administrator stays for maintenance.
const dbName = process.env.MONGO_DB;

db.getSiblingDB(dbName).createUser({
  user: process.env.MONGO_APP_USER,
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [{ role: 'readWrite', db: dbName }],
});
