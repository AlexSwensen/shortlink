import { link, click } from "@shortlink/db/schema/links";
import { TRPCError } from "@trpc/server";
import { count, countDistinct, desc, eq } from "drizzle-orm";
import { z } from "zod";

import type { Database } from "@shortlink/db";

import { protectedProcedure, router } from "../index";
import { generateSlug, slugSchema, targetUrlSchema } from "../slugs";
import { getStats } from "../stats";

async function slugTaken(db: Database, slug: string) {
  const [existing] = await db
    .select({ id: link.id })
    .from(link)
    .where(eq(link.slug, slug))
    .limit(1);
  return Boolean(existing);
}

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
      let slug = input.slug;
      if (slug) {
        if (await slugTaken(ctx.db, slug)) throw conflict();
      } else {
        for (let attempt = 0; attempt < 5 && !slug; attempt++) {
          const candidate = generateSlug();
          if (!(await slugTaken(ctx.db, candidate))) slug = candidate;
        }
        if (!slug) {
          throw new TRPCError({
            code: "INTERNAL_SERVER_ERROR",
            message: "Could not generate a unique slug",
          });
        }
      }

      const [created] = await ctx.db
        .insert(link)
        .values({ slug, targetUrl: input.url, title: input.title || null })
        .returning();
      return created;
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

      if (slug) {
        const [owner] = await ctx.db
          .select({ id: link.id })
          .from(link)
          .where(eq(link.slug, slug))
          .limit(1);
        if (owner && owner.id !== id) throw conflict();
      }

      const [updated] = await ctx.db
        .update(link)
        .set({
          ...(url !== undefined && { targetUrl: url }),
          ...(slug !== undefined && { slug }),
          ...(title !== undefined && { title: title || null }),
          ...(enabled !== undefined && { enabled }),
        })
        .where(eq(link.id, id))
        .returning();
      if (!updated) throw new TRPCError({ code: "NOT_FOUND", message: "Link not found" });
      return updated;
    }),

  delete: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      await ctx.db.delete(link).where(eq(link.id, input.id));
    }),

  // Omit `id` for stats across all links.
  stats: protectedProcedure
    .input(
      z.object({
        id: z.string().optional(),
        days: z.number().int().min(1).max(365).default(30),
        tzOffsetMinutes: z.number().int().min(-840).max(840).default(0),
      }),
    )
    .query(({ ctx, input }) =>
      getStats(ctx.db, {
        linkId: input.id,
        days: input.days,
        tzOffsetMinutes: input.tzOffsetMinutes,
      }),
    ),
});
