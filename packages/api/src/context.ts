import type { Session } from "@shortlink/auth";
import type { Database } from "@shortlink/db";

export type Context = {
  session: Session | null;
  db: Database;
};
