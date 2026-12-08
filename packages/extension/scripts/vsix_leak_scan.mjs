// #2095 — the VSIX leak gate. Computes the would-be VSIX file list with
// `vsce ls --no-dependencies` (the same file selection `vsce package` applies
// in .github/workflows/release.yml — .vscodeignore included) and fails on:
//
//   - any `*.map`                      (source maps are the first thing a
//                                       reverse-engineering agent reads; the
//                                       `!bin/**` re-include once let
//                                       bin/**/*.map back in)
//   - agents/.seed-provenance.json     (machine-provenance records: dev-only,
//   - agents/.deploy-receipt.json       read from the dev checkout, never from
//                                       the installed extension)
//   - a `skills/*/SKILL.md` whose surface is not `public`           (#2112:
//                                       entitled content is served, never shipped)
//   - a shipped TEXT file containing ANY absolute home-directory path or ANY
//     user@host stamp (#2112, generic: not a list of known names), or a
//     developer-machine string (MACHINE_STRINGS below), unless that exact occurrence is named in
//     scripts/vsix_leak_allowlist.txt — the visible-debt list, one line per
//     occurrence. Binary files (NUL in the first 8 KiB) are not scanned.
//
// Usage: node scripts/vsix_leak_scan.mjs [--ext-dir <packages/extension>] [--vsix <file.vsix>]
// Exit 0 clean, 1 on any violation (each printed with its file + line).
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PKG_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ALLOWLIST = join(PKG_ROOT, "scripts", "vsix_leak_allowlist.txt");

// "vault-aaron" is a personal vault name (a regression guard for the sessions
// default fixed in #2095); '"armonissima"' (quoted, i.e. a code literal) is the
// hardcoded company-vault name — tracked debt, every occurrence allowlisted.
export const MACHINE_STRINGS = ["/home/aaron", "/Users/aaron", "erlich", "vault-aaron", '"armonissima"'];
export const FORBIDDEN_FILES = ["agents/.seed-provenance.json", "agents/.deploy-receipt.json"];

// #2112 — GENERIC rules. The fixed list above names one developer's paths; a
// reverse-engineering agent reads every other developer's just as easily. So the
// scan also fails on ANY absolute home-directory path and ANY user@host stamp.
//
// Home path: `/home/<name>/`, `/Users/<name>/`, `C:\Users\<name>\` or
// `C:/Users/<name>/`. A placeholder name (documentation, templates) is not a
// person, so it is exempt: see PLACEHOLDER_USERS.
const HOME_PATH_RE = /(?:\/home\/|\/Users\/|[A-Za-z]:[\\/]Users[\\/])([A-Za-z0-9._-]*[A-Za-z0-9][A-Za-z0-9._-]*)[\\/]/g; // the name needs a letter or digit: `/home/.../` is a placeholder
export const PLACEHOLDER_USERS = new Set(["user", "username", "you", "me", "name", "yourname", "example", "someone", "shared", "public", "default"]);

