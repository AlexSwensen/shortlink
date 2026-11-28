import type { DeviceType } from "@shortlink/db/schema/links";
import { findEnabledLinkBySlug, recordClick } from "@shortlink/api/redirect";
import { after, NextResponse, userAgent, type NextRequest } from "next/server";

import { lookupGeo } from "@/lib/geo";
import { db } from "@/services";

const VISITOR_COOKIE = "sl_vid";
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

type RouteContext = { params: Promise<{ slug: string }> };

function detectDeviceType(req: NextRequest): DeviceType {
  const ua = userAgent(req);
  if (ua.isBot) return "bot";
  switch (ua.device.type) {
    case undefined:
      return "desktop";
    case "mobile":
    case "tablet":
      return ua.device.type;
    default:
      return "other";
  }
}

async function redirectToTarget(req: NextRequest, { params }: RouteContext, shouldRecord: boolean) {
  const { slug } = await params;
  const link = await findEnabledLinkBySlug(db, slug);
  if (!link) {
    return new NextResponse("Link not found", { status: 404 });
  }

  const response = NextResponse.redirect(link.targetUrl, 307);
  // Every hit must reach the server so it can be counted.
  response.headers.set("Cache-Control", "no-store, max-age=0");

  const existing = req.cookies.get(VISITOR_COOKIE)?.value;
  const visitorId = existing && /^[\w-]{8,64}$/.test(existing) ? existing : crypto.randomUUID();
  if (visitorId !== existing) {
    response.cookies.set(VISITOR_COOKIE, visitorId, {
      httpOnly: true,
      sameSite: "lax",
      secure: req.nextUrl.protocol === "https:" || req.headers.get("x-forwarded-proto") === "https",
      maxAge: ONE_YEAR_SECONDS,
      path: "/",
    });
  }

  const isPrefetch = req.headers.get("sec-purpose")?.includes("prefetch");
  if (shouldRecord && !isPrefetch) {
    const ua = userAgent(req);
    const click = {
      linkId: link.id,
      visitorId,
      deviceType: detectDeviceType(req),
      os: ua.os.name ?? null,
      browser: ua.browser.name ?? null,
      referrer: req.headers.get("referer"),
    };
    after(async () => {
      try {
        await recordClick(db, { ...click, ...(await lookupGeo(req)) });
      } catch (error) {
        console.error("Failed to record click", error);
      }
    });
  }

  return response;
}

export function GET(req: NextRequest, ctx: RouteContext) {
  return redirectToTarget(req, ctx, true);
}

// HEAD probes (link checkers) must not count as scans.
export function HEAD(req: NextRequest, ctx: RouteContext) {
  return redirectToTarget(req, ctx, false);
}
