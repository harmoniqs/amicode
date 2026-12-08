// notices_lib.mjs — build the VSIX third-party notices from real dependency
// closures (#2111). Pure functions over the filesystem; no network.
//
// Three sources feed the notices:
//   - an esbuild metafile (every package an extension/CLI bundle inlined),
//   - a production closure walk (the engine's materialized tree, the app bundle),
//   - static sections (opencode, Bun, JavaScriptCore) kept under notices/.
// A bundled package with no resolvable license is reported, never skipped:
// the caller fails packaging on a non-empty `unresolved` list.
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { templateFor, authorName } from "./notices_spdx.mjs";

const NOTICES_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "notices");
const slash = (p) => p.replace(/\\/g, "/");

/** `…/node_modules/<name>` prefix of a module path, or null for first-party code. */
export function packageDirFromPath(p) {
  const s = slash(p);
  const marker = "node_modules/";
  const at = s.lastIndexOf(marker);
  if (at < 0) return null;
  const rest = s.slice(at + marker.length).split("/");
  const parts = rest[0].startsWith("@") ? rest.slice(0, 2) : rest.slice(0, 1);
  if (parts.length === 0 || parts.some((x) => x === "" || x.startsWith("."))) return null;
  return s.slice(0, at + marker.length) + parts.join("/");
}

/** Every package an esbuild metafile says the bundle inlined (unique package dirs). */
export function packageDirsFromMetafile(meta) {
  const out = new Set();
  for (const input of Object.keys(meta?.inputs ?? {})) {
    const dir = packageDirFromPath(input);
    if (dir) out.add(dir);
  }
  return [...out];
}

/**
 * Absolute package dirs a bundle inlined, read from its source map. The map's
 * relative prefix is NOT trusted (esbuild may write the map from a temp dir, so
 * the `../` depth is wrong). Only the part after the first `node_modules/` is
 * used, and it is looked up under each of `nodeModulesRoots`. A package that no
 * root holds is an error: a missing install must stop packaging, not shrink the notices.
 */
export function packageDirsFromSourceMap(map, nodeModulesRoots) {
  const out = new Set();
  const missing = new Set();
  for (const source of map?.sources ?? []) {
    const s = slash(source);
    const pkgPath = packageDirFromPath(s);
    if (!pkgPath) continue;
    const suffix = pkgPath.slice(pkgPath.indexOf("node_modules/") + "node_modules/".length);
    const root = nodeModulesRoots.find((r) => existsSync(join(r, suffix, "package.json")));
    if (root) out.add(slash(join(root, suffix)));
    else missing.add(suffix);
  }
  if (missing.size > 0) {
    throw new Error(`source map names packages that are not installed: ${[...missing].sort().join(", ")}`);
  }
  return [...out];
}

function declaredLicense(pkg) {
  const l = pkg.license;
  if (typeof l === "string" && l.trim()) return l.trim();
  if (l && typeof l === "object" && typeof l.type === "string") return l.type;
  if (Array.isArray(pkg.licenses)) {
    const types = pkg.licenses.map((x) => (typeof x === "string" ? x : x?.type)).filter(Boolean);
    if (types.length === 1) return types[0];
    if (types.length > 1) return `(${types.join(" OR ")})`;
  }
  return undefined;
}

const LICENSE_FILE = /^(licen[sc]e|copying)([._-].*)?$/i;
const NOTICE_FILE = /^notice([._-].*)?$/i;

function readTexts(dir, pattern) {
  return readdirSync(dir)
    .filter((f) => pattern.test(f) && !/\.(js|mjs|cjs|ts|json)$/i.test(f))
    .sort()
    .map((f) => readFileSync(join(dir, f), "utf8").replace(/\r\n/g, "\n").trim())
    .filter(Boolean);
}

/**
 * License record for one installed package dir.
 * `overrides` maps a package name to { license, text, reason } for a package
 * whose own metadata is missing and whose upstream license was confirmed by hand.
 * An unresolvable package gets `unresolved: <reason>` rather than a throw, so the
 * caller can list every offender at once.
 */
export function readPackageLicense(dir, overrides = {}) {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const base = { name: pkg.name, version: pkg.version ?? "0.0.0", dir };
  const override = overrides[pkg.name];
  if (override) {
    if (!override.license || !override.text || !override.reason) {
      return { ...base, unresolved: "override needs license, text and reason" };
    }
    return { ...base, license: override.license, text: override.text.trim(), reason: override.reason };
  }
  const license = declaredLicense(pkg);
  if (!license) return { ...base, unresolved: "no license declared in package.json" };
  const texts = readTexts(dir, LICENSE_FILE);
  if (texts.length === 0) {
    const template = templateFor(license);
    if (!template) return { ...base, license, unresolved: `no license text file in the package (declares ${license})` };
    const holder = authorName(pkg) ?? `the ${pkg.name} contributors`;
    return {
      ...base,
      license,
      text: template(`Copyright (c) ${holder}`),
      reason: "synthesized from the standard SPDX text (the package ships no license file)",
    };
  }
  const notices = readTexts(dir, NOTICE_FILE);
  return { ...base, license, text: [...texts, ...notices].join("\n\n") };
}

function resolveFrom(name, fromDir) {
  let d = fromDir;
  for (;;) {
    const candidate = join(d, "node_modules", ...name.split("/"));
    if (existsSync(join(candidate, "package.json"))) return realpathSync(candidate);
    const up = dirname(d);
    if (up === d) return null;
    d = up;
  }
}

