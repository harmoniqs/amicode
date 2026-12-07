import { describe, it, expect, afterEach } from "vitest";
import { fakeServeShim, reapFakeServes } from "./fake_serve_reaper";
import * as cp from "node:child_process";
import * as net from "node:net";
import { mkdtempSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ServerManager } from "../src/server_manager";
import { defaultPidOnPort } from "../src/server_daemonize";

afterEach(() => reapFakeServes());

// ============================================================================
// #2012: two boot failures on a fresh install.
//
//  1. Port probe named a CLIENT of the port, not its listener. `lsof -ti :P`
//     lists every process with a socket on P. The first PID was often VS Code
//     (a client), so "is this our opencode?" said no and boot refused with
//     "occupied by a foreign process".
//  2. stop() during an in-flight start() killed nothing (the PID was not known
//     yet). The restart that follows Pasqal provisioning then started a second
//     server on the same port while the first was still booting.
//
// POSIX only: both use lsof, ps and a shell shim.
// ============================================================================

const posix = process.platform !== "win32";

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const port = (srv.address() as net.AddressInfo).port;
      srv.close(() => resolve(port));
    });
    srv.on("error", reject);
  });
}

async function serves(port: number): Promise<boolean> {
  try {
    await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(500) });
    return true;
  } catch {
    return false;
  }
}

function fakeOpencodeBinary(dir: string): string {
  const serverMjs = join(dir, "fake_serve.mjs");
  writeFileSync(
    serverMjs,
    [
      `import http from "node:http";`,
      `const port = Number(process.argv[process.argv.indexOf("--port") + 1]);`,
      `http.createServer((req, res) => res.end("ok")).listen(port, "127.0.0.1");`,
    ].join("\n"),
  );
  const bin = join(dir, "opencode");
  writeFileSync(bin, fakeServeShim(dir, serverMjs));
  chmodSync(bin, 0o755);
  return bin;
}

function newManager(dir: string, port: number): ServerManager {
  const lines: string[] = [];
  return new ServerManager({
    binary: fakeOpencodeBinary(dir),
    cwd: dir,
    env: {},
    port,
    logFile: join(dir, "server.log"),
    channel: { appendLine: (l: string) => lines.push(l), append: (l: string) => lines.push(l) } as never,
  });
}

describe.skipIf(!posix)("port probe names the listener, not a client (#2012)", () => {
  it("defaultPidOnPort returns the listening PID even when a lower PID is a client", async () => {
    const port = await freePort();
    // The LISTENER is a child process (higher PID). This test process is the
    // CLIENT (lower PID). `lsof -ti :P` sorts by PID, so the old probe named us.
    const listener = cp.spawn(
      process.execPath,
      [
        "-e",
        `require("node:net").createServer((s) => s.on("error", () => {})).listen(${port}, "127.0.0.1", () => console.log("up"));`,
      ],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    let client: net.Socket | undefined;
    try {
      await new Promise<void>((resolve) => listener.stdout!.once("data", () => resolve()));
      client = net.connect(port, "127.0.0.1");
      await new Promise<void>((resolve, reject) => {
        client!.once("connect", () => resolve());
        client!.once("error", reject);
      });
      expect(listener.pid).toBeGreaterThan(process.pid);
      expect(defaultPidOnPort(port)).toBe(listener.pid);
    } finally {
      client?.destroy();
      listener.kill("SIGKILL");
    }
  }, 15_000);
});

describe.skipIf(!posix)("stop() during an in-flight start() (#2012)", () => {
  it("waits for the start, then kills the server it spawned", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sm-race-"));
    const port = await freePort();
    const manager = newManager(dir, port);

    const starting = manager.start();
    // No await: stop() runs while the spawn is still in flight (PID unknown).
    const stopping = manager.stop();
    await Promise.allSettled([starting, stopping]);

    await sleep(300);
    expect(await serves(port)).toBe(false);
    expect(manager.ready).toBe(false);
  }, 30_000);

  it("a restart (stop then start) while booting leaves exactly one server", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sm-restart-"));
    const port = await freePort();
    const manager = newManager(dir, port);

    const first = manager.start();
    // The restart command: stop(), then start() again.
    await manager.stop();
    const second = await manager.start().then(
      () => "ok",
      (e: Error) => e.message,
    );
    await first.catch(() => undefined);

    try {
      expect(second).toBe("ok");
      expect(await serves(port)).toBe(true);
      // One listener only: the port has a single holder, and it is ours.
      expect(defaultPidOnPort(port)).toBe(manager.pid);
    } finally {
      await manager.stop();
    }
    await sleep(300);
    expect(await serves(port)).toBe(false);
  }, 30_000);

  it("a start that fails its health wait still rejects (no deadlock with stop)", async () => {
    const dir = mkdtempSync(join(tmpdir(), "sm-fail-"));
    const port = await freePort();
    // A binary that exits at once: the health wait never succeeds.
    const bin = join(dir, "opencode");
    writeFileSync(bin, "#!/bin/sh\nexit 0\n");
    chmodSync(bin, 0o755);
    const manager = new ServerManager({
      binary: bin,
      cwd: dir,
      env: {},
      port,
      logFile: join(dir, "server.log"),
      channel: { appendLine: () => {}, append: () => {} } as never,
    });
    await expect(manager.start()).rejects.toThrow(/failed to start/);
  }, 45_000);
});
