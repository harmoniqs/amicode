import { describe, it, expect } from "vitest";
import { mkdtempSync, readFileSync, existsSync, statSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seedInstalledPluginDeps } from "./fixtures/seed_plugin_deps";

// #2199 — the engine installs @opencode-ai/plugin into every config dir at boot,
// in its own process, and a config with a plugin makes /config wait for it. That
// install took 96 s of CPU on a fast machine (two dirs, ~48 s each) and blew the
// H4 warm-up budget on CI. The engine skips the install when <dir>/node_modules
// exists and package.json + package-lock.json already name the package. This
// helper writes that "already installed" state so a fixture that does not use
// the package pays nothing.

describe("seedInstalledPluginDeps — the engine's skip-install condition", () => {
  it("creates node_modules, package.json and package-lock.json that name the package", () => {
    const dir = mkdtempSync(join(tmpdir(), "seed-deps-"));
    try {
      seedInstalledPluginDeps(dir);
      expect(statSync(join(dir, "node_modules")).isDirectory()).toBe(true);
      const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
      expect(Object.keys(pkg.dependencies)).toContain("@opencode-ai/plugin");
      const lock = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8"));
      // The engine reads the lock's ROOT entry (packages[""]) to decide what is installed.
      expect(Object.keys(lock.packages[""].dependencies)).toContain("@opencode-ai/plugin");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
  it("creates the directory when it does not exist yet", () => {
    const base = mkdtempSync(join(tmpdir(), "seed-deps-"));
    const dir = join(base, "a", "b");
    try {
      seedInstalledPluginDeps(dir);
      expect(existsSync(join(dir, "node_modules"))).toBe(true);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
  it("does not overwrite an existing package.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "seed-deps-"));
    try {
      writeFileSync(join(dir, "package.json"), '{"name":"mine"}');
      seedInstalledPluginDeps(dir);
      expect(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name).toBe("mine");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