/**
 * Production closure of the package at `rootDir`: `dependencies` and
 * `optionalDependencies`, resolved with Node's nearest-node_modules rule.
 * A missing required dependency throws; a missing optional one is skipped
 * (it is not installed on this platform, so it is not in the artifact).
 */
export function productionClosure(rootDir) {
  const seen = new Map();
  const visited = new Set();
  const queue = [{ dir: rootDir, isRoot: true }];
  while (queue.length > 0) {
    const { dir, isRoot } = queue.shift();
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    // A workspace package (first-party, outside node_modules) is walked for its
    // dependencies but is not itself a third-party notice.
    if (!isRoot && slash(dir).includes("/node_modules/")) seen.set(dir, true);
    const edges = [
      ...Object.keys(pkg.dependencies ?? {}).map((n) => [n, true]),
      ...Object.keys(pkg.optionalDependencies ?? {}).map((n) => [n, false]),
    ];
    for (const [name, required] of edges) {
      const found = resolveFrom(name, dir);
      if (!found) {
        if (required) throw new Error(`required dependency "${name}" of ${pkg.name ?? dir} is not installed under ${dir}`);
        continue;
      }
      if (!seen.has(found) && !visited.has(found)) {
        visited.add(found);
        queue.push({ dir: found, isRoot: false });
      }
    }
  }
  return [...seen.keys()];
}

const readStatic = (name) => readFileSync(join(NOTICES_DIR, name), "utf8").replace(/\r\n/g, "\n").trim();

/** Sections that are not npm packages: the engine's own license and its runtime. */
export const STATIC_SECTIONS = [
  {
    id: "opencode",
    title: "opencode (the engine)",
    body: [
      "The extension ships a compiled engine binary at `vendor/opencode/<platform>/opencode`.",
      "It is built at package time from the public upstream project",
      "[anomalyco/opencode](https://github.com/anomalyco/opencode) (also known as sst/opencode)",
      "at a pinned tag, with the Amicode overlay applied on top. The overlay is committed under",
      "`packages/app-bundle/overlay` in [harmoniqs/amicode](https://github.com/harmoniqs/amicode).",
      "The engine is not built from `harmoniqs/opencode`, which is public and deprecated.",
      "opencode is distributed under the MIT License. The MIT License requires this notice to accompany all copies.",
      "",
      "~~~~",
      readStatic("opencode-LICENSE.txt"),
      "~~~~",
    ].join("\n"),
  },
  {
    id: "bun",
    title: "Bun runtime (embedded in the engine binary)",
    body: [
      "The engine binary is a Bun-compiled executable. It embeds the Bun runtime.",
      "The text below is the license file that Bun publishes",
      "([oven-sh/bun](https://github.com/oven-sh/bun), `LICENSE.md`).",
      "It covers Bun itself and the libraries Bun links statically.",
      "",
      "~~~~",
      readStatic("bun-LICENSE.md"),
      "~~~~",
    ].join("\n"),
  },
  {
    id: "javascriptcore",
    title: "JavaScriptCore and WebKit (LGPL-2)",
    body: [
      "Bun statically links JavaScriptCore and parts of WebKit. Those parts are licensed under the LGPL-2.",
      "The LGPL-2 lets you modify them and relink the application.",
      "",
      "Corresponding source for the patched WebKit that Bun uses:",
      "<https://github.com/oven-sh/webkit>. Source for Bun itself: <https://github.com/oven-sh/bun>.",
      "Bun's own relink instructions are in the Bun section above.",
      "To get these sources or an object-format copy of the engine from Harmoniqs, open an issue at",
      "<https://github.com/harmoniqs/amicode/issues>.",
    ].join("\n"),
  },
];

const HEADER = [
  "# Third-party licenses",
  "",
  "This file is generated at package time by `scripts/generate_notices.mjs`.",
  "Do not edit it by hand. It lists the software that this extension ships or embeds,",
  "with the copyright and license notices that those licenses require.",
  "",
].join("\n");

/**
 * Render the notices file.
 * `bundles`: [{ label, dirs }] — every shipped artifact and its package dirs.
 * `overrides`: see readPackageLicense.
 * Returns { markdown, unresolved: [{ name, version, bundle, reason }], count }.
 */
export function buildNotices({ bundles, overrides = {} }) {
  const byKey = new Map();
  const unresolved = [];
  for (const { label, dirs } of bundles) {
    for (const dir of dirs) {
      const rec = readPackageLicense(dir, overrides);
      const key = `${rec.name}@${rec.version}`;
      if (rec.unresolved) {
        if (!unresolved.some((u) => u.name === rec.name && u.version === rec.version)) {
          unresolved.push({ name: rec.name, version: rec.version, bundle: label, reason: rec.unresolved });
        }
        continue;
      }
      const entry = byKey.get(key) ?? { rec, labels: new Set() };
      entry.labels.add(label);
      byKey.set(key, entry);
    }
  }
  const parts = [HEADER];
  for (const s of STATIC_SECTIONS) parts.push(`## ${s.title}\n\n${s.body}\n`);
  if (byKey.size > 0) parts.push("# npm packages\n");
  for (const key of [...byKey.keys()].sort()) {
    const { rec, labels } = byKey.get(key);
    parts.push(
      [
        `## ${key}`,
        "",
        `License: ${rec.license}`,
        `Shipped in: ${[...labels].join(", ")}`,
        ...(rec.reason ? [`License source: ${rec.reason}`] : []),
        "",
        "~~~~",
        rec.text,
        "~~~~",
        "",
      ].join("\n"),
    );
  }
  unresolved.sort((a, b) => a.name.localeCompare(b.name));
  return { markdown: parts.join("\n"), unresolved, count: byKey.size };
}
