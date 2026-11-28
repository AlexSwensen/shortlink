import { user } from "@shortlink/db/schema/auth";
import { count } from "drizzle-orm";

import { publicProcedure, router } from "../index";
import { linksRouter } from "./links";

export const appRouter = router({
  healthCheck: publicProcedure.query(() => {
    return "OK";
  }),
  // Sign-ups are only allowed until the first (admin) account exists.
  signupOpen: publicProcedure.query(async ({ ctx }) => {
    const [row] = await ctx.db.select({ users: count() }).from(user);
    return (row?.users ?? 0) === 0;
  }),
  links: linksRouter,
});
export type AppRouter = typeof appRouter;
