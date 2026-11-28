import type { Session } from "@shortlink/auth";
import { click, link } from "@shortlink/db/schema/links";
import { createTestDb } from "@shortlink/db/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { appRouter } from "../src/routers";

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

describe("links.stats", () => {
  it("returns analytics for one link and for all links", async () => {
    const [counted] = await ctx.db.select().from(link);
    expect((await asAdmin().links.stats({ id: counted!.id, days: 7 })).byDay).toHaveLength(7);
    expect((await asAdmin().links.stats({})).byDay).toHaveLength(30);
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
