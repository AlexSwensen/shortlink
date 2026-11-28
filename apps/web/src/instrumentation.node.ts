import path from "node:path";

import { migrateDatabase } from "@shortlink/db/migrate";

import { db } from "./services";

export async function applyMigrations() {
  // The working directory is apps/web both in `next start` and in the Docker image.
  await migrateDatabase(db, path.resolve(process.cwd(), "../../packages/db/src/migrations"));
}
