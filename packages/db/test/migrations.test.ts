import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createClient } from "@libsql/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createDb } from "../src";
import { migrateDatabase } from "../src/migrate";

const ALL = path.resolve(import.meta.dirname, "../src/migrations");
const dir = mkdtempSync(path.join(tmpdir(), "shortlink-upgrade-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Every migration that has been released, with the SHA-256 of its SQL (line endings normalised).
// Deployed databases have already run these, so editing one never reaches them: ship a new
// migration instead. When a release ships new migrations, add them here. This registry only grows.
const RELEASED: Record<string, string> = {
  "20261128211915_init": "793d588e2b5a9289c55249f8e5795dd5bde1121197c17d00da8f24799cecd6e2",
  "20261128215127_single-admin": "6fb529ec335b125e957d095c2df830669a802c1f54589fd29643fa6bba1e7ac5",
  "20261128230247_link-lock": "0e5eeebaa17d5bc0c0ad76cdce48ab972608829dc164da4459fa476954755a3b",
  "20261128230248_link-lock-triggers":
    "329204251a5054883a1d2fe8618c38531a7093cb2beb10b95b48a103df4c4598",
};

// The migrations a site running release 1.1.0 has applied. Unlike RELEASED this list is fixed: it
// is the starting point of the upgrade tests below and must not grow when later releases are
// added to RELEASED (a later release gets its own list if it needs an upgrade test).
const RELEASE_1_1_0 = [
  "20261128211915_init",
  "20261128215127_single-admin",
  "20261128230247_link-lock",
  "20261128230248_link-lock-triggers",
];

const release110 = path.join(dir, "release-1.1.0");
beforeAll(() => {
  mkdirSync(release110);
  for (const name of RELEASE_1_1_0) {
    cpSync(path.join(ALL, name), path.join(release110, name), { recursive: true });
  }
});

const checksum = (name: string) =>
  createHash("sha256")
    .update(readFileSync(path.join(ALL, name, "migration.sql"), "utf8").replace(/\r\n/g, "\n"))
    .digest("hex");

describe("released migrations", () => {
  it.each(Object.entries(RELEASED))("%s is unchanged since its release", (name, expected) => {
    expect(
      checksum(name),
      `${name} was edited after release. Revert it and add a new migration instead.`,
    ).toBe(expected);
  });
});

describe("migration registry", () => {
  const folders = readdirSync(ALL).filter((name) => /^\d{14}_/.test(name));

  it("lists the released migrations first, in order", () => {
    const registered = Object.keys(RELEASED);
    expect(folders.slice(0, registered.length)).toEqual(registered);
  });

  it("registers every migration of release 1.1.0, which are the first ones", () => {
    expect(folders.slice(0, RELEASE_1_1_0.length)).toEqual(RELEASE_1_1_0);
    for (const name of RELEASE_1_1_0) expect(RELEASED).toHaveProperty(name);
  });

  it("has newer migrations for the upgrade tests to apply", () => {
    expect(folders.length).toBeGreaterThan(RELEASE_1_1_0.length);
  });
});

describe("upgrading a database from release 1.1.0", () => {
  const dbFile = path.join(dir, "site.db");
  const url = `file:${dbFile}`;
  const raw = createClient({ url });

  it("applies the new migrations on top of existing data without losing any of it", async () => {
    const db = createDb({ DATABASE_URL: url });
    await migrateDatabase(db, release110);
    await raw.execute(
      "insert into link(id,slug,target_url,locked) values ('L','locked','https://a.example',1)",
    );
    await raw.execute(
      "insert into link(id,slug,target_url) values ('O','open','https://o.example')",
    );
    await raw.execute(
      "insert into click(id,link_id,device_type,visitor_id,is_new_visitor) values ('c','L','desktop','v',1)",
    );

    await migrateDatabase(db, ALL);
    await migrateDatabase(db, ALL); // a second start applies nothing

    const triggers = (
      await raw.execute("select name from sqlite_master where type = 'trigger'")
    ).rows
      .map((r) => String(r.name))
      .sort();
    // Later releases may add more triggers; these must always be there.
    expect(triggers).toEqual(
      expect.arrayContaining([
        "link_locked_no_delete",
        "link_locked_no_replace_insert",
        "link_locked_no_replace_update",
        "link_locked_no_unlock",
        "link_locked_rowid_reserved_insert",
        "link_locked_rowid_reserved_update",
        "user_single_admin",
      ]),
    );
    expect((await raw.execute("select count(*) n from link")).rows[0]?.n).toBe(2);
    expect((await raw.execute("select count(*) n from click")).rows[0]?.n).toBe(1);
  });

  it("protects locked links from rowid replacement after the upgrade", async () => {
    await expect(
      raw.execute(
        "update or replace link set rowid = (select rowid from link where id = 'L') where id = 'O'",
      ),
    ).rejects.toThrow(/Locked links cannot be replaced/);
    expect((await raw.execute("select locked from link where id = 'L'")).rows[0]?.locked).toBe(1);
    expect((await raw.execute("select count(*) n from click")).rows[0]?.n).toBe(1);
  });

  it("moves a locked link that sits at rowid -1 out of the way", async () => {
    // Possible on a 1.1.0 database only by editing it directly; the upgrade has to repair it.
    const db2 = path.join(dir, "negative.db");
    const url2 = `file:${db2}`;
    const raw2 = createClient({ url: url2 });
    const handle = createDb({ DATABASE_URL: url2 });
    await migrateDatabase(handle, release110);
    await raw2.execute(
      "insert into link(id,slug,target_url,locked) values ('L','locked','https://a.example',1)",
    );
    await raw2.execute("update link set rowid = -1 where id = 'L'");
    expect((await raw2.execute("select rowid r from link")).rows[0]?.r).toBe(-1);

    await migrateDatabase(handle, ALL);

    expect(
      Number((await raw2.execute("select rowid r from link where id = 'L'")).rows[0]?.r),
    ).toBeGreaterThanOrEqual(0);
    await raw2.execute(
      "insert or replace into link(rowid,id,slug,target_url) values (-1,'N','n','https://e.example')",
    );
    expect(
      (await raw2.execute("select count(*) n from link where id = 'L' and locked = 1")).rows[0]?.n,
    ).toBe(1);
  });

  // The repair must pick an unused rowid without overflowing, even with rows at the extremes.
  const MAX_ROWID = "9223372036854775807";
  it.each([
    ["rowid 0 is free", [], 0],
    ["rowid 0 is taken", [0], 1],
    ["rowids 0 and 1 are taken", [0, 1], 2],
  ])(
    "repairs a locked link at rowid -1 when %s, even if another row holds the largest rowid",
    async (_name, taken, expected) => {
      const file = path.join(dir, `edge-${taken.join("-") || "none"}.db`);
      const url3 = `file:${file}`;
      const raw3 = createClient({ url: url3 });
      const handle = createDb({ DATABASE_URL: url3 });
      await migrateDatabase(handle, release110);

      await raw3.execute(
        "insert into link(id,slug,target_url,locked) values ('L','locked','https://a.example',1)",
      );
      // Moved first, so the rowids 0, 1, ... used below are really free.
      await raw3.execute("update link set rowid = -1 where id = 'L'");
      await raw3.execute(
        `insert into link(rowid,id,slug,target_url) values (${MAX_ROWID},'max','max','https://m.example')`,
      );
      for (const rowid of taken) {
        await raw3.execute(
          `insert into link(rowid,id,slug,target_url) values (${rowid},'t${rowid}','t${rowid}','https://t.example')`,
        );
      }

      await migrateDatabase(handle, ALL);

      expect(
        Number((await raw3.execute("select rowid r from link where id = 'L'")).rows[0]?.r),
      ).toBe(expected);
      expect((await raw3.execute("select count(*) n from link")).rows[0]?.n).toBe(2 + taken.length);
    },
  );
});
