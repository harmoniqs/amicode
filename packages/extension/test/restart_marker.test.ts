// #1420 — a restart must not race another window's adopt-or-spawn.
//
// amicode.restartServer deletes the handshake, then spawns a fresh engine; the new
// handshake lands only after the health check passes. In that gap a second window
// (one shared engine per host) read "no handshake", called the engine stale, and
// cold-spawned a rival that killed the engine the first window was bringing up.
// The fix: the restarting window writes a short-lived restart marker beside the
// handshake. adoptOrSpawn waits for the replacement handshake while the marker is
// fresh, and never cold-spawns during that window.
import { describe, it, expect } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, mkdtempSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { adoptOrSpawn, buildLiveDeps, restartOwnedEngine } from "../src/server_lifecycle";
import {
  RESTART_MARKER_TTL_MS,
  clearRestartMarker,
  coldSpawnHandshakeHook,
  restartInProgress,
  restartMarkerPath,
  writeRestartMarker,
} from "../src/server_handshake";
import { serverAuthHeader } from "../src/server_auth";

async function startArmedServer(password: string): Promise<{ port: number; close: () => Promise<void> }> {
  const expected = serverAuthHeader(password);
  const server = http.createServer((req, res) => {
    res.statusCode = req.headers.authorization === expected ? 200 : 401;
    res.end();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  return {
    port: (server.address() as AddressInfo).port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

const tmpHandshake = (): string => join(mkdtempSync(join(tmpdir(), "restart-marker-")), "server", "standalone.json");

const plant = (fp: string, port: number, password: string): void =>
  coldSpawnHandshakeHook({ binaryHash: "b", configHash: "c", password, filePath: fp })({ port, pid: process.pid });

describe("restart marker files (#1420)", () => {
  it("sits beside the handshake", () => {
    const fp = tmpHandshake();
    expect(restartMarkerPath(fp)).toBe(`${fp}.restarting`);
  });

  it("is in progress from write until clear", () => {
    const fp = tmpHandshake();
    expect(restartInProgress(fp)).toBe(false);
    writeRestartMarker(fp);
    expect(restartInProgress(fp)).toBe(true);
    clearRestartMarker(fp);
    expect(restartInProgress(fp)).toBe(false);
    expect(existsSync(restartMarkerPath(fp))).toBe(false);
  });

  it("clearing a marker that does not exist is not an error", () => {
    expect(() => clearRestartMarker(tmpHandshake())).not.toThrow();
  });

  it("an old marker no longer counts: a crashed restarter must not block other windows forever", () => {
    const fp = tmpHandshake();
    writeRestartMarker(fp);
    const old = new Date(Date.now() - RESTART_MARKER_TTL_MS - 5_000);
    utimesSync(restartMarkerPath(fp), old, old);
    expect(restartInProgress(fp)).toBe(false);
  });

  it("a marker whose owner process is gone no longer counts", () => {
    const fp = tmpHandshake();
    writeRestartMarker(fp);
    writeFileSync(restartMarkerPath(fp), JSON.stringify({ pid: 2 ** 22 + 12345, at: Date.now() }));
    expect(restartInProgress(fp)).toBe(false);
  });

  it("a damaged marker file does not count", () => {
    const fp = tmpHandshake();
    writeRestartMarker(fp);
    writeFileSync(restartMarkerPath(fp), "{not json");
    expect(restartInProgress(fp)).toBe(false);
  });
});

describe("adoptOrSpawn during another window's restart (#1420)", () => {
  it("waits for the replacement handshake and adopts it; it does not cold-spawn a rival", async () => {
    const server = await startArmedServer("pw-new");
    try {
      const fp = tmpHandshake();
      writeRestartMarker(fp); // the restarting window is between delete and write
      const timer = setTimeout(() => plant(fp, server.port, "pw-new"), 300);
      let spawns = 0;
      const deps = Object.assign(
        buildLiveDeps(async () => {
          spawns++;
          return { port: 0, pid: 0, password: "rival" };
        }),
        { restartPollIntervalMs: 50 },
      );
      const result = await adoptOrSpawn(fp, deps);
      clearTimeout(timer);
      expect(result.outcome).toBe("adopted");
      expect(result.port).toBe(server.port);
      expect(spawns).toBe(0);
    } finally {
      await server.close();
    }
  });

  it("cold-spawns once the marker is cleared with no handshake (the restart failed)", async () => {
    const fp = tmpHandshake();
    writeRestartMarker(fp);
    const timer = setTimeout(() => clearRestartMarker(fp), 200);
    let spawns = 0;
    const deps = Object.assign(
      buildLiveDeps(async () => {
        spawns++;
        return { port: 1, pid: 2, password: "own" };
      }),
      { restartPollIntervalMs: 50, restartPollBudgetMs: 10_000 },
    );
    const started = Date.now();
    const result = await adoptOrSpawn(fp, deps);
    clearTimeout(timer);
    expect(result.outcome).toBe("cold-spawned");
    expect(spawns).toBe(1);
    expect(Date.now() - started).toBeLessThan(5_000); // it did not wait out the whole budget
  });

  it("stops waiting when the budget ends and then cold-spawns", async () => {
    const fp = tmpHandshake();
    writeRestartMarker(fp);
    let spawns = 0;
    const deps = Object.assign(
      buildLiveDeps(async () => {
        spawns++;
        return { port: 1, pid: 2, password: "own" };
      }),
      { restartPollIntervalMs: 20, restartPollBudgetMs: 150 },
    );
    const result = await adoptOrSpawn(fp, deps);
    expect(result.outcome).toBe("cold-spawned");
    expect(spawns).toBe(1);
  });

  it("with no marker, no handshake still cold-spawns at once (unchanged)", async () => {
    const fp = tmpHandshake();
    let spawns = 0;
    const deps = buildLiveDeps(async () => {
      spawns++;
      return { port: 1, pid: 2, password: "own" };
    });
    const started = Date.now();
    const result = await adoptOrSpawn(fp, deps);
    expect(result.outcome).toBe("cold-spawned");
    expect(spawns).toBe(1);
    expect(Date.now() - started).toBeLessThan(1_000);
  });
});

describe("restartOwnedEngine (#1420)", () => {
  const harness = () => {
    const log: string[] = [];
    return {
      log,
      deps: {
        markRestart: () => void log.push("mark"),
        clearRestart: () => void log.push("clear"),
        stop: async () => void log.push("stop"),
        deleteHandshake: () => void log.push("delete-handshake"),
        start: async () => void log.push("start"),
      },
    };
  };

  it("marks before the handshake is deleted and clears only after the new engine started", async () => {
    const h = harness();
    await restartOwnedEngine(h.deps);
    expect(h.log).toEqual(["mark", "stop", "delete-handshake", "start", "clear"]);
  });

  it("clears the marker when the start fails, and rethrows", async () => {
    const h = harness();
    h.deps.start = async () => {
      h.log.push("start");
      throw new Error("boom");
    };
    await expect(restartOwnedEngine(h.deps)).rejects.toThrow("boom");
    expect(h.log.at(-1)).toBe("clear");
  });

  it("clears the marker when the stop fails", async () => {
    const h = harness();
    h.deps.stop = async () => {
      h.log.push("stop");
      throw new Error("no stop");
    };
    await expect(restartOwnedEngine(h.deps)).rejects.toThrow("no stop");
    expect(h.log).toEqual(["mark", "stop", "clear"]);
  });
});
