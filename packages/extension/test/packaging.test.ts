import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { scanVsix } from "../scripts/vsix_leak_scan.mjs";

const VSIX = join(__dirname, "..", "amicode.vsix");
const APP_BUNDLE_DIALOG = join(__dirname, "..", "..", "app-bundle", "overlay", "packages", "app", "src", "components", "dialog-connect-provider.tsx");
const APP_BUNDLE_EXTERNAL_LINK = join(__dirname, "..", "..", "app-bundle", "overlay", "packages", "app", "src", "components", "external-link.tsx");

describe("app-bundle OpenAI browser OAuth", () => {
  it("uses the host external-link bridge for automatic and manual browser authorization", () => {
    expect(readFileSync(APP_BUNDLE_DIALOG, "utf8")).toContain('selected.id === "chatgpt-browser"');
    expect(readFileSync(APP_BUNDLE_DIALOG, "utf8")).toContain("platform.openExternal(store.authorization!.url)");
    expect(readFileSync(APP_BUNDLE_EXTERNAL_LINK, "utf8")).toContain("platform.openExternal(local.href)");
  });
});

// #807 — the public workflow skill set (spec-20260905-063000 D2, the ADR-0011
// amendment's content-kind split: workflow-level public, package-proprietary
// gated). One list, three pins: they ship (REQUIRED above), their in-repo
// copies carry shipping frontmatter (the leak guard below), and the
// proprietary `*-dev` set stays absent everywhere.
const PUBLIC_WORKFLOW_SKILLS = [
  "director-core",
  "develop",
  "implement-issue",
  "write-an-issue",
  "break-into-subissues",
  "develop",
  // #820 — the dual-lens SOTA survey skill (living-sota D1): public with the
  // same shipping discipline; a dropped copy = the loops' external-currency
  // survey never stages.
  "sota-review",
] as const;

