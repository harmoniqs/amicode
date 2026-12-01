import { execFile } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// #2199 — diagnostics for an engine cold-start stall. The H4 warm-up test spawns
// the vendored engine into an empty HOME; the first instance-scoped request boots
// the instance lazily, including a cold-HOME package install. When that request
// times out, the engine has printed only "listening", so the failure said nothing
// about WHAT was pending. This helper gathers the three facts that tell a hung
// network install from a hung boot: the process tree, what was written into HOME,
// and whether the package registry answers from this machine.
//
// Everything here is best-effort and bounded: it runs inside a failing test's
// error path, so it must never throw and never wait long.

export interface StallReport {
  ps: string;
  tree: string;
  registry: string;
}

function section(title: string, body: string): string {
  return `--- ${title} ---\n${body.trim() === "" ? "(unavailable)" : body.trimEnd()}`;
}

/** Pure: lay out the three evidence sections of a stall report. */
export function formatStallDiagnostics(r: StallReport): string {
  return [
    section("processes", r.ps),
    section("HOME contents", r.tree),
    section("registry probe", r.registry),
  ].join("\n");
}

/** Bounded view of a directory: top-level names, `name/ (n entries)` for
 *  directories, at most `maxEntries` lines plus one "… N more" line. Never throws. */
export function summarizeTree(dir: string, opts: { maxEntries: number }): string {
  let names: string[];
  try {
    names = readdirSync(dir).sort();
  } catch (e) {
    return `${dir}: unreadable (${e instanceof Error ? e.message : String(e)})`;
  }
  const lines: string[] = [];
  for (const name of names.slice(0, opts.maxEntries)) {
    try {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) {
        let count = 0;
        try {
          count = readdirSync(p).length;
        } catch {
          /* unreadable child: report 0 */
        }
        lines.push(`${name}/ (${count} entries)`);
      } else {
        lines.push(name);
      }
    } catch {
      lines.push(`${name} (unreadable)`);
    }
  }
  if (names.length > opts.maxEntries) lines.push(`… ${names.length - opts.maxEntries} more`);
  return lines.length === 0 ? `${dir}: empty` : lines.join("\n");
}

function runPs(): Promise<string> {
  return new Promise((resolve) => {
    try {
      execFile("ps", ["-eo", "pid,ppid,etime,args"], { timeout: 3_000, maxBuffer: 1 << 20 }, (err, stdout) => {
        if (err) return resolve("");
        // Keep the header and only lines about the engine or its installers.
        const rows = stdout.split("\n");
        const keep = rows.filter(
          (l, i) => i === 0 || /opencode|bun|npm|pnpm|node/i.test(l),
        );
        resolve(keep.slice(0, 40).join("\n"));
      });
    } catch {
      resolve("");
    }
  });
}

async function probeRegistry(url: string, timeoutMs: number): Promise<string> {
  const started = Date.now();
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    await res.body?.cancel();
    return `${url}: HTTP ${res.status} in ${Date.now() - started}ms`;
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return `${url}: failed after ${Date.now() - started}ms (${why})`;
  }
}

/** Gather the stall report for an engine whose HOME is `home`. Never throws. */
export async function collectStallDiagnostics(
  home: string,
  opts: { registryUrl?: string; registryTimeoutMs?: number } = {},
): Promise<string> {
  const [ps, registry] = await Promise.all([
    runPs(),
    probeRegistry(opts.registryUrl ?? "https://registry.npmjs.org/-/ping", opts.registryTimeoutMs ?? 5_000),
  ]);
  return formatStallDiagnostics({ ps, tree: summarizeTree(home, { maxEntries: 40 }), registry });
}
