import { click } from "@shortlink/db/schema/links";
import { and, count, countDistinct, desc, eq, gte, isNotNull, sql } from "drizzle-orm";

import type { Database } from "@shortlink/db";

import { addDays, localDate, startOfLocalDay } from "./timezone";

export type StatsInput = {
  // Omit for stats across every link.
  linkId?: string;
  days: number;
  // IANA time zone of the viewer, used to bucket scans by their local calendar day.
  timeZone: string;
};

export async function getStats(db: Database, input: StatsInput) {
  const { timeZone } = input;
  // The viewer's local calendar days covered by the range, oldest first, and the UTC instant each
  // one starts at (using the offset in effect on that date, so DST changes are handled).
  const today = localDate(Date.now(), timeZone);
  const dates = Array.from({ length: input.days }, (_, i) => addDays(today, i + 1 - input.days));
  const starts = [...dates, addDays(today, 1)].map((date) => startOfLocalDay(date, timeZone));

  const where = and(
    gte(click.clickedAt, new Date(starts[0]!)),
    input.linkId ? eq(click.linkId, input.linkId) : undefined,
  );

  // One conditional count per day, so each scan is bucketed by its own date's offset.
  const dayColumns = Object.fromEntries(
    dates.map((_, i) => [
      `d${i}`,
      sql<number>`coalesce(sum(${click.clickedAt} >= ${starts[i]!} and ${click.clickedAt} < ${starts[i + 1]!}), 0)`,
    ]),
  );

  const [[totals], byDevice, [byDayRow], byCountry, byCity, recent] = await Promise.all([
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
    db.select(dayColumns).from(click).where(where),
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

  const byDay = dates.map((day, i) => ({ day, clicks: Number(byDayRow?.[`d${i}`] ?? 0) }));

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
