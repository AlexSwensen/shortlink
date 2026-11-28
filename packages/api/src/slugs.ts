import { randomBytes } from "node:crypto";

import { z } from "zod";

const RESERVED_SLUGS = new Set([
  "api",
  "login",
  "dashboard",
  "favicon.ico",
  "robots.txt",
  "sitemap.xml",
]);
const ALPHABET = "abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export const slugSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, "Use 1-64 letters, numbers, dashes or underscores")
  .refine((slug) => !RESERVED_SLUGS.has(slug.toLowerCase()), "That slug is reserved");

export const targetUrlSchema = z
  .url({ protocol: /^https?$/, error: "Enter a valid http(s) URL" })
  .max(2048);

export function generateSlug(length = 6) {
  const bytes = randomBytes(length);
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}
