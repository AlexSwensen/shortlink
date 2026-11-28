import { createAuth } from "@shortlink/auth";
import { createDb } from "@shortlink/db";

import { ENV } from "./env.server";
import { resolveAuthSecret } from "./lib/auth-secret";
import { ensureDataDir } from "./lib/data-dir";

ensureDataDir(ENV.DATABASE_URL);

export const db = createDb(ENV);
export const auth = createAuth(
  { BETTER_AUTH_URL: ENV.BETTER_AUTH_URL, BETTER_AUTH_SECRET: resolveAuthSecret(ENV) },
  db,
);
