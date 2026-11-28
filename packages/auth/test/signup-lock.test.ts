import { createTestDb } from "@shortlink/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createAuth } from "../src";

let ctx: Awaited<ReturnType<typeof createTestDb>>;
let auth: ReturnType<typeof createAuth>;

beforeAll(async () => {
  ctx = await createTestDb();
  auth = createAuth(
    { BETTER_AUTH_URL: "http://localhost:3001", BETTER_AUTH_SECRET: "x".repeat(40) },
    ctx.db,
  );
});

afterAll(() => ctx.cleanup());

const signUp = (email: string) =>
  auth.api.signUpEmail({ body: { email, password: "password123", name: "Someone" } });

describe("single-admin sign-up lock", () => {
  it("lets the first account sign up", async () => {
    const result = await signUp("admin@example.com");
    expect(result.user.email).toBe("admin@example.com");
  });

  it("rejects every later sign-up", async () => {
    await expect(signUp("second@example.com")).rejects.toMatchObject({
      status: "FORBIDDEN",
      body: { message: "Sign-ups are disabled" },
    });
    await expect(signUp("third@example.com")).rejects.toMatchObject({ status: "FORBIDDEN" });
  });

  it("does not create a user for a rejected sign-up", async () => {
    const users = await ctx.db.query.user.findMany();
    expect(users.map((u) => u.email)).toEqual(["admin@example.com"]);
  });

  it("still lets the admin sign in", async () => {
    const result = await auth.api.signInEmail({
      body: { email: "admin@example.com", password: "password123" },
    });
    expect(result.user.email).toBe("admin@example.com");
  });

  it("rejects a wrong password", async () => {
    await expect(
      auth.api.signInEmail({ body: { email: "admin@example.com", password: "wrong-password" } }),
    ).rejects.toMatchObject({ status: "UNAUTHORIZED" });
  });
});

describe("single-admin sign-up lock under a race", () => {
  // A database whose first user count reads as zero, so the friendly pre-check passes and only the
  // database trigger can stop the sign-up, as when two sign-ups interleave.
  const blindDb = (db: typeof ctx.db) => {
    let blind = true;
    return new Proxy(db, {
      get(target, prop, receiver) {
        if (prop !== "select") return Reflect.get(target, prop, receiver);
        return (...args: unknown[]) => {
          const query = (target.select as (...a: unknown[]) => { from: (t: unknown) => object })(
            ...args,
          );
          return {
            from: (table: unknown) =>
              new Proxy(query.from(table), {
                get(q, p) {
                  if (p === "then" && blind) {
                    blind = false;
                    return (resolve: (v: unknown) => void, reject: (e: unknown) => void) =>
                      Promise.resolve([{ users: 0 }]).then(resolve, reject);
                  }
                  const value = Reflect.get(q, p);
                  return typeof value === "function" ? value.bind(q) : value;
                },
              }),
          };
        };
      },
    });
  };

  it("is rejected by the database and reported as forbidden", async () => {
    const racing = createAuth(
      { BETTER_AUTH_URL: "http://localhost:3001", BETTER_AUTH_SECRET: "x".repeat(40) },
      blindDb(ctx.db),
    );
    await expect(
      racing.api.signUpEmail({
        body: { email: "late@example.com", password: "password123", name: "Late" },
      }),
    ).rejects.toMatchObject({ status: "FORBIDDEN", body: { message: "Sign-ups are disabled" } });

    const users = await ctx.db.query.user.findMany();
    expect(users.map((u) => u.email)).toEqual(["admin@example.com"]);
  });
});
