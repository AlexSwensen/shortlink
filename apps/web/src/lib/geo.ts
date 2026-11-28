import type { NextRequest } from "next/server";

export type GeoLocation = {
  country: string | null;
  region: string | null;
  city: string | null;
};

const NO_LOCATION: GeoLocation = { country: null, region: null, city: null };

function clientIp(req: NextRequest) {
  return (
    req.headers.get("cf-connecting-ip") ??
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null
  );
}

// Offline lookup against the geoip-lite database; the IP address itself is never persisted.
export async function lookupGeo(req: NextRequest): Promise<GeoLocation> {
  const ip = clientIp(req);
  if (!ip) return NO_LOCATION;

  // Loaded lazily because the bundled database is large.
  const { default: geoip } = await import("geoip-lite");
  const match = geoip.lookup(ip);
  if (!match) return NO_LOCATION;

  return {
    country: match.country || null,
    region: match.region || null,
    city: match.city || null,
  };
}