// user@host stamp: a bare host (`erlich`, `desktop-4f2`) or a local-network host
// (`macbook.local`). An e-mail address or a git remote has a real domain
// (`noreply@anthropic.com`, `git@github.com`) and does not match; an npm tag or a
// version (`typescript@latest`, `react@18.2.0`) is exempt by name. The stamp must be a
// whole token (start of line, space, quote, bracket or comma on both sides) and sit on
// an ordinary line: a minified bundle line is thousands of characters of identifiers
// and tables where `a@b` is noise, not a person (#2112: the built package is scanned).
export const MAX_STAMP_LINE = 1000;
const USER_AT_HOST_RE = /(?<=^|[\s"'`(\[<=:,])[A-Za-z_](?:[A-Za-z0-9._-]{0,30}[A-Za-z0-9_])?@([A-Za-z][A-Za-z0-9-]{1,62}(?:\.(?:local|lan|home|internal|localdomain))?)(?=$|[\s"'`)\]>,;])/g;
export const NPM_TAGS = new Set(["latest", "next", "beta", "alpha", "canary", "rc", "dev", "nightly", "stable", "lts", "main", "master"]);

/** Skill surfaces that never ship: the in-repo library is `public` only (#2112,
 *  ADR-0011 amendment 2026-12). `entitled` content is served, not shipped;
 *  `internal` content lives in the vault. */
export const SHIPPED_SKILL_SURFACES = new Set(["public"]);

/** A `skills/<name>/SKILL.md` whose frontmatter surface is not `public`. */
export function skillSurfaceViolation(file, content) {
  if (!/^skills\/[^/]+\/SKILL\.md$/.test(file)) return undefined;
  const lines = content.replace(/\r\n/g, "\n").split("\n");
  if (lines[0]?.trim() !== "---") return undefined;
  const end = lines.indexOf("---", 1);
  if (end < 0) return undefined;
  for (const l of lines.slice(1, end)) {
    const m = l.match(/^surface:\s*(\S+)\s*$/);
    if (m && !SHIPPED_SKILL_SURFACES.has(m[1])) return { file, kind: "non-public-skill" };
  }
  return undefined;
}

/** Does `text` contain the named machine string? A name that starts or ends with a
 *  letter, digit or underscore matches as a WHOLE WORD: `erlich` is a host name,
 *  but it is also a substring of ordinary German words in the bundled language
 *  files (#2112 — the built package is scanned now). A name that starts or ends
 *  with punctuation (`"armonissima"`, `/home/aaron`'s slash) keeps plain matching
 *  on that side. */
function hasNamed(text, name) {
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const head = /^[A-Za-z0-9_]/.test(name) ? "(?<![A-Za-z0-9_])" : "";
  const tail = /[A-Za-z0-9_]$/.test(name) ? "(?![A-Za-z0-9_])" : "";
  return new RegExp(head + esc + tail).test(text);
}

/** Generic hits on one line: [{ kind, match }]. */
function genericHits(text) {
  const out = [];
  for (const m of text.matchAll(HOME_PATH_RE)) {
    if (!PLACEHOLDER_USERS.has(m[1].toLowerCase())) out.push({ kind: "home-path", match: m[0] });
  }
  if (text.length <= MAX_STAMP_LINE) for (const m of text.matchAll(USER_AT_HOST_RE)) {
    if (!NPM_TAGS.has(m[1].toLowerCase())) out.push({ kind: "user-at-host", match: m[0] });
  }
  return out;
}

/** The would-be VSIX file list, relative to extDir (vsce's own selection).
 *  `ignoreFile` swaps in an alternative .vscodeignore (the gate's own test
 *  uses it to replay the pre-#2095 `!bin/**` rule and prove detection). */
export function listShippedFiles(extDir = PKG_ROOT, ignoreFile) {
  const vsce = join(dirname(createRequire(resolve(extDir, "package.json")).resolve("@vscode/vsce/package.json")), "vsce");
  const out = execFileSync(process.execPath, [vsce, "ls", "--no-dependencies", ...(ignoreFile ? ["--ignoreFile", ignoreFile] : [])], { cwd: extDir, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return out.split("\n").map((l) => l.trim()).filter((l) => l !== "");
}

/** Allowlist lines: `<shipped path> | <exact line substring>  # reason`. */
export function parseAllowlist(text) {
  return text
    .split("\n")
    .map((l) => l.replace(/\s+#.*$/, "").trim())
    .filter((l) => l !== "" && !l.startsWith("#"))
    .map((l) => {
      const i = l.indexOf(" | ");
      if (i < 0) throw new Error(`malformed allowlist line (want "<path> | <needle>"): ${l}`);
      return { file: l.slice(0, i).trim(), needle: l.slice(i + 3).trim() };
    });
}

/** Machine-string hits in one file's text, minus allowlisted occurrences. */
export function scanContent(file, content, allow = []) {
  const needles = allow.filter((a) => a.file === file).map((a) => a.needle);
  return content.split("\n").flatMap((text, i) => {
    if (needles.some((n) => text.includes(n))) return [];
    const named = MACHINE_STRINGS.filter((m) => hasNamed(text, m));
    // A generic hit that overlaps a named machine string is the same finding.
    const generic = genericHits(text).filter((g) => !named.some((m) => g.match.includes(m) || m.includes(g.match)));
    return [
      ...named.map((match) => ({ file, kind: "machine-string", match, line: i + 1, text: text.trim().slice(0, 200) })),
      ...generic.map((g) => ({ file, kind: g.kind, match: g.match, line: i + 1, text: text.trim().slice(0, 200) })),
    ];
  });
}

/** Full gate: list + path rules + content rules. */
export function scanShipped(extDir = PKG_ROOT, opts = {}) {
  const files = listShippedFiles(extDir, opts.ignoreFile);
  const allowlistPath = opts.allowlistPath ?? ALLOWLIST;
  const allow = existsSync(allowlistPath) ? parseAllowlist(readFileSync(allowlistPath, "utf8")) : [];
  const pathViolations = [
    ...files.filter((f) => f.endsWith(".map")).map((file) => ({ file, kind: "source-map" })),
    ...files.filter((f) => FORBIDDEN_FILES.includes(f)).map((file) => ({ file, kind: "provenance-record" })),
  ];
  const contentViolations = files.flatMap((file) => {
    const abs = join(extDir, file);
    if (!existsSync(abs) || !statSync(abs).isFile()) return [];
    const buf = readFileSync(abs);
    if (buf.subarray(0, 8192).includes(0)) return [];
    const text = buf.toString("utf8");
    const skill = skillSurfaceViolation(file, text);
    return [...(skill ? [skill] : []), ...scanContent(file, text, allow)];
  });
  return { files, violations: [...pathViolations, ...contentViolations] };
}

/** #2112 — the same rules over the BUILT package. `entries` are the files inside
 *  the .vsix (`name` relative to the zip root, e.g. `extension/bin/dist/amico.js`;
 *  `buf` the bytes). The `extension/` prefix is stripped so paths match the
 *  allowlist and the source-tree scan. Binary entries (NUL in the first 8 KiB) are
 *  not scanned. The source-tree scan cannot see the bundles `vsce package` adds
 *  after the build; this one can. */
export function scanVsixEntries(entries, allow = []) {
  const violations = [];
  for (const { name, buf } of entries) {
    const file = name.replace(/^extension\//, "");
    if (file.endsWith(".map")) violations.push({ file, kind: "source-map" });
    if (FORBIDDEN_FILES.includes(file)) violations.push({ file, kind: "provenance-record" });
    if (buf.subarray(0, 8192).includes(0)) continue;
    const text = buf.toString("utf8");
    const skill = skillSurfaceViolation(file, text);
    if (skill) violations.push(skill);
    violations.push(...scanContent(file, text, allow));
  }
  return violations;
}

/** Extract a .vsix with `unzip` into a fresh temp dir and scan every file in it
 *  (scanVsixEntries). Extracting (not `unzip -p <name>`) keeps names such as
 *  `[Content_Types].xml` from being read as glob patterns. */
export function scanVsix(vsixPath, opts = {}) {
  const tmp = mkdtempSync(join(tmpdir(), "vsix-leak-"));
  try {
    execFileSync("unzip", ["-q", "-o", vsixPath, "-d", tmp], { maxBuffer: 64 * 1024 * 1024 });
    const names = [];
    const walk = (rel) => {
      for (const ent of readdirSync(join(tmp, rel), { withFileTypes: true })) {
        const next = rel === "" ? ent.name : `${rel}/${ent.name}`;
        if (ent.isDirectory()) walk(next);
        else if (ent.isFile()) names.push(next);
      }
    };
    walk("");
    const allowlistPath = opts.allowlistPath ?? ALLOWLIST;
    const allow = existsSync(allowlistPath) ? parseAllowlist(readFileSync(allowlistPath, "utf8")) : [];
    const entries = names.map((name) => ({ name, buf: readFileSync(join(tmp, name)) }));
    return { files: names, violations: scanVsixEntries(entries, allow) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf("--ext-dir");
  const v = process.argv.indexOf("--vsix");
  const result = v > 0 ? scanVsix(process.argv[v + 1]) : scanShipped(i > 0 ? process.argv[i + 1] : PKG_ROOT);
  for (const v of result.violations) console.error(`LEAK ${v.kind}: ${v.file}${v.line ? `:${v.line} [${v.match}] ${v.text}` : ""}`);
  console.log(`vsix leak scan: ${result.files.length} files, ${result.violations.length} violation(s)`);
  process.exit(result.violations.length === 0 ? 0 : 1);
}