const REQUIRED = [
  // EVERY bin the CLI package declares ships as launcher + dist bundle (#161 —
  // amico-pasqal was declared but unstaged; cli_gate.test.ts asserts behavior,
  // this list pins vsix presence). #1667: the amico-run bin is deleted — the
  // staging is bin-map-driven, so its launcher + dist drop out of the set too.
  "extension/bin/dist/amico.js",
  "extension/bin/launcher/amico",
  "extension/bin/dist/amico-pasqal.js",
  "extension/bin/launcher/amico-pasqal",
  // #399 — the GitHub App identity bins: amico-git-credential (map-declared)
  // and the gh PATH shim (a SHADOW bin — staged beyond the bin map precisely
  // so pnpm cannot link it into node_modules/.bin; that pin lives HERE).
  "extension/bin/dist/amico-git-credential.js",
  "extension/bin/launcher/amico-git-credential",
  "extension/bin/dist/gh.js",
  "extension/bin/launcher/gh",
  // #643 — the bin/-scoped module-type marker: the ESM CLI bundles sit under
  // the typeless VS Code extension manifest; without this file every packaged
  // invocation pays a MODULE_TYPELESS_PACKAGE_JSON reparse. Both refresh
  // paths write it (the extension build's staging AND the server-binary
  // upgrade's dist rebuild) — this pin is the packaged side of that contract.
  "extension/bin/package.json",
  // Pasqal connector assets — staged to <opsDir>/scripts/pasqal-connector at
  // activation (the Connections panel's default validator path, #161). Kept in
  // the vsix by explicit .vscodeignore negations against scripts/**.
  "extension/scripts/pasqal-connector/pasqal_validate.py",
  "extension/scripts/pasqal-connector/requirements.txt",
  "extension/THIRD_PARTY_LICENSES.md", // MIT notice for the vendored opencode binary — must ship (license compliance)
  "extension/readme.md", // marketplace detail-page body (vsce lowercases README.md) — a dropped README = blank listing page
  "extension/dist/app/index.html", // app shelf entry document — a missing bundle leaves installed users at the setup placeholder

  "extension/templates/solve_template.jl",
  "extension/templates/solve_template_hp.jl", // HP-mode vetted template (Piccolissimo) — mode-selected at prep time
  // spec C authoring assets — the tiered resolver + verification chain break
  // silently if any of these is dropped from the vsix.
  "extension/templates/registry.toml", // tier-1 template registry + support set + sandbox uuid map
  "extension/templates/skeleton_free.jl", // tier-3 free-authoring skeleton (contract + verify snapshot)
  "extension/exemplars/EXEMPLARS.toml", // tier-2 seed (build input)
  "extension/exemplars/index.json", // tier-2 index (the artifact amico-run reads)
  "extension/exemplars/rydberg-cz/script.jl", // the seeded exemplar script the index points at
  "extension/julia/verify_rollout.jl", // fixed re-rollout harness — the tier-3 trust anchor
  "extension/julia/Project.toml",
  "extension/julia/Manifest.toml",
  "extension/AGENTS.md",
  "extension/demo/run/run.toml",
  "extension/demo/run/FINISHED",
  "extension/demo/run/run.log", // inspector reads run.log for the demo's stats row; *.log-gitignored so easy to drop
  "extension/media/brand.css", // style variables (design-owned) — must ship, else an unstyled inspector
  "extension/media/layout.css", // layout selectors (design-owned) — must ship, else an unstyled inspector
  "extension/scores/pulse-designer/SCORE.md", // score #0 — the interview is data; a dropped repertoire = silent prose fallback
  "extension/scores/pulse-designer/templates/solve.jl", // score-local vetted template (lint requires it resolves)
  "extension/scores/memory/free-phase-objective-only.md",
  "extension/scores/entitlements.toml", // entitlement registry — gating breaks silently without it
  "extension/skills/amico-vault/SKILL.md", // the in-repo public skill library (post-amico-plugin) — a dropped skills/ = zero library skills for a Marketplace user
  // #807 — the PUBLIC workflow skill set (spec-20260905-063000 D2, ADR-0011
  // amendment: workflow public, package-proprietary gated). A dropped copy =
  // the 2026-09-03 missing-director-core incident on every Marketplace
  // machine: the develop card points at skills that never stage.
  "extension/skills/director-core/SKILL.md",
  "extension/skills/develop/SKILL.md",
  "extension/skills/implement-issue/SKILL.md",
  "extension/skills/write-an-issue/SKILL.md",
  "extension/skills/break-into-subissues/SKILL.md",
  "extension/skills/develop/SKILL.md",
  "extension/skills/sota-review/SKILL.md", // #820 — the public SOTA survey skill must ship (living-sota D1)
  // #804 — the mode registry: the bundles the activation stager deploys and
  // the doctor probes ship in the vsix; a dropped modes/ = zero staged
  // bundles on every Marketplace machine (packaging.test runs on the built
  // vsix — the pin fires in the package gate).
  "extension/modes/develop/mode.toml",
  "extension/modes/develop/pack.toml",
  "extension/modes/develop/card.md",
  "extension/modes/research/mode.toml",
  "extension/modes/research/pack.toml",
  "extension/modes/research/card.md",
  "extension/modes/release-index.toml",
  // amicode_* plugin (Bun-transpiled .ts, loaded by absolute path) — every sibling
  // is load-bearing: a dropped file silently reverts the session to vanilla opencode.
  "extension/opencode-plugin/amicode_tools.ts",
  "extension/opencode-plugin/amicode_context.ts", // live stack-state injection plugin (system.transform hook)
  "extension/opencode-plugin/stack_state.ts", // its sibling readers/builders (imported by amicode_context)
  "extension/opencode-plugin/mode_block.ts", // the Active-mode block (posture-aware injection, #808) — imported by amicode_context
  "extension/opencode-plugin/session_recap.ts", // the recent-sessions recap block — imported by amicode_context
  "extension/opencode-plugin/open_threads.ts", // the derived open-thread digest block (#1305) — imported by amicode_context
  "extension/opencode-plugin/session_spawn.ts", // the spawn policy + the unwrap idiom (imported by mode_block)
  "extension/opencode-plugin/entities.ts",
  "extension/opencode-plugin/problems.ts",
  "extension/opencode-plugin/hashes.ts",
  "extension/opencode-plugin/score_guard.ts",
  // SEAM 2 (#699): the regime priors module + its committed data file — a
  // dropped pair silently reverts every calibration recommendation to
  // ledger-only and kills the audit (F2's sensor).
  "extension/opencode-plugin/regime_priors.ts",
  "extension/opencode-plugin/regime_priors_table.json",
];

