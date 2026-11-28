import type { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { lookupGeo } from "@/lib/geo";

const request = (headers: Record<string, string>) =>
  ({ headers: new Headers(headers) }) as unknown as NextRequest;

const NONE = { country: null, region: null, city: null };

describe("lookupGeo", () => {
  it("resolves a location from x-forwarded-for", async () => {
    expect(await lookupGeo(request({ "x-forwarded-for": "81.2.69.142" }))).toEqual({
      country: "GB",
      region: "ENG",
      city: "Newmarket",
    });
  });

  it("uses the first address of a proxy chain", async () => {
    const geo = await lookupGeo(request({ "x-forwarded-for": "81.2.69.142, 10.0.0.1, 10.0.0.2" }));
    expect(geo.country).toBe("GB");
  });

  it("prefers cf-connecting-ip, then x-forwarded-for, then x-real-ip", async () => {
    expect(
      (
        await lookupGeo(
          request({ "cf-connecting-ip": "81.2.69.142", "x-forwarded-for": "8.8.8.8" }),
        )
      ).country,
    ).toBe("GB");
    expect((await lookupGeo(request({ "x-real-ip": "81.2.69.142" }))).country).toBe("GB");
  });

  it("returns country only when the database has no city for the address", async () => {
    expect(await lookupGeo(request({ "x-forwarded-for": "8.8.8.8" }))).toEqual({
      country: "US",
      region: null,
      city: null,
    });
  });

  it("returns no location without a client address", async () => {
    expect(await lookupGeo(request({}))).toEqual(NONE);
  });

  it.each(["127.0.0.1", "10.0.0.5", "192.168.1.20", "not-an-ip"])(
    "returns no location for %s",
    async (ip) => {
      expect(await lookupGeo(request({ "x-forwarded-for": ip }))).toEqual(NONE);
    },
  );
});
