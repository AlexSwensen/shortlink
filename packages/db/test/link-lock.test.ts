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

  // SQLite's REPLACE conflict resolution does not fire delete triggers, so these need their own guards.
  describe("REPLACE conflict resolution", () => {
    const cases: [string, string, RegExp][] = [
      [
        "UPDATE OR REPLACE ... SET locked = NULL",
        "update or replace link set locked = NULL where id = 'locked'",
        /cannot be unlocked/,
      ],
      [
        "INSERT OR REPLACE over a locked id",
        "insert or replace into link(id, slug, target_url, locked) values ('locked', 'x', 'https://evil.example', 0)",
        /cannot be replaced/,
      ],
      [
        "INSERT OR REPLACE over a locked slug",
        "insert or replace into link(id, slug, target_url) values ('new', 'locked', 'https://evil.example')",
        /cannot be replaced/,
      ],
      [
        "UPDATE OR REPLACE moving another link onto a locked slug",
        "update or replace link set slug = 'locked' where id = 'temp-source'",
        /cannot be replaced/,
      ],
      [
        "a plain insert reusing a locked slug",
        "insert into link(id, slug, target_url) values ('new', 'locked', 'https://x.example')",
        /cannot be replaced/,
      ],
    ];

    it.each(cases)("refuse %s", async (_name, statement, message) => {
      await ctx.db
        .insert(link)
        .values({ id: "temp-source", slug: "temp-source", targetUrl: "https://example.com/t" })
        .onConflictDoNothing();
      await expectAborted(() => ctx.db.run(sql.raw(statement)), message);

      expect(await find("locked")).toMatchObject({ slug: "locked", locked: true });
      expect((await find("locked"))?.targetUrl).toBe("https://example.com/locked");
    });

    it("do not get in the way of unrelated links", async () => {
      await ctx.db.run(
        sql`insert or replace into link(id, slug, target_url) values ('free', 'free', 'https://example.com/free')`,
      );
      await ctx.db.run(sql`update or replace link set slug = 'free-renamed' where id = 'free'`);
      expect(await find("free")).toMatchObject({ slug: "free-renamed", locked: false });
    });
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
