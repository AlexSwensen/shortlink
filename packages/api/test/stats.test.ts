import { createTestDb } from "@shortlink/db/testing";
import { click, link } from "@shortlink/db/schema/links";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { getStats } from "../src/stats";

const DAY = 24 * 60 * 60 * 1000;
let ctx: Awaited<ReturnType<typeof createTestDb>>;
const now = Date.now();

type Seed = Partial<typeof click.$inferInsert> & { linkId: string; visitorId: string; ago: number };

function seed({ ago, ...row }: Seed): typeof click.$inferInsert {
  return {
    deviceType: "desktop",
    isNewVisitor: true,
    ...row,
    clickedAt: new Date(now - ago),
  };
}

beforeAll(async () => {
  ctx = await createTestDb();
  await ctx.db.insert(link).values([
    { id: "a", slug: "a", targetUrl: "https://example.com/a" },
    { id: "b", slug: "b", targetUrl: "https://example.com/b" },
    { id: "empty", slug: "empty", targetUrl: "https://example.com/empty" },
  ]);
  await ctx.db.insert(click).values([
    seed({
      linkId: "a",
      visitorId: "v1",
      ago: 1000,
      deviceType: "mobile",
      country: "GB",
      region: "ENG",
      city: "Newmarket",
    }),
    seed({
      linkId: "a",
      visitorId: "v1",
      ago: 2000,
      deviceType: "mobile",
      isNewVisitor: false,
      country: "GB",
      region: "ENG",
      city: "Newmarket",
    }),
    seed({ linkId: "a", visitorId: "v2", ago: 2 * DAY, country: "US" }),
    seed({ linkId: "a", visitorId: "v3", ago: 3 * DAY, deviceType: "bot" }),
    seed({ linkId: "a", visitorId: "old", ago: 40 * DAY, country: "FR" }),
    seed({ linkId: "b", visitorId: "v1", ago: 5000, deviceType: "tablet", country: "US" }),
  ]);
});

afterAll(() => ctx.cleanup());

const stats = (input: Partial<Parameters<typeof getStats>[1]> = {}) =>
  getStats(ctx.db, { days: 7, tzOffsetMinutes: 0, ...input });

describe("getStats", () => {
  it("counts scans, unique visitors and new vs returning for one link", async () => {
    const s = await stats({ linkId: "a" });
    expect(s).toMatchObject({
      clicks: 4,
      uniqueVisitors: 3,
      newVisitorClicks: 3,
      returningVisitorClicks: 1,
    });
  });

  it("aggregates across all links when no link is given", async () => {
    const s = await stats();
    expect(s.clicks).toBe(5);
    expect(s.uniqueVisitors).toBe(3);
  });

  it("excludes scans outside the requested range", async () => {
    expect((await stats({ linkId: "a", days: 7 })).clicks).toBe(4);
    expect((await stats({ linkId: "a", days: 90 })).clicks).toBe(5);
    expect((await stats({ linkId: "a", days: 1 })).clicks).toBe(2);
  });

  it("groups by device type", async () => {
    const byDevice = Object.fromEntries(
      (await stats({ linkId: "a" })).byDevice.map((d) => [d.deviceType, d.clicks]),
    );
    expect(byDevice).toEqual({ mobile: 2, desktop: 1, bot: 1 });
  });

  it("groups by country and city, ignoring scans without a location, most scans first", async () => {
    const s = await stats({ linkId: "a" });
    expect(s.byCountry).toEqual([
      { country: "GB", clicks: 2 },
      { country: "US", clicks: 1 },
    ]);
    expect(s.byCity).toEqual([{ city: "Newmarket", region: "ENG", country: "GB", clicks: 2 }]);
  });

  it("returns one bucket per day, oldest first, filling empty days", async () => {
    const { byDay } = await stats({ linkId: "a", days: 7 });
    expect(byDay).toHaveLength(7);
    expect(byDay.map((d) => d.day)).toEqual([...byDay.map((d) => d.day)].sort());
    expect(byDay.reduce((sum, d) => sum + d.clicks, 0)).toBe(4);
    expect(byDay.at(-1)?.clicks).toBeGreaterThanOrEqual(2);
    expect(byDay.filter((d) => d.clicks === 0).length).toBeGreaterThanOrEqual(3);
  });

  it("buckets days in the viewer's timezone", async () => {
    const offsetMinutes = 14 * 60; // UTC-14, the largest offset the API accepts
    const { byDay } = await stats({ linkId: "a", days: 3, tzOffsetMinutes: offsetMinutes });
    const localToday = new Date(now - offsetMinutes * 60_000).toISOString().slice(0, 10);
    expect(byDay.at(-1)?.day).toBe(localToday);
  });

  it("lists the most recent scans first, limited to 20", async () => {
    const { recent } = await stats({ linkId: "a" });
    expect(recent.map((r) => r.isNewVisitor)).toEqual([true, false, true, true, true]);
    expect(recent[0]).toMatchObject({ deviceType: "mobile", city: "Newmarket" });

    await ctx.db
      .insert(click)
      .values(
        Array.from({ length: 25 }, (_, i) =>
          seed({ linkId: "b", visitorId: `bulk${i}`, ago: 10_000 + i }),
        ),
      );
    expect((await stats({ linkId: "b" })).recent).toHaveLength(20);
  });

  it("returns zeros for a link without scans", async () => {
    expect(await stats({ linkId: "empty", days: 3 })).toMatchObject({
      clicks: 0,
      uniqueVisitors: 0,
      newVisitorClicks: 0,
      returningVisitorClicks: 0,
      byDevice: [],
      byCountry: [],
      byCity: [],
      recent: [],
    });
  });
});
