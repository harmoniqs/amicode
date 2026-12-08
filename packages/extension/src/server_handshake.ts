import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { homedir } from "node:os";
import { atomicWriteFileSync } from "./amicode_service/credentials";

// ============================================================================
// Server handshake record — the durable adoption record for the standalone
// server (ADR 0020). Written by the extension host on cold spawn, read by a
// later activation to adopt a surviving server.
//
// The record lives at `~/.amico/ops/server/standalone.json`, mode 0600.
// It carries the surviving server's port, PID, password, binary/config
// hashes, and protocol version — everything a re-activating extension needs
// to authenticate and classify the record as adoptable, stale, or foreign.
//
// The password is persisted at rest (amends ADR 0002) — mitigated exactly
// as ADR 0005's Fleet token (loopback-only binding, 0600, rotation on
// genuine spawn). It NEVER appears in logs, telemetry, or error payloads.
// ============================================================================

/** The current protocol version. Exact string equality = compatible. */
export const PROTOCOL_VERSION = "1";

/** The handshake record fields persisted to disk. */
export interface HandshakeRecord {
  port: number;
  pid: number;
  startedAt: string; // ISO 8601
  password: string;
  binaryHash: string;
  configHash: string;
  protocolVersion: string;
  /** #1576: the canonical DB path the engine opened. Optional — present when
   *  the hub service writes the handshake (AC2: runtime readback). */
  dbPath?: string;
}

/** Result of reading the handshake file. */
export type HandshakeReadResult =
  | { status: "ok"; record: HandshakeRecord }
  | { status: "absent" }
  | { status: "invalid"; reason: string };

/** Gate classification: can a surviving server be adopted? */
export type GateVerdict = "adoptable" | "stale" | "foreign";

// ── Path ────────────────────────────────────────────────────────────────────

/** Default handshake path: ~/.amico/ops/server/standalone.json */
export function handshakePath(opsRoot?: string): string {
  return join(opsRoot ?? join(homedir(), ".amico", "ops"), "server", "standalone.json");
}

/** Default server log path: ~/.amico/ops/server/server.log (#1146, ADR 0020).
 *  The detached server's stdout/stderr are redirected here; the output channel
 *  tails this file. */
export function serverLogPath(opsRoot?: string): string {
  return join(opsRoot ?? join(homedir(), ".amico", "ops"), "server", "server.log");
}

// ── Write ───────────────────────────────────────────────────────────────────

/** Write (or rewrite) the handshake record atomically with mode 0600. */
export function writeHandshake(record: HandshakeRecord, filePath?: string): void {
  const p = filePath ?? handshakePath();
  mkdirSync(dirname(p), { recursive: true });
  // 0600 tmp file + rename: a pre-existing 0644 file is replaced, not rewritten in place (#2105).
  atomicWriteFileSync(p, JSON.stringify(record, null, 2) + "\n");
}

// ── Hub handshake (#1576) ──────────────────────────────────────────────────

/** The password sentinel written by the hub service's handshake. The hub engine
 *  runs unarmed (AMICODE_ENGINE_UNARMED=1, no password check), so a real
 *  password is meaningless. The sentinel tells the adoption gate that the
 *  "password challenge" for this server is vacuously true — the health check IS
 *  the ownership proof for an unarmed engine behind the SSH tunnel. */
export const UNARMED_SENTINEL = "__hub_unarmed__";

/** True when the handshake record was written by an unarmed hub engine. */
export function isUnarmedHandshake(record: HandshakeRecord): boolean {
  return record.password === UNARMED_SENTINEL;
}

/** Default PID-liveness probe (signal 0 = existence check, no signal sent).
 *  EPERM means the process EXISTS but is not ours to signal → still alive.
 *  Injectable as a seam so the owner-guard is unit-testable. */
function defaultPidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e: any) {
    return e?.code === "EPERM";
  }
}

export interface WriteHubHandshakeOpts {
  port: number;
  pid: number;
  binaryHash: string;
  configHash: string;
  /** The canonical DB path the hub engine opened (AC2: runtime readback). */
  dbPath?: string;
  /** Override the handshake file path (tests). */
  filePath?: string;
}

/** Write the hub engine's handshake record after it passes its health check.
 *  The hub is unarmed, so the password field carries the UNARMED_SENTINEL
 *  sentinel. The adoption gate verifies reachability-only for unarmed engines
 *  (the SSH tunnel is the auth boundary). Generates startedAt and stamps
 *  PROTOCOL_VERSION automatically. */
