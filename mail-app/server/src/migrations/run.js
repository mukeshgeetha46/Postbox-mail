const fs = require("node:fs/promises");
const path = require("node:path");
const { pool, transaction } = require("../config/db");
async function run() {
  await pool.query(
    "CREATE TABLE IF NOT EXISTS schema_migrations(name text PRIMARY KEY, applied_at timestamptz DEFAULT now())",
  );
  const files = (await fs.readdir(__dirname))
    .filter((file) => /^\d+.*\.sql$/.test(file))
    .sort();
  if (process.argv.includes("--seed")) files.push("seed.sql");
  for (const file of files) {
    await transaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(938172)");
      const existing = await db.query(
        "SELECT 1 FROM schema_migrations WHERE name=$1",
        [file],
      );
      if (existing.rowCount) return;
      await db.query(await fs.readFile(path.join(__dirname, file), "utf8"));
      await db.query("INSERT INTO schema_migrations(name) VALUES($1)", [file]);
      console.log("Applied", file);
    });
  }
}
run()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
