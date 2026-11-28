import { click, link } from "@shortlink/db/schema/links";
import { createTestDb } from "@shortlink/db/testing";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { getStats } from "../src/stats";

const DAY = 24 * 60 * 60 * 1000;
// A fixed "now" keeps every day boundary deterministic: Saturday 2026-11-28, 15:00 UTC.
const NOW = Date.UTC(2026, 10, 28, 15, 0, 0);
let ctx: Awaited<ReturnType<typeof createTestDb>>;

type Seed = Partial<typeof click.$inferInsert> & { linkId: string; visitorId: string };

const seed = ({ ...row }: Seed, ago: number): typeof click.$inferInsert => ({
  deviceType: "desktop",
  isNewVisitor: true,
  ...row,
  clickedAt: new Date(NOW - ago),
});

const clickAt = (row: Seed, at: number): typeof click.$inferInsert => ({
  ...seed(row, 0),
  clickedAt: new Date(at),
});

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  ctx = await createTestDb();
  await ctx.db.insert(link).values([
    { id: "a", slug: "a", targetUrl: "https://example.com/a" },
    { id: "b", slug: "b", targetUrl: "https://example.com/b" },
    { id: "empty", slug: "empty", targetUrl: "https://example.com/empty" },
  ]);
  await ctx.db.insert(click).values([
    seed(
      {
        linkId: "a",
        visitorId: "v1",
        deviceType: "mobile",
        country: "GB",
        region: "ENG",
        city: "Newmarket",
      },
      1000,
    ),
    seed(
      {
        linkId: "a",
        visitorId: "v1",
        deviceType: "mobile",
        isNewVisitor: false,
        country: "GB",
        region: "ENG",
        city: "Newmarket",
      },
      2000,
    ),
    seed({ linkId: "a", visitorId: "v2", country: "US" }, 2 * DAY),
    seed({ linkId: "a", visitorId: "v3", deviceType: "bot" }, 3 * DAY),
    seed({ linkId: "a", visitorId: "old", country: "FR" }, 40 * DAY),
    seed({ linkId: "b", visitorId: "v1", deviceType: "tablet", country: "US" }, 5000),
  ]);
});

afterEach(() => vi.setSystemTime(NOW));

afterAll(() => {
  vi.useRealTimers();
  ctx.cleanup();
});

const stats = (input: Partial<Parameters<typeof getStats>[1]> = {}) =>
  getStats(ctx.db, { days: 7, timeZone: "UTC", ...input });

describe("getStats", () => {
  it("counts scans, unique visitors and new vs returning for one link", async () => {
    expect(await stats({ linkId: "a" })).toMatchObject({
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
    expect(byDay).toEqual([
      { day: "2026-11-22", clicks: 0 },
      { day: "2026-11-23", clicks: 0 },
      { day: "2026-11-24", clicks: 0 },
      { day: "2026-11-25", clicks: 1 },
      { day: "2026-11-26", clicks: 1 },
      { day: "2026-11-27", clicks: 0 },
      { day: "2026-11-28", clicks: 2 },
    ]);
  });

  it("lists the most recent scans first, limited to 20", async () => {
    const { recent } = await stats({ linkId: "a" });
    expect(recent.map((r) => r.isNewVisitor)).toEqual([true, false, true, true, true]);
    expect(recent[0]).toMatchObject({ deviceType: "mobile", city: "Newmarket" });

    await ctx.db
      .insert(click)
      .values(
        Array.from({ length: 25 }, (_, i) =>
          seed({ linkId: "b", visitorId: `bulk${i}` }, 10_000 + i),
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

describe("getStats day windows", () => {
  const startOfNov26 = Date.UTC(2026, 10, 26);

  it("covers exactly the calendar days the chart lists", async () => {
    await ctx.db
      .insert(link)
      .values({ id: "edge", slug: "edge", targetUrl: "https://example.com/edge" });
    await ctx.db
      .insert(click)
      .values([
        clickAt({ linkId: "edge", visitorId: "in" }, startOfNov26 + 1000),
        clickAt({ linkId: "edge", visitorId: "out" }, startOfNov26 - 1000),
      ]);

    const s = await stats({ linkId: "edge", days: 3 }); // Nov 26, 27, 28
    expect(s.clicks).toBe(1);
    expect(s.byDay.reduce((sum, d) => sum + d.clicks, 0)).toBe(s.clicks);
  });

  it("aligns the window and buckets to the viewer's local midnight", async () => {
    // 15:00 UTC is 09:00 on Nov 28 in Chicago (CST, UTC-6), so "today" starts at 06:00 UTC.
    const localMidnight = Date.UTC(2026, 10, 28, 6);
    await ctx.db.insert(link).values({ id: "tz", slug: "tz", targetUrl: "https://example.com/tz" });
    await ctx.db
      .insert(click)
      .values([
        clickAt({ linkId: "tz", visitorId: "in" }, localMidnight + 1000),
        clickAt({ linkId: "tz", visitorId: "out" }, localMidnight - 1000),
      ]);

    const s = await stats({ linkId: "tz", days: 2, timeZone: "America/Chicago" });
    expect(s.clicks).toBe(2);
    expect(s.byDay).toEqual([
      { day: "2026-11-27", clicks: 1 },
      { day: "2026-11-28", clicks: 1 },
    ]);
    expect((await stats({ linkId: "tz", days: 1, timeZone: "America/Chicago" })).clicks).toBe(1);
  });

  it("uses the viewer's local date even when it is already tomorrow in UTC", async () => {
    const { byDay } = await stats({ linkId: "a", days: 3, timeZone: "Pacific/Kiritimati" }); // UTC+14
    expect(byDay.at(-1)?.day).toBe("2026-11-29");
  });

  it("uses each scan's own UTC offset across a daylight-saving change", async () => {
    // New York left daylight time on 2026-11-01: EDT (UTC-4) before, EST (UTC-5) after.
    vi.setSystemTime(Date.UTC(2026, 10, 10, 12));
    await ctx.db
      .insert(link)
      .values({ id: "dst", slug: "dst", targetUrl: "https://example.com/dst" });
    await ctx.db.insert(click).values([
      // 00:30 EDT on Oct 30: only inside a 12-day range if the range starts at EDT midnight.
      clickAt({ linkId: "dst", visitorId: "range-start" }, Date.UTC(2026, 9, 30, 4, 30)),
      // 00:30 EDT on Oct 31 (would be 23:30 Oct 30 with a fixed EST offset).
      clickAt({ linkId: "dst", visitorId: "after-midnight" }, Date.UTC(2026, 9, 31, 4, 30)),
      // 23:30 EST on Nov 8 (would slip to Nov 9 with a fixed EDT offset).
      clickAt({ linkId: "dst", visitorId: "late" }, Date.UTC(2026, 10, 9, 4, 30)),
    ]);

    const { byDay } = await stats({ linkId: "dst", days: 12, timeZone: "America/New_York" });
    const byDate = Object.fromEntries(byDay.map((d) => [d.day, d.clicks]));
    expect(byDay).toHaveLength(12);
    expect(byDate["2026-10-30"]).toBe(1);
    expect(byDate["2026-10-31"]).toBe(1);
    expect(byDate["2026-11-08"]).toBe(1);
    expect(byDay.reduce((sum, d) => sum + d.clicks, 0)).toBe(3);
  });
});