// Guards against a silently-dropped runtime asset (the β.2 .gitignore-fallback
// trap, generalized). Locally: inert without a built .vsix (run after
// `pnpm --filter amicode package`) so the fast suite stays green. In CI: the
// vsix-gate job (#45) sets AMICODE_REQUIRE_VSIX=1, under which the suite can
// NEVER self-skip — a missing .vsix is a hard failure there, closing the
// perennial "2 skip" false-green.
const REQUIRE_VSIX = process.env.AMICODE_REQUIRE_VSIX === "1";
describe.skipIf(!existsSync(VSIX) && !REQUIRE_VSIX)("packaged VSIX contains runtime assets", () => {
  // #2111 — the notices file is generated from the real closure, not hand-kept.
  it.skipIf(!existsSync(VSIX))("the packaged notices list bundled packages, Bun and the JavaScriptCore LGPL notice", () => {
    const notices = execFileSync("unzip", ["-p", VSIX, "extension/THIRD_PARTY_LICENSES.md"], { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
    expect(notices).toMatch(/^## \S+@\d.*$/m); // at least one npm package section
    expect(notices).toContain("JavaScriptCore");
    expect(notices).toContain("LGPL");
    expect(notices).toContain("https://github.com/oven-sh/bun");
    expect(notices).not.toMatch(/maintained privately/i);
  });

  // #2112 — the leak rules over the BUILT package: the source-tree scan cannot see the
  // bundles `vsce package` adds after the build. Skips cleanly when no .vsix exists.
  it.skipIf(!existsSync(VSIX))("the packaged VSIX passes the leak scan (no entitled skill, no home path, no user@host, no map)", () => {
    const { files, violations } = scanVsix(VSIX);
    expect(files.length, "the .vsix listed nothing").toBeGreaterThan(0);
    // One short line per (kind, file): a count and the first matches, so a failing run
    // lists every group instead of a truncated object dump.
    const groups = new Map<string, string[]>();
    for (const v of violations as Array<{ kind: string; file: string; match?: string }>) {
      const key = `${v.kind} ${v.file}`;
      groups.set(key, [...(groups.get(key) ?? []), v.match ?? ""]);
    }
    const summary = [...groups].map(([k, m]) => `${k} x${m.length} ${JSON.stringify(m.slice(0, 3))}`);
    expect(summary).toEqual([]);
  }, 240_000);
  it("the .vsix exists (hard requirement under AMICODE_REQUIRE_VSIX=1)", () => {
    expect(existsSync(VSIX), `no ${VSIX} — run: pnpm --filter amicode package`).toBe(true);
  });
  it("includes the amico CLI, template, julia project, AGENTS.md + a vendored opencode", () => {
    const listing = execFileSync("unzip", ["-Z1", VSIX], { encoding: "utf8" });
    for (const p of REQUIRED) expect(listing, `missing ${p}`).toContain(p);
    expect(/extension\/vendor\/opencode\/.+\/opencode/.test(listing), "missing vendored opencode").toBe(true);
  });
  it("contains the OpenAI browser OAuth bridge in the built app", () => {
    const listing = execFileSync("unzip", ["-Z1", VSIX], { encoding: "utf8" });
    const asset = listing.split("\n").find((path) => /extension\/dist\/app\/assets\/dialog-connect-provider-.+\.js$/.test(path));
    expect(asset, "missing built provider-connect asset").toBeDefined();
    const source = execFileSync("unzip", ["-p", VSIX, asset!], { encoding: "utf8" });
    expect(source).toContain("chatgpt-browser");
  });
  // The in-repo public skill library (packages/extension/skills/) is the ONLY
  // library root a Marketplace user has — if it's dropped, a published
  // extension silently ships with zero library skills. (Post-amico-plugin:
  // skills ship in-repo, not via fetch:skills -> vendor/skills-public.)
  it("ships the in-repo public skill library (extension/skills/)", () => {
    const listing = execFileSync("unzip", ["-Z1", VSIX], { encoding: "utf8" });
    expect(
      /extension\/skills\/.+\/SKILL\.md/.test(listing),
      "no shipped skill SKILL.md — skills/ was excluded from the vsix",
    ).toBe(true);
    // #807 — the five workflow skills + the develop mode-protocol skill are
    // PUBLIC with in-repo canonical copies (ADR-0011 amendment): each must
    // ship. The PROPRIETARY set must never appear in the artifact — the
    // package-proprietary skills (`*-dev`) stay vault-only, never ship.
    for (const name of PUBLIC_WORKFLOW_SKILLS) {
      expect(listing, `missing public workflow skill ${name}`).toContain(`extension/skills/${name}/SKILL.md`);
    }
    expect(listing, "a proprietary -dev skill must never ship").not.toMatch(
      /extension\/skills\/[^/]+-dev\//,
    );
  });
});

// Leak guard on the shipped skill library itself (ADR-0003 as amended by spec
// §A1 / ADR-0011, amicode#614 — re-homed from the vendored bundle to the in-repo
// dir). The public/private boundary is now the REPO boundary; these tests red if
// an internal-surfaced skill ever lands in the shipped library, at source rather
// than at extract. #2112: the shipped library admits ONE tier, public. Entitled
// content is served, never shipped (anything in the VSIX is public). Internal
// content lives in the vault. The entitled-tier machinery stays in the code and
// is pinned by fixture skills, not by shipped ones.
const SKILLS_DIR = join(__dirname, "..", "skills");
describe("in-repo skill library — repo-boundary leak guard (ADR-0003 as amended by ADR-0011)", () => {
  it("every shipped SKILL.md carries surface: public — the library never ships entitled or internal (AC4, #2112)", () => {
    const offenders: string[] = [];
    for (const name of readdirSync(SKILLS_DIR)) {
      const p = join(SKILLS_DIR, name, "SKILL.md");
      if (!existsSync(p)) continue;
      const m = readFileSync(p, "utf8").match(/^---\n([\s\S]*?)\n---/);
      const surface = m?.[1].match(/^surface:\s*(\S+)/m)?.[1];
      if (surface !== "public") offenders.push(`${name} (surface=${surface ?? "MISSING"})`);
    }
    expect(offenders, `non-shippable skills in the shipped library: ${offenders.join(", ")}`).toEqual([]);
  });
  it("the public workflow skills ARE the shipped set with revision-pinned frontmatter; the proprietary `-dev` set stays absent (AC5 → #807's policy of record)", () => {
    const names = readdirSync(SKILLS_DIR);
    // ADR-0011 amendment (2026-09-05, workflow-public / package-proprietary):
    // the five dev-workflow skills + develop are PUBLIC in-repo canonical
    // copies — the old "dev skills stay internal" pin is superseded by the
    // amended policy, and this test now pins the NEW boundary: the five +
    // develop present with shipping frontmatter (public + source + revision);
    // the package-proprietary set (`*-dev`) stays out of the shipped library
    // (vault-only, never ships).
    for (const name of PUBLIC_WORKFLOW_SKILLS) {
      expect(names, `public workflow skill ${name} must be in the shipped library`).toContain(name);
      const p = join(SKILLS_DIR, name, "SKILL.md");
      const m = readFileSync(p, "utf8").match(/^---\n([\s\S]*?)\n---/);
      const fm = m?.[1] ?? "";
      expect(fm, `${name}: surface: public`).toMatch(/^surface:\s*public\b/m);
      expect(fm, `${name}: source label (D2)`).toMatch(/^source:\s*\S/m);
      expect(fm, `${name}: revision (D2, monotonic integer ≥ 1)`).toMatch(/^revision:\s*[1-9]\d*\s*$/m);
    }
    // the proprietary set stays vault-only: no `-dev` (package-proprietary)
    // directory ever lands in the shipped library.
    expect(names.filter((n) => /-dev$/.test(n)), "no -dev skill in the shipped library").toEqual([]);
  });
});
