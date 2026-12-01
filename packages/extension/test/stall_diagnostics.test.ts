import { describe, it, expect } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectStallDiagnostics, formatStallDiagnostics, summarizeTree } from "./fixtures/stall_diagnostics";

// #2199 — when the engine cold-start warm-up stalls, the failure message must say
// what the engine was doing (processes, what it wrote into HOME, whether the
// package registry answers), not only that it was "listening".

describe("formatStallDiagnostics — the stall report", () => {
  it("names each section and keeps the evidence", () => {
    const out = formatStallDiagnostics({
      ps: "  101   1   02:00 opencode serve --port 5000\n  102 101   01:58 bun install",
      tree: "node_modules/ (3 entries)",
      registry: "registry.npmjs.org/-/ping: 200 in 85ms",
      sockets: "ESTAB 10.0.0.2:4000 1.2.3.4:443 users:((\"opencode\",pid=101,fd=9))",
    });
    expect(out).toContain("--- sockets ---");
    expect(out).toContain("pid=101");
    expect(out).toContain("--- processes ---");
    expect(out).toContain("bun install");
    expect(out).toContain("--- HOME contents ---");
    expect(out).toContain("node_modules/ (3 entries)");
    expect(out).toContain("--- registry probe ---");
    expect(out).toContain("200 in 85ms");
  });
  it("marks an unavailable section instead of dropping it", () => {
    const out = formatStallDiagnostics({ ps: "", tree: "", registry: "", sockets: "" });
    expect(out).toContain("(unavailable)");
  });
});

describe("summarizeTree — bounded view of what the engine wrote into HOME", () => {
  it("lists top-level names with entry counts and stays bounded", () => {
    const dir = mkdtempSync(join(tmpdir(), "stall-tree-"));
    try {
      mkdirSync(join(dir, ".cache", "pkg"), { recursive: true });
      writeFileSync(join(dir, ".cache", "pkg", "a.txt"), "x");
      writeFileSync(join(dir, "server.log"), "log");
      const out = summarizeTree(dir, { maxEntries: 50 });
      expect(out).toContain(".cache/");
      expect(out).toContain("server.log");
      for (let i = 0; i < 200; i++) writeFileSync(join(dir, `f${i}.txt`), "x");
      const bounded = summarizeTree(dir, { maxEntries: 10 });
      expect(bounded.split("\n").length).toBeLessThanOrEqual(12);
      expect(bounded).toContain("more");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("never throws on a missing directory", () => {
    expect(summarizeTree(join(tmpdir(), "does-not-exist-2199"), { maxEntries: 5 })).toContain("unreadable");
  });
});

describe("summarizeTree — depth", () => {
  it("descends into subdirectories up to the given depth", () => {
    const dir = mkdtempSync(join(tmpdir(), "stall-deep-"));
    try {
      mkdirSync(join(dir, ".cache", "opencode", "node_modules"), { recursive: true });
      writeFileSync(join(dir, ".cache", "opencode", "package.json"), "{}");
      const shallow = summarizeTree(dir, { maxEntries: 50 });
      expect(shallow).not.toContain("package.json");
      const deep = summarizeTree(dir, { maxEntries: 50, depth: 3 });
      expect(deep).toContain(".cache/opencode/package.json");
      expect(deep).toContain(".cache/opencode/node_modules/");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("collectStallDiagnostics — never throws, even offline or with no HOME", () => {
  it("returns a report string", async () => {
    const out = await collectStallDiagnostics(join(tmpdir(), "does-not-exist-2199"), { registryUrl: "http://127.0.0.1:9/", registryTimeoutMs: 500 });
    expect(typeof out).toBe("string");
    expect(out).toContain("--- registry probe ---");
    expect(out).toContain("--- HOME contents ---");
    expect(out).toContain("--- sockets ---");
  });
});
