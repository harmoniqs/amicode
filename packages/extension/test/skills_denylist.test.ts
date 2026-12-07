// #2147: the amicode repository is PUBLIC, so the in-repo skill library is
// world-readable. Skills for private packages live in the team vault, not here,
// and no public skill may name a private package. `lint:skills` enforces the
// second half with a denylist (one file, configurable, fixture-tested).
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EXT_ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(EXT_ROOT, "scripts", "lint-skills.mjs");
const REAL_SKILLS = join(EXT_ROOT, "skills");
const KNOWN_FILE = join(EXT_ROOT, "scripts", "lint-skills-known.txt");
const DENYLIST_FILE = join(EXT_ROOT, "scripts", "lint-skills-denylist.txt");

function run(args: string[]) {
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8" });
}

function makeSkill(dir: string, name: string, body: string) {
  const skillDir = join(dir, name);
  mkdirSync(skillDir, { recursive: true });
  writeFileSync(
    join(skillDir, "SKILL.md"),
    `---\nname: ${name}\ndescription: test skill\nsurface: public\n---\n\n${body}\n`,
  );
}

function fixtureDir(): string {
  return mkdtempSync(join(tmpdir(), "skills-denylist-"));
}

describe("lint:skills denylist rule (#2147)", () => {
  it("fails a skill that names a denylisted package, with file and line", () => {
    const dir = fixtureDir();
    makeSkill(dir, "leaky", "Line one.\nUse Piccolissimo for the fast path.");
    const r = run(["--dir", dir]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/leaky\/SKILL\.md:\d+: \[denylist\] error:/);
    expect(r.stdout).toContain("Piccolissimo");
  });

  it("matches the name in any case and with a .jl suffix", () => {
    const dir = fixtureDir();
    makeSkill(dir, "lower", "Run `using intonatissimo` first.");
    makeSkill(dir, "suffix", "See Strumento.jl for the board side.");
    const r = run(["--dir", dir]);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/lower\/SKILL\.md:\d+: \[denylist\]/);
    expect(r.stdout).toMatch(/suffix\/SKILL\.md:\d+: \[denylist\]/);
  });

  it("does not match a public package or a longer word", () => {
    const dir = fixtureDir();
    makeSkill(dir, "clean", "Use Piccolo, Intonato and Legato. A longer word such as telaiofoo is not the package name.");
    const r = run(["--dir", dir]);
    expect(r.stdout).not.toMatch(/\[denylist\]/);
  });

  it("reads a custom denylist from --denylist", () => {
    const dir = fixtureDir();
    makeSkill(dir, "custom", "This mentions Zorbulon once.");
    const list = join(fixtureDir(), "deny.txt");
    writeFileSync(list, "# comment\n\nZorbulon\n");
    const withList = run(["--dir", dir, "--denylist", list]);
    expect(withList.status).toBe(1);
    expect(withList.stdout).toMatch(/\[denylist\]/);
    // Without that file, Zorbulon is not on the default list.
    const without = run(["--dir", dir]);
    expect(without.stdout).not.toMatch(/\[denylist\]/);
  });

  it("exits 2 when --denylist names a missing file", () => {
    const dir = fixtureDir();
    makeSkill(dir, "any", "Body.");
    const r = run(["--dir", dir, "--denylist", join(dir, "nope.txt")]);
    expect(r.status).toBe(2);
  });

  it("the default denylist file lists the private packages", () => {
    expect(existsSync(DENYLIST_FILE)).toBe(true);
    const names = readFileSync(DENYLIST_FILE, "utf8")
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
      .map((l) => l.toLowerCase());
    for (const n of ["piccolissimo", "intonatissimo", "legatissimo", "altissimo", "strumento"]) {
      expect(names, n).toContain(n);
    }
  });
});

describe("the in-repo skill library names no private package (#2147)", () => {
  it("the two private-package skill directories are gone", () => {
    expect(existsSync(join(REAL_SKILLS, "piccolissimo"))).toBe(false);
    expect(existsSync(join(REAL_SKILLS, "intonatissimo"))).toBe(false);
  });

  it("lint:skills passes on the library with the default denylist", () => {
    const r = run(["--dir", REAL_SKILLS, "--known", KNOWN_FILE]);
    expect(r.stdout).not.toMatch(/\[denylist\]/);
    expect(r.status).toBe(0);
  });
});
