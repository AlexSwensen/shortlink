import { migrate } from "drizzle-orm/libsql/migrator";

import type { Database } from "./index";

// Applies any pending SQL migrations. The folder is resolved by the caller because it ships
// alongside the app (not inside a bundle).
export async function migrateDatabase(db: Database, migrationsFolder: string) {
  await migrate(db, { migrationsFolder });
}
