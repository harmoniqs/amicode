import { execFile } from "node:child_process";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// #2199 — diagnostics for an engine cold-start stall. The H4 warm-up test spawns
// the vendored engine into an empty HOME; the first instance-scoped request boots
// the instance lazily. When that request times out, the engine has printed only
// "listening", so the failure said nothing about WHAT was pending. This helper
// gathers the facts that tell a hung network call from a hung boot: the process
// table (with CPU and state), what was written into HOME, the engine's open
// sockets (a half-open connection names the host it waits on), and whether the
// package registry answers from this machine.
//
// Everything here is best-effort and bounded: it runs inside a failing test's
// error path, so it must never throw and never wait long.

export interface StallReport {
  ps: string;
  tree: string;
  registry: string;
  sockets: string;
}

function section(title: string, body: string): string {
  return `--- ${title} ---\n${body.trim() === "" ? "(unavailable)" : body.trimEnd()}`;
}

/** Pure: lay out the evidence sections of a stall report. */
export function formatStallDiagnostics(r: StallReport): string {
  return [
    section("processes", r.ps),
    section("sockets", r.sockets),
    section("HOME contents", r.tree),
    section("registry probe", r.registry),
  ].join("\n");
}

/** Bounded view of a directory. Lists names (`name/` for directories) down to
 *  `depth` levels (default 1), at most `maxEntries` lines plus one "… N more"
 *  line. At depth 1 a directory also shows its entry count. Never throws. */
export function summarizeTree(dir: string, opts: { maxEntries: number; depth?: number }): string {
  const depth = opts.depth ?? 1;
  const lines: string[] = [];
  let total = 0;

  const walk = (abs: string, rel: string, level: number): void => {
    let names: string[];
    try {
      names = readdirSync(abs).sort();
    } catch (e) {
      if (level === 0) lines.push(`${abs}: unreadable (${e instanceof Error ? e.message : String(e)})`);
      return;
    }
    for (const name of names) {
      const relName = rel === "" ? name : `${rel}/${name}`;
      let isDir = false;
      try {
        isDir = statSync(join(abs, name)).isDirectory();
      } catch {
        total++;
        if (lines.length < opts.maxEntries) lines.push(`${relName} (unreadable)`);
        continue;
      }
      total++;
      if (lines.length < opts.maxEntries) {
        if (isDir && depth === 1) {
          let count = 0;
          try {
            count = readdirSync(join(abs, name)).length;
          } catch {
            /* unreadable child: report 0 */
          }
          lines.push(`${relName}/ (${count} entries)`);
        } else {
          lines.push(isDir ? `${relName}/` : relName);
        }
      }
      if (isDir && level + 1 < depth) walk(join(abs, name), relName, level + 1);
    }
  };

  walk(dir, "", 0);
  if (total > lines.length && !(lines.length === 1 && lines[0].includes("unreadable"))) {
    lines.push(`… ${total - lines.length} more`);
  }
  return lines.length === 0 ? `${dir}: empty` : lines.join("\n");
}

function run(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    try {
      execFile(cmd, args, { timeout: 3_000, maxBuffer: 1 << 20 }, (err, stdout) => {
        resolve(err ? "" : stdout);
      });
    } catch {
      resolve("");
    }
  });
}

async function runPs(): Promise<string> {
  // pcpu + stat show a busy-loop (high CPU, R) versus an idle wait (0 CPU, S).
  const out = await run("ps", ["-eo", "pid,ppid,etime,pcpu,stat,args"]);
  const rows = out.split("\n");
  // Keep the header and only lines about the engine or its installers.
  return rows
    .filter((l, i) => i === 0 || /opencode|bun|npm|pnpm|node/i.test(l))
    .slice(0, 40)
    .join("\n");
}

async function runSockets(): Promise<string> {
  // Open TCP sockets with their owning process. A SYN-SENT or ESTAB line owned
  // by the engine names the host it is waiting on.
  const out = await run("ss", ["-tnp"]);
  return out.split("\n").slice(0, 40).join("\n");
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
  const [ps, sockets, registry] = await Promise.all([
    runPs(),
    runSockets(),
    probeRegistry(opts.registryUrl ?? "https://registry.npmjs.org/-/ping", opts.registryTimeoutMs ?? 5_000),
  ]);
  return formatStallDiagnostics({
    ps,
    sockets,
    tree: summarizeTree(home, { maxEntries: 80, depth: 3 }),
    registry,
  });
}
