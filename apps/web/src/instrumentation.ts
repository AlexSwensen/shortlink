import path from "node:path";

export async function register() {
  // Dev databases are managed with `db:push`; deployed containers apply the committed migrations.
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.NODE_ENV !== "production") return;

  const [{ db }, { migrateDatabase }] = await Promise.all([
    import("./services"),
    import("@shortlink/db/migrate"),
  ]);
  // The working directory is apps/web both in `next start` and in the Docker image.
  await migrateDatabase(db, path.resolve(process.cwd(), "../../packages/db/src/migrations"));
}
