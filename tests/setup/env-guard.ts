// Runs before every test file. Stops the run if we are pointed at a real DB.
const url = process.env.DATABASE_URL ?? "";
if (!url.endsWith("test.db")) {
  throw new Error(
    `Tests must use the test database, but DATABASE_URL is "${url}".`
  );
}
