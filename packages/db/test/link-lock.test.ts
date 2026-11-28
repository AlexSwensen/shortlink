import { link } from "@shortlink/db/schema/links";
import { createTestDb } from "@shortlink/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

let ctx: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  ctx = await createTestDb();
  await ctx.db.insert(link).values([
    { id: "open", slug: "open", targetUrl: "https://example.com/open" },
    { id: "locked", slug: "locked", targetUrl: "https://example.com/locked", locked: true },
  ]);
});

afterAll(() => ctx.cleanup());

// Drizzle wraps driver errors, so look for the trigger's message anywhere in the cause chain.
async function expectAborted(attempt: () => unknown, message: RegExp) {
  const error = await Promise.resolve(attempt()).then(
    () => null,
    (e: unknown) => e,
  );
  const messages: string[] = [];
  for (let e = error; e instanceof Error; e = e.cause) messages.push(e.message);
  expect(messages.join("\n")).toMatch(message);
}

const find = async (id: string) =>
  (await ctx.db.select().from(link).where(eq(link.id, id)).limit(1))[0];

describe("locked link triggers", () => {
  it("default to unlocked", async () => {
    expect((await find("open"))?.locked).toBe(false);
  });

  it("allow locking an unlocked link", async () => {
    await ctx.db.update(link).set({ locked: true }).where(eq(link.id, "open"));
    expect((await find("open"))?.locked).toBe(true);
  });

  it.each([
    [
      "through the query builder",
      () => ctx.db.update(link).set({ locked: false }).where(eq(link.id, "locked")),
    ],
    ["with raw SQL", () => ctx.db.run(sql`update link set locked = 0 where id = 'locked'`)],
    [
      "by setting a non-1 value",
      () => ctx.db.run(sql`update link set locked = 2 where id = 'locked'`),
    ],
    ["for every row at once", () => ctx.db.run(sql`update link set locked = 0`)],
  ])("refuse to unlock a locked link %s", async (_name, attempt) => {
    await expectAborted(attempt, /Locked links cannot be unlocked/);
    expect((await find("locked"))?.locked).toBe(true);
  });

  it.each([
    ["through the query builder", () => ctx.db.delete(link).where(eq(link.id, "locked"))],
    ["with raw SQL", () => ctx.db.run(sql`delete from link where id = 'locked'`)],
    ["for every row at once", () => ctx.db.run(sql`delete from link`)],
  ])("refuse to delete a locked link %s", async (_name, attempt) => {
    await expectAborted(attempt, /Locked links cannot be deleted/);
    expect(await find("locked")).toBeDefined();
  });

  it("do not stop other edits to a locked link", async () => {
    await ctx.db
      .update(link)
      .set({ title: "Renamed", enabled: false })
      .where(eq(link.id, "locked"));
    expect(await find("locked")).toMatchObject({ title: "Renamed", enabled: false, locked: true });
  });

  it("still allow deleting an unlocked link", async () => {
    await ctx.db
      .insert(link)
      .values({ id: "temp", slug: "temp", targetUrl: "https://example.com/t" });
    await ctx.db.delete(link).where(eq(link.id, "temp"));
    expect(await find("temp")).toBeUndefined();
  });
});
