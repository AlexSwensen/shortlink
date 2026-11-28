import { cpSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { createClient } from "@libsql/client";
import { afterAll, describe, expect, it } from "vitest";

import { createDb } from "../src";
import { migrateDatabase } from "../src/migrate";

const ALL = path.resolve(import.meta.dirname, "../src/migrations");
const dir = mkdtempSync(path.join(tmpdir(), "shortlink-upgrade-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Migrations up to and including the locking triggers: the state of a site running release 1.1.0.
const RELEASED = [
  "20261128211915_init",
  "20261128215127_single-admin",
  "20261128230247_link-lock",
  "20261128230248_link-lock-triggers",
];

describe("upgrading a database from release 1.1.0", () => {
  const dbFile = path.join(dir, "site.db");
  const url = `file:${dbFile}`;
  const raw = createClient({ url });

  it("keeps the released migrations as they were and only adds new ones", () => {
    const folders = readdirSync(ALL).filter((name) => /^\d{14}_/.test(name));
    expect(folders.slice(0, RELEASED.length)).toEqual(RELEASED);
    expect(folders.length).toBeGreaterThan(RELEASED.length);
  });

  it("applies the new migrations on top of existing data without losing any of it", async () => {
    const released = path.join(dir, "released");
    mkdirSync(released);
    for (const name of RELEASED)
      cpSync(path.join(ALL, name), path.join(released, name), { recursive: true });

    const db = createDb({ DATABASE_URL: url });
    await migrateDatabase(db, released);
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
    expect(triggers).toEqual([
      "link_locked_no_delete",
      "link_locked_no_replace_insert",
      "link_locked_no_replace_update",
      "link_locked_no_unlock",
      "user_single_admin",
    ]);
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
});
