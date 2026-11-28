import { link, click } from "@shortlink/db/schema/links";
import { createTestDb } from "@shortlink/db/testing";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const holder = vi.hoisted(() => ({
  db: undefined as unknown,
  pending: [] as Promise<unknown>[],
}));

vi.mock("@/services", () => ({
  get db() {
    return holder.db;
  },
}));

// `after` needs a request scope; run its callback right away so tests can await it.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => Promise<void>) => {
    holder.pending.push(task());
  },
}));

import { GET, HEAD } from "../src/app/[slug]/route";

let ctx: Awaited<ReturnType<typeof createTestDb>>;

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const IPAD =
  "Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const DESKTOP =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const BOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";

const hit = async (
  slug: string,
  headers: Record<string, string> = {},
  handler: typeof GET = GET,
) => {
  const response = await handler(new NextRequest(`http://localhost:3001/${slug}`, { headers }), {
    params: Promise.resolve({ slug }),
  });
  await Promise.all(holder.pending.splice(0));
  return response;
};

const clicks = () => ctx.db.select().from(click);

beforeAll(async () => {
  ctx = await createTestDb();
  holder.db = ctx.db;
  await ctx.db.insert(link).values([
    { id: "l1", slug: "go", targetUrl: "https://example.com/target" },
    { id: "l2", slug: "off", targetUrl: "https://example.com/off", enabled: false },
  ]);
});

beforeEach(async () => {
  await ctx.db.delete(click);
});

afterAll(() => ctx.cleanup());

const cookieValue = (response: Response) =>
  /sl_vid=([^;]+)/.exec(response.headers.get("set-cookie") ?? "")?.[1];

describe("redirect", () => {
  it("redirects to the target without caching", async () => {
    const response = await hit("go");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://example.com/target");
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
  });

  it("returns 404 for unknown and disabled links and records nothing", async () => {
    expect((await hit("missing")).status).toBe(404);
    expect((await hit("off")).status).toBe(404);
    expect(await clicks()).toHaveLength(0);
  });
});

describe("visitor cookie", () => {
  it("sets a long-lived http-only cookie on the first visit", async () => {
    const response = await hit("go");
    const header = response.headers.get("set-cookie") ?? "";
    expect(cookieValue(response)).toMatch(/^[\w-]{8,64}$/);
    expect(header).toMatch(/HttpOnly/i);
    expect(header).toMatch(/SameSite=lax/i);
    expect(header).toMatch(/Max-Age=31536000/);
    expect(header).not.toMatch(/Secure/i);
  });

  it("marks the cookie secure behind an https proxy", async () => {
    const response = await hit("go", { "x-forwarded-proto": "https" });
    expect(response.headers.get("set-cookie")).toMatch(/Secure/i);
  });

  it("keeps a valid cookie and flags the second visit as returning", async () => {
    const first = await hit("go");
    const id = cookieValue(first)!;

    const second = await hit("go", { cookie: `sl_vid=${id}` });
    expect(second.headers.get("set-cookie")).toBeNull();

    const rows = (await clicks()).sort((a, b) => a.clickedAt.getTime() - b.clickedAt.getTime());
    expect(rows.map((r) => r.isNewVisitor)).toEqual([true, false]);
    expect(new Set(rows.map((r) => r.visitorId))).toEqual(new Set([id]));
  });

  it("replaces a malformed cookie", async () => {
    const response = await hit("go", { cookie: "sl_vid=bad value!!" });
    expect(cookieValue(response)).toMatch(/^[\w-]{8,64}$/);
  });
});

describe("analytics", () => {
  it.each([
    ["mobile", IPHONE],
    ["tablet", IPAD],
    ["desktop", DESKTOP],
    ["bot", BOT],
  ])("records %s scans", async (deviceType, userAgent) => {
    await hit("go", { "user-agent": userAgent });
    expect((await clicks())[0]?.deviceType).toBe(deviceType);
  });

  it("records the operating system", async () => {
    await hit("go", { "user-agent": IPHONE });
    expect((await clicks())[0]?.os).toBe("iOS");
  });

  it("records browser and referrer", async () => {
    await hit("go", { "user-agent": DESKTOP, referer: "https://news.example/story" });
    expect(await clicks()).toMatchObject([
      { browser: "Chrome", referrer: "https://news.example/story" },
    ]);
  });

  it("records a location from the forwarded client address", async () => {
    await hit("go", { "x-forwarded-for": "81.2.69.142" });
    expect(await clicks()).toMatchObject([{ country: "GB", region: "ENG", city: "Newmarket" }]);
  });

  it("records no location without a client address", async () => {
    await hit("go");
    expect(await clicks()).toMatchObject([{ country: null, region: null, city: null }]);
  });

  it("does not count HEAD requests or prefetches", async () => {
    await hit("go", {}, HEAD as typeof GET);
    await hit("go", { "sec-purpose": "prefetch" });
    expect(await clicks()).toHaveLength(0);
  });

  it("still redirects HEAD requests", async () => {
    const response = await hit("go", {}, HEAD as typeof GET);
    expect(response.status).toBe(307);
  });
});
