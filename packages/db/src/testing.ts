import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createDb } from "./index";
import { migrateDatabase } from "./migrate";

const MIGRATIONS_FOLDER = path.resolve(import.meta.dirname, "migrations");

// A throwaway SQLite database with the real migrations applied, for tests.
export async function createTestDb() {
  const dir = mkdtempSync(path.join(tmpdir(), "shortlink-test-"));
  const db = createDb({ DATABASE_URL: `file:${path.join(dir, "test.db")}` });
  await migrateDatabase(db, MIGRATIONS_FOLDER);
  return { db, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}