export function writeHubHandshake(opts: WriteHubHandshakeOpts): void {
  writeHandshake(
    {
      port: opts.port,
      pid: opts.pid,
      startedAt: new Date().toISOString(),
      password: UNARMED_SENTINEL,
      binaryHash: opts.binaryHash,
      configHash: opts.configHash,
      protocolVersion: PROTOCOL_VERSION,
      dbPath: opts.dbPath,
    },
    opts.filePath,
  );
}

// ── Read ────────────────────────────────────────────────────────────────────

/** Read and validate the handshake record. Never throws — malformed / absent
 *  files return a typed result. */
export function readHandshake(filePath?: string): HandshakeReadResult {
  const p = filePath ?? handshakePath();
  let raw: string;
  try {
    raw = readFileSync(p, "utf8");
  } catch (err: any) {
    if (err?.code === "ENOENT") return { status: "absent" };
    return { status: "invalid", reason: `read error: ${err?.message ?? err}` };
  }
  return parseHandshake(raw);
}

function parseHandshake(raw: string): HandshakeReadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: "invalid", reason: "invalid JSON" };
  }
  if (typeof parsed !== "object" || parsed === null) {
    return { status: "invalid", reason: "not an object" };
  }
  const obj = parsed as Record<string, unknown>;
  const required: (keyof HandshakeRecord)[] = [
    "port", "pid", "startedAt", "password", "binaryHash", "configHash", "protocolVersion",
    // Note: dbPath is intentionally NOT in this list — it's optional (#1576).
  ];
  for (const key of required) {
    if (!(key in obj)) return { status: "invalid", reason: `missing field: ${key}` };
  }
  if (typeof obj.port !== "number") return { status: "invalid", reason: "port is not a number" };
  if (typeof obj.pid !== "number") return { status: "invalid", reason: "pid is not a number" };
  if (typeof obj.startedAt !== "string") return { status: "invalid", reason: "startedAt is not a string" };
  if (typeof obj.password !== "string") return { status: "invalid", reason: "password is not a string" };
  if (typeof obj.binaryHash !== "string") return { status: "invalid", reason: "binaryHash is not a string" };
  if (typeof obj.configHash !== "string") return { status: "invalid", reason: "configHash is not a string" };
  if (typeof obj.protocolVersion !== "string") return { status: "invalid", reason: "protocolVersion is not a string" };
  return {
    status: "ok",
    record: {
      port: obj.port as number,
      pid: obj.pid as number,
      startedAt: obj.startedAt as string,
      password: obj.password as string,
      binaryHash: obj.binaryHash as string,
      configHash: obj.configHash as string,
      protocolVersion: obj.protocolVersion as string,
      // #1576: optional — present when the hub service writes the handshake
      ...(typeof obj.dbPath === "string" ? { dbPath: obj.dbPath } : {}),
    },
  };
}

// ── Delete ──────────────────────────────────────────────────────────────────

/** Delete the handshake record. Deleting an absent file is a no-op. */
export function deleteHandshake(filePath?: string): void {
  const p = filePath ?? handshakePath();
  try {
    unlinkSync(p);
  } catch (err: any) {
    if (err?.code !== "ENOENT") throw err;
  }
}

// ── Restart marker (#1420) ──────────────────────────────────────────────────
//
// One engine runs per host and every window shares it. A restart deletes the
// handshake and writes a new one only after the replacement engine is healthy, so
// for several seconds NO handshake exists. A second window that activates in that
// gap would read "absent", call the engine stale and cold-spawn a rival. The
// restarting window therefore writes this marker beside the handshake first, and
// adopt-or-spawn waits for the replacement handshake while the marker is fresh.
//
// The marker names its owner (pid) and has a TTL, so a window that crashes
// mid-restart cannot hold other windows off forever.

/** A marker older than this no longer counts (the restarter is presumed dead). */
export const RESTART_MARKER_TTL_MS = 120_000;

/** The restart marker for a handshake file: `<handshake>.restarting`. */
export function restartMarkerPath(filePath?: string): string {
  return `${filePath ?? handshakePath()}.restarting`;
}

