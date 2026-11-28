import { link, click } from "@shortlink/db/schema/links";
import { TRPCError } from "@trpc/server";
import { and, count, countDistinct, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { protectedProcedure, router } from "../index";
import { generateSlug, slugSchema, targetUrlSchema } from "../slugs";
import { getStats } from "../stats";
import { isValidTimeZone } from "../timezone";

// True when the error (or one it wraps) has a message containing `text`.
function causedBy(error: unknown, text: string) {
  for (let e = error; e instanceof Error; e = e.cause) {
    if (e.message.includes(text)) return true;
  }
  return false;
}

// A slug that is taken, including by a locked link (whose database trigger reports it differently).
const isSlugConflict = (error: unknown) =>
  causedBy(error, "UNIQUE constraint failed: link.slug") ||
  causedBy(error, "Locked links cannot be replaced");

function conflict() {
  return new TRPCError({ code: "CONFLICT", message: "That slug is already in use" });
}

export const linksRouter = router({
  list: protectedProcedure.query(({ ctx }) =>
    ctx.db
      .select({
        id: link.id,
        slug: link.slug,
        targetUrl: link.targetUrl,
        title: link.title,
        enabled: link.enabled,
        locked: link.locked,
        createdAt: link.createdAt,
        clicks: count(click.id),
        uniqueVisitors: countDistinct(click.visitorId),
      })
      .from(link)
      .leftJoin(click, eq(click.linkId, link.id))
      .groupBy(link.id)
      .orderBy(desc(link.createdAt)),
  ),

  get: protectedProcedure.input(z.object({ id: z.string() })).query(async ({ ctx, input }) => {
    const [row] = await ctx.db.select().from(link).where(eq(link.id, input.id)).limit(1);
    if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Link not found" });
    return row;
  }),

  create: protectedProcedure
    .input(
      z.object({
        url: targetUrlSchema,
        slug: slugSchema.optional(),
        title: z.string().trim().max(200).optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      // The unique index is the source of truth; a lost race surfaces as a slug conflict on insert.
      const insert = async (slug: string) => {
        try {
          const [created] = await ctx.db
            .insert(link)
            .values({ slug, targetUrl: input.url, title: input.title || null })
            .returning();
          return created;
        } catch (error) {
          if (isSlugConflict(error)) return null;
          throw error;
        }
      };

      if (input.slug) {
        const created = await insert(input.slug);
        if (!created) throw conflict();
        return created;
      }

      for (let attempt = 0; attempt < 5; attempt++) {
        const created = await insert(generateSlug());
        if (created) return created;
      }
      throw new TRPCError({
        code: "INTERNAL_SERVER_ERROR",
        message: "Could not generate a unique slug",
      });
    }),

  update: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        url: targetUrlSchema.optional(),
        slug: slugSchema.optional(),
        title: z.string().trim().max(200).nullable().optional(),
        enabled: z.boolean().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const { id, url, slug, title, enabled } = input;

      let updated;
      try {
        [updated] = await ctx.db
          .update(link)
          .set({
            ...(url !== undefined && { targetUrl: url }),
            ...(slug !== undefined && { slug }),
            ...(title !== undefined && { title: title || null }),
            ...(enabled !== undefined && { enabled }),
          })
          .where(eq(link.id, id))
          .returning();
      } catch (error) {
        if (isSlugConflict(error)) throw conflict();
        throw error;
      }
      if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Link not found" });
      return updated;
    }),

  // Locking is permanent: there is deliberately no way to unlock a link, and the database
  // refuses to delete or unlock a locked link.
  lock: protectedProcedure.input(z.object({ id: z.string() })).mutation(async ({ ctx, input }) => {
    const [locked] = await ctx.db
      .update(link)
      .set({ locked: true })
      .where(eq(link.id, input.id))
      .returning();
    if (!locked) throw new TRPCError({ code: "NOT_FOUND", message: "Link not found" });
    return locked;
  }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      // The unlocked check is part of the DELETE itself, so a lock that lands at any moment can't
      // be missed (and it holds on databases without the locking triggers).
      const deleted = await ctx.db
        .delete(link)
        .where(and(eq(link.id, input.id), eq(link.locked, false)))
        .returning({ id: link.id });
      if (deleted.length > 0) return;

      const [remaining] = await ctx.db
        .select({ id: link.id })
        .from(link)
        .where(eq(link.id, input.id))
        .limit(1);
      if (remaining) {
        throw new TRPCError({ code: "FORBIDDEN", message: "Locked links can't be deleted" });
      }
    }),

  // Omit `id` for stats across all links.
  stats: protectedProcedure
    .input(
      z.object({
        id: z.string().optional(),
        days: z.number().int().min(1).max(365).default(30),
        timeZone: z.string().refine(isValidTimeZone, "Unknown time zone").default("UTC"),
      }),
    )
    .query(({ ctx, input }) =>
      getStats(ctx.db, {
        linkId: input.id,
        days: input.days,
        timeZone: input.timeZone,
      }),
    ),
});
