#!/usr/bin/env node
// generate_notices.mjs — write THIRD_PARTY_LICENSES.md from the real
// dependency closure of every shipped artifact (#2111). Runs in `pnpm run
// package`, after the bundles, the app bundle and the engine binary are built
// and before `vsce package`. Fails (exit 1) when any bundled package has no
// resolvable license, so a new dependency cannot ship without a notice.
//
// USAGE
//   node scripts/generate_notices.mjs [--tree <materialized-tree>] [--out <file>]
//     [--ext-root <dir>] [--cli-dist <dir>] [--overrides <file>]   (the last three: test fixtures)
//
// Artifacts and where their closure comes from:
//   extension bundles  every dist/*.map and bin/dist/*.map (esbuild source maps)
//   CLI bundles        ../amico-run/dist/*.map (staged into bin/ by the build)
//   app bundle         production closure of <tree>/packages/app (its dev
//                      dependencies are build tools: vite, types, test runners)
//   engine binary      production closure of <tree>/packages/opencode (the tree
//                      `bun install` filled; `bun build --compile` embeds it)
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildNotices, packageDirsFromSourceMap, productionClosure } from "./notices_lib.mjs";

const args = process.argv.slice(2);
const flag = (n) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? args[i + 1] : undefined;
};
// --ext-root and --cli-dist exist so the tests can point the script at a fixture.
const EXT_ROOT = flag("ext-root") ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const CLI_DIST = flag("cli-dist") ?? join(EXT_ROOT, "..", "amico-run", "dist");
const fail = (msg) => {
  console.error(`[notices] FAIL: ${msg}`);
  process.exit(1);
};

const tree = flag("tree") ?? process.env.AMICODE_APP_BUNDLE_WORK ?? join(EXT_ROOT, "..", "app-bundle", ".materialized");
const out = flag("out") ?? join(EXT_ROOT, "THIRD_PARTY_LICENSES.md");

// Where a bundled package may live: the extension, the CLI package, the workspace root.
const NM_ROOTS = [join(EXT_ROOT, "node_modules"), join(CLI_DIST, "..", "node_modules"), join(EXT_ROOT, "..", "..", "node_modules")];

function mapDirs(dir) {
  if (!existsSync(dir)) return [];
  const dirs = new Set();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith(".map")) continue;
    for (const d of packageDirsFromSourceMap(JSON.parse(readFileSync(join(dir, f), "utf8")), NM_ROOTS)) dirs.add(d);
  }
  return [...dirs];
}

const bundles = [];
process.on("uncaughtException", (e) => fail(e.message));
const addBundle = (label, dirs) => {
  if (dirs.length === 0) fail(`no packages found for "${label}" — is it built? (run the package steps first)`);
  bundles.push({ label, dirs });
};

addBundle("extension bundles", [...mapDirs(join(EXT_ROOT, "dist")), ...mapDirs(join(EXT_ROOT, "bin", "dist"))]);
addBundle("CLI bundles", mapDirs(CLI_DIST));

for (const [label, rel] of [
  ["app bundle", join("packages", "app")],
  ["engine binary", join("packages", "opencode")],
]) {
  const root = join(tree, rel);
  if (!existsSync(join(root, "package.json"))) fail(`${root} not found — run build:app / build:binary first, or pass --tree`);
  if (!existsSync(join(tree, "node_modules"))) fail(`${tree} has no node_modules — the engine closure needs the installed tree`);
  addBundle(label, productionClosure(root));
}

const overridesPath = flag("overrides") ?? join(dirname(fileURLToPath(import.meta.url)), "notices_overrides.json");
// An override names a license and a text file under notices/overrides (or inline text).
// Each entry records WHY the declared metadata was not enough (a hand-checked upstream).
const rawOverrides = existsSync(overridesPath) ? JSON.parse(readFileSync(overridesPath, "utf8")) : {};
const overrides = Object.fromEntries(
  Object.entries(rawOverrides).map(([name, o]) => [
    name,
    { license: o.license, reason: o.reason, text: o.text ?? (o.file ? readFileSync(join(EXT_ROOT, "notices", "overrides", o.file), "utf8").split("\r\n").join("\n") : undefined) },
  ]),
);

const { markdown, unresolved, count } = buildNotices({ bundles, overrides });
if (unresolved.length > 0) {
  console.error(`[notices] ${unresolved.length} bundled package(s) have no resolvable license:`);
  for (const u of unresolved) console.error(`  ${u.name}@${u.version} (${u.bundle}): ${u.reason}`);
  console.error("  Confirm the upstream license, then add an entry to scripts/notices_overrides.json (license, text, reason).");
  fail("packaging stopped");
}
writeFileSync(out, markdown);
console.log(`[notices] wrote ${count} packages (${bundles.map((b) => `${b.label}: ${b.dirs.length}`).join(", ")}) → ${out}`);
