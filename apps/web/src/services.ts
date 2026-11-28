import { createAuth } from "@shortlink/auth";
import { createDb } from "@shortlink/db";

import { ENV } from "./env.server";

export const db = createDb(ENV);
export const auth = createAuth(ENV, db);
