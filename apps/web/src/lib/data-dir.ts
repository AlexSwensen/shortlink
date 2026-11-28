import { mkdirSync } from "node:fs";
import path from "node:path";

// The folder holding a local libSQL database (`file:` URLs only); null for remote databases.
export function dataDirFor(databaseUrl: string) {
  if (!databaseUrl.startsWith("file:")) return null;
  return path.dirname(path.resolve(databaseUrl.slice("file:".length)));
}

// libSQL does not create missing folders, so make sure one exists before connecting.
export function ensureDataDir(databaseUrl: string) {
  const dir = dataDirFor(databaseUrl);
  if (dir) mkdirSync(dir, { recursive: true });
  return dir;
}
