import { link } from "@shortlink/db/schema/links";
import { createTestDb } from "@shortlink/db/testing";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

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

  // Rows are also addressable by rowid (aliases oid and _rowid_), which REPLACE can collide on.
  // NEW.rowid is -1 in a BEFORE INSERT trigger for auto-assigned rowids, so a locked row must never
  // be allowed to sit at an explicit rowid -1 (otherwise an insert at -1 could replace it).
  describe("reserved rowid -1", () => {
    // Earlier tests may leave an unlocked row at rowid -1; start each test without one.
    beforeEach(async () => {
      await ctx.db.run(sql`delete from link where rowid = -1`);
    });

    const attempts: [string, () => unknown, RegExp][] = [
      [
        "moving a locked link to rowid -1",
        () => ctx.db.run(sql`update link set rowid = -1 where id = 'locked'`),
        /cannot use rowid -1/,
      ],
      [
        "locking a link that sits at rowid -1",
        async () => {
          await ctx.db.run(
            sql`insert or replace into link(rowid, id, slug, target_url) values (-1, 'neg', 'neg', 'https://example.com/neg')`,
          );
          return ctx.db.run(sql`update link set locked = 1 where id = 'neg'`);
        },
        /cannot use rowid -1/,
      ],
      [
        "inserting a locked link at rowid -1",
        () =>
          ctx.db.run(
            sql`insert into link(rowid, id, slug, target_url, locked) values (-1, 'neg2', 'neg2', 'https://example.com/neg2', 1)`,
          ),
        /cannot use rowid -1/,
      ],
    ];

    it.each(attempts)("refuse %s", async (_name, attempt, message) => {
      await expectAborted(attempt, message);
      expect(await find("locked")).toMatchObject({ locked: true });
      const rows = (await ctx.db.all(sql`select rowid from link where id = 'locked'`)) as {
        rowid: number;
      }[];
      expect(rows[0]?.rowid).not.toBe(-1);
    });

    it("cannot be used to replace a locked link in two steps", async () => {
      await ctx.db.run(
        sql`insert or ignore into click(id, link_id, device_type, visitor_id, is_new_visitor) values ('neg-click', 'locked', 'desktop', 'v', 1)`,
      );
      await expectAborted(
        () => ctx.db.run(sql`update link set rowid = -1 where id = 'locked'`),
        /cannot use rowid -1/,
      );
      await ctx.db.run(
        sql`insert or replace into link(rowid, id, slug, target_url) values (-1, 'swap', 'swap', 'https://evil.example')`,
      );
      expect(await find("locked")).toMatchObject({ slug: "locked", locked: true });
      expect(
        (await ctx.db.all(sql`select id from click where link_id = 'locked'`)).length,
      ).toBeGreaterThan(0);
    });

    it("still accepts ordinary inserts, including locked ones, which get a positive rowid", async () => {
      await ctx.db
        .insert(link)
        .values({ id: "ord", slug: "ord", targetUrl: "https://example.com/ord", locked: true });
      const rows = (await ctx.db.all(sql`select rowid from link where id = 'ord'`)) as {
        rowid: number;
      }[];
      expect(rows[0]?.rowid).toBeGreaterThan(0);
    });
  });

  describe("rowid collisions", () => {
    const lockedRowid = "(select rowid from link where id = 'locked')";
    const cases: [string, string][] = [
      [
        "INSERT OR REPLACE with the locked link's rowid",
        `insert or replace into link(rowid, id, slug, target_url) values (${lockedRowid}, 'rw', 'rw', 'https://evil.example')`,
      ],
      [
        "UPDATE OR REPLACE of rowid",
        `update or replace link set rowid = ${lockedRowid} where id = 'rw-source'`,
      ],
      [
        "UPDATE OR REPLACE of _rowid_",
        `update or replace link set _rowid_ = ${lockedRowid} where id = 'rw-source'`,
      ],
      [
        "UPDATE OR REPLACE of oid",
        `update or replace link set oid = ${lockedRowid} where id = 'rw-source'`,
      ],
      [
        "UPDATE OR REPLACE from a row with a NULL id onto a locked slug",
        "update or replace link set slug = 'locked' where id is null",
      ],
    ];

    it.each(cases)("refuse %s", async (_name, statement) => {
      await ctx.db
        .insert(link)
        .values({ id: "rw-source", slug: "rw-source", targetUrl: "https://example.com/rw" })
        .onConflictDoNothing();
      // Text primary keys may be NULL in SQLite, so such a row can exist.
      await ctx.db.run(
        sql`insert or ignore into link(id, slug, target_url) values (NULL, 'null-id', 'https://example.com/n')`,
      );
      await ctx.db.run(
        sql`insert or ignore into click(id, link_id, device_type, visitor_id, is_new_visitor) values ('rw-click', 'locked', 'desktop', 'v', 1)`,
      );

      const scansBefore = await ctx.db.all(sql`select id from click where link_id = 'locked'`);

      await expectAborted(() => ctx.db.run(sql.raw(statement)), /cannot be replaced/);

      expect(await find("locked")).toMatchObject({ slug: "locked", locked: true });
      const scans = await ctx.db.all(sql`select id from click where link_id = 'locked'`);
      expect(scans).toHaveLength(scansBefore.length);
      expect(scans.length).toBeGreaterThan(0);
    });

    it("still allows normal inserts and updates while a link is locked", async () => {
      await ctx.db
        .insert(link)
        .values({ id: "normal", slug: "normal", targetUrl: "https://example.com/normal" });
      await ctx.db.update(link).set({ title: "Fine" }).where(eq(link.id, "normal"));
      await ctx.db.run(sql`update link set rowid = 1000000 where id = 'normal'`);
      expect(await find("normal")).toMatchObject({ title: "Fine" });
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
