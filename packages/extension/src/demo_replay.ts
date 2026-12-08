import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { generateRunId, appendIndex, updateLatest } from "@amicode/amico-run";

/**
 * Copy a bundled demo run-dir into the runs root under a fresh β.1 runId,
 * rewrite run.toml's `run_id` to match the new directory, append the
 * index, and swing `latest` to it. Reuses the β.1 run-dir primitives so the
 * staged run is byte-for-byte contract-identical and the existing
 * RunsManager discovers it off the index and renders it like a live solve.
 *
 * #2112: the bundled run.toml ships in the VSIX, so it names the template and the
 * Julia project RELATIVE to the extension (`templates/solve_template.jl`,
 * `julia`). When `extensionDir` is given, a relative `script_path` and
 * `[julia] project` are resolved against it for this machine. An absolute path
 * is left alone.
 *
 * Filesystem side effects only (pure w.r.t. its inputs). Returns the staged
 * run directory.
 */
export function stageDemoRun(demoDir: string, runsRoot: string, extensionDir?: string): string {
  mkdirSync(runsRoot, { recursive: true });
  const runId = generateRunId(runsRoot);
  const runDir = join(runsRoot, runId);
  mkdirSync(runDir);
  for (const f of readdirSync(demoDir)) {
    if (f === "run.toml") {
      let m = readFileSync(join(demoDir, f), "utf8").replace(
        /run_id\s*=\s*"[^"]*"/,
        `run_id = ${JSON.stringify(runId)}`,
      );
      if (extensionDir !== undefined) {
        const resolveKey = (text: string, key: string) =>
          text.replace(new RegExp(`^(${key}\\s*=\\s*)"([^"]*)"`, "m"), (whole, head: string, value: string) =>
            value === "" || isAbsolute(value) ? whole : `${head}${JSON.stringify(join(extensionDir, value))}`,
          );
        m = resolveKey(resolveKey(m, "script_path"), "project");
      }
      writeFileSync(join(runDir, f), m);
    } else {
      copyFileSync(join(demoDir, f), join(runDir, f));
    }
  }
  appendIndex(runsRoot, runId, new Date().toISOString(), "demo-replay");
  updateLatest(runsRoot, runId);
  return runDir;
}
