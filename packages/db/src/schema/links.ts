import { sql } from "drizzle-orm";
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const DEVICE_TYPES = ["mobile", "tablet", "desktop", "bot", "other"] as const;
export type DeviceType = (typeof DEVICE_TYPES)[number];

const nowMs = sql`(cast(unixepoch('subsecond') * 1000 as integer))`;

export const link = sqliteTable("link", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  slug: text("slug").notNull().unique(),
  targetUrl: text("target_url").notNull(),
  title: text("title"),
  enabled: integer("enabled", { mode: "boolean" }).default(true).notNull(),
  // A locked link can never be unlocked or deleted (enforced by database triggers).
  locked: integer("locked", { mode: "boolean" }).default(false).notNull(),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).default(nowMs).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .default(nowMs)
    .$onUpdate(() => new Date())
    .notNull(),
});

export const click = sqliteTable(
  "click",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    linkId: text("link_id")
      .notNull()
      .references(() => link.id, { onDelete: "cascade" }),
    clickedAt: integer("clicked_at", { mode: "timestamp_ms" }).default(nowMs).notNull(),
    deviceType: text("device_type", { enum: DEVICE_TYPES }).notNull(),
    os: text("os"),
    browser: text("browser"),
    referrer: text("referrer"),
    // Resolved from the client IP at scan time; the IP itself is never stored.
    country: text("country"),
    region: text("region"),
    city: text("city"),
    // Random id from a first-party cookie; the only thing used to recognise a returning visitor.
    visitorId: text("visitor_id").notNull(),
    // True when this visitor had no earlier click on this link.
    isNewVisitor: integer("is_new_visitor", { mode: "boolean" }).notNull(),
  },
  (table) => [
    index("click_link_clicked_at_idx").on(table.linkId, table.clickedAt),
    index("click_link_visitor_idx").on(table.linkId, table.visitorId),
  ],
);
