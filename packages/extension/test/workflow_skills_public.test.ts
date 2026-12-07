// workflow_skills_public.test.ts — the public workflow skill surface (#807,
// spec-20260905-063000 D2; merged per #1732, spec-20261008-054129 D1): the
// five dev-workflow skills live as in-repo canonical copies under
// packages/extension/skills/ with `surface: public` — and the develop mode's
// protocol skill is MERGED into `develop` (one skill per mode, mirroring
// `research`; the former `autodev` id read-resolves to it). The merge
// supersedes the three-mode rename's id-retention clause: the split shape
// this file previously pinned (protocol `autodev` + walk `develop`
// cross-deferring) is replaced by the single-skill shape. This file pins:
//
//   - the merged `develop` skill's PROTOCOL half: entry points, the loop
//     bound to the dev pack's phases/gates, ledger discipline, handoffs
//     (with the mid-session switch's pending status stated honestly —
//     parameterized on D5 state per the spec: the assertion flips when
//     slice 5 lands), and honest degradation naming what is missing;
//   - the merged `develop` skill's WALK half: the top-session-only invariant
//     with its preflight abort, branch/PR topology, merge strategy, and the
//     engine-neutral role binding;
//   - the read-resolve note (the merged skill names its former id) and
//     self-containment (no external protocol skill to defer to);
//   - the #809 content lens, mechanically: none of the five skills carries a
//     blocklisted proprietary string (the naming fixture of record) or an
//     internal-machine path shape (the per-line usage-vs-internals boundary
//     test's regression guard — the pass itself is recorded in the PR notes).
// The revision-selection matrix lives in package_skills.test.ts; the
// director-core generated-region parity in mode_cards/mode_registry tests.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const EXT = join(HERE, "..");
const SKILLS = join(EXT, "skills");
const MODES = join(EXT, "modes");

const FIVE = [
  "director-core",
  "develop",
  "implement-issue",
  "write-an-issue",
  "break-into-subissues",
] as const;

const skillText = (name: string): string =>
  readFileSync(join(SKILLS, name, "SKILL.md"), "utf8");

// ── the merged develop skill: the develop mode's protocol AND issue-DAG walk
//    in one skill, mirroring research (#1732, spec D1) ──────────────────────

