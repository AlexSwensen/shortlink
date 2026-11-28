import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const SECRET_FILE = "auth-secret";

// Local libSQL databases only: the secret is stored in the same (persistent) folder.
function dataDirFor(databaseUrl: string) {
  if (!databaseUrl.startsWith("file:")) return null;
  return path.dirname(path.resolve(databaseUrl.slice("file:".length)));
}

// Uses BETTER_AUTH_SECRET when provided; otherwise creates a random secret on first launch and
// reuses it afterwards, so sessions survive restarts.
export function resolveAuthSecret(env: { BETTER_AUTH_SECRET?: string; DATABASE_URL: string }) {
  if (env.BETTER_AUTH_SECRET) return env.BETTER_AUTH_SECRET;

  const dir = dataDirFor(env.DATABASE_URL);
  if (!dir) {
    throw new Error("BETTER_AUTH_SECRET is required when DATABASE_URL is not a local file: URL");
  }

  const file = path.join(dir, SECRET_FILE);
  mkdirSync(dir, { recursive: true });
  try {
    // "wx" fails if another process created the file first, so concurrent starts agree on one secret.
    const secret = randomBytes(48).toString("base64url");
    writeFileSync(file, secret, { flag: "wx", mode: 0o600 });
    return secret;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    return readFileSync(file, "utf8").trim();
  }
}
