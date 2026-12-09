// #2012 — "updater adopt REFUSED (1.19.5): ENOTEMPTY: directory not empty, rename
// '.../.stage-...' -> '.../versions/1.19.5'".
//
// Two activations (two windows, or the boot race) adopt the same release at once.
// Each extracts into its own .stage-* dir. The first renames its stage onto
// versions/<v>; the second then renames onto a NON-EMPTY directory and fails. The
// version is installed and works, so the refusal is noise at best. At worst the
// old code deleted versions/<v> before staging, which is the directory `current`
// points at, so a window that spawned the engine during that time found no binary.
//
// A tar.gz asset is used (no `zip` needed); extraction and the swap run for real.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { adoptRelease, currentVersion, type FetchLike, type ReleaseCandidate } from "../src/opencode_updater";

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

let work: string;
let root: string;
const log = {
  lines: [] as string[],
  appendLine(l: string) {
    this.lines.push(l);
  },
};

beforeEach(() => {
  work = mkdtempSync(join(tmpdir(), "updater-race-"));
  root = join(work, "canonical");
  mkdirSync(root, { recursive: true });
  log.lines = [];
});
afterEach(() => rmSync(work, { recursive: true, force: true }));

const script = (version: string): string =>
  `#!/bin/sh\nif [ "$1" = "--version" ]; then echo "${version}"; exit 0; fi\nexit 1\n`;

function fakeRelease(version: string): { candidate: ReleaseCandidate; bytes: Buffer } {
  const dir = join(work, `build-${version}`);
  mkdirSync(join(dir, "opencode-linux-x64"), { recursive: true });
  const bin = join(dir, "opencode-linux-x64", "opencode");
  writeFileSync(bin, script(version));
  chmodSync(bin, 0o755);
  const archive = join(work, `opencode-${version}.tar.gz`);
  execFileSync("tar", ["-czf", archive, "-C", dir, "opencode-linux-x64"]);
  const bytes = Buffer.from(execFileSync("cat", [archive]));
  return {
    candidate: {
      version,
      tag: `v${version}`,
      assetName: "opencode-linux-x64.tar.gz",
      assetUrl: `https://example.invalid/opencode-${version}.tar.gz`,
      digest: `sha256:${sha256(bytes)}`,
    },
    bytes,
  };
}

const fetchFor =
  (rel: { candidate: ReleaseCandidate; bytes: Buffer }): FetchLike =>
  async () => ({
    ok: true,
    status: 200,
    arrayBuffer: async () => rel.bytes.buffer.slice(rel.bytes.byteOffset, rel.bytes.byteOffset + rel.bytes.length),
  });

const reportsVersion = (bin: string, version: string): boolean => {
  const r = spawnSync(bin, ["--version"], { encoding: "utf8" });
  return r.status === 0 && r.stdout.includes(version);
};

const stageDirs = (): string[] => readdirSync(join(root, "versions")).filter((n) => n.startsWith(".stage-"));

describe("adoptRelease — the same version adopted twice at once (#2012)", () => {
  it("both adopters succeed and the version works; neither is refused with ENOTEMPTY", async () => {
    const rel = fakeRelease("1.19.5");
    // Both adopters reach the boot probe before either goes on: the stages overlap.
    let arrived = 0;
    let release!: () => void;
    const both = new Promise<void>((r) => (release = r));
    const probeBoot = async () => {
      arrived++;
      if (arrived === 2) release();
      await both;
    };
    const run = () => adoptRelease({ candidate: rel.candidate, root, fetchImpl: fetchFor(rel), log, probeBoot });

    const [a, b] = await Promise.all([run(), run()]);

    expect(a.error, a.error).toBeUndefined();
    expect(b.error, b.error).toBeUndefined();
    expect(a.ok && b.ok).toBe(true);
    expect(currentVersion(root)).toBe("1.19.5");
    expect(reportsVersion(join(root, "current", "opencode"), "1.19.5")).toBe(true);
    expect(stageDirs()).toEqual([]);
    expect(log.lines.join("\n")).not.toMatch(/ENOTEMPTY/);
  });

  it("keeps a working version dir that another adopter created while the gate ran", async () => {
    const rel = fakeRelease("1.19.5");
    const probeBoot = async () => {
      // the other adopter lands first
      const dir = join(root, "versions", "1.19.5");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "opencode"), script("1.19.5"));
      chmodSync(join(dir, "opencode"), 0o755);
    };
    const r = await adoptRelease({ candidate: rel.candidate, root, fetchImpl: fetchFor(rel), log, probeBoot });
    expect(r.error, r.error).toBeUndefined();
    expect(r.ok).toBe(true);
    expect(currentVersion(root)).toBe("1.19.5");
    expect(stageDirs()).toEqual([]);
  });

  it("replaces a damaged version dir that appeared while the gate ran", async () => {
    const rel = fakeRelease("1.19.5");
    const probeBoot = async () => {
      const dir = join(root, "versions", "1.19.5");
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "opencode"), "not a binary"); // does not run
      writeFileSync(join(dir, "leftover.txt"), "x");
    };
    const r = await adoptRelease({ candidate: rel.candidate, root, fetchImpl: fetchFor(rel), log, probeBoot });
    expect(r.error, r.error).toBeUndefined();
    expect(r.ok).toBe(true);
    expect(reportsVersion(join(root, "current", "opencode"), "1.19.5")).toBe(true);
    expect(existsSync(join(root, "versions", "1.19.5", "leftover.txt"))).toBe(false);
  });
});

describe("adoptRelease — re-adopting the live version (#2012)", () => {
  it("does not delete the directory `current` points at while it stages", async () => {
    const rel = fakeRelease("1.19.5");
    const first = await adoptRelease({ candidate: rel.candidate, root, fetchImpl: fetchFor(rel), log, probeBoot: async () => undefined });
    expect(first.ok).toBe(true);

    let liveDuringGate: boolean | undefined;
    const probeBoot = async () => {
      // a window that starts the engine right now still finds its binary
      liveDuringGate = reportsVersion(join(root, "current", "opencode"), "1.19.5");
    };
    const second = await adoptRelease({ candidate: rel.candidate, root, fetchImpl: fetchFor(rel), log, probeBoot });
    expect(second.ok).toBe(true);
    expect(liveDuringGate).toBe(true);
    expect(currentVersion(root)).toBe("1.19.5");
  });
});
