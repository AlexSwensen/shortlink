import { click } from "@shortlink/db/schema/links";
import { and, count, countDistinct, desc, eq, gte, isNotNull, sql } from "drizzle-orm";

import type { Database } from "@shortlink/db";

const DAY_MS = 24 * 60 * 60 * 1000;

export type StatsInput = {
  // Omit for stats across every link.
  linkId?: string;
  days: number;
  // Same sign convention as Date.getTimezoneOffset(), used to bucket clicks by the viewer's local day.
  tzOffsetMinutes: number;
};

export async function getStats(db: Database, input: StatsInput) {
  const now = Date.now();
  const offsetMs = input.tzOffsetMinutes * 60_000;
  // Start of the viewer's local day `days - 1` days ago, so the totals cover exactly the calendar
  // days that `byDay` lists.
  const localToday = Math.floor((now - offsetMs) / DAY_MS) * DAY_MS;
  const since = new Date(localToday - (input.days - 1) * DAY_MS + offsetMs);
  const where = and(
    gte(click.clickedAt, since),
    input.linkId ? eq(click.linkId, input.linkId) : undefined,
  );

  const offsetSeconds = input.tzOffsetMinutes * 60;
  const day = sql<string>`strftime('%Y-%m-%d', ${click.clickedAt} / 1000 - ${offsetSeconds}, 'unixepoch')`;

  const [[totals], byDevice, byDayRows, byCountry, byCity, recent] = await Promise.all([
    db
      .select({
        clicks: count(),
        uniqueVisitors: countDistinct(click.visitorId),
        newVisitorClicks: sql<number>`coalesce(sum(${click.isNewVisitor}), 0)`,
      })
      .from(click)
      .where(where),
    db
      .select({ deviceType: click.deviceType, clicks: count() })
      .from(click)
      .where(where)
      .groupBy(click.deviceType),
    db.select({ day, clicks: count() }).from(click).where(where).groupBy(day),
    db
      .select({ country: click.country, clicks: count() })
      .from(click)
      .where(and(where, isNotNull(click.country)))
      .groupBy(click.country)
      .orderBy(desc(count()))
      .limit(10),
    db
      .select({ city: click.city, region: click.region, country: click.country, clicks: count() })
      .from(click)
      .where(and(where, isNotNull(click.city)))
      .groupBy(click.city, click.region, click.country)
      .orderBy(desc(count()))
      .limit(10),
    db
      .select({
        id: click.id,
        clickedAt: click.clickedAt,
        deviceType: click.deviceType,
        os: click.os,
        browser: click.browser,
        referrer: click.referrer,
        country: click.country,
        region: click.region,
        city: click.city,
        isNewVisitor: click.isNewVisitor,
      })
      .from(click)
      .where(input.linkId ? eq(click.linkId, input.linkId) : undefined)
      .orderBy(desc(click.clickedAt))
      .limit(20),
  ]);

  const clicksByDay = new Map(byDayRows.map((row) => [row.day, row.clicks]));
  const byDay = Array.from({ length: input.days }, (_, i) => {
    const date = new Date(now - offsetSeconds * 1000 - (input.days - 1 - i) * DAY_MS)
      .toISOString()
      .slice(0, 10);
    return { day: date, clicks: clicksByDay.get(date) ?? 0 };
  });

  const clicks = totals?.clicks ?? 0;
  const newVisitorClicks = Number(totals?.newVisitorClicks ?? 0);

  return {
    clicks,
    uniqueVisitors: totals?.uniqueVisitors ?? 0,
    newVisitorClicks,
    returningVisitorClicks: clicks - newVisitorClicks,
    byDevice,
    byCountry,
    byCity,
    byDay,
    recent,
  };
}
