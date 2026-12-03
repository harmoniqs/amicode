import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { submitCredentialResponse } from "../src/amicode_service/connections";
import { writeHandshake, PROTOCOL_VERSION, type HandshakeRecord } from "../src/server_handshake";
import { disconnectProviders } from "../src/credential_scanner";

// #2105 — secret-bearing files must come out 0600 even when a 0644 file already
// exists. An in-place writeFileSync keeps the old mode (the `mode` option only
// applies at creation), so these writers go through atomicWriteFileSync (0600 tmp
// file + rename). POSIX modes only: Windows has no 0644/0600 distinction.
const posix = process.platform !== "win32";
const modeOf = (p: string) => statSync(p).mode & 0o777;

function preExisting0644(file: string, body: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
  chmodSync(file, 0o644);
  expect(modeOf(file)).toBe(0o644); // the precondition the bug needs
}

describe.skipIf(!posix)("secret-bearing writes are 0600 over a pre-existing 0644 file (#2105)", () => {
  let tmp: string;
  let savedHome: string | undefined;

  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "secret-modes-"));
    savedHome = process.env.HOME;
    process.env.HOME = tmp; // os.homedir() reads HOME on POSIX at call time
  });
  afterEach(() => {
    if (savedHome === undefined) delete process.env.HOME;
    else process.env.HOME = savedHome;
    rmSync(tmp, { recursive: true, force: true });
  });

  it("slack-app.json (extension service)", async () => {
    const file = join(tmp, ".amico", "slack-app.json");
    preExisting0644(file, "{}\n");
    const out = JSON.parse(
      await submitCredentialResponse(
        JSON.stringify({ id: "slack-app-credentials", token: JSON.stringify({ client_id: "cid", client_secret: "sec" }) }),
      ),
    );
    expect(out.ok).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ client_id: "cid", client_secret: "sec" });
    expect(modeOf(file)).toBe(0o600);
    expect(readdirSync(dirname(file)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("standalone.json handshake", () => {
    const file = join(tmp, ".amico", "ops", "server", "standalone.json");
    preExisting0644(file, "{}\n");
    const record: HandshakeRecord = {
      port: 43117,
      pid: 1,
      startedAt: new Date().toISOString(),
      password: "pw",
      binaryHash: "a",
      configHash: "b",
      protocolVersion: PROTOCOL_VERSION,
    };
    writeHandshake(record, file);
    expect(JSON.parse(readFileSync(file, "utf8")).password).toBe("pw");
    expect(modeOf(file)).toBe(0o600);
  });

  it("auth.json and account.json after disconnectProviders", () => {
    const authPath = join(tmp, "data", "auth.json");
    const accountPath = join(tmp, "data", "account.json");
    preExisting0644(authPath, JSON.stringify({ opencode: { type: "api", key: "k1" }, other: { type: "api", key: "k2" } }));
    preExisting0644(
      accountPath,
      JSON.stringify({
        version: 2,
        accounts: { a1: { serviceID: "opencode" }, a2: { serviceID: "other" } },
        active: { opencode: "a1", other: "a2" },
      }),
    );
    disconnectProviders(["opencode"], { authJsonPath: authPath, accountJsonPath: accountPath });
    expect(JSON.parse(readFileSync(authPath, "utf8")).opencode).toBeUndefined();
    expect(JSON.parse(readFileSync(accountPath, "utf8")).accounts.a1).toBeUndefined();
    expect(modeOf(authPath)).toBe(0o600);
    expect(modeOf(accountPath)).toBe(0o600);
  });
});

// The overlay copy of connections.ts runs inside the engine and cannot be imported
// here, so check its source (the same source-level parity pattern as the
// connections tests): the slack-app.json write must use the atomic helper.
describe("overlay connections.ts slack-app.json write (#2105)", () => {
  const src = readFileSync(
    join(__dirname, "..", "..", "app-bundle", "overlay", "packages", "opencode", "src", "server", "amicode", "connections.ts"),
    "utf8",
  );
  it("does not write slack-app.json in place", () => {
    expect(src).not.toMatch(/writeFileSync\(\s*join\(dir,\s*"slack-app\.json"\)/);
  });
  it("writes slack-app.json through atomicWriteFileSync", () => {
    expect(src).toMatch(/atomicWriteFileSync\(\s*join\(dir,\s*"slack-app\.json"\)/);
  });
});
