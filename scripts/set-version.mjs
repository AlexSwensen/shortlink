// Used by semantic-release (see .releaserc.json) to stamp the release version into the package files.
import { readFileSync, writeFileSync } from "node:fs";

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? "")) {
  console.error(`Usage: node scripts/set-version.mjs <semver> (got "${version}")`);
  process.exit(1);
}

for (const file of ["package.json", "apps/web/package.json"]) {
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  pkg.version = version;
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}
