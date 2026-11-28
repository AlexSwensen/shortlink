import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { resolveAuthSecret } from "@/lib/auth-secret";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "shortlink-secret-"));
});

afterEach(() => rmSync(dir, { recursive: true, force: true }));

const env = (overrides: { BETTER_AUTH_SECRET?: string; DATABASE_URL?: string } = {}) => ({
  DATABASE_URL: `file:${path.join(dir, "local.db")}`,
  ...overrides,
});

describe("resolveAuthSecret", () => {
  it("prefers BETTER_AUTH_SECRET and writes nothing", () => {
    expect(resolveAuthSecret(env({ BETTER_AUTH_SECRET: "from-env" }))).toBe("from-env");
    expect(existsSync(path.join(dir, "auth-secret"))).toBe(false);
  });

  it("creates a private secret next to the database on first launch", () => {
    const secret = resolveAuthSecret(env());
    const file = path.join(dir, "auth-secret");

    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(readFileSync(file, "utf8")).toBe(secret);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("treats an empty BETTER_AUTH_SECRET as unset", () => {
    expect(resolveAuthSecret(env({ BETTER_AUTH_SECRET: "" })).length).toBeGreaterThanOrEqual(32);
  });

  it("reuses the persisted secret on later launches", () => {
    const first = resolveAuthSecret(env());
    expect(resolveAuthSecret(env())).toBe(first);
  });

  it("creates the data folder when it does not exist yet", () => {
    const nested = path.join(dir, "a", "b");
    const secret = resolveAuthSecret({ DATABASE_URL: `file:${path.join(nested, "local.db")}` });
    expect(readFileSync(path.join(nested, "auth-secret"), "utf8")).toBe(secret);
  });

  it("leaves no temporary files behind", () => {
    resolveAuthSecret(env());
    expect(readdirSync(dir)).toEqual(["auth-secret"]);
  });

  it("replaces an empty secret file left by an interrupted start", () => {
    const file = path.join(dir, "auth-secret");
    writeFileSync(file, "");
    const secret = resolveAuthSecret(env());
    expect(secret.length).toBeGreaterThanOrEqual(32);
    expect(readFileSync(file, "utf8")).toBe(secret);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("generates a different secret for each data folder", () => {
    const other = mkdtempSync(path.join(tmpdir(), "shortlink-secret-"));
    try {
      const a = resolveAuthSecret(env());
      const b = resolveAuthSecret({ DATABASE_URL: `file:${path.join(other, "local.db")}` });
      expect(a).not.toBe(b);
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  it("requires an explicit secret for remote databases", () => {
    expect(() => resolveAuthSecret({ DATABASE_URL: "libsql://example.turso.io" })).toThrow(
      /BETTER_AUTH_SECRET is required/,
    );
  });
});
