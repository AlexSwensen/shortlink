import { drizzleAdapter } from "@better-auth/drizzle-adapter/relations-v2";
import type { Database } from "@shortlink/db";
import * as schema from "@shortlink/db/schema/auth";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware, isAPIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { count } from "drizzle-orm";

export type AuthConfig = {
  BETTER_AUTH_URL: string;
  BETTER_AUTH_SECRET: string;
};

const SIGNUPS_DISABLED = "Sign-ups are disabled";

export function createAuth(env: AuthConfig, database: Database) {
  const userCount = async () => {
    const [row] = await database.select({ users: count() }).from(schema.user);
    return row?.users ?? 0;
  };

  return betterAuth({
    database: drizzleAdapter(database, {
      provider: "sqlite",
      schema,
    }),
    trustedOrigins: [env.BETTER_AUTH_URL],
    emailAndPassword: { enabled: true },
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    plugins: [nextCookies()],
    databaseHooks: {
      user: {
        create: {
          // Only the first account (the admin) may ever be created. This check gives a friendly
          // error; the `user_single_admin` database trigger is what makes it race-free.
          before: async () => {
            if ((await userCount()) > 0) {
              throw new APIError("FORBIDDEN", { message: SIGNUPS_DISABLED });
            }
          },
        },
      },
    },
    hooks: {
      // A sign-up that lost a race is rejected by the trigger and surfaces as a generic failure.
      after: createAuthMiddleware(async (ctx) => {
        if (
          ctx.path === "/sign-up/email" &&
          isAPIError(ctx.context.returned) &&
          ctx.context.returned.body?.code === "FAILED_TO_CREATE_USER" &&
          (await userCount()) > 0
        ) {
          throw new APIError("FORBIDDEN", { message: SIGNUPS_DISABLED });
        }
      }),
    },
  });
}

export type Session = ReturnType<typeof createAuth>["$Infer"]["Session"];