/** Record that this process is restarting the engine. Call BEFORE the handshake is deleted. */
export function writeRestartMarker(filePath?: string, pid: number = process.pid, now: number = Date.now()): void {
  const p = restartMarkerPath(filePath);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify({ pid, at: now }), { mode: 0o600 });
}

/** Remove the marker. Removing an absent marker is a no-op. */
export function clearRestartMarker(filePath?: string): void {
  try {
    unlinkSync(restartMarkerPath(filePath));
  } catch (err: any) {
    if (err?.code !== "ENOENT") throw err;
  }
}

/** Is a restart under way? True only for a fresh marker whose owner process is alive. */
export function restartInProgress(filePath?: string, now: number = Date.now()): boolean {
  const p = restartMarkerPath(filePath);
  let raw: string;
  let mtimeMs: number;
  try {
    raw = readFileSync(p, "utf8");
    mtimeMs = statSync(p).mtimeMs;
  } catch {
    return false;
  }
  if (now - mtimeMs > RESTART_MARKER_TTL_MS) return false;
  let pid: unknown;
  try {
    pid = JSON.parse(raw)?.pid;
  } catch {
    return false;
  }
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
  } catch (err: any) {
    // EPERM: the process exists but belongs to another user — still alive.
    return err?.code === "EPERM";
  }
  return true;
}

// ── Gate classifier ─────────────────────────────────────────────────────────

export interface GateInputs {
  /** Server responds to a health probe (HTTP 2xx/3xx on port). */
  healthy: boolean;
  /** The PID in the record is still alive (os.kill(pid, 0)). */
  pidAlive: boolean;
  /** The password in the record authenticates successfully against the server. */
  passwordChallengePass: boolean;
  /** The protocolVersion in the record matches PROTOCOL_VERSION exactly. */
  protocolCompatible: boolean;
}

/**
 * Classify a handshake record as adoptable, stale, or foreign.
 *
 * - All four checks pass → **adoptable** (safe to reconnect).
 * - Port answers but challenge fails → **foreign** (someone else's server).
 * - Otherwise → **stale** (dead or incompatible — cold-spawn required).
 */
export function classifyGate(inputs: GateInputs): GateVerdict {
  const { healthy, pidAlive, passwordChallengePass, protocolCompatible } = inputs;

  // All pass → adoptable
  if (healthy && pidAlive && passwordChallengePass && protocolCompatible) {
    return "adoptable";
  }

  // Port answers (healthy) but password challenge fails → foreign
  if (healthy && !passwordChallengePass) {
    return "foreign";
  }

  // Everything else: dead PID, dead port, protocol mismatch → stale
  return "stale";
}

// ── Hash helpers ────────────────────────────────────────────────────────────

/** SHA-256 of a file's contents — used for the binary hash. */
export async function hashFile(filePath: string): Promise<string> {
  const content = await readFile(filePath);
  return createHash("sha256").update(content).digest("hex");
}

/** SHA-256 of a string — used for the config content hash. */
export function hashString(content: string): string {
  return createHash("sha256").update(content).digest("hex");
}

// ── Cold-spawn password ─────────────────────────────────────────────────────

/** Mint a fresh random password for the handshake record (32 bytes, base64url).
 *  Identical algorithm to mintServerPassword in server_auth.ts — a fresh value
 *  per cold spawn, never reused across spawns. */
export function mintHandshakePassword(): string {
  return randomBytes(32).toString("base64url");
}

// ── Cold-spawn integration ──────────────────────────────────────────────────

export interface ColdSpawnHandshakeOpts {
  port: number;
  pid: number;
  password: string;
  binaryHash: string;
  configHash: string;
  /** Override the handshake file path (tests). */
  filePath?: string;
  /** Owner-guard seam (tests): is the given PID alive? Defaults to
   *  process.kill(pid, 0). */
  isPidAlive?: (pid: number) => boolean;
}

/** Write the handshake record after a cold spawn completes its health probe.
 *  Called from the server manager's onReady handler — NEVER before health
 *  passes. Generates startedAt and stamps PROTOCOL_VERSION automatically.
 *
 *  OWNER-GUARD (#1354/#1576): on a fleet server the launchd hub owns the
 *  handshake and records its UNARMED engine. A window cold-spawn must NEVER
 *  clobber a LIVE unarmed hub record with its own armed one — that is exactly
 *  what turned one hub engine into two rival engines on one DB (stale sessions,
 *  lost connections). When a live unarmed hub record is present, skip the write
 *  and return false; the window then adopts the hub instead of a rival. A dead
 *  unarmed record (hub gone) is not authoritative, so the write proceeds.
 *
 *  Returns true when the record was written, false when the owner-guard skipped
 *  it. */
