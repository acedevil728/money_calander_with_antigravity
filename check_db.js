import { initDb, db } from './server/db.js';

async function run() {
  await initDb();
  const rows = await db.all("SELECT * FROM categories");
  console.log("=== CATEGORIES IN DB ===");
  console.log(rows);
}

run().catch(console.error);

