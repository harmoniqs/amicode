import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// #2199 — skip the engine's boot-time dependency install for fixtures that do not
// use it.
//
// At boot the engine installs `@opencode-ai/plugin` into every config directory,
// inside its own process (@npmcli/arborist on the one JavaScript thread). A config
// that registers a plugin makes the first instance request (GET /config) wait for
// that install. Measured with the vendored 1.18.30 binary on a 20-core machine:
// 96 s and 101 CPU-seconds for two directories (~48 s each), so the 120 s warm-up
// budget in the H4 test is unreachable on a slower CI runner.
//
// The engine skips the install when `<dir>/node_modules` exists and the dir's
// package.json and package-lock.json already name the package (it compares names
// against the lock's root entry; versions are not compared). Writing that state
// makes the boot take ~1 s. This is only valid for a fixture whose plugins do not
// import `@opencode-ai/plugin`; the H4 plugins import only node built-ins.

const PACKAGE = "@opencode-ai/plugin";

export function seedInstalledPluginDeps(dir: string): void {
  mkdirSync(join(dir, "node_modules"), { recursive: true });
  const pkgPath = join(dir, "package.json");
  if (!existsSync(pkgPath)) {
    writeFileSync(pkgPath, JSON.stringify({ dependencies: { [PACKAGE]: "*" } }, null, 2));
  }
  const lockPath = join(dir, "package-lock.json");
  if (!existsSync(lockPath)) {
    writeFileSync(
      lockPath,
      JSON.stringify({ lockfileVersion: 3, packages: { "": { dependencies: { [PACKAGE]: "*" } } } }, null, 2),
    );
  }
}
