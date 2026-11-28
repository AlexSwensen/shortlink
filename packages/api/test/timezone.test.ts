import { describe, expect, it } from "vitest";

import { addDays, isValidTimeZone, localDate, startOfLocalDay } from "../src/timezone";

describe("isValidTimeZone", () => {
  it("accepts IANA names and rejects anything else", () => {
    expect(isValidTimeZone("UTC")).toBe(true);
    expect(isValidTimeZone("America/New_York")).toBe(true);
    expect(isValidTimeZone("Mars/Olympus_Mons")).toBe(false);
    expect(isValidTimeZone("")).toBe(false);
  });
});

describe("localDate", () => {
  it("returns the calendar date in the zone", () => {
    const instant = Date.UTC(2026, 10, 28, 3, 0); // 03:00 UTC
    expect(localDate(instant, "UTC")).toBe("2026-11-28");
    expect(localDate(instant, "America/Chicago")).toBe("2026-11-27");
    expect(localDate(instant, "Pacific/Kiritimati")).toBe("2026-11-28");
    expect(localDate(Date.UTC(2026, 10, 28, 15), "Pacific/Kiritimati")).toBe("2026-11-29");
  });
});

describe("addDays", () => {
  it("shifts by whole days across month and year ends", () => {
    expect(addDays("2026-11-28", 3)).toBe("2026-12-01");
    expect(addDays("2026-01-01", -1)).toBe("2025-12-31");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2026-11-28", 0)).toBe("2026-11-28");
  });
});

describe("startOfLocalDay", () => {
  it("uses the offset in effect on that date", () => {
    expect(startOfLocalDay("2026-11-28", "UTC")).toBe(Date.UTC(2026, 10, 28));
    expect(startOfLocalDay("2026-11-28", "America/Chicago")).toBe(Date.UTC(2026, 10, 28, 6));
    // New York: EDT (UTC-4) before 2026-11-01, EST (UTC-5) after.
    expect(startOfLocalDay("2026-10-30", "America/New_York")).toBe(Date.UTC(2026, 9, 30, 4));
    expect(startOfLocalDay("2026-11-08", "America/New_York")).toBe(Date.UTC(2026, 10, 8, 5));
  });

  it("handles the days the clocks change", () => {
    // US spring forward on 2026-03-08 happens at 02:00, after local midnight.
    expect(startOfLocalDay("2026-03-08", "America/New_York")).toBe(Date.UTC(2026, 2, 8, 5));
    expect(startOfLocalDay("2026-03-09", "America/New_York")).toBe(Date.UTC(2026, 2, 9, 4));
  });

  it("round-trips with localDate", () => {
    for (const zone of ["UTC", "Asia/Kolkata", "Australia/Lord_Howe", "America/Sao_Paulo"]) {
      const start = startOfLocalDay("2026-06-15", zone);
      expect(localDate(start, zone)).toBe("2026-06-15");
      expect(localDate(start - 1, zone)).toBe("2026-06-14");
    }
  });
});
