import { randomBytes } from "node:crypto";
import { linkSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { ensureDataDir } from "./data-dir";

const SECRET_FILE = "auth-secret";
const FILE_MODE = 0o600;

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException).code;
const sleep = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// The persisted secret, or null when it is missing or still empty. Waits briefly for a concurrent
// starter that is in the middle of writing it (only possible on filesystems without hard links).
function readPersisted(file: string) {
  for (let attempt = 0; attempt < 25; attempt++) {
    try {
      const secret = readFileSync(file, "utf8").trim();
      if (secret) return secret;
    } catch (error) {
      if (errorCode(error) === "ENOENT") return null;
      throw error;
    }
    sleep(20);
  }
  return null;
}

// True if this call created `file`, false if it already exists. The secret is written to a private
// temp file first and hard-linked into place, so other processes never see a partial file.
function tryCreate(file: string, tmp: string, secret: string) {
  try {
    linkSync(tmp, file);
    return true;
  } catch (error) {
    if (errorCode(error) === "EEXIST") return false;
    // Some filesystems (e.g. network shares) have no hard links; use exclusive create instead.
    try {
      writeFileSync(file, secret, { flag: "wx", mode: FILE_MODE });
      return true;
    } catch (fallbackError) {
      if (errorCode(fallbackError) === "EEXIST") return false;
      throw fallbackError;
    }
  }
}

// Returns the secret that ended up on disk, which is another process's if it won the race.
function publish(file: string, secret: string) {
  // A random suffix, not the PID: containers sharing a data folder can all run as PID 1.
  const tmp = `${file}.${randomBytes(8).toString("hex")}.tmp`;
  writeFileSync(tmp, secret, { flag: "wx", mode: FILE_MODE });
  try {
    if (tryCreate(file, tmp, secret)) return secret;

    const winner = readPersisted(file);
    if (winner) return winner;
    // An earlier start was interrupted and left an empty file behind.
    rmSync(file, { force: true });
    writeFileSync(file, secret, { flag: "wx", mode: FILE_MODE });
    return secret;
  } finally {
    rmSync(tmp, { force: true });
  }
}

// Uses BETTER_AUTH_SECRET when provided; otherwise creates a random secret on first launch and
// reuses it afterwards, so sessions survive restarts.
export function resolveAuthSecret(env: { BETTER_AUTH_SECRET?: string; DATABASE_URL: string }) {
  if (env.BETTER_AUTH_SECRET) return env.BETTER_AUTH_SECRET;

  // Local databases only: the secret is stored in the same (persistent) folder.
  const dir = ensureDataDir(env.DATABASE_URL);
  if (!dir) {
    throw new Error("BETTER_AUTH_SECRET is required when DATABASE_URL is not a local file: URL");
  }

  const file = path.join(dir, SECRET_FILE);
  return readPersisted(file) ?? publish(file, randomBytes(48).toString("base64url"));
}
