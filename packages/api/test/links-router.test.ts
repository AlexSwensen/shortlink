import type { Session } from "@shortlink/auth";
import { click, link } from "@shortlink/db/schema/links";
import { eq, sql } from "drizzle-orm";
import { createTestDb } from "@shortlink/db/testing";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { appRouter } from "../src/routers";
import * as slugs from "../src/slugs";

vi.mock("../src/slugs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/slugs")>();
  return { ...actual, generateSlug: vi.fn(actual.generateSlug) };
});

let ctx: Awaited<ReturnType<typeof createTestDb>>;
const session = { user: { id: "admin" } } as unknown as Session;

const asAdmin = () => appRouter.createCaller({ db: ctx.db, session });
const anonymous = () => appRouter.createCaller({ db: ctx.db, session: null });

beforeAll(async () => {
  ctx = await createTestDb();
});

afterAll(() => ctx.cleanup());

describe("authorization", () => {
  it("rejects every links procedure without a session", async () => {
    const caller = anonymous();
    const calls = [
      () => caller.links.list(),
      () => caller.links.get({ id: "x" }),
      () => caller.links.create({ url: "https://example.com" }),
      () => caller.links.update({ id: "x", enabled: false }),
      () => caller.links.delete({ id: "x" }),
      () => caller.links.stats({}),
    ];
    for (const call of calls) {
      await expect(call()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    }
  });

  it("serves the health check publicly", async () => {
    expect(await anonymous().healthCheck()).toBe("OK");
  });
});

describe("links.create", () => {
  it("generates a slug when none is given", async () => {
    const created = await asAdmin().links.create({ url: "https://example.com/generated" });
    expect(created?.slug).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(created).toMatchObject({ targetUrl: "https://example.com/generated", enabled: true });
  });

  it("uses a custom slug and title", async () => {
    const created = await asAdmin().links.create({
      url: "https://example.com/custom",
      slug: "custom",
      title: "My link",
    });
    expect(created).toMatchObject({ slug: "custom", title: "My link" });
  });

  it("rejects a taken slug", async () => {
    await expect(
      asAdmin().links.create({ url: "https://example.com/other", slug: "custom" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it.each([
    ["a reserved slug", { url: "https://example.com", slug: "login" }],
    ["a non-http url", { url: "javascript:alert(1)" }],
    ["an invalid slug", { url: "https://example.com", slug: "no spaces" }],
  ])("rejects %s", async (_name, input) => {
    await expect(asAdmin().links.create(input)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });
});

describe("concurrent slug conflicts", () => {
  it("lets exactly one of several simultaneous creates win a custom slug", async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 6 }, () =>
        asAdmin().links.create({ url: "https://example.com/race", slug: "race" }),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const result of results) {
      if (result.status === "rejected") expect(result.reason).toMatchObject({ code: "CONFLICT" });
    }
  });

  it("retries when a generated slug collides on insert", async () => {
    await asAdmin().links.create({ url: "https://example.com/taken", slug: "Taken1" });
    vi.mocked(slugs.generateSlug).mockReturnValueOnce("Taken1").mockReturnValueOnce("Fresh2");

    const created = await asAdmin().links.create({ url: "https://example.com/retry" });
    expect(created?.slug).toBe("Fresh2");
  });

  it("gives up after repeated generated collisions", async () => {
    vi.mocked(slugs.generateSlug).mockReturnValue("Taken1");
    await expect(asAdmin().links.create({ url: "https://example.com/x" })).rejects.toMatchObject({
      code: "INTERNAL_SERVER_ERROR",
    });
    vi.mocked(slugs.generateSlug).mockReset();
  });

  it("reports a conflict when two links are renamed to the same slug at once", async () => {
    const [a, b] = await Promise.all([
      asAdmin().links.create({ url: "https://example.com/a", slug: "ren-a" }),
      asAdmin().links.create({ url: "https://example.com/b", slug: "ren-b" }),
    ]);
    const results = await Promise.allSettled([
      asAdmin().links.update({ id: a!.id, slug: "shared" }),
      asAdmin().links.update({ id: b!.id, slug: "shared" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toMatchObject({ code: "CONFLICT" });
  });
});

describe("links.list / get / update / delete", () => {
  it("lists links with scan counts, newest first", async () => {
    const [first] = await asAdmin().links.list();
    expect(first).toBeDefined();

    const target = await asAdmin().links.create({
      url: "https://example.com/counted",
      slug: "counted",
    });
    await ctx.db.insert(click).values([
      { linkId: target!.id, visitorId: "v1", deviceType: "desktop", isNewVisitor: true },
      { linkId: target!.id, visitorId: "v1", deviceType: "desktop", isNewVisitor: false },
      { linkId: target!.id, visitorId: "v2", deviceType: "mobile", isNewVisitor: true },
    ]);

    const list = await asAdmin().links.list();
    expect(list.find((l) => l.slug === "counted")).toMatchObject({ clicks: 3, uniqueVisitors: 2 });
    expect(list.find((l) => l.slug === "custom")).toMatchObject({ clicks: 0, uniqueVisitors: 0 });
  });

  it("gets a link by id and reports missing ones", async () => {
    const [existing] = await ctx.db.select().from(link).limit(1);
    expect((await asAdmin().links.get({ id: existing!.id })).slug).toBe(existing!.slug);
    await expect(asAdmin().links.get({ id: "missing" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("updates fields independently", async () => {
    const created = await asAdmin().links.create({ url: "https://example.com/u", slug: "upd" });
    const id = created!.id;

    expect(await asAdmin().links.update({ id, enabled: false })).toMatchObject({
      enabled: false,
      slug: "upd",
    });
    expect(await asAdmin().links.update({ id, url: "https://example.com/new" })).toMatchObject({
      targetUrl: "https://example.com/new",
      enabled: false,
    });
    expect(await asAdmin().links.update({ id, title: "Titled" })).toMatchObject({
      title: "Titled",
    });
    expect(await asAdmin().links.update({ id, title: null })).toMatchObject({ title: null });
    expect(await asAdmin().links.update({ id, slug: "renamed" })).toMatchObject({
      slug: "renamed",
    });
  });

  it("allows re-saving a link's own slug but not taking another's", async () => {
    const [a, b] = await Promise.all([
      asAdmin().links.create({ url: "https://example.com", slug: "own-a" }),
      asAdmin().links.create({ url: "https://example.com", slug: "own-b" }),
    ]);
    expect(await asAdmin().links.update({ id: a!.id, slug: "own-a" })).toMatchObject({
      slug: "own-a",
    });
    await expect(asAdmin().links.update({ id: a!.id, slug: "own-b" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(b).toBeDefined();
  });

  it("reports updating a missing link", async () => {
    await expect(asAdmin().links.update({ id: "missing", enabled: true })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("deletes a link together with its scans", async () => {
    const created = await asAdmin().links.create({ url: "https://example.com/d", slug: "doomed" });
    await ctx.db.insert(click).values({
      linkId: created!.id,
      visitorId: "v",
      deviceType: "desktop",
      isNewVisitor: true,
    });

    await asAdmin().links.delete({ id: created!.id });

    await expect(asAdmin().links.get({ id: created!.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    const leftovers = await ctx.db.select().from(click);
    expect(leftovers.filter((c) => c.linkId === created!.id)).toHaveLength(0);
  });
});

describe("locking", () => {
  const make = async (slug: string) =>
    (await asAdmin().links.create({ url: "https://example.com/lock", slug }))!;

  it("starts unlocked and can be locked", async () => {
    const created = await make("lockable");
    expect(created.locked).toBe(false);

    expect(await asAdmin().links.lock({ id: created.id })).toMatchObject({ locked: true });
    expect((await asAdmin().links.get({ id: created.id })).locked).toBe(true);
    expect((await asAdmin().links.list()).find((l) => l.slug === "lockable")?.locked).toBe(true);
  });

  it("is idempotent", async () => {
    const created = await make("twice");
    await asAdmin().links.lock({ id: created.id });
    expect(await asAdmin().links.lock({ id: created.id })).toMatchObject({ locked: true });
  });

  it("reports locking a missing link", async () => {
    await expect(asAdmin().links.lock({ id: "missing" })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("refuses to delete a locked link and keeps its scans", async () => {
    const created = await make("keeper");
    await ctx.db.insert(click).values({
      linkId: created.id,
      visitorId: "v",
      deviceType: "desktop",
      isNewVisitor: true,
    });
    await asAdmin().links.lock({ id: created.id });

    await expect(asAdmin().links.delete({ id: created.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
      message: "Locked links can't be deleted",
    });
    expect((await asAdmin().links.get({ id: created.id })).slug).toBe("keeper");
    const scans = await ctx.db.select().from(click);
    expect(scans.filter((c) => c.linkId === created.id)).toHaveLength(1);
  });

  it("offers no way to unlock", async () => {
    const created = await make("forever");
    await asAdmin().links.lock({ id: created.id });

    // `locked` is not an accepted update field, so it is ignored rather than applied.
    const input = { id: created.id, locked: false, title: "Still locked" };
    await asAdmin().links.update(
      input as Parameters<ReturnType<typeof asAdmin>["links"]["update"]>[0],
    );
    expect((await asAdmin().links.get({ id: created.id })).locked).toBe(true);
  });

  it("still allows editing a locked link's other fields", async () => {
    const created = await make("editable");
    await asAdmin().links.lock({ id: created.id });
    expect(
      await asAdmin().links.update({
        id: created.id,
        url: "https://example.com/new",
        enabled: false,
      }),
    ).toMatchObject({ targetUrl: "https://example.com/new", enabled: false, locked: true });
  });
});

describe("locking without database triggers", () => {
  // Databases created with `db:push` have no triggers, so the API has to hold the line itself.
  let bare: Awaited<ReturnType<typeof createTestDb>>;
  const asAdminOnBare = () => appRouter.createCaller({ db: bare.db, session });

  beforeAll(async () => {
    bare = await createTestDb();
    await bare.db.run(sql`drop trigger link_locked_no_delete`);
    await bare.db.run(sql`drop trigger link_locked_no_unlock`);
  });

  afterAll(() => bare.cleanup());

  it("never deletes a locked link, even though nothing in the database stops it", async () => {
    const created = (await asAdminOnBare().links.create({
      url: "https://example.com/bare",
      slug: "bare",
    }))!;
    await asAdminOnBare().links.lock({ id: created.id });

    await expect(asAdminOnBare().links.delete({ id: created.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    expect((await asAdminOnBare().links.get({ id: created.id })).locked).toBe(true);
  });

  it("still deletes unlocked links and ignores unknown ids", async () => {
    const created = (await asAdminOnBare().links.create({
      url: "https://example.com/gone",
      slug: "gone",
    }))!;
    await asAdminOnBare().links.delete({ id: created.id });
    await expect(asAdminOnBare().links.get({ id: created.id })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(asAdminOnBare().links.delete({ id: "missing" })).resolves.toBeUndefined();
  });

  it("never loses a link that is locked while it is being deleted", async () => {
    for (let i = 0; i < 25; i++) {
      const created = (await asAdminOnBare().links.create({
        url: "https://example.com/race",
        slug: `race-${i}`,
      }))!;
      const [locking] = await Promise.allSettled([
        asAdminOnBare().links.lock({ id: created.id }),
        asAdminOnBare().links.delete({ id: created.id }),
      ]);
      const survivors = await bare.db.select().from(link).where(eq(link.id, created.id));
      // If the lock succeeded, the link must still exist and still be locked.
      if (locking.status === "fulfilled") {
        expect(survivors).toHaveLength(1);
        expect(survivors[0]?.locked).toBe(true);
      }
    }
  });
});

describe("links.stats", () => {
  it("returns analytics for one link and for all links", async () => {
    const [counted] = await ctx.db.select().from(link);
    expect((await asAdmin().links.stats({ id: counted!.id, days: 7 })).byDay).toHaveLength(7);
    expect((await asAdmin().links.stats({})).byDay).toHaveLength(30);
  });

  it("accepts IANA time zones and rejects unknown ones", async () => {
    const stats = await asAdmin().links.stats({ days: 3, timeZone: "America/New_York" });
    expect(stats.byDay).toHaveLength(3);
    await expect(
      asAdmin().links.stats({ days: 3, timeZone: "Mars/Olympus_Mons" }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("validates the range", async () => {
    await expect(asAdmin().links.stats({ days: 0 })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(asAdmin().links.stats({ days: 400 })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });
});

describe("signupOpen", () => {
  it("is open until a user exists", async () => {
    expect(await anonymous().signupOpen()).toBe(true);

    const { user } = await import("@shortlink/db/schema/auth");
    await ctx.db.insert(user).values({ id: "u1", name: "Admin", email: "admin@example.com" });

    expect(await anonymous().signupOpen()).toBe(false);
  });
});
