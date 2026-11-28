import { createTestDb } from "@shortlink/db/testing";
import { click, link } from "@shortlink/db/schema/links";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { findEnabledLinkBySlug, recordClick, type ClickInput } from "../src/redirect";

let ctx: Awaited<ReturnType<typeof createTestDb>>;

beforeAll(async () => {
  ctx = await createTestDb();
  await ctx.db.insert(link).values([
    { id: "l1", slug: "one", targetUrl: "https://example.com/1" },
    { id: "l2", slug: "two", targetUrl: "https://example.com/2" },
    { id: "off", slug: "off", targetUrl: "https://example.com/off", enabled: false },
  ]);
});

afterAll(() => ctx.cleanup());

const base = (overrides: Partial<ClickInput>): ClickInput => ({
  linkId: "l1",
  visitorId: "v1",
  deviceType: "desktop",
  os: "Mac OS",
  browser: "Chrome",
  referrer: null,
  country: null,
  region: null,
  city: null,
  ...overrides,
});

describe("findEnabledLinkBySlug", () => {
  it("returns the id and target of an enabled link", async () => {
    expect(await findEnabledLinkBySlug(ctx.db, "one")).toEqual({
      id: "l1",
      targetUrl: "https://example.com/1",
    });
  });

  it("returns null for disabled and unknown links", async () => {
    expect(await findEnabledLinkBySlug(ctx.db, "off")).toBeNull();
    expect(await findEnabledLinkBySlug(ctx.db, "missing")).toBeNull();
  });

  it("matches slugs case-sensitively", async () => {
    expect(await findEnabledLinkBySlug(ctx.db, "ONE")).toBeNull();
  });
});

describe("recordClick", () => {
  it("flags a visitor as new only until their first click on that link", async () => {
    await recordClick(ctx.db, base({ visitorId: "alice" }));
    await recordClick(ctx.db, base({ visitorId: "alice" }));
    await recordClick(ctx.db, base({ visitorId: "bob" }));

    const rows = await ctx.db.select().from(click);
    const flags = (visitor: string) =>
      rows
        .filter((r) => r.visitorId === visitor && r.linkId === "l1")
        .sort((a, b) => a.clickedAt.getTime() - b.clickedAt.getTime())
        .map((r) => r.isNewVisitor);

    expect(flags("alice")).toEqual([true, false]);
    expect(flags("bob")).toEqual([true]);
  });

  it("flags only one of many simultaneous first scans as new", async () => {
    await Promise.all(
      Array.from({ length: 10 }, () => recordClick(ctx.db, base({ visitorId: "racer" }))),
    );
    const rows = (await ctx.db.select().from(click)).filter((r) => r.visitorId === "racer");
    expect(rows).toHaveLength(10);
    expect(rows.filter((r) => r.isNewVisitor)).toHaveLength(1);
  });

  it("tracks new visitors per link", async () => {
    await recordClick(ctx.db, base({ linkId: "l2", visitorId: "alice" }));
    const rows = await ctx.db.select().from(click);
    expect(rows.find((r) => r.linkId === "l2" && r.visitorId === "alice")?.isNewVisitor).toBe(true);
  });

  it("stores device, geo and referrer details", async () => {
    await recordClick(
      ctx.db,
      base({
        visitorId: "carol",
        deviceType: "mobile",
        os: "iOS",
        browser: "Mobile Safari",
        referrer: "https://news.example/",
        country: "GB",
        region: "ENG",
        city: "Newmarket",
      }),
    );
    const rows = await ctx.db.select().from(click);
    expect(rows.find((r) => r.visitorId === "carol")).toMatchObject({
      deviceType: "mobile",
      os: "iOS",
      browser: "Mobile Safari",
      referrer: "https://news.example/",
      country: "GB",
      region: "ENG",
      city: "Newmarket",
    });
  });
});
