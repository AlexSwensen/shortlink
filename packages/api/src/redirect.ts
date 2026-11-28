import { click, link, type DeviceType } from "@shortlink/db/schema/links";
import { and, eq, sql } from "drizzle-orm";

import type { Database } from "@shortlink/db";

export async function findEnabledLinkBySlug(db: Database, slug: string) {
  const [row] = await db
    .select({ id: link.id, targetUrl: link.targetUrl })
    .from(link)
    .where(and(eq(link.slug, slug), eq(link.enabled, true)))
    .limit(1);
  return row ?? null;
}

export type ClickInput = {
  linkId: string;
  visitorId: string;
  deviceType: DeviceType;
  os: string | null;
  browser: string | null;
  referrer: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
};

export async function recordClick(db: Database, input: ClickInput) {
  // One statement, so concurrent scans by the same visitor cannot both be recorded as their first.
  const isNewVisitor = sql<boolean>`not exists (
    select 1 from ${click}
    where ${click.linkId} = ${input.linkId} and ${click.visitorId} = ${input.visitorId}
  )`;

  await db.insert(click).values({ ...input, isNewVisitor });
}
