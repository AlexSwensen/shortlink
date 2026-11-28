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
