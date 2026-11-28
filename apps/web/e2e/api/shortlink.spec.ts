import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { expect, test, type APIRequestContext } from "@playwright/test";

const ADMIN = { email: "admin@example.com", password: "password123", name: "Admin" };
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const UK_IP = "81.2.69.142";

test.describe.configure({ mode: "serial" });

// tRPC (no transformer): queries take JSON in ?input=, mutations take the JSON body.
const query = async (request: APIRequestContext, procedure: string, input?: unknown) => {
  const qs = input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`;
  return request.get(`/api/trpc/${procedure}${qs}`);
};
const mutate = (request: APIRequestContext, procedure: string, input: unknown) =>
  request.post(`/api/trpc/${procedure}`, { data: input });
const data = async (response: { json(): Promise<{ result: { data: unknown } }> }) =>
  (await response.json()).result.data;

test.describe("API end to end", () => {
  let admin: APIRequestContext;
  let linkId: string;

  test.beforeAll(async ({ playwright, baseURL }) => {
    admin = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { origin: baseURL! },
    });
  });

  test.afterAll(async () => {
    await admin.dispose();
  });

  const newVisitor = (
    playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } },
    baseURL: string | undefined,
    headers: Record<string, string> = {},
  ) => playwright.request.newContext({ baseURL, extraHTTPHeaders: headers });

  const stats = async (id: string) =>
    (await data(await query(admin, "links.stats", { id, days: 7, timeZone: "UTC" }))) as {
      clicks: number;
      uniqueVisitors: number;
      newVisitorClicks: number;
      returningVisitorClicks: number;
      byDevice: { deviceType: string; clicks: number }[];
      byCountry: { country: string; clicks: number }[];
      byCity: { city: string; region: string; country: string; clicks: number }[];
      recent: { isNewVisitor: boolean }[];
    };

  test("is healthy and starts with sign-up open", async ({ request }) => {
    expect(await data(await query(request, "healthCheck"))).toBe("OK");
    expect(await data(await query(request, "signupOpen"))).toBe(true);
  });

  test("creates and persists an auth secret on first launch", () => {
    // A developer's local .env wins over the empty value the test server is started with.
    const envFile = path.resolve(__dirname, "../../.env");
    test.skip(
      existsSync(envFile) && /^BETTER_AUTH_SECRET=.+/m.test(readFileSync(envFile, "utf8")),
      "apps/web/.env provides BETTER_AUTH_SECRET",
    );
    const file = path.resolve(__dirname, "../../../../.data/e2e-api/auth-secret");
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  test("protects the admin API until signed in", async ({ request }) => {
    expect((await query(request, "links.list")).status()).toBe(401);
    expect((await mutate(request, "links.create", { url: "https://example.com" })).status()).toBe(
      401,
    );
  });

  test("lets the first user sign up and closes sign-up afterwards", async ({
    playwright,
    baseURL,
  }) => {
    const signUp = (ctx: APIRequestContext, email: string) =>
      ctx.post("/api/auth/sign-up/email", { data: { ...ADMIN, email } });

    const first = await signUp(admin, ADMIN.email);
    expect(first.ok()).toBe(true);

    const intruder = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { origin: baseURL! },
    });
    const second = await signUp(intruder, "intruder@example.com");
    expect(second.status()).toBe(403);
    expect((await second.json()).message).toBe("Sign-ups are disabled");
    await intruder.dispose();

    expect(await data(await query(admin, "signupOpen"))).toBe(false);
  });

  test("creates links with generated and custom slugs", async () => {
    const custom = (await data(
      await mutate(admin, "links.create", { url: "https://example.com/landing", slug: "demo" }),
    )) as { id: string; slug: string };
    expect(custom.slug).toBe("demo");
    linkId = custom.id;

    const generated = (await data(
      await mutate(admin, "links.create", { url: "https://example.com/other" }),
    )) as { slug: string };
    expect(generated.slug).toMatch(/^[A-Za-z0-9]{6}$/);
  });

  test("rejects duplicate, reserved and unsafe links", async () => {
    expect(
      (await mutate(admin, "links.create", { url: "https://example.com", slug: "demo" })).status(),
    ).toBe(409);
    expect(
      (await mutate(admin, "links.create", { url: "https://example.com", slug: "login" })).status(),
    ).toBe(400);
    expect((await mutate(admin, "links.create", { url: "javascript:alert(1)" })).status()).toBe(
      400,
    );
  });

  test("redirects a short link and sets a visitor cookie", async ({ playwright, baseURL }) => {
    const visitor = await newVisitor(playwright, baseURL, { "user-agent": DESKTOP });
    const response = await visitor.get("/demo", { maxRedirects: 0 });

    expect(response.status()).toBe(307);
    expect(response.headers().location).toBe("https://example.com/landing");
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["set-cookie"]).toMatch(/sl_vid=.+HttpOnly/i);
    await visitor.dispose();
  });

  test("returns 404 for an unknown slug", async ({ request }) => {
    expect((await request.get("/no-such-link", { maxRedirects: 0 })).status()).toBe(404);
  });

  test("records device, new vs returning visitors and geo for scans", async ({
    playwright,
    baseURL,
  }) => {
    // Visitor A (iPhone, UK): scans twice with the same cookie jar -> new, then returning.
    const a = await newVisitor(playwright, baseURL, {
      "user-agent": IPHONE,
      "x-forwarded-for": UK_IP,
    });
    await a.get("/demo", { maxRedirects: 0 });
    await a.get("/demo", { maxRedirects: 0 });
    // Visitor B (desktop, US): a different cookie jar -> a new visitor.
    const b = await newVisitor(playwright, baseURL, {
      "user-agent": DESKTOP,
      "x-forwarded-for": "8.8.8.8",
    });
    await b.get("/demo", { maxRedirects: 0 });
    await Promise.all([a.dispose(), b.dispose()]);

    // Includes the single scan from the earlier redirect test (desktop, new, no location).
    await expect.poll(async () => (await stats(linkId)).clicks).toBe(4);
    const s = await stats(linkId);

    expect(s.uniqueVisitors).toBe(3);
    expect(s.newVisitorClicks).toBe(3);
    expect(s.returningVisitorClicks).toBe(1);
    expect(Object.fromEntries(s.byDevice.map((d) => [d.deviceType, d.clicks]))).toEqual({
      mobile: 2,
      desktop: 2,
    });
    expect(s.byCountry).toEqual([
      { country: "GB", clicks: 2 },
      { country: "US", clicks: 1 },
    ]);
    expect(s.byCity).toEqual([{ city: "Newmarket", region: "ENG", country: "GB", clicks: 2 }]);
  });

  test("does not count HEAD requests", async ({ playwright, baseURL }) => {
    const before = (await stats(linkId)).clicks;
    const visitor = await newVisitor(playwright, baseURL);
    expect((await visitor.head("/demo", { maxRedirects: 0 })).status()).toBe(307);
    await visitor.dispose();

    await new Promise((resolve) => setTimeout(resolve, 500));
    expect((await stats(linkId)).clicks).toBe(before);
  });

  test("lists links with their scan counts", async () => {
    const list = (await data(await query(admin, "links.list"))) as {
      slug: string;
      clicks: number;
      uniqueVisitors: number;
    }[];
    expect(list.find((l) => l.slug === "demo")).toMatchObject({ clicks: 4, uniqueVisitors: 3 });
  });

  test("stops redirecting when a link is disabled and resumes when re-enabled", async ({
    playwright,
    baseURL,
  }) => {
    const visitor = await newVisitor(playwright, baseURL);
    await mutate(admin, "links.update", { id: linkId, enabled: false });
    expect((await visitor.get("/demo", { maxRedirects: 0 })).status()).toBe(404);

    await mutate(admin, "links.update", { id: linkId, enabled: true });
    expect((await visitor.get("/demo", { maxRedirects: 0 })).status()).toBe(307);
    await visitor.dispose();
  });

  test("deletes a link and its scans", async ({ playwright, baseURL }) => {
    expect((await mutate(admin, "links.delete", { id: linkId })).ok()).toBe(true);

    const visitor = await newVisitor(playwright, baseURL);
    expect((await visitor.get("/demo", { maxRedirects: 0 })).status()).toBe(404);
    await visitor.dispose();

    expect((await query(admin, "links.get", { id: linkId })).status()).toBe(404);
  });

  test("locks a link permanently so it can't be deleted", async ({ playwright, baseURL }) => {
    const created = (await data(
      await mutate(admin, "links.create", { url: "https://example.com/keep", slug: "keep" }),
    )) as { id: string; locked: boolean };
    expect(created.locked).toBe(false);

    expect(
      ((await data(await mutate(admin, "links.lock", { id: created.id }))) as { locked: boolean })
        .locked,
    ).toBe(true);
    // Locking again is harmless.
    expect((await mutate(admin, "links.lock", { id: created.id })).ok()).toBe(true);

    const deletion = await mutate(admin, "links.delete", { id: created.id });
    expect(deletion.status()).toBe(403);
    expect((await deletion.json()).error.message).toBe("Locked links can't be deleted");

    // There is no unlock: `locked` is ignored by update and stays set.
    await mutate(admin, "links.update", { id: created.id, locked: false, title: "Pinned" });
    const link = (await data(await query(admin, "links.get", { id: created.id }))) as {
      locked: boolean;
      title: string;
    };
    expect(link).toMatchObject({ locked: true, title: "Pinned" });

    // The short link keeps working.
    const visitor = await newVisitor(playwright, baseURL);
    expect((await visitor.get("/keep", { maxRedirects: 0 })).status()).toBe(307);
    await visitor.dispose();

    const list = (await data(await query(admin, "links.list"))) as {
      slug: string;
      locked: boolean;
    }[];
    expect(list.find((l) => l.slug === "keep")?.locked).toBe(true);
  });

  test("signs in and out", async ({ playwright, baseURL }) => {
    const ctx = await playwright.request.newContext({
      baseURL,
      extraHTTPHeaders: { origin: baseURL! },
    });
    const bad = await ctx.post("/api/auth/sign-in/email", {
      data: { email: ADMIN.email, password: "wrong-password" },
    });
    expect(bad.status()).toBe(401);

    const ok = await ctx.post("/api/auth/sign-in/email", {
      data: { email: ADMIN.email, password: ADMIN.password },
    });
    expect(ok.ok()).toBe(true);
    expect((await query(ctx, "links.list")).ok()).toBe(true);

    await ctx.post("/api/auth/sign-out", { data: {} });
    expect((await query(ctx, "links.list")).status()).toBe(401);
    await ctx.dispose();
  });
});
