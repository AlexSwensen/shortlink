import { describe, expect, it } from "vitest";

import { generateSlug, slugSchema, targetUrlSchema } from "../src/slugs";

describe("slugSchema", () => {
  it.each(["abc", "My-Link_1", "a", "x".repeat(64)])("accepts %s", (slug) => {
    expect(slugSchema.safeParse(slug).success).toBe(true);
  });

  it.each(["", "has space", "slash/inside", "dot.dot", "x".repeat(65), "ünï"])(
    "rejects %j",
    (slug) => {
      expect(slugSchema.safeParse(slug).success).toBe(false);
    },
  );

  it("trims surrounding whitespace", () => {
    expect(slugSchema.parse("  hello  ")).toBe("hello");
  });

  it.each(["api", "login", "dashboard", "API", "Dashboard"])("rejects reserved slug %s", (slug) => {
    expect(slugSchema.safeParse(slug).success).toBe(false);
  });
});

describe("targetUrlSchema", () => {
  it.each(["https://example.com", "http://example.com/a?b=c#d", "https://sub.example.com:8080/x"])(
    "accepts %s",
    (url) => {
      expect(targetUrlSchema.safeParse(url).success).toBe(true);
    },
  );

  it.each(["javascript:alert(1)", "ftp://example.com", "data:text/html,hi", "not a url", ""])(
    "rejects %j",
    (url) => {
      expect(targetUrlSchema.safeParse(url).success).toBe(false);
    },
  );

  it("rejects URLs longer than 2048 characters", () => {
    expect(targetUrlSchema.safeParse(`https://example.com/${"a".repeat(2048)}`).success).toBe(
      false,
    );
  });
});

describe("generateSlug", () => {
  it("generates slugs of the requested length from the unambiguous alphabet", () => {
    for (const length of [6, 10]) {
      expect(generateSlug(length)).toMatch(new RegExp(`^[a-km-zA-HJ-NP-Z2-9]{${length}}$`));
    }
  });

  it("defaults to 6 characters and passes slug validation", () => {
    const slug = generateSlug();
    expect(slug).toHaveLength(6);
    expect(slugSchema.safeParse(slug).success).toBe(true);
  });

  it("does not repeat", () => {
    const slugs = new Set(Array.from({ length: 200 }, () => generateSlug()));
    expect(slugs.size).toBe(200);
  });
});
