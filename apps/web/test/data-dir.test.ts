import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { dataDirFor, ensureDataDir } from "@/lib/data-dir";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("dataDirFor", () => {
  it("returns the folder of a local database file", () => {
    expect(dataDirFor("file:/data/local.db")).toBe("/data");
  });

  it("resolves relative paths against the working directory", () => {
    expect(dataDirFor("file:../../.data/local.db")).toBe(path.resolve("../../.data"));
  });

  it("returns null for remote databases", () => {
    expect(dataDirFor("libsql://example.turso.io")).toBeNull();
  });
});

describe("ensureDataDir", () => {
  it("creates missing folders, including nested ones", () => {
    const root = mkdtempSync(path.join(tmpdir(), "shortlink-dir-"));
    dirs.push(root);
    const dir = ensureDataDir(`file:${path.join(root, "a", "b", "local.db")}`);
    expect(dir).toBe(path.join(root, "a", "b"));
    expect(existsSync(dir!)).toBe(true);
  });

  it("is a no-op for an existing folder and for remote databases", () => {
    const root = mkdtempSync(path.join(tmpdir(), "shortlink-dir-"));
    dirs.push(root);
    expect(ensureDataDir(`file:${path.join(root, "local.db")}`)).toBe(root);
    expect(ensureDataDir("libsql://example.turso.io")).toBeNull();
  });
});