export function writeColdSpawnHandshake(opts: ColdSpawnHandshakeOpts): boolean {
  const existing = readHandshake(opts.filePath);
  if (existing.status === "ok" && isUnarmedHandshake(existing.record)) {
    const pidAlive = opts.isPidAlive ?? defaultPidAlive;
    if (pidAlive(existing.record.pid)) return false; // a live hub owns this handshake
  }
  writeHandshake(
    {
      port: opts.port,
      pid: opts.pid,
      startedAt: new Date().toISOString(),
      password: opts.password,
      binaryHash: opts.binaryHash,
      configHash: opts.configHash,
      protocolVersion: PROTOCOL_VERSION,
    },
    opts.filePath,
  );
  return true;
}

export interface ColdSpawnHookOpts {
  /** SHA-256 of the engine binary (precompute via hashFile — the hook is sync). */
  binaryHash: string;
  /** SHA-256 of the injected config content (hashString). */
  configHash: string;
  /** The password the server was spawned with — reused verbatim on adopt. */
  password: string;
  /** Override the handshake path (tests). */
  filePath?: string;
  /** Owner-guard seam (tests): is the given PID alive? Defaults to
   *  process.kill(pid, 0). */
  isPidAlive?: (pid: number) => boolean;
  /** Optional log sink for the best-effort write. */
  log?: (line: string) => void;
}

/**
 * Build the `afterHealthy` hook that records the cold-spawn handshake (#1181).
 *
 * This is the activation seam #1144 designed and deferred: `ServerManager`
 * fires `afterHealthy({ port, pid })` once the server is healthy, and this hook
 * writes the durable record a later reload adopts. Hashes are precomputed so
 * the hook is synchronous. The write is BEST-EFFORT — a failure logs and never
 * throws, so a handshake problem degrades to "no adoption", never a boot crash.
 *
 * OWNER-GUARD (#1354/#1576): the write is skipped (logged, not an error) when a
 * live unarmed hub record already owns the handshake — the window must never
 * clobber the hub and reinstate two rival engines.
 */
export function coldSpawnHandshakeHook(
  opts: ColdSpawnHookOpts,
): (info: { port: number; pid: number }) => void {
  return ({ port, pid }) => {
    try {
      const wrote = writeColdSpawnHandshake({
        port,
        pid,
        password: opts.password,
        binaryHash: opts.binaryHash,
        configHash: opts.configHash,
        filePath: opts.filePath,
        isPidAlive: opts.isPidAlive,
      });
      if (wrote) {
        opts.log?.(`[handshake] recorded cold-spawn server (port ${port}, pid ${pid})`);
      } else {
        opts.log?.(
          `[handshake] cold-spawn write skipped — a live unarmed hub owns the handshake (not clobbering; the window will adopt the hub)`,
        );
      }
    } catch (e) {
      opts.log?.(`[handshake] write failed (non-fatal): ${(e as Error).message}`);
    }
  };
}


export async function hashDirectoryTree(dirPath: string): Promise<string> {
  const entries: Array<{ relPath: string; contentHash: string }> = [];
  function walk(dir: string): void {
    let dirEntries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    try { dirEntries = readdirSync(dir, { withFileTypes: true }) as unknown as typeof dirEntries; }
    catch { return; }
    for (const entry of dirEntries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) { walk(fullPath); }
      else if (entry.isFile()) {
        const fileContent = readFileSync(fullPath, "utf8");
        const contentHash = createHash("sha256").update(fileContent).digest("hex");
        entries.push({ relPath: relative(dirPath, fullPath), contentHash });
      }
    }
  }
  walk(dirPath);
  entries.sort((a, b) => a.relPath.localeCompare(b.relPath));
  const hash = createHash("sha256");
  for (const { relPath, contentHash } of entries) {
    hash.update(relPath + "\0" + contentHash + "\0");
  }
  return hash.digest("hex");
}

export function shouldSkipBinaryBuild(
  currentOverlayHash: string,
  cachedOverlayHash: string | null,
): boolean {
  return cachedOverlayHash !== null && currentOverlayHash === cachedOverlayHash;
}
