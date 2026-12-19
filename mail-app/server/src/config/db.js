const { Pool } = require("pg");
const env = require("./env");
const pool = new Pool({ connectionString: env.DATABASE_URL });
async function transaction(work) {
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    const result = await work(db);
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  } finally {
    db.release();
  }
}
module.exports = { pool, transaction };