describe("the merged develop skill — the mode protocol half (#1732, mirrors research)", () => {
  const develop = skillText("develop");
  const research = skillText("research");

  it("carries the entry points (the agent card, the /develop invocation, the skill itself, kickoff-prompt lines)", () => {
    expect(develop).toMatch(/## Develop|entry points/i);
    expect(develop).toMatch(/Entry points/i);
    expect(develop).toMatch(/agent card/i);
    expect(develop).toMatch(/kickoff/i);
    expect(develop).toContain("/develop"); // the walk's invocation surface
    expect(research).toMatch(/Entry points/i); // the mirror's shape — guard against drifting the mirror
  });

  it("binds the loop to the dev pack's phases and gates (read from the landed registry's bundle, not prose)", () => {
    const pack = readFileSync(join(MODES, "develop", "pack.toml"), "utf8");
    for (const phase of ["decompose", "implement", "integrate"]) {
      expect(pack, `the shipped pack carries the ${phase} phase`).toMatch(new RegExp(`^name = "${phase}"`, "m"));
      expect(develop, `the skill binds the ${phase} phase`).toContain(phase);
    }
    for (const gate of ["dev-gate", "blocked-by-clearance", "tdd-red-green", "draft-pr-lifecycle", "review"]) {
      expect(pack, `the shipped pack carries the ${gate} gate`).toContain(gate);
      expect(develop, `the skill binds the ${gate} gate`).toContain(gate);
    }
    // the mode's manifest declares the merged skill among its protocol skills
    // — and no longer declares the absorbed id
    const manifest = readFileSync(join(MODES, "develop", "mode.toml"), "utf8");
    expect(manifest).toMatch(/"develop"/);
    expect(manifest).not.toMatch(/"autodev"/);
  });

  it("carries ledger discipline anchored on the ledger discovery rule the cards carry", () => {
    expect(develop).toMatch(/## The ledger/);
    expect(develop).toContain("sessions/session-<YYYYMMDD>-<slug>.md"); // the rule's path convention
    expect(develop).toMatch(/re-read.*ledger.*disk|disk.*ledger/i); // re-read-first discipline
    expect(develop).toContain("director-core"); // the canonical rule's owner
  });

  it("documents the handoff procedure BOTH directions, seeds named (D6: schema in D1, procedure here)", () => {
    expect(develop).toMatch(/## Handoffs/);
    expect(develop).toContain("issue"); // receives the issue seed (issue-seed schema)
    expect(develop).toContain("hypothesis"); // emits the hypothesis seed
    // the pack's handoff target is research — the skill's emit matches it
    const pack = readFileSync(join(MODES, "develop", "pack.toml"), "utf8");
    expect(pack).toMatch(/hypothesis_seed/);
    expect(pack).toMatch(/target = "research"/);
    expect(develop).toMatch(/research/);
  });

  it("the handoff section states the mid-session switch's pending status honestly — parameterized: the assertion flips when slice 5 lands", () => {
    // D5 state: the fork's mid-session posture switcher has NOT landed
    // (slice 5, opencode#297). Until it lands, the handoff section must SAY so
    // (the F14 cleanup replaced the dangling "PENDING-D5" marker with plain
    // honest text). When it lands, this constant flips to true, the pending
    // text leaves the skill (a revision bump), and this assertion then
    // DEMANDS its absence — the parameterized flip, never a deleted test.
    const D5_MID_SESSION_SWITCH_LANDED = false;
    const handoff = develop.slice(develop.indexOf("## Handoffs"));
    const pendingHonest = /not yet specified/.test(handoff);
    expect(pendingHonest).toBe(!D5_MID_SESSION_SWITCH_LANDED);
    // the safe path is named while pending (spawn/open on the seed), and the
    // ledger-survives claim holds either way
    expect(handoff).toMatch(/spawn|open/i);
    expect(handoff).toMatch(/ledger/);
  });

  it("carries honest degradation text naming what is missing on a BUILD-with-missing-pieces (H3: degraded_staging_is_honest, the skill half)", () => {
    expect(develop).toMatch(/## Honest degradation/);
    const section = develop.slice(develop.indexOf("## Honest degradation"));
    // names the ABSENT SKILL COPIES case: zero dev skills staged + say so
    expect(section).toMatch(/Absent skill copies|skill index/i);
    for (const name of ["director-core", "develop", "implement-issue", "write-an-issue", "break-into-subissues"]) {
      expect(section).toContain(name);
    }
    // names the ABSENT BUNDLE PARTS case (card / gate pack not staged)
    expect(section).toMatch(/Absent bundle parts/i);
    expect(section).toMatch(/gate pack|modes\/develop/i);
    expect(section).toMatch(/never pretend|do not fabricate|never a silent/i);
    // and the absent dispatch surface (the walk's own fallback)
    expect(section).toMatch(/Absent dispatch surface/i);
  });
});

describe("the merged develop skill — the issue-DAG walk half (#1732)", () => {
  const develop = skillText("develop");

  it("carries the top-session-only invariant with its preflight abort (the walk never runs as a dispatched subagent)", () => {
    expect(develop).toMatch(/TOP-SESSION-ONLY/);
    expect(develop).toMatch(/Top-session-only invariant/);
    expect(develop).toMatch(/subagent-of-subagent/);
    // the preflight abort is spelled out, not implied
    expect(develop).toMatch(/abort immediately/);
  });

  it("carries the branch/PR topology and the merge strategy (the walk's lifecycle mechanics)", () => {
    expect(develop).toMatch(/## The issue-DAG walk/);
    expect(develop).toMatch(/Branch \/ PR topology/);
    expect(develop).toContain("amico/issue-<n>-<slug>"); // one integration branch + one PR per unit
    expect(develop).toMatch(/no stacking/); // cross-unit blocked-by discipline
    expect(develop).toMatch(/Merge strategy/);
    expect(develop).toMatch(/DAG-topological order/); // leaves before dependents
    expect(develop).toMatch(/never force-merge/);
  });

  it("names the Engineer role engine-neutrally and the EXHAUSTED report as an open loop, never an outcome", () => {
    expect(develop).toMatch(/Role binding \(engine-neutral\)/);
    expect(develop).toContain("implement-issue"); // the leaf the walk dispatches
    expect(develop).toMatch(/EXHAUSTED/);
    expect(develop).toMatch(/open loop/);
  });

  it("is self-contained for the mode — the read-resolve note names the former id, and no external protocol deferral remains", () => {
    // the merged skill names its former id (forward-only read-resolve)
    expect(develop).toMatch(/former `autodev`|ex-autodev/);
    // …and no longer defers the mode protocol to a separate skill
    expect(develop).not.toMatch(/defer.*autodev|autodev.*defer/i);
  });
});

// ── cast-death class (#1824, finding F33; carried over from #1975) ────────────
describe("the develop skill — cast-death class documented (#1824)", () => {
  const develop = skillText("develop");

  it("documents the empty-return class (cast death) under Role binding with artifact-verification + recast protocol", () => {
    const start = develop.indexOf("### Cast deaths");
    expect(start).toBeGreaterThan(develop.indexOf("### Role binding"));
    const end = develop.indexOf("\n### ", start + 1);
    const castDeaths = develop.slice(start, end === -1 ? undefined : end);
    // the class is named and tagged as an outcome-class, not a delivery
    expect(castDeaths).toMatch(/cast death/i);
    // the artifact-verification step: worktree artifacts, not the return value
    expect(castDeaths).toMatch(/worktree artifacts/i);
    // the protocol prescribes a recast of the same brief
    expect(castDeaths).toMatch(/recast the same brief/i);
    // the key insight: empty return carries no information about the brief
    expect(castDeaths).toMatch(/carries no information/i);
    expect(castDeaths).toMatch(/finding F33/);
  });
});

// ── the #809 content lens, mechanically (the pass is recorded in PR notes; ────
//    this is its regression guard — per-line usage-vs-internals boundary)

describe("content lens — the public workflow skills carry no proprietary or internal-machine content (#809 fold)", () => {
  // The naming fixture of record (protocol-blocklist.json — same tables
  // naming_records.test.ts pins): user-facing product names stay
  // open-protocol on the public surface.
  const BLOCKLIST = JSON.parse(readFileSync(join(EXT, "protocol-blocklist.json"), "utf8")) as {
    proprietary_strings: string[];
    banned_names: string[];
  };
  const PROPRIETARY_STRINGS = BLOCKLIST.proprietary_strings;
  const BANNED_NAMES = BLOCKLIST.banned_names;

  it("guards: the fixtures of record carry the real lists (an empty blocklist would make the lens vacuous)", () => {
    expect(PROPRIETARY_STRINGS.length).toBeGreaterThanOrEqual(5);
    expect(BANNED_NAMES.length).toBeGreaterThanOrEqual(2);
  });

  it("none of the five public skills carries a blocklisted proprietary string or banned name", () => {
    for (const name of FIVE) {
      const text = skillText(name).toLowerCase();
      for (const s of [...PROPRIETARY_STRINGS, ...BANNED_NAMES]) {
        expect(
          text.includes(s.toLowerCase()),
          `${name} must not contain "${s}" on the public surface`,
        ).toBe(false);
      }
    }
  });

  it("none of the five carries an internal-machine path shape (mount paths, fleet hosts, private repo paths)", () => {
    const INTERNAL_PATH_SHAPES = [
      "/home/", // absolute home paths (fleet hosts, user trees)
      "/users/", // macOS-style absolute home paths (the fleet's other half)
      "~/armonia", // the workspace's internal mount layout
      "~/.amico", // the tool's state tree (not just its vaults subpath)
      ".amico/vaults", // vault mount paths
      "armonissima", // the private team mount's name
      "repos/amico", // the private amico repo layout
    ];
    for (const name of FIVE) {
      const text = skillText(name).toLowerCase();
      for (const shape of INTERNAL_PATH_SHAPES) {
        expect(
          text.includes(shape.toLowerCase()),
          `${name} must not carry the internal path shape "${shape}"`,
        ).toBe(false);
      }
    }
  });

  it("no 'how to modify/extend' recipe or roadmap pointer survives the lens (authoring the skills goes through the repo, not the prose)", () => {
    const RECIPE_SHAPES = [
      /how to (modify|extend|edit) (this|the) skill/i,
      /migrating per (issue|amico)#\d+/i, // internal roadmap pointers
      /in-flight (migration|redesign)/i,
    ];
    for (const name of FIVE) {
      const text = skillText(name);
      for (const re of RECIPE_SHAPES) {
        expect(re.test(text), `${name} must not carry recipe/roadmap prose (${re})`).toBe(false);
      }
    }
  });
});

// ── #2144: the research loop writes a live campaign dashboard page ──────────

describe("the research skill carries the live campaign dashboard contract (#2144)", () => {
  const research = skillText("research");
  const card = readFileSync(join(MODES, "research", "card.md"), "utf8");

  it("names where the page lives, inside a Research Project and outside one", () => {
    expect(research).toMatch(/## The campaign dashboard/);
    expect(research).toContain("<project>/reports/dashboards/<ledger-stem>/index.html");
    expect(research).toContain("~/.amico/dashboards/<ledger-stem>/index.html");
  });

  it("names the required sections", () => {
    for (const section of ["Status line", "Needs you", "Loop table", "Key findings", "Plots"]) {
      expect(research, `dashboard section ${section}`).toContain(`**${section}**`);
    }
  });

  it("states the static-only rule Preview's sandbox enforces", () => {
    expect(research).toMatch(/no scripts/i);
    expect(research).toMatch(/no CDN/i);
    expect(research).toMatch(/meta refresh/i);
    expect(research).toMatch(/plots\//);
  });

  it("binds the rewrite to the record step and the one-time chat link", () => {
    expect(research).toMatch(/Rewrite the campaign dashboard/);
    expect(research).toMatch(/file:\/\//);
  });

  it("the mode card's record sentence points at the dashboard page, not a widget", () => {
    expect(card).toContain("the campaign dashboard page rewrite");
    expect(card).not.toContain("campaign dashboard widget refresh");
  });
});

// #1969 item 4: a cast that failed on transport (not on the slice) is resumed by
// its task_id before any re-cast — in both mode skills and both agent cards.
describe("transport-failed casts resume before they re-cast (#1969)", () => {
  const files = [
    ["develop skill", join(SKILLS, "develop", "SKILL.md")],
    ["research skill", join(SKILLS, "research", "SKILL.md")],
    ["develop card", join(MODES, "develop", "card.md")],
    ["research card", join(MODES, "research", "card.md")],
  ] as const;
  for (const [name, path] of files) {
    it(`the ${name} says to resume a transport failure by task_id before a re-cast`, () => {
      const text = readFileSync(path, "utf8");
      expect(text).toMatch(/transport/i);
      expect(text).toMatch(/task_id/);
      expect(text).toMatch(/before (any )?re-?cast/i);
    });
  }
  it("the legacy agents/ cards stay byte-identical to the mode cards", () => {
    for (const mode of ["develop", "research"]) {
      expect(readFileSync(join(EXT, "agents", `${mode}.md`), "utf8")).toBe(
        readFileSync(join(MODES, mode, "card.md"), "utf8"),
      );
    }
  });
});
