import { describe, expect, it } from "vitest";

import { countryName, formatLocation } from "../src/app/dashboard/geo-format";

describe("countryName", () => {
  it("expands ISO country codes", () => {
    expect(countryName("GB")).toBe("United Kingdom");
    expect(countryName("US")).toBe("United States");
  });

  it("falls back to the raw value for codes it cannot resolve", () => {
    expect(countryName("not a region")).toBe("not a region");
  });
});

describe("formatLocation", () => {
  it("joins city, region and country name", () => {
    expect(formatLocation({ city: "Newmarket", region: "ENG", country: "GB" })).toBe(
      "Newmarket, ENG, United Kingdom",
    );
  });

  it("skips missing parts", () => {
    expect(formatLocation({ city: null, region: null, country: "US" })).toBe("United States");
    expect(formatLocation({ city: null, region: "TX", country: "US" })).toBe("TX, United States");
  });

  it("shows Unknown when there is no location", () => {
    expect(formatLocation({ city: null, region: null, country: null })).toBe("Unknown");
  });
});
