export async function register() {
  // Dev databases are managed with `db:push`; deployed containers apply the committed migrations.
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { applyMigrations } = await import("./instrumentation.node");
    await applyMigrations();
  }
}
