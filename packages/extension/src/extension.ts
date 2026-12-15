import * as vscode from "vscode";
import * as path from "node:path";
import * as fs from "node:fs";
import { ServerManager } from "./server_manager";
import { fetchProviderSignal, fetchProviderIds } from "./llm_creds.mjs";
import { engineReachabilityDeps } from "./amicode_service/model_reachability";
import { resolveOpencodeBinary, OpencodeMissingError, unsupportedHostAdvice } from "./opencode_binary";
import { resolveSelectedLaunch, harnessMenu, decideHarnessSwitch } from "./harness";
import { watchHarnessSwitch, writeHarnessOptionsFile } from "./harness_switch";
import { readLocalEntitlements } from "./scores/entitlements";
import { ChatPanel } from "./chat_panel";
import { createChatSessionLauncher } from "./chat_session_launcher";
import { DeckPanel } from "./deck_panel";
import type { LinkResolutionContext } from "./link_resolution";
import { SidebarViewProvider, createNewProject, createNewEnvironment, defaultFleetSectionDeps } from "./sidebar_view";
import { FleetHeartbeat, resolveTailscaleDnsName, pushRowToPeer } from "./fleet_heartbeat";
import { StatusBarManager } from "./status_bar";
import {
  prepareOpencodeProject,
  resolveJuliaProject,
  buildOpencodeConfigContent,
  resolveModelPin,
  validatedModelPin,
} from "./opencode_config";
import { parseLibraryRootSpecs } from "./scores/package_skills";
import { resolveAmicoRunBinDir, resolveRunsRoot } from "./opencode_paths";
import {
  mintServerPassword,
  serverAuthHeader,
  serverAuthToken,
  buildServerSpawnEnv,
  telemetryGateOpen,
} from "./server_auth";
import {
  mintTelemetrySession,
  maybePromptTelemetryConsent,
  resolveTelemetryContext,
} from "./telemetry";
import { resolveLabTomlPath, checkLabToml } from "./lab_config";
import { computeSetupState, writeSetupStateFile } from "./setup_state";
import { OpencodeEventClient } from "./sse_client";
import { FollowedSessionWatcher } from "./followed_session_watcher";
import { RunsManager } from "./runs_manager";
import { stageDemoRun } from "./demo_replay";
import { writeStopFile, stopPlan, forceStop, runLogMtime } from "./run_controls";
import { watchSolverMode, applyEntitlementForMode, readSolverModeState } from "./solver_mode";
import { watchSlackCredential } from "./slack_watcher";
import { readCredential } from "./amicode_service/credentials";
import { runSetCloudKeyCommand } from "./cloud_key";
import { amicodeOpsDir } from "./substrate/vault_store";
import {
  registerOnboardingPanel,
  registerHarmoniqsConnectCommand,
  reconcileHarmoniqsProviderConfig,
  onOnboardingCancelled,
  getOnboardingPanel,
  releaseOnboardingPanel,
} from "./onboarding_panel";
import { registerFleetPanel } from "./fleet_panel";
import { registerFleetManagerCommands } from "./fleet_manager_command";
import { configureWhatsNew, registerWhatsNewCommand } from "./whats_new";
import { isModelConfigured } from "./onboarding_routing";
import { getWorkspaceProjects, type WorkspaceProjectDeps } from "./workspace_projects";
import { detectProjectType } from "./project/detect";
import { stagePasqalConnector } from "./pasqal_assets";
import { stageModCards, opencodeGlobalConfigRoot } from "./mode_cards";
import { stageNativeUserSkills } from "./native_skills";
import { stageModeBundles, parseRosterDocument, fleetRosterCachePath, type RosterRow } from "@amicode/schema";
import { needsProvision, pasqalVenvDir, provisionPasqalPython } from "./pasqal_python";
import { createLocalPersonalVault, sanitizeVaultName, suggestVaultName } from "./substrate/vault_setup";
import {
  pinnedJuliaMinor,
  hasJuliaup,
  hasChannel,
  juliaProjectStatus,
  juliaProjectHealthDetail,
  buildSetupSteps,
  resolveJuliaupCommands,
  juliaProjectFingerprint,
} from "./substrate/julia_setup";
import { probeCommand, formatHealthReport, probeOpencodeTui, type HealthResult } from "./healthcheck";
import { fleetHealthReport, FLEET_GUARD_REL } from "./fleet_health";
import { goStandalone, migrateLegacyFallback } from "./fleet_fallback";
import {
  readFleetTopology,
  readFleetTopologyWithRefresh,
  fleetConfigOf,
  divertToFleetRelay,
  FLEET_GUARD_BINARY_SUFFIX,
  verbRunnerWithPaths,
  type VerbRunResult,
} from "./fleet_topology";
import { resolveHubTarget, restartHub } from "./hub_ops";
import { connectToHubOverRemoteSsh, connectToDeviceOverRemoteSsh, isRemoteSshAvailable } from "./fleet_connect_remote_ssh";
import { handleConnectToDevice, type ConnectToDeviceMessage, type FleetConnectDeps } from "./fleet_connect_device";
import { createFleetFocusHost, applyFocusRequest } from "./fleet_focus";
import { registerAmicodeTerminal } from "./terminal";
import { amicodeServiceDisposal, startAmicodeService, frameOriginUrl } from "./amicode_service_wiring";
import { buildFleetPeerProvider } from "./amicode_service/fleet_peer_provider";
import { resolveLifecycleAuthority, recordLifecycleAuthority } from "./amicode_service/fleet_lifecycle_authority";
import { handleEnableControlRequest } from "./amicode_service/fleet_control_bootstrap";
import { readRosterRows } from "./amicode_service/roster";
import { resolveAppDistRoot } from "./amicode_service/app_shelf";
import { resolveFleetActivation, type FleetActivationConfig } from "./fleet_activation";
import { recoverBootAttachment } from "./boot_attachment_recovery";
import { bringUpSshAttachment } from "./amicode_service/attachment_transport";
import { registerOpencodeUpdater } from "./opencode_updater_wiring";
import { stageOpencodeCliLink } from "./opencode_cli_link";
import { resolveMountStack, personalMount, defaultVaultsRoot } from "./substrate/mount_store";
import { initDistillerTransport, triggerRunDistill, triggerSweep, type DistillerSetup } from "./substrate/distiller";
import {
  registerBugReport,
  unregisterBugReport,
  bugReportSkillStaged,
  REPORT_BUG_COMMAND,
} from "./bug_report";
import * as os from "node:os";
import { parse as parseYaml } from "yaml";
import { loadGraph } from "./calibration_graph";
import { parseStateJson } from "./device_registry";
import { buildDeviceStatus, nextActions, capabilityHint, type DriveLine } from "./device_status";
import { SchusterJobServer } from "./qick_client";
import { adoptOrSpawn, restartOwnedEngine, buildLiveDeps, isPidAlive, reclaimOrphanPort, auditAdoptedEngine, restartAdoptedEngine, readoptHubInPlace, sweepStrayEngines, listOpencodeEngines, hasLiveClient, reclaimEnginePid, planEngineRestart, planServerActivation, adoptedTheHub, probeUnarmedHub, shouldRideDeterministicHub, planHubYieldBack } from "./server_lifecycle";
import { hubEnginePortFor } from "./amicode_service/fleet_hub_service";
import { handshakePath, readHandshake, deleteHandshake, writeRestartMarker, clearRestartMarker, serverLogPath, coldSpawnHandshakeHook, hashFile, hashString, UNARMED_SENTINEL, isUnarmedHandshake } from "./server_handshake";
import { startKeepalive, stopKeepalive, readGraceSeconds, pingKeepalive } from "./server_keepalive";
import { FleetPollHysteresis } from "./fleet_poll_hysteresis";
import { FleetPostureStateWriter } from "./fleet_posture_state";
import { WindowModeStateWriter, windowModeFacts } from "./fleet_window_mode_state";
import { recordPostureState } from "./fleet_posture_feed";
import { HostFileClient } from "./fleet_host_fs/host_file_client";
import { AmicoHostFileSystemProvider } from "./fleet_host_fs/provider";
import { mountAmicoHostFs } from "./fleet_host_fs/mount";
import { type CapabilityLabel } from "./fleet_host_fs/mount_policy";
import {
  readHubClientConfig,
  bootPosture,
  startHubClientSession,
  guardReservedHubPort,
  type HubClientSession,
} from "./hub_client";
import { stopServer } from "./stop_server";
import { ensureEulaAccepted, registerEulaCommand, registerEulaGateSurface } from "./eula";
import { quitAmicode } from "./quit_command";
import { pushEngineState, pushFleetRole } from "./engine_state_push";
import type { QueueView } from "./qick_job_server";
import { postDeviceStatus, postDeviceActions, postDeviceActivate } from "./inspector_bridge";

// ============================================================================
// Extension entry point. Boot order on activate:
//   0. EULA gate — decline ⇒ inert (see eula.ts); accept ⇒ continue
//   1. Register UI surfaces (trees, inspector, status bar, commands)
//   2. Start watching /tmp/amicode-runs/latest/ for new runs
//   3. Write per-session opencode project dir with AGENTS.md
//   4. Spawn `opencode serve` with PATH augmented to find the amico CLI
//   5. SSE-subscribe once opencode is healthy
// ============================================================================

let serverManager: ServerManager | undefined;
let amicodeService: { url: string; authHeader: string } | undefined;
let statusBar: StatusBarManager | undefined;
// #1571: set on the adopted path when the stale-engine audit wires its restart;
// the persistent status-bar indicator's click (amicode.restartStaleEngine) runs it.
let staleEngineRestart: (() => Promise<void>) | undefined;
let sseClient: OpencodeEventClient | undefined;
/** #1788 (S3): the passive-notification watcher — observes the sseClient's
 *  parsed events (no new connection) and raises VS Code notifications on
 *  followed sessions. Created once per activation, before any posture branch
 *  can construct the sseClient it rides on. */
let followedSessionWatcher: FollowedSessionWatcher | undefined;
let runsManager: RunsManager | undefined;
let opencodeReadyUrl: URL | undefined;
/** Set once the binary + vault are known; the watcher's onRunFinished closure
 *  and the distillNow command read it lazily (undefined = distiller disabled). */
let distillerSetup: DistillerSetup | undefined;
/** Device Inspector poll timer (Spec A §5.1) — cleared on deactivate. */
let devicePollTimer: ReturnType<typeof setInterval> | undefined;
/** Fleet client tunnel poll — when the machine is a fleet client (guard `exit 1`), we don't spawn. */
let fleetClientPoll: ReturnType<typeof setInterval> | undefined;
/** Fleet heartbeat producer (#1375) — periodically POSTs this machine's roster
 *  row with a fresh last_report so peers see it as reachable. */
let fleetHeartbeat: FleetHeartbeat | undefined;
/** #1760 P4: the hub client session — set when amicode.hubServerUrl armed the
 * hub-host client posture (spawn NOTHING; every server resolution = the hub
 * URL). Undefined = the base posture. */
let hubSession: HubClientSession | undefined;

const DEVICE_POLL_MS = 2500; // mirror the RunsManager cadence

/** #1106: the fleet-projection verb runner — set once in activate() once the
 *  amico CLI launcher dir is known (PATH-augmented exactly like the server
 *  spawn's PATH, so `amico` resolves in the extension host and an enrolled
 *  machine never misroutes to the CLI-absent branch). Undefined until then →
 *  the fleet_topology default (PATH-only). */
let fleetVerbRunner: (() => VerbRunResult) | undefined;

/** Fleet client detection — #1106 (P3b-2): the role comes from the
 *  verb-refreshed projection cache through @amicode/schema's reader
 *  (fleet_topology.ts), NEVER the raw fleet.json — amicissimo parses and
 *  publishes, amicode consumes. A fleet client (role="client", guard
 *  installed) must NOT spawn a local server; it rides the tunnel. This check
 *  prevents the "opencode failed to start within 30s" storm when the guard
 *  correctly `exit 1`s. (#338; the raw-read removal is #1106.)
 *
 *  The projection read's rendered states surface to the caller's log: the
 *  bootstrap exception (exit 75 / CLI-absent — base-standalone STATED with
 *  the pointer, the mode field untouched), a broken cache (the reader's loud
 *  rejection + the refresh pointer), and the D1 freshness verdict each render
 *  — never a silent fallthrough, never a raw-file read. The GUARD remains the
 *  enforcement (it fails closed on a broken verb); this check is the UX layer. */
// ============================================================================
// #1549 — the harness switcher. One registry, two fronts: the palette command
// and the composer control (via the engine's GET/POST /amicode/harness routes)
// both render from currentHarnessMenu's serialization and both consult
// decideHarnessSwitch before anything persists or restarts.
// ============================================================================

/** The current registry menu for the running settings — the ONE serialization
 *  the options file publishes and both fronts render. Entitlements resolve
 *  from the ops-dir entitlements.toml, the same file the mode-card gate reads. */
function currentHarnessMenu(cfg: vscode.WorkspaceConfiguration) {
  return harnessMenu({
    current: cfg.get<string>("harness", "opencode"),
    entitlements: readLocalEntitlements(path.join(os.homedir(), ".amico", "amicode")).entitlements,
    settingsBag: {
      opencodeBinary: cfg.get<string>("opencodeBinary", ""),
      telaioBinary: cfg.get<string>("telaioBinary", ""),
      telaioAppDir: cfg.get<string>("telaioAppDir", ""),
    },
  });
}

/** Publish the registry menu for the engine's GET /amicode/harness. Best-
 *  effort: a failed write must never block boot — the composer control simply
 *  stays hidden until the next publish. */
function publishHarnessOptions(cfg: vscode.WorkspaceConfiguration, log: (line: string) => void): void {
  try {
    writeHarnessOptionsFile(currentHarnessMenu(cfg));
  } catch (e) {
    log(`[harness] options publish failed — ${(e as Error).message}`);
  }
}

function isFleetClientGuard(binary: string | undefined, log: (line: string) => void = () => {}): boolean {
  // #1261 (AC3): the never-fork decision is PLATFORM-AGNOSTIC — NO darwin gate.
  // The guard binary is the OS-neutral installed signal; the role comes from
  // the projection (fleet_topology, already OS-neutral). A client spawns no
  // local engine on mac, linux, OR WSL alike — removing the old
  // `process.platform !== "darwin"` early-return that let a linux/WSL client
  // silently cold-spawn one (the ADR-0005 split-brain, #1227).
  if (!binary || !binary.endsWith(FLEET_GUARD_BINARY_SUFFIX)) return false;
  const decision = readFleetTopologyWithRefresh({ runVerb: fleetVerbRunner });
  if (decision.state.kind === "ok" && decision.state.verdict !== undefined) {
    log(`[fleet] projection freshness: ${decision.state.verdict}${decision.state.advisory === undefined ? "" : ` — ${decision.state.advisory}`}`);
  }
  if (decision.bootstrap !== null) {
    log(`[fleet] ${decision.bootstrap.stated}`);
    return false; // the base-standalone floor: spawn locally (stated, not silent)
  }
  if (decision.state.kind === "broken") {
    log(`[fleet] ${decision.state.detail}`);
    return false; // honest degraded spawn — the guard still enforces client refusal
  }
  if (decision.state.kind === "absent") {
    log(`[fleet] ${decision.state.detail}`);
    return false;
  }
  return divertToFleetRelay(binary, decision.state);
}

/** #398 (slice 4e): the fleet activation config, read from the workspace
 *  settings into the env-agnostic shape resolveFleetActivation applies
 *  (env equivalents — AMICODE_FLEET_HUB_URL / AMICODE_FLEET_TUNNEL_ALIAS /
 *  AMICODE_FLEET_TUNNEL_CONFIG — override these per fleet_activation.ts).
 *  Empty strings are absent: NO activation config → the fleet option is
 *  never passed → byte-identical base. The posture tuning keys default to
 *  0 = "unset" (the fixture defaults stand; a positive value overrides). */
function readFleetActivationConfig(cfg: vscode.WorkspaceConfiguration): FleetActivationConfig {
  const num = (key: string): number | undefined => {
    const v = cfg.get<number>(key, 0);
    return Number.isFinite(v) && v > 0 ? v : undefined;
  };
  const str = (key: string): string | undefined => {
    const v = cfg.get<string>(key, "");
    return v.trim() !== "" ? v : undefined;
  };
  return {
    hubUrl: str("fleetHubUrl"),
    tunnelAlias: str("fleetTunnelAlias"),
    tunnelConfigPath: str("fleetTunnelConfigPath"),
    overlaySource: str("fleetOverlaySource"),
    posture: {
      ...(num("fleetDegradedLatencyP95Ms") !== undefined ? { degradedLatencyP95Ms: num("fleetDegradedLatencyP95Ms") } : {}),
      ...(num("fleetDegradedWindowSamples") !== undefined ? { degradedWindowSamples: num("fleetDegradedWindowSamples") } : {}),
      ...(num("fleetHubDownConsecutiveNoResponses") !== undefined
        ? { hubDownConsecutiveNoResponses: num("fleetHubDownConsecutiveNoResponses") }
        : {}),
      ...(num("fleetRecoveryConsecutiveHealthy") !== undefined
        ? { recoveryConsecutiveHealthy: num("fleetRecoveryConsecutiveHealthy") }
        : {}),
    },
  };
}

/** #1260: the fleet transport provider selector (`amicode.fleetTransport`),
 *  read into the wiring's fleetTransport option. Empty/unset → undefined → the
 *  wiring defaults to `ssh` (today's launchd-forward behavior, byte-identical).
 *  A disabled or not-yet-shipped provider yields the honest hub-down, never a
 *  silent fallback to another provider (the selection is resolved in the
 *  wiring via resolveFleetTransportKind). */
function readFleetTransportOption(cfg: vscode.WorkspaceConfiguration): { kind?: string } {
  const kind = cfg.get<string>("fleetTransport", "").trim();
  return kind !== "" ? { kind } : {};
}

/** Drive-line + qubit list from a device card's YAML frontmatter (§3.1). The
 *  card is durable knowledge (vault); this only READS it. Never throws. */
function readDeviceCard(cardPath: string): { driveLines: DriveLine[]; qubits: string[] } | undefined {
  try {
    const md = fs.readFileSync(cardPath, "utf8");
    const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) return undefined;
    const fm = parseYaml(m[1]) as Record<string, unknown>;
    const dlRaw = Array.isArray(fm.drive_lines) ? (fm.drive_lines as Record<string, unknown>[]) : [];
    const driveLines: DriveLine[] = dlRaw
      .filter((d) => d && typeof d === "object" && typeof d.id === "string")
      .map((d) => ({
        id: String(d.id),
        target: typeof d.target === "string" ? d.target : undefined,
        kind: typeof d.kind === "string" ? d.kind : undefined,
      }));
    const qubits =
      typeof fm.qubits === "number"
        ? Array.from({ length: fm.qubits }, (_v, i) => `Q${i + 1}`)
        : Array.isArray(fm.qubits)
          ? (fm.qubits as unknown[]).map(String)
          : [...new Set(driveLines.map((d) => d.target).filter((t): t is string => !!t))];
    return { driveLines, qubits };
  } catch {
    return undefined;
  }
}

/** Poll tick (Spec A §3, §5.1) — now posts to the Work Column bridge instead
 *  of the deleted Device Inspector webview. Dormant until `amicode.device.name`
 *  + `amicode.device.graph` are set. */
async function refreshDeviceInspector(channel: vscode.OutputChannel): Promise<void> {
  const cfg = vscode.workspace.getConfiguration("amicode");
  const deviceName = (cfg.get<string>("device.name", "") || "").trim();
  const graphPath = (cfg.get<string>("device.graph", "") || "").trim();
  if (!deviceName || !graphPath) return;

  try {
    const loaded = loadGraph(fs.readFileSync(graphPath, "utf8"));
    if (!loaded.ok) {
      channel.appendLine(`[device] graph ${graphPath} failed to load: ${loaded.error}`);
      return;
    }
    const stateFile = path.join(amicodeOpsDir(), "devices", deviceName, "state.json");
    let state = {};
    try {
      state = parseStateJson(fs.readFileSync(stateFile, "utf8"));
    } catch {
      /* no state yet → everything reads uncharacterized (honest) */
    }
    const card = readDeviceCard((cfg.get<string>("device.card", "") || "").trim());

    let queue: QueueView = { running: undefined, pending: [] };
    let onlineChannels: string[] | undefined;
    let capabilities: string[] | undefined;
    let mainConfig;
    const endpoint = (cfg.get<string>("device.endpoint", "") || "").trim();
    if (endpoint) {
      const client = new SchusterJobServer({ baseUrl: endpoint });
      const q = await client.queue();
      if (q.ok) queue = q.value;
      const h = await client.health();
      if (h.ok) {
        onlineChannels = h.value.channels;
        capabilities = h.value.capabilities;
      }
      const mc = await client.mainConfig("hw");
      if (mc.ok) mainConfig = mc.value ?? undefined;
    }

    const now = Date.now();
    const status = buildDeviceStatus({
      graph: loaded.graph,
      state,
      now,
      driveLines: card?.driveLines ?? [],
      qubits: card?.qubits,
      onlineChannels,
      mainConfig,
    });
    const entitled = capabilityHint("qilc", capabilities);
    const { ranked_actions } = nextActions(loaded.graph, state, queue, now, { entitled });

    postDeviceStatus(deviceName, status);
    postDeviceActions(deviceName, ranked_actions);
    postDeviceActivate(deviceName);
  } catch (e) {
    channel.appendLine(`[device] refresh error: ${(e as Error).message}`);
  }
}

/** Run dirs with a cooperative stop in flight (escalation timer armed) — a
 *  second Stop click must not stack a second dialog. */
const pendingStops = new Set<string>();

// Domain-pack gate (ADR 0008): quantum-control is the first and only domain
// pack, always active today. The gate's former consumer (the Julia-setup
// auto-offer) moved to agent-driven, on-block surfacing — the domain stays
// implicit until a second domain pack exists.

/** #1447 (W2): this machine's own stable id for the fleet-peer provider —
 *  the SAME value readLocalDevice()/buildBootSelfReportRow/the heartbeat use
 *  (canonical.host on a server/standalone, else os.hostname()). Threaded into
 *  startAmicodeService so the fleet-sessions route serves the machine-keyed
 *  N-peer projection. Defensive: any resolution failure yields undefined, and
 *  the service then keeps the legacy 2-source projection (byte-identical). */
function resolveLocalMachineId(): string | undefined {
  try {
    const id = defaultFleetSectionDeps({}).readLocalDevice?.()?.machineId;
    return typeof id === "string" && id.trim() !== "" ? id : undefined;
  } catch {
    return undefined;
  }
}

export async function activate(ctx: vscode.ExtensionContext): Promise<void> {
  const opencodeChannel = vscode.window.createOutputChannel("Amicode — opencode");
  const runsChannel = vscode.window.createOutputChannel("Amicode — runs");
  const devicesChannel = vscode.window.createOutputChannel("Amicode — devices");
  ctx.subscriptions.push(opencodeChannel, runsChannel, devicesChannel);

  // EULA gate — before ANYTHING else activates (no staging, no server spawn,
  // no views, no commands). Declining registers only the inert surface (a
  // status bar item, a notice in the sidebar view, and `amicode.reviewEula`);
  // Amicode stays off until the user reads and accepts the EULA. Acceptance is
  // per machine and keyed on the EULA version — a material EULA change
  // re-prompts everyone.
  if (!(await ensureEulaAccepted(ctx, (l) => opencodeChannel.appendLine(l)))) {
    registerEulaGateSurface(ctx, (l) => opencodeChannel.appendLine(l));
    return;
  }
  registerEulaCommand(ctx, (l) => opencodeChannel.appendLine(l));

  // Runs root (resolved early — the inspector needs it for its CSP resource roots).
  const runsRoot = resolveRunsRoot(vscode.workspace.getConfiguration("amicode").get<string>("runsRoot", ""));

  // #161: stage the Pasqal connector into the ops dir at every activation —
  // the DEFAULT path the fork's Connections panel resolves when
  // $AMICO_PASQAL_VALIDATOR is unset (<opsDir>/scripts/pasqal-connector/).
  // Always-copy: the default path is extension-owned (overrides live behind
  // the env var, elsewhere), so the refresh can't clobber user work and every
  // extension update ships the current script. Never blocks activation.
  try {
    const pasqal = stagePasqalConnector(ctx.extensionPath);
    opencodeChannel.appendLine(`[pasqal] connector staged: ${pasqal.dir} (${pasqal.staged.join(", ")})`);
  } catch (e) {
    opencodeChannel.appendLine(`[pasqal] connector staging failed: ${(e as Error).message}`);
  }

  // #533/#761: stage every mode card (two directors, the four D3-seeded role
  // cards, and the worker) into the
  // global opencode agents directory so they appear in the agent picker.
  // Same always-copy semantics as Pasqal staging: extension-owned,
  // overwrite-on-activate, never blocks activation. When the premium
  // entitlement is present and an overlay source resolves, method-class
  // overlay fields merge in (#761); the receipt next to the staged cards is
  // the provenance record, and a rejected overlay is logged, never silent.
  try {
    const modes = stageModCards(ctx.extensionPath);
    const mergedNote = modes.merges.length > 0 ? `; ${modes.merges.length} overlay merge(s)` : "";
    const removedNote = modes.removed.length > 0 ? `; removed stale: ${modes.removed.join(", ")}` : "";
    opencodeChannel.appendLine(
      `[modes] cards staged: ${modes.dir} (${modes.staged.join(", ")})${mergedNote}${removedNote}`,
    );
    for (const rej of modes.rejections) {
      opencodeChannel.appendLine(
        `[modes] overlay rejected (${rej.overlay_id}${rej.card ? ` → ${rej.card}` : ""}): ${rej.reason}`,
      );
    }
  } catch (e) {
    opencodeChannel.appendLine(`[modes] mode-card staging failed: ${(e as Error).message}`);
  }

  // #804: stage the director-mode BUNDLES (card + gate pack + roles +
  // manifest per mode) into the global config's modes/ root — atomic,
  // liveness-locked, receipt-audited. The doctor probes the deployed bundles
  // with the same shared validator. Legacy card staging ABOVE stays
  // AUTHORITATIVE (the source flip lands with the role-cards slice); this
  // stage never touches the legacy agents dir and never blocks activation.
  try {
    const bundles = stageModeBundles(ctx.extensionPath, opencodeGlobalConfigRoot());
    const stealNote = bundles.steals.length > 0 ? `; ${bundles.steals.length} stale lock(s) stolen` : "";
    opencodeChannel.appendLine(
      `[modes] bundles staged: ${bundles.dir} (${bundles.modes.map((m) => m.mode).join(", ")})${stealNote}`,
    );
  } catch (e) {
    opencodeChannel.appendLine(`[modes] mode-bundle staging failed: ${(e as Error).message}`);
  }

  // #561: stage ~/.local/bin/opencode symlink → best available binary
  // (managed canonical > vendored bootstrap > skip). Idempotent, never throws.
  stageOpencodeCliLink(ctx.extensionPath);

  // Provision the Pasqal validator's interpreter (the fresh-install fix): a
  // venv from the STAGED requirements.txt, handed to the server spawn as
  // AMICO_PYTHON — the override the fork's validator spawn resolves before
  // falling back to bare `python3` (which on a fresh machine has no
  // pasqal-cloud → validator exit 1 → the panel's misleading "unreachable").
  // Fast path (stamped venv or host $AMICO_PYTHON) resolves synchronously;
  // the slow path (fresh install / requirements change) provisions in the
  // BACKGROUND — never blocks activation — then injects into the live spawn
  // env (ServerManager re-reads it at start()) and bounces the server via the
  // existing restart command, so a fresh install self-heals without a reload.
  let amicoPython: string | undefined;
  let currentSpawnEnv: Record<string, string> | undefined;
  // The selected harness's spawn-env additions + its config appetite
  // (ADR-0011's adapter seam, #682): set at the resolution sites, consumed
  // by spawnEnv — ONE integration point instead of four site merges.
  // Defaults keep the opencode path byte-identical.
  let harnessEnvCurrent: Record<string, string> = {};
  let harnessConsumesOpencodeConfig = true;
  try {
    if (needsProvision()) {
      opencodeChannel.appendLine(`[pasqal] python provisioning (background): ${pasqalVenvDir()}`);
      void provisionPasqalPython().then((r) => {
        if (r.ok) {
          amicoPython = r.pythonPath;
          if (r.provisioned) {
            if (currentSpawnEnv) currentSpawnEnv.AMICO_PYTHON = r.pythonPath;
            opencodeChannel.appendLine(
              `[pasqal] python provisioned: ${r.pythonPath} — restarting server to pick it up`,
            );
            void vscode.commands.executeCommand("amicode.restartServer");
          }
        } else {
          opencodeChannel.appendLine(`[pasqal] ${r.message}`);
        }
      });
    } else {
      const r = await provisionPasqalPython(); // no-op resolve: stamped venv or host override
      if (r.ok) amicoPython = r.pythonPath;
    }
  } catch (e) {
    opencodeChannel.appendLine(`[pasqal] python provisioning failed: ${(e as Error).message}`);
  }
  // Run-corpus telemetry (feat/telemetry-bearer-auth): auth is the user's
  // EXISTING Solve/cloud bearer token from ~/.amico/cloud.json — no ingest secret
  // to manage here. resolveTelemetryContext reads it fresh per spawn, so
  // connecting/rotating the cloud key takes effect on the next respawn. One
  // per-activation session id groups this activation's runs.
  const telemetrySessionId = mintTelemetrySession();

  /** One builder for every server spawn site: threads the CURRENT amicoPython
   *  (closure read — late provisioning is picked up by later respawns) and
   *  keeps a handle on the live env object for the background self-heal. Also
   *  resolves a FRESH TelemetryContext per spawn, so a late consent answer, a
   *  cloud-key connect, or a config change activates on the next respawn;
   *  buildServerSpawnEnv applies the consent gate, so NO OTLP var is added until
   *  enabled + consent + endpoint + token all hold (the exporter stays dormant
   *  otherwise). */
  const spawnEnv = (
    o: Omit<Parameters<typeof buildServerSpawnEnv>[0], "amicoPython" | "telemetry">,
  ): Record<string, string> => {
    // The harness gate (#682): a harness that doesn't consume the opencode
    // config-content injection gets none — behavior-as-files is that
    // harness's own contract. The default (true) passes through untouched.
    const gated = harnessConsumesOpencodeConfig ? o : { ...o, configContent: "" };
    const env = buildServerSpawnEnv({
      ...gated,
      amicoPython,
      telemetry: resolveTelemetryContext(ctx, { sessionId: telemetrySessionId }),
    });
    // the harness's own additions (telaio: TELAIO_APP_DIR — the app shelf)
    Object.assign(env, harnessEnvCurrent);
    // #1596 (ADR 0020): fleet server/hub role exemption — engines that serve
    // fleet clients must never self-exit on the idle timer. Read the topology
    // LAZILY at spawn time so a late enrollment is picked up on the next
    // respawn. The env var is consumed by the engine overlay's self-shutdown
    // module (process.env.AMICO_ENGINE_ROLE_EXEMPT === "1").
    {
      const topo = readFleetTopology();
      if (topo.kind === "ok" && topo.role === "server") {
        env.AMICO_ENGINE_ROLE_EXEMPT = "1";
      }
    }
    // Data & Storage overrides (#378): inject OPENCODE_DB / OPENCODE_CONFIG_DIR
    // from the user's VS Code settings when non-empty. On cold start + on
    // restartServer, the new env reaches the fresh server process.
    const cfg = vscode.workspace.getConfiguration("amicode");
    const sessionDb = cfg.get<string>("sessionDatabase", "");
    const configDirOverride = cfg.get<string>("configDir", "");
    if (sessionDb) env.OPENCODE_DB = sessionDb;
    if (configDirOverride) env.OPENCODE_CONFIG_DIR = configDirOverride;
    return (currentSpawnEnv = env);
  };

  /** Is the telemetry gate open RIGHT NOW? Threaded into buildOpencodeConfigContent
   *  at each spawn site so the config's experimental.openTelemetry (span generation)
   *  tracks the SAME gate as the exporter env — armed-exporter-no-spans is exactly
   *  the whole-pipeline bug this couples away. */
  const telemetryOpen = (): boolean =>
    telemetryGateOpen(resolveTelemetryContext(ctx, { sessionId: telemetrySessionId }));

  // First-run consent (#2109; fire-and-forget). Until answered the gate stays
  // shut. The spawn env + config are resolved fresh per spawn, so on Enable a
  // server restart is enough for capture to start on THIS boot.
  void maybePromptTelemetryConsent(ctx, {
    onEnable: () => {
      if (serverManager) void vscode.commands.executeCommand("amicode.restartServer");
    },
  });

  // 1. UI surfaces — Workspace sidebar (webview, #673)
  //    #1321: the read-only fleet section reads the host-owned roster + this
  //    machine's posture and pushes them to the webview. Manage stays honestly
  //    disabled until the Fleet Manager tab (#1322) registers its command.
  // #1451 — the single host-held FleetFocusStore. Every focus change posts ONE
  // `{source:"amicode", kind:"fleet-focus", machineId}` down-message over the
  // chat_bridge to the overlay (the chat panel); W4b (#1453) is the consumer.
  // Focusing a machine NEVER connects/attaches it — it only scopes the working
  // surfaces and pushes focus to the overlay.
  // #1764 — the FLEET section re-render hook, late-bound once the sidebar
  // provider exists (it is constructed below, after the focus host).
  let rerenderFleetSection: (() => void) | undefined;
  const fleetFocusStore = createFleetFocusHost({
    postToOverlay: (m) => { void ChatPanel.peek()?.postMessage(m); },
    // #1764 — after the overlay post, re-render the FLEET section so the
    // focused machine shows; isolated inside the focus host.
    onChange: () => rerenderFleetSection?.(),
    log: (line) => opencodeChannel.appendLine(line),
  });
  // #1764 — the shared chat-session launcher: open-or-reveal the chat panel and
  // deliver one navigate envelope exactly once (immediately when the panel's app
  // is ready, else queued for app-ready under a deadline). Sidebar Troubleshoot,
  // Add machine, and the boot-warning Troubleshoot all launch through it. The
  // frame/credential/project bindings below are read at launch time, which the
  // server-ready check gates to after they are initialized.
  const chatSessionLauncher = createChatSessionLauncher({
    isServerReady: () => !!opencodeReadyUrl,
    openOrReveal: () => {
      const readyUrl = opencodeReadyUrl!;
      return ChatPanel.openOrReveal(ctx, frameUrl() ?? readyUrl, serverAuthToken(serverPassword), opencodeProject.projectDir);
    },
    warn: (m) => { void vscode.window.showWarningMessage(m); },
    log: (line) => opencodeChannel.appendLine(line),
  });
  const sidebarProvider = new SidebarViewProvider(ctx.extensionUri, undefined, defaultFleetSectionDeps({
    // #1764 — sidebar Troubleshoot + Add machine launch through the shared launcher.
    launchSession: (prompt) => chatSessionLauncher.launch(prompt),
    // #1363 — a CLIENT proxy-reads the host's roster through the live local
    // amicode service. Lazy: the service boots AFTER this construction, so read
    // the module-level handle at call time (null until up ⇒ honest degrade).
    serviceEndpoint: () =>
      amicodeService ? { origin: new URL(amicodeService.url).origin, authHeader: amicodeService.authHeader } : null,
    // #1413 (ADR 0030 §D6): the connect-to-device Quick Pick handler. Builds a
    // production FleetConnectDeps from the live service handle, roster, topology,
    // and VS Code APIs, then delegates to handleConnectToDevice. Fire-and-forget
    // from the sidebar (async errors are logged, never thrown to the webview).
    connectToDevice: (msg) => {
      const rosterPath = fleetRosterCachePath();
      const connectDeps: FleetConnectDeps = {
        readRoster: (): RosterRow[] => {
          try {
            if (!fs.existsSync(rosterPath)) return [];
            const parsed = parseRosterDocument(JSON.parse(fs.readFileSync(rosterPath, "utf8")));
            return parsed.ok ? parsed.doc.rows : [];
          } catch { return []; }
        },
        readTopology: () => readFleetTopology(),
        attachToDevice: async (payload) => {
          const svc = amicodeService;
          if (!svc) {
            opencodeChannel.appendLine("[fleet] attach failed: amicodeService is not set (service not booted?)");
            return { ok: false, reason: "Amicode service not running on this machine" };
          }
          const url = `${svc.url}/amicode/fleet/attach`;
          opencodeChannel.appendLine(`[fleet] attach: POST ${url} machine_id=${payload.machine_id}`);
          try {
            const res = await fetch(url, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: svc.authHeader },
              body: JSON.stringify(payload),
            });
            if (!res.ok) {
              opencodeChannel.appendLine(`[fleet] attach failed: HTTP ${res.status} from ${url}`);
              return { ok: false, reason: `local service returned HTTP ${res.status}` };
            }
            const body = await res.json() as { ok?: boolean; switched?: boolean; error?: string };
            if (!body.ok) {
              opencodeChannel.appendLine(`[fleet] attach failed: server refused — ${body.error ?? "no reason"}`);
              return { ok: false, reason: body.error ?? "server refused the request" };
            }
            return { ok: true, switched: body.switched };
          } catch (e) {
            const msg = (e as Error).message;
            opencodeChannel.appendLine(`[fleet] attach failed: fetch error — ${msg}`);
            return { ok: false, reason: `could not reach local service at ${url} (${msg})` };
          }
        },
        connectRemoteSsh: (sshAlias) => connectToDeviceOverRemoteSsh(sshAlias),
        goStandalone: () => { void vscode.commands.executeCommand("amicode.fleet.goStandalone"); },
        isRemoteSshAvailable: () => isRemoteSshAvailable(),
        reloadWindow: () => Promise.resolve(vscode.commands.executeCommand("workbench.action.reloadWindow")) as Promise<void>,
        showQuickPick: (items, opts) => Promise.resolve(vscode.window.showQuickPick(items, opts)) as any,
        showWarningMessage: (m, ...items) => Promise.resolve(vscode.window.showWarningMessage(m, ...items)),
        showInformationMessage: (m, ...items) => Promise.resolve(vscode.window.showInformationMessage(m, ...items)),
      };
      void handleConnectToDevice(msg as ConnectToDeviceMessage, connectDeps).catch((e) => {
        opencodeChannel.appendLine(`[fleet] connect-to-device error: ${(e as Error).message}`);
      });
    },
    // #1451 — focus a fleet machine: set the host-held FleetFocusStore. A local
    // machine collapses to home (fleet_focus.setFocus). DISTINCT from connect:
    // it never attaches — it only scopes the working surfaces, and the store's
    // onChange pushes focus to the overlay (chat panel) for W4b (#1453).
    focusMachine: (msg) => applyFocusRequest(fleetFocusStore, msg),
    // #1764 — the focused-machine read: the real focus host, nothing for home.
    readFocusedMachineId: () => fleetFocusStore.scopedMachineId,
  }));
  rerenderFleetSection = () => sidebarProvider.rerenderFleetSection();
  ctx.subscriptions.push(
    vscode.window.registerWebviewViewProvider("amicode.workspace", sidebarProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
  );
  // Mute the "Chat with Amico" button when a chat panel is open
  ChatPanel.onLiveChange((count) => sidebarProvider.setChatActive(count > 0));
  // #663: when the user picks a project in the composer dropdown, update
  // the sidebar with the appropriate mode. mode controls expand/collapse
  // behavior: "reset" for explicit selection, "expand" for session/tab switch.
  ChatPanel.onProjectSelected((path, mode) => sidebarProvider.setActiveProject(path, mode));
  // #1036: the Preview tab's "Find in sidebar" (dedicated bridge kind) and the
  // amicode.revealInSidebar command (palette / keybinding) both land here.
  ChatPanel.onRevealInSidebar((filePath) => void sidebarProvider.revealFile(filePath));
  ctx.subscriptions.push(
    vscode.commands.registerCommand("amicode.revealInSidebar", async (target?: unknown) => {
      // Palette / keybinding: no argument → the active text editor's file. A
      // caller may pass an absolute path or a Uri. Anything else is a silent no-op.
      const fromUri = target instanceof vscode.Uri ? target.fsPath : undefined;
      const filePath =
        typeof target === "string" ? target : (fromUri ?? vscode.window.activeTextEditor?.document.uri.fsPath);
      if (filePath) await sidebarProvider.revealFile(filePath);
    }),
  );
  ChatPanel.onPreviewVisibleChildren((root, relativeDirectory) => sidebarProvider.previewVisibleChildren(root, relativeDirectory));
  // #1551: the self-owned enable-control act. The composer scrim's CTA posts a
  // `fleet-enable-control` envelope (carrying the target owner machineId +
  // sessionID); here we show the ADR 0034 D4 native modal and, on confirm, mint
  // the self-owned control grant via the LIVE fleet-peer provider + enroll-seeded
  // authority resolver + grant store. Grant persistence is what flips the state:
  // the next GET /amicode/fleet/sessions poll re-resolves the projected
  // `amicode_control` to `interactive` and the driving banner lights — the app
  // never self-declares interactive (the SoT projection is the source of truth).
  ChatPanel.onFleetEnableControl(async ({ ownerMachineId, sessionID }) => {
    const selfMachineId = resolveLocalMachineId();
    if (!selfMachineId) return; // standalone / unenrolled → no self identity, nothing to mint
    const provider = buildFleetPeerProvider({ localMachineId: selfMachineId });
    let roster: ReturnType<typeof readRosterRows> = [];
    try { roster = readRosterRows(); } catch { roster = []; }
    // Identity keys (roster fingerprints) recorded on the grant; machineId is the
    // honest fallback when a row carries no identity_key yet.
    const identityKeyOf = (machineId: string): string =>
      roster.find((r) => r.machine_id === machineId)?.identity_key ?? machineId;
    const peerName = provider.rosterLookup(ownerMachineId)?.name ?? ownerMachineId;
    const outcome = await handleEnableControlRequest(
      { ownerMachineId, sessionID },
      {
        self: { machineId: selfMachineId, identityKey: identityKeyOf(selfMachineId) },
        targetIdentityKey: (id) => identityKeyOf(id),
        // The base is self-owned (the operator owns both machines); the
        // shared-peer flip to request-control is the #1545 handshake.
        ownershipOf: () => "self-owned",
        getServingPeers: () => provider.getServingPeers(),
        readPeerToken: (id) => ({ ok: provider.readPeerToken(id).ok }),
        resolveAuthority: (id) => resolveLifecycleAuthority(id),
        // #1562 SELF-HEAL: a self-owned, serving, token-held peer whose
        // lifecycle-authority record is missing (any fleet enrolled before
        // authority-seeding landed) records self as the authority, then proceeds.
        // The handler gates this strictly on self-owned — a shared peer never
        // reaches here (no privilege bleed).
        recordAuthority: (rec) => recordLifecycleAuthority(rec),
        now: () => new Date().toISOString(),
        // ADR 0034 D4: the one net-new native-modal confirm.
        confirm: async (owner) => {
          const name = provider.rosterLookup(owner)?.name ?? owner;
          const choice = await vscode.window.showWarningMessage(
            `Enable control of ${name}?`,
            {
              modal: true,
              detail: "This window will be able to drive that remote session — send prompts and act on your behalf — until you close it.",
            },
            "Enable control",
          );
          return choice === "Enable control";
        },
      },
    );
    if (outcome.outcome === "minted") {
      void vscode.window.showInformationMessage(`Amicode: control enabled — now driving ${peerName}.`);
    } else if (outcome.outcome === "peer-unreachable") {
      // #1562: DISTINCT copy — the peer is genuinely not reachable, not "unverified".
      void vscode.window.showWarningMessage(
        `Amicode: couldn't enable control of ${peerName} — it isn't reachable right now (not serving, or no reader token).`,
      );
    } else if (outcome.outcome === "shared-requires-approval") {
      // #1562: DISTINCT copy — a shared peer needs its owner's approval (#1545).
      void vscode.window.showWarningMessage(
        `Amicode: ${peerName} is a shared peer — enabling control needs its owner's approval.`,
      );
    } else if (outcome.outcome === "authority-not-established") {
      // #1562: DISTINCT copy — a foreign lifecycle authority we won't overwrite.
      void vscode.window.showWarningMessage(
        `Amicode: couldn't enable control of ${peerName} — its lifecycle authority is held by another machine. Re-enroll the peer from this machine to establish authority.`,
      );
    } else if (outcome.outcome === "issue-failed") {
      void vscode.window.showWarningMessage(
        `Amicode: couldn't enable control of ${peerName} — grant issuance failed (${outcome.reason}).`,
      );
    }
  });
  registerOnboardingPanel(ctx); // #433 — Stage 0 model-setup webview
  registerHarmoniqsConnectCommand(ctx); // Connect Provider dialog's branded Harmoniqs row
  // Heals a provider.harmoniqs entry written by an OLDER extension version
  // whose model shape predates a protocol-safety fix (e.g. limit.output --
  // without this, every real chat turn 400s forever, since upgrading the
  // extension alone never rewrites an already-written opencode.json, and
  // the generic re-auth flow for an existing entry never touches the model
  // shape either). No-op when there's nothing to heal.
  reconcileHarmoniqsProviderConfig();
  // #1322: the standalone Fleet & Versions panel is retired; its command
  // (amicode.fleet.versions) + amicode.openFleetManager now route to the Fleet
  // Manager Work Column tab. registerFleetPanel stays a no-op (retired).
  registerFleetPanel(ctx);
  registerFleetManagerCommands(ctx);
  // #2001: the What's-new page — last-seen version in globalState (per
  // machine) + "Amicode: What's New" (reveal the chat, then open the page;
  // posted twice like postComputeConnect so a cold iframe still hears it).
  configureWhatsNew(ctx.globalState);
  registerWhatsNewCommand(ctx, {
    postToAll: (msg) => {
      void vscode.commands.executeCommand("amicode.openChat");
      ChatPanel.postToAll(msg);
      setTimeout(() => ChatPanel.postToAll(msg), 1500);
    },
  });

  // #1375: fleet heartbeat producer — periodically re-POSTs this machine's
  // roster row with a fresh last_report so peers see it as reachable. Lazy
  // resolution: identity + service endpoint resolve at tick time (not at
  // construction) because the service may not be up yet. Start unconditionally —
  // resolveIdentity returns null for standalone/unenrolled and tick no-ops.
  fleetHeartbeat = new FleetHeartbeat({
    resolveIdentity: () => {
      try {
        const localDeps = defaultFleetSectionDeps({});
        const local = localDeps.readLocalDevice?.();
        if (!local || local.serveStance === "standalone") return null;
        const topology = readFleetTopology();
        const sshAlias = (topology.kind === "ok" ? topology.canonical?.sshAlias : undefined) ?? local.machineId;
        // Read the configured transport (defaults to "ssh" when unset).
        const cfg = vscode.workspace.getConfiguration("amicode");
        const transport = cfg.get<string>("fleetTransport", "").trim() || "ssh";
        // For tailscale transport, resolve this machine's MagicDNS peer_origin
        // so peers can push heartbeats via HTTPS instead of SSH.
        let peer_origin: string | undefined;
        if (transport === "tailscale") {
          const { execFileSync } = require("node:child_process");
          // macOS GUI apps don't inherit the shell PATH — try known locations.
          const tailscaleBin = [
            "tailscale",
            "/opt/homebrew/bin/tailscale",
            "/usr/local/bin/tailscale",
            "/usr/bin/tailscale",
          ].find((bin) => {
            try { execFileSync(bin, ["version"], { encoding: "utf8", timeout: 3_000 }); return true; } catch { return false; }
          }) ?? "tailscale";
          const dnsName = resolveTailscaleDnsName(
            (_cmd: string, args: string[]) => execFileSync(tailscaleBin, args, { encoding: "utf8", timeout: 5_000 }),
          );
          if (dnsName) {
            const port = (topology.kind === "ok" ? topology.canonical?.port : undefined) ?? 4096;
            const { tailscaleServeMapping } = require("./amicode_service/fleet_transport");
            const mapping = tailscaleServeMapping({ magicDnsName: dnsName, port });
            peer_origin = mapping.magicDnsOrigin;
          }
        }
        return {
          machine_id: local.machineId,
          name: local.name,
          server_mode: local.serveStance,
          capabilities: local.serveStance === "server" ? ["serving"] : [],
          device_type: local.deviceType,
          sshAlias,
          transport,
          ...(peer_origin !== undefined ? { peer_origin } : {}),
        };
      } catch {
        return null;
      }
    },
    fetchImpl: fetch,
    get serviceUrl() {
      // On a server, the roster route lives on the hub service (canonical port,
      // auth=open). On a client, it proxies through the local extension service.
      // The hub service is always localhost — it runs on this machine.
      const topology = readFleetTopology();
      if (topology.kind === "ok" && topology.role === "server") {
        const port = topology.canonical?.port ?? 4096;
        return `http://127.0.0.1:${port}`;
      }
      return amicodeService ? new URL(amicodeService.url).origin : "http://127.0.0.1:4095";
    },
    get authHeader() {
      // The hub service runs with auth=open — no header needed for servers.
      const topology = readFleetTopology();
      if (topology.kind === "ok" && topology.role === "server") return "";
      return amicodeService?.authHeader ?? "";
    },
    now: () => Date.now(),
    // Peer roster sync: push this machine's heartbeat row to every known
    // peer's hub service, dispatching on each peer's declared transport.
    // Tailscale/direct peers are reached via HTTPS to their peer_origin;
    // SSH peers are reached via ssh <alias> curl to loopback. Failures are
    // swallowed independently — an unreachable peer never blocks others.
    pushToPeers: async (rowJson: string) => {
      try {
        const rosterFile = (await import("./amicode_service/roster")).rosterFilePath();
        const raw = fs.readFileSync(rosterFile, "utf8");
        const doc = JSON.parse(raw);
        const rows: Array<{ machine_id: string; sshAlias?: string; transport?: string; peer_origin?: string }> = doc?.rows ?? [];
        const topology = readFleetTopology();
        const localAlias = (topology.kind === "ok" ? topology.canonical?.sshAlias : undefined) ?? "";
        const localId = (topology.kind === "ok" ? topology.canonical?.host : undefined) ?? "";
        const port = (topology.kind === "ok" ? topology.canonical?.port : undefined) ?? 4096;
        const { execFile } = await import("node:child_process");
        for (const row of rows) {
          if (!row.sshAlias && !row.peer_origin) continue;
          // Skip self — don't push to ourselves.
          if (row.sshAlias === localAlias || row.machine_id === localId) continue;
          // Fire-and-forget, transport-aware push.
          pushRowToPeer({
            rowJson,
            peer: row,
            localPort: port,
            fetchImpl: fetch as any,
            execSsh: (alias, remoteCmd) => {
              execFile("ssh", [
                "-o", "BatchMode=yes",
                "-o", "ConnectTimeout=5",
                alias,
                remoteCmd,
              ], { timeout: 10_000 }, () => { /* swallow */ });
            },
          }).catch(() => { /* swallow */ });
        }
      } catch {
        // swallow — peer sync is best-effort
      }
    },
  });
  fleetHeartbeat.start();
  ctx.subscriptions.push({ dispose: () => { fleetHeartbeat?.dispose(); fleetHeartbeat = undefined; } });

  statusBar = new StatusBarManager();
  ctx.subscriptions.push({ dispose: () => statusBar?.dispose() });

  // #1272 — WINDOW MODE (Remote-SSH vs editor-local), an axis ORTHOGONAL to the
  // link-health posture (#780). Derived from the editor's remote indicator
  // (vscode.env.remoteName: an "ssh-remote…" string under Remote-SSH, undefined
  // when local), recorded to its OWN state file via its OWN transition-only
  // writer (never the posture writer — a window-mode-only change must not be
  // swallowed by the posture signature), and reflected in the status bar. This
  // runs for EVERY window regardless of fleet role — a server or a standalone
  // box can equally be opened over Remote-SSH. The writer never throws.
  {
    const windowMode = windowModeFacts(os.hostname(), vscode.env.remoteName);
    new WindowModeStateWriter({ log: (m) => opencodeChannel.appendLine(m) }).record(windowMode);
    statusBar.setWindowMode(windowMode.window_mode);
    opencodeChannel.appendLine(`[fleet] window mode: ${windowMode.window_mode}${windowMode.remote_name ? ` (${windowMode.remote_name})` : ""}`);
  }

  // 2. Start the multi-run RunsManager — tails the append-only runs/index;
  // #351: posts run data to the Work Column bridge (no bottom panel).
  fs.mkdirSync(runsRoot, { recursive: true });
  runsManager = new RunsManager({
    runsRoot,
    channel: runsChannel,
    onRunFinished: ({ runId }) => {
      if (distillerSetup) triggerRunDistill(distillerSetup, runId);
    },
  });
  runsManager.start();
  ctx.subscriptions.push(runsManager);

  // Validate lab.toml on load (0.1b / S17). A malformed hardware profile would
  // otherwise silently solve against the wrong hardware or fail opaquely mid-solve.
  // Field-precise: the error names the offending key + path. Non-fatal — the rest
  // of the extension still activates; a partner can fix the config and reload.
  // No toast: the validation state rides the agent's Setup-state context stream,
  // so it surfaces when a task actually touches hardware config.
  const labPath = resolveLabTomlPath(vscode.workspace.getConfiguration("amicode").get<string>("labToml", ""));
  const lab = checkLabToml(labPath);
  if (lab.state === "invalid") {
    runsChannel.appendLine(`[lab] ${lab.path} is INVALID:`);
    for (const e of lab.errors) runsChannel.appendLine(`  ${e}`);
  } else if (lab.state === "valid") {
    runsChannel.appendLine(`[lab] validated ${lab.path}`);
  }

  // Setup state (agent-driven tool setup): snapshot Julia readiness + lab.toml
  // validity to the ops dir so the in-chat agent can surface setup only when a
  // task actually needs it (opencode-plugin/setup_state.ts reads this file).
  // No toast — the first-run notification surface is gone; the agent is the
  // surface. Re-snapshotted by the healthcheck command (post-setup refresh).
  writeSetupStateFile(
    computeSetupState({
      extensionPath: ctx.extensionPath,
      juliaProject: resolveJuliaProject(vscode.workspace.getConfiguration("amicode").get<string>("juliaProject", "")),
      labTomlSetting: vscode.workspace.getConfiguration("amicode").get<string>("labToml", ""),
    }),
  );

  // 3. opencode project bootstrap
  const amicoRunBinDir = resolveAmicoRunBinDir(ctx.extensionPath);
  // #1106: the fleet-projection refresh resolves `amico` the same way the
  // server spawn does — PATH prepended with the launcher dir.
  fleetVerbRunner = verbRunnerWithPaths(amicoRunBinDir === undefined ? [] : [amicoRunBinDir]);
  // Configured skill-index overrides (spec-20260704-113005 §3) — an empty/unset
  // array falls through to the module defaults (undefined → the `??` default).
  const cfgArr = (key: string): string[] | undefined => {
    const v = vscode.workspace.getConfiguration("amicode").get<string[]>(key, []);
    return Array.isArray(v) && v.length ? v : undefined;
  };
  // Typed library roots (ADR-0003): the setting mixes bare strings (public-only,
  // pre-ADR behavior) and {path, surfaces} objects; malformed entries drop + warn.
  const cfgLibraryRoots = () => {
    const raw = vscode.workspace.getConfiguration("amicode").get<unknown>("skillLibraryRoots", []);
    const parsed = parseLibraryRootSpecs(raw);
    return parsed.length ? parsed : undefined;
  };
  const opencodeProject = prepareOpencodeProject({
    agentsSrc: path.resolve(ctx.extensionPath, "AGENTS.md"),
    // MODE-SELECTED vetted template: HP sessions get the Piccolissimo variant
    // (same run-dir contract, spline solver layer). An AGENTS.md instruction
    // can't beat the procedural template path — the file itself must swap.
    templateSrc: path.resolve(
      ctx.extensionPath,
      "templates",
      readSolverModeState().mode === "hp" ? "solve_template_hp.jl" : "solve_template.jl",
    ),
    juliaProject: resolveJuliaProject(vscode.workspace.getConfiguration("amicode").get<string>("juliaProject", "")),
    skillRoots: cfgArr("skillRoots"),
    skillLibraryRoots: cfgLibraryRoots(),
    // User-memory substrate (spec-20260705-002847): "" in the setting keeps the
    // auto-resolve (kind=personal marker scan); a path pins the vault explicitly.
    vaultDir: vscode.workspace.getConfiguration("amicode").get<string>("vaultDir", "") || undefined,
    // Stable across activations: the app persists the selected project per
    // server workspace, so a fresh mkdtemp every boot leaves that selection
    // dangling — its bootstrap fails, the agent list stays empty, and the
    // composer blocks with "Select an agent and model". storageUri scopes the
    // dir per workspace (window isolation); globalStorageUri covers
    // no-workspace windows. F5 dev hosts never showed this because their
    // webview storage is ephemeral.
    projectDir: path.join((ctx.storageUri ?? ctx.globalStorageUri).fsPath, "opencode-project"),
    // amicode#663/#668: workspace folders for research-project skill discovery.
    workspaceFolders: vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath),
  });
  opencodeChannel.appendLine(`[boot] opencode project dir: ${opencodeProject.projectDir}`);
  opencodeChannel.appendLine(`[boot] AGENTS.md: ${opencodeProject.agentsPath}`);
  opencodeChannel.appendLine(`[boot] template: ${opencodeProject.templatePath}`);
  // #1949 §1: stage the machine-scoped skill set (public + entitled library,
  // entitlement-gated package skills — the same admission as the session
  // staging) into opencode's NATIVE user skill dir, so a plain terminal
  // `opencode` resolves director-core / develop / implement-issue / tdd too.
  // Receipt-owned dirs only; user-authored skills are never touched; never
  // blocks activation.
  try {
    const native = stageNativeUserSkills({ skillRoots: cfgArr("skillRoots"), skillLibraryRoots: cfgLibraryRoots() });
    const skippedNote = native.skippedUserOwned.length > 0 ? `; user-owned, left alone: ${native.skippedUserOwned.join(", ")}` : "";
    const removedNote = native.removed.length > 0 ? `; removed stale: ${native.removed.join(", ")}` : "";
    opencodeChannel.appendLine(`[skills] native skills staged: ${native.dir} (${native.staged.length})${skippedNote}${removedNote}`);
  } catch (e) {
    opencodeChannel.appendLine(`[skills] native skill staging failed: ${(e as Error).message}`);
  }
  // amicode#250 AC5: the composer bug button gates on the staged skill set —
  // re-pinned after EVERY session prep (boot, solver switch, vault respawn).
  ChatPanel.setBugReportAvailable(bugReportSkillStaged(opencodeProject.skillPaths));
  opencodeChannel.appendLine(
    `[boot] armonia mounts: ${opencodeProject.mounts.length} (${opencodeProject.mounts.map((m) => m.name).join(", ")})`,
  );

  // 4. Spawn opencode — the VENDORED binary by default (spec §4; S35, kills
  // Assumption 4). Config override is a dev-only escape hatch. On a missing
  // binary, chat is disabled but the rest of the extension (inspector,
  // watcher, commands) still activates.
  let binary: string | undefined;
  try {
    // The adapter seam (ADR-0011, #659): the SELECTED harness resolves the
    // launch. Default (opencode) delegates to the same resolver with the same
    // inputs — byte-identical. A selected-but-unlaunchable harness (telaio
    // without its binary) falls back to the default, warned, never silent.
    const bootCfg = vscode.workspace.getConfiguration("amicode");
    const harnessId = bootCfg.get<string>("harness", "opencode");
    const launch = resolveSelectedLaunch({
      harnessId,
      opencodeBinary: bootCfg.get<string>("opencodeBinary", ""),
      telaioBinary: bootCfg.get<string>("telaioBinary", ""),
      telaioAppDir: bootCfg.get<string>("telaioAppDir", ""),
      extensionPath: ctx.extensionPath,
    });
    // (the additions + config gate land in spawnEnv via the closure vars above)
    if (launch.fellBack) {
      opencodeChannel.appendLine(
        `[boot] harness "${harnessId}" not launchable — falling back to opencode (set amicode.telaioBinary, or use the Select Harness picker)`,
      );
    } else if (launch.descriptor.id !== "opencode") {
      opencodeChannel.appendLine(`[boot] harness: ${launch.descriptor.displayName}`);
    }
    harnessEnvCurrent = launch.descriptor.spawnEnvAdditions({
      telaioAppDir: bootCfg.get<string>("telaioAppDir", ""),
    });
    harnessConsumesOpencodeConfig = launch.descriptor.consumesOpencodeConfig;
    binary = launch.binary;
    // #1549: publish the registry menu so the composer control can render it
    // (the engine's GET /amicode/harness serves this file; the POST route
    // validates against it). Boot is the first publish; every switch republishes.
    publishHarnessOptions(bootCfg, (line) => opencodeChannel.appendLine(line));
    opencodeChannel.appendLine(
      bootCfg.get<string>("opencodeBinary", "").trim() !== "" && launch.descriptor.id === "opencode"
        ? `[boot] OVERRIDE: amicode.opencodeBinary = ${binary}`
        : launch.descriptor.id === "opencode"
          ? `[boot] vendored opencode: ${binary}`
          : `[boot] harness binary: ${binary}`,
    );
  } catch (e) {
    if (e instanceof OpencodeMissingError) {
      // An unsupported host is the expected landing spot for the Marketplace's
      // binary-less cover packages (win32-*, darwin-x64 — see release.yml), so the
      // toast must say where Amicode DOES run, not just that this host failed.
      // On Windows that's WSL, and the reopen action is offered only when the WSL
      // extension is actually installed to provide the command.
      const advice = unsupportedHostAdvice();
      opencodeChannel.appendLine(`[boot] ${e.message} — chat disabled — ${advice}`);
      void (async () => {
        const REOPEN = "Reopen in WSL";
        const canReopen =
          process.platform === "win32" && (await vscode.commands.getCommands(true)).includes("remote-wsl.reopenInWSL");
        const pick = await vscode.window.showErrorMessage(`Amicode: ${advice}`, ...(canReopen ? [REOPEN] : []));
        if (pick === REOPEN) void vscode.commands.executeCommand("remote-wsl.reopenInWSL");
      })();
    } else throw e;
  }

  // Per-boot server password (#163, ADR 0002 graft 1): arms the fork's route
  // auth, which is a no-op without OPENCODE_SERVER_PASSWORD in the spawn env.
  // Minted fresh each activation, held in memory only — never persisted, never
  // logged. ONE value for the whole activation: respawns (solver switch, vault
  // refresh, restart) reuse it, because the open chat iframe carries the boot
  // credential and a mid-session rotation would strand it on 401s.
  // #1145 (ADR 0020): adoption replaces this with the RECORDED password from
  // the handshake — the surviving server was spawned with it, so it's the
  // credential the SSE client + chat iframe must carry. The fresh mint is
  // still the fallback for cold-spawn.
  let serverPassword = mintServerPassword();
  // The extension's own calls to the server (health probe aside — ServerManager
  // derives its own from the spawn env) authenticate with the matching Basic
  // credential: SSE /event, the /config* signal probes, and the chat iframe
  // (via the app's ?auth_token= bootstrap).
  // #1145: the object is mutated on adopt to carry the RECORDED password.
  const serverAuthHeaders = { Authorization: serverAuthHeader(serverPassword) };

  /** #823 (the M3 cutover consumer flip): the origin every engine-origin UI
   *  consumer frames — the amicode service's origin when it booted (the
   *  framed app's document + assets come from the shelf; the connections
   *  bridge's /amicode/* calls are native there; the engine is fronted by
   *  the proxy), else the engine origin (the honest degraded path when the
   *  service failed to boot — e.g. a fleet client with no local service:
   *  chat keeps working against the engine origin it has). Read LIVE per
   *  call — the service boots once but the engine URL rotates across
   *  restarts, and a restart gap still frames the stateless service (its
   *  proxy answers honest 503s until the engine returns). */
  const frameUrl = (): URL | undefined => frameOriginUrl(amicodeService, opencodeReadyUrl);

  // Bug-report orchestration (amicode#250, ADR 0004): the window's ONE
  // BugReportManager — owns the bug session's id end-to-end (create / arm /
  // open), the machine-managed lifecycle (archive-on-filed, abort+delete on
  // abandon), and the single-open invariant. Deps are closures over live
  // activation state (ready URL, runs manager), so respawns need no rewire.
  const bugReport = registerBugReport({
    server: () =>
      opencodeReadyUrl ? { url: opencodeReadyUrl.toString(), authorization: serverAuthHeaders.Authorization } : undefined,
    workspaceDir: () => vscode.workspace.workspaceFolders?.[0]?.uri.fsPath,
    activeRunPointer: () => runsManager?.getActiveRunPointer(),
    postDown: (msg) => {
      // The dock lives in the main app surface — ensure a chat panel when we
      // can (palette invocation with none open), else post to the live one.
      // #823: the panel frames the service origin at cutover.
      const url = frameUrl();
      const panel = url
        ? ChatPanel.openOrReveal(ctx, url, serverAuthToken(serverPassword), opencodeProject.projectDir)
        : ChatPanel.peek();
      if (!panel) {
        opencodeChannel.appendLine("[bug] no chat surface for the dock message — dropped");
        return;
      }
      panel.postToApp(msg);
    },
    showError: (m) => void vscode.window.showErrorMessage(m),
    showInformationMessage: (m, ...items) => vscode.window.showInformationMessage(m, ...items) as Promise<string | undefined>,
    log: (line) => opencodeChannel.appendLine(line),
    // Same pin rule as the boot/restart config pins above: ONLY an explicit
    // amicode.defaultModel pins a model; empty means "let the server decide".
    defaultModel: () => vscode.workspace.getConfiguration("amicode").get<string>("defaultModel", "").trim() || undefined,
  });
  ctx.subscriptions.push({ dispose: () => unregisterBugReport() });

  // #1788 (S3): passive notifications. The watcher rides the ONE sseClient
  // stream every posture below opens (its observe-only onEvent sink) — no new
  // connection. Follow = a session this client has opened or pinned (a live
  // chat tab), derived live from ChatPanel; the follow management surface is
  // future work, not this slice.
  followedSessionWatcher = new FollowedSessionWatcher({
    followedSessions: () => ChatPanel.followedSessionIds(),
    // #1948: any VISIBLE panel on the session (or, via the watcher's parent
    // cache, on an ancestor of it) suppresses — not just the active one.
    isSessionVisible: (sessionID) => ChatPanel.visibleSessionIds().has(sessionID),
    showInformationMessage: (m, ...items) => vscode.window.showInformationMessage(m, ...items) as Promise<string | undefined>,
    onFocusSession: (sessionID) => ChatPanel.revealSession(sessionID),
    log: (line) => opencodeChannel.appendLine(line),
  });
  ctx.subscriptions.push(followedSessionWatcher);

  // #1760 P4 — the hub-host client posture: amicode.hubServerUrl armed →
  // spawn NOTHING and ride the hub (ALL platforms; the darwin-only fleet
  // guard does NOT gate this — erlich is a Linux remote-SSH host and is
  // exactly the machine that needs the posture). The explicit setting
  // outranks the inferred guard (bootPosture). An invalid value fails to the
  // base posture with the named reason, never silently.
  const hubClient = readHubClientConfig(
    vscode.workspace.getConfiguration("amicode").get<string>("hubServerUrl", ""),
  );
  if (!hubClient.armed && hubClient.reason !== "no amicode.hubServerUrl configured") {
    opencodeChannel.appendLine(`[hub] ${hubClient.reason} — base posture (spawn locally)`);
  }

  // Fleet client: guard would `exit 1` on this host (role=client in the
  // projection topology) — don't spawn and storm "opencode failed to start
  // within 30s". Ride the tunnel instead; "Go Standalone" switches to local
  // mode permanently. (#338; the projection read is #1106.)
  const fleetClient = isFleetClientGuard(binary, (line) => opencodeChannel.appendLine(line));
  const posture = bootPosture({
    hubArmed: hubClient.armed,
    fleetClient,
    hasBinary: binary !== undefined,
  });
  // #1826: posture-aware chat link resolution. The bridge reads this context
  // per message: on the hub-client posture a click re-resolves through the
  // hub's resolve-file route (placed like the #1801 harness ask — the open
  // workspace folder is the ?directory= key the hub frontdoor routes instance
  // requests by; missing keeps the bare ask); the ssh alias feeds the
  // vscode-remote affordance (the topology projection is the alias's source
  // of record, re-read per click so a refresh lands — a fresh non-fleet
  // laptop gets the honest no-ssh-alias).
  const linkResolutionContext = (): LinkResolutionContext => {
    const topology = readFleetTopology();
    return {
      posture,
      ...(posture === "hub-client" ? { hubUrl: hubClient.url } : {}),
      ...(topology.kind === "ok" && topology.canonical ? { sshAlias: topology.canonical.sshAlias } : {}),
      ...(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath
        ? { directory: vscode.workspace.workspaceFolders[0].uri.fsPath }
        : {}),
    };
  };
  ChatPanel.onLinkResolutionContext(linkResolutionContext);
  DeckPanel.onLinkResolutionContext(linkResolutionContext);
  if (posture === "hub-client") {
    opencodeChannel.appendLine(`[hub] ${hubClient.reason}: ${hubClient.url}`);
    // Distiller still arms on the hub client (uses the vendored binary
    // directly, headless — never a server spawn; same as the fleet client).
    const clientBinary = (() => {
      try {
        return resolveOpencodeBinary(ctx.extensionPath, "").path;
      } catch {
        return undefined;
      }
    })();
    if (opencodeProject.vaultDir && clientBinary) {
      try {
        distillerSetup = {
          binary: clientBinary,
          distillerMdPath: path.resolve(ctx.extensionPath, "DISTILLER.md"),
          vaultDir: opencodeProject.vaultDir,
          opsDir: amicodeOpsDir(),
          problemsRoot: path.join(os.homedir(), ".amico", "problems"),
          runsRoot,
          model: vscode.workspace.getConfiguration("amicode").get<string>("distillerModel", "opencode/big-pickle"),
        };
        initDistillerTransport(distillerSetup);
        opencodeChannel.appendLine(`[boot] distiller armed (hub client, vault: ${opencodeProject.vaultDir})`);
      } catch (e) {
        opencodeChannel.appendLine(`[boot] distiller transport failed: ${e}`);
        distillerSetup = undefined;
      }
    }
    sseClient = new OpencodeEventClient({
      channel: opencodeChannel,
      statusBar,
      authorization: serverAuthHeaders.Authorization,
      // #1788 (S3): the watcher observes this stream — never a new connection.
      onEvent: (e) => followedSessionWatcher?.observe(e),
    });
    ctx.subscriptions.push(sseClient);
    // The hub session: probe the hub, attach through hysteresis. ONE server,
    // no split — attach points EVERY resolution at the hub URL: the panel
    // frames the hub (frameUrl() has no amicodeService, so it resolves the
    // ready URL = the hub; the framed app derives its whole server registry
    // from the document origin, so the registry IS { hub }), the SSE event
    // stream connects to the hub, and the question dock + replies live behind
    // the framed app's single server. No onboarding gate here (the hub owns
    // the provider config; the local gate would read stale local state).
    hubSession = startHubClientSession({
      hubUrl: hubClient.url,
      log: (line) => opencodeChannel.appendLine(line),
      authHeader: serverAuthHeaders.Authorization,
      onAttach: (url) => {
        opencodeReadyUrl = url;
        statusBar?.setServerReady(true);
        sseClient?.connect(url);
        if (vscode.workspace.getConfiguration("amicode").get<boolean>("chat.autoOpen", true)) {
          ChatPanel.openOrReveal(ctx, frameUrl() ?? url, serverAuthToken(serverPassword), opencodeProject.projectDir);
        }
        void fetchProviderSignal(url.toString(), { headers: serverAuthHeaders }).then((sig) => {
          opencodeChannel.appendLine(
            sig.ok
              ? `[hub] LLM provider: configured (${sig.provider})`
              : `[hub] LLM provider: ${sig.reason} → ${sig.fix}`,
          );
        });
      },
      onDetach: () => {
        opencodeReadyUrl = undefined;
        statusBar?.setServerReady(false);
      },
    });
    ctx.subscriptions.push({ dispose: () => { hubSession?.stop(); hubSession = undefined; } });
  } else if (posture === "fleet-client") {
    const topology = readFleetTopology();
    const fleetPort = topology.kind === "ok" ? (topology.canonical?.port ?? 4096) : 4096;
    opencodeChannel.appendLine(`[fleet] client mode — guard ${binary} would refuse on ${os.hostname()} — riding tunnel 127.0.0.1:${fleetPort}`);
    opencodeChannel.appendLine(`[fleet] hint: canonical offline? Palette → Amicode: Fleet — Go Standalone`);
    // Distiller still arms on the client (uses vendored binary directly, not the guard)
    const clientBinary = (() => {
      try {
        return resolveOpencodeBinary(ctx.extensionPath, "").path;
      } catch {
        return undefined;
      }
    })();
    if (opencodeProject.vaultDir && clientBinary) {
      try {
        distillerSetup = {
          binary: clientBinary,
          distillerMdPath: path.resolve(ctx.extensionPath, "DISTILLER.md"),
          vaultDir: opencodeProject.vaultDir,
          opsDir: amicodeOpsDir(),
          problemsRoot: path.join(os.homedir(), ".amico", "problems"),
          runsRoot,
          model: vscode.workspace.getConfiguration("amicode").get<string>("distillerModel", "opencode/big-pickle"),
        };
        initDistillerTransport(distillerSetup);
        opencodeChannel.appendLine(`[boot] distiller armed (client, vault: ${opencodeProject.vaultDir})`);
      } catch (e) {
        opencodeChannel.appendLine(`[boot] distiller transport failed: ${e}`);
        distillerSetup = undefined;
      }
    }
    sseClient = new OpencodeEventClient({
      channel: opencodeChannel,
      statusBar,
      authorization: serverAuthHeaders.Authorization,
      // #1788 (S3): the watcher observes this stream — never a new connection.
      onEvent: (e) => followedSessionWatcher?.observe(e),
    });
    ctx.subscriptions.push(sseClient);
    // Poll the tunnel — when the canonical server is reachable the forward answers 200.
    // #1202: hysteresis via FleetPollHysteresis (the #1187 keepalive's pattern) —
    // ONE lost probe must not flip fleetReady (the old code detached on the first
    // 1.5s-timeout failure and offered standalone after 10s, repeatedly, through
    // multi-minute tunnel degradation windows). The thresholds ride the
    // amicode.fleet* settings (0 = the default, the D6 tuning precedent).
    const fleetNum = (key: string): number | undefined => {
      const v = vscode.workspace.getConfiguration("amicode").get<number>(key, 0);
      return Number.isFinite(v) && v > 0 ? v : undefined;
    };
    // #777: the FIRST-attach probe needs a wide budget — on a ~750ms-RTT link
    // every tunnel request runs ~2.5s against the fixed 1500ms (GET / measured
    // 1.6-2.9s), so a healthy hub was unattachable: the probe itself timed out,
    // the attach never fired, and the panel parked with chrome only. Once
    // attached, the steady-state probe stays fast (1500ms) — SSE liveness
    // covers the up-state, and #1202's hysteresis rides the failure pattern,
    // not the probe budget. 0 = the old fixed 1500ms.
    const attachBudgetCfg = fleetNum("fleetProbeTimeoutMs") ?? 1500;
    // #777: GET / returns the SPA index — the heaviest page the engine serves.
    // A cheap engine route (e.g. /session, measured 2x faster) halves the
    // probe cost on degraded links. Default keeps the current / behavior.
    const fleetProbePath = vscode.workspace.getConfiguration("amicode").get<string>("fleetProbePath", "/") || "/";
    const downCfg = fleetNum("fleetTunnelDownConsecutiveFailures");
    const offerCfg = fleetNum("fleetStandaloneOfferConsecutiveFailures");
    const cooldownCfg = fleetNum("fleetStandaloneOfferCooldownMinutes");
    const fleetPoll = new FleetPollHysteresis({
      ...(downCfg !== undefined ? { downThreshold: downCfg } : {}),
      ...(offerCfg !== undefined ? { offerThreshold: offerCfg } : {}),
      ...(cooldownCfg !== undefined ? { offerCooldownMs: cooldownCfg * 60_000 } : {}),
    });
    const offerStandalonePopup = (failures: number): void => {
      opencodeChannel.appendLine(`[fleet] tunnel down for ${failures} consecutive probes — offering standalone`);
      void vscode.window
        .showWarningMessage(`Amicode: fleet tunnel down — canonical unreachable. Go standalone?`, `Go Standalone`, `Show log`)
        .then((pick) => {
          if (pick === `Go Standalone`) void vscode.commands.executeCommand(`amicode.fleet.goStandalone`);
          else if (pick === `Show log`) opencodeChannel.show();
        });
    };
    // #780: the SOLE writer of the machine-posture state file. The context
    // plugin reads it to render an honest posture block (which machine, mode,
    // hub identity + reachability). We write it FROM this attach loop, only on
    // FleetPollHysteresis TRANSITIONS (attach = fleet/hub-regained; detach =
    // hub-lost/fell-back), so a blip below the threshold never rewrites it. The
    // hub identity comes from the projection topology's canonical address; the
    // client rides the local tunnel forward.
    //
    // #1265 (Slice 5): the fleet/standalone writes below go through the
    // fleet_posture_feed seam (recordPostureState) — ONE fact-builder, the ONE
    // writer. The relay's FleetPostureDetector computes the hub-up-but-slow
    // DEGRADED steady state this up/down probe cannot see; when the client relay
    // boot co-locates that detector with this loop, its snapshot feeds the SAME
    // writer here via recordDetectorSnapshot (NO second writer). Its degraded
    // posture already renders honestly (stack_state renderPostureLines).
    const postureWriter = new FleetPostureStateWriter({ log: (m) => opencodeChannel.appendLine(m) });
    const postureHostname = os.hostname();
    const postureCanonical = topology.kind === "ok" ? topology.canonical : undefined;
    const postureHubHost = postureCanonical?.host;
    const postureHubPort = postureCanonical?.port ?? fleetPort;
    const postureHub = {
      name: postureHubHost ?? null,
      base_url: postureHubHost ? `http://${postureHubHost}:${postureHubPort}` : `http://127.0.0.1:${fleetPort}`,
    };
    const checkFleet = async () => {
      let up = false;
      const probeStarted = Date.now();
      try {
        const r = await fetch(`http://127.0.0.1:${fleetPort}${fleetProbePath}`, {
          signal: AbortSignal.timeout(fleetPoll.isReady ? 1500 : attachBudgetCfg),
          headers: serverAuthHeaders,
        });
        up = r.ok || (r.status >= 200 && r.status < 400);
      } catch {
        up = false; // connection refused / timeout — the same hysteresis applies
      }
      const probeRttMs = Date.now() - probeStarted;
      const d = fleetPoll.onProbe(up);
      if (d.transition === "attach") {
        opencodeReadyUrl = new URL(`http://127.0.0.1:${fleetPort}`);
        statusBar?.setServerReady(true);
        sseClient?.connect(opencodeReadyUrl);
        // #780: attach (first attach OR hub-regained) — record the live fleet
        // posture so the next session's context names the hub + reachability.
        // #1265: through the single-writer seam (recordPostureState).
        recordPostureState("fleet", { hostname: postureHostname, hub: postureHub, rttMs: probeRttMs }, postureWriter);
        if (vscode.workspace.getConfiguration("amicode").get<boolean>("chat.autoOpen", true)) {
          // Fleet client: no local service boots in this mode, so frameUrl()
          // resolves the tunnel engine origin — the honest available frame.
          ChatPanel.openOrReveal(ctx, frameUrl() ?? opencodeReadyUrl, serverAuthToken(serverPassword), opencodeProject.projectDir);
        }
        void fetchProviderSignal(opencodeReadyUrl.toString(), { headers: serverAuthHeaders }).then((sig) => {
          opencodeChannel.appendLine(sig.ok ? `[fleet] LLM provider: configured (${sig.provider})` : `[fleet] LLM provider: ${sig.reason} → ${sig.fix}`);
        });
        opencodeChannel.appendLine(`[fleet] tunnel up at ${opencodeReadyUrl} — chat attached`);
      } else if (d.transition === "detach") {
        opencodeReadyUrl = undefined;
        statusBar?.setServerReady(false);
        // #780: hub-lost — the client fell back. Record the standalone posture
        // with this instant as the fallback time, so context stops rendering
        // the stale role line as if attached (the 2026-09-03 outage failure).
        // #1265: through the single-writer seam (recordPostureState).
        recordPostureState("standalone", { hostname: postureHostname, hub: postureHub }, postureWriter);
        opencodeChannel.appendLine(
          `[fleet] tunnel down — ${d.failures} consecutive failed probes (threshold ${d.downThreshold}) — go standalone to work locally`,
        );
      } else if (!up && d.ready && d.failures === 1) {
        // A failure streak just started while up — log the hold once, then stay
        // quiet until the threshold (no per-probe log spam across a blip).
        opencodeChannel.appendLine(`[fleet] tunnel probe failed (1/${d.downThreshold}) — holding`);
      } else if (d.bootProbe && !up) {
        opencodeChannel.appendLine(`[fleet] waiting for tunnel 127.0.0.1:${fleetPort} — canonical unreachable, will retry`);
      }
      if (d.offerStandalone) offerStandalonePopup(d.failures);
    };
    fleetClientPoll = setInterval(() => void checkFleet(), 2000);
    ctx.subscriptions.push({ dispose: () => { if (fleetClientPoll) clearInterval(fleetClientPoll); fleetClientPoll = undefined; } });
    void checkFleet();
    // Fallback status bar already handles the fallback-active case; in pure
    // client mode we surface tunnel health via the fleet health warning above.

    // #1267: native Explorer shows HOST files. Mount the amico-host:// provider
    // over the ALREADY-PROXIED host data plane (the client relay + /amicode/*
    // proxy) so the Explorer, open, and save operate on the host. The transport's
    // base URL is the tunnel origin (undefined when the tunnel is down → the
    // provider surfaces the honest hub-down posture, NEVER local files, AC5); the
    // Authorization is the same header the relay translates to the hub mint. The
    // mandatory capability label ships in the SAME step (AC4). Mounts ONLY here,
    // in fleet-client posture (AC6) — standalone/server never reach this branch.
    const hostExplorerEnabled = vscode.workspace.getConfiguration("amicode").get<boolean>("fleet.hostExplorer", true);
    const hostFsClient = new HostFileClient({
      baseUrl: () => opencodeReadyUrl?.toString(),
      authHeader: () => serverAuthHeaders.Authorization,
    });
    const hostFsProvider = new AmicoHostFileSystemProvider(hostFsClient);
    const hostFsMount = mountAmicoHostFs(
      { isFleetClient: true, disabled: !hostExplorerEnabled },
      {
        registerProvider: (scheme, isReadonly) =>
          vscode.workspace.registerFileSystemProvider(scheme, hostFsProvider, { isReadonly }),
        addFolder: (scheme) =>
          void vscode.workspace.updateWorkspaceFolders(vscode.workspace.workspaceFolders?.length ?? 0, 0, {
            uri: vscode.Uri.parse(`${scheme}:/`),
            name: "Host (fleet)",
          }),
        showLabel: (label: CapabilityLabel) => {
          const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
          item.text = label.text;
          item.tooltip = label.tooltip;
          item.show();
          return { dispose: () => item.dispose() };
        },
        log: (m) => opencodeChannel.appendLine(m),
      },
    );
    for (const d of hostFsMount.disposables) ctx.subscriptions.push(d);
    // (posture "local" implies hasBinary by bootPosture's contract; the
    // explicit re-check also keeps TS's `binary` narrowing for the branch body)
  } else if (posture === "local" && binary !== undefined) {
    // The amico CLI is argv-only (β.1) — no AMICO_* env propagation (S37), with ONE
    // recorded exception: AMICO_PYTHON (Pasqal python provisioning) rides the
    // server child env for the FORK's validator spawn — server plumbing, not
    // amico CLI contract; the CLI itself still receives nothing via env. The agent
    // gets the Julia project from AGENTS.md (substituted at session-copy time)
    // and passes it as `--project`. PATH just needs to resolve the launcher.
    if (amicoRunBinDir === undefined) {
      opencodeChannel.appendLine(
        `[boot] WARNING: amico CLI launcher not found — chat can author but solves won't run (build the amico CLI or check the VSIX)`,
      );
    }
    // opencode owns the LLM credential (0.3): amico injects NO key into the
    // spawn env — opencode resolves its provider from its own env / config /
    // auth.json. The spawn env carries only PATH (so the amico CLI resolves), the
    // amico instructions/permission config, and the per-boot server password
    // that arms the fork's route auth (#163).
    // #1760 P4: the reserved hub port guard — a pin in 4094-4097 (the hub
    // plane's ports) is refused with a named line and falls back to ephemeral.
    const configuredPort = guardReservedHubPort(
      vscode.workspace.getConfiguration("amicode").get<number>("opencodePort", 0),
      "amicode.opencodePort",
      (line) => opencodeChannel.appendLine(line),
    );
    if (configuredPort > 0) {
      opencodeChannel.appendLine(`[boot] amicode.opencodePort = ${configuredPort} (static)`);
    }
    // The service rides enginePort+1 for the stable-origin rule — guarded too
    // (a 4093 pin would otherwise put the service ON the reserved 4094).
    const configuredServicePort =
      configuredPort > 0 ? guardReservedHubPort(configuredPort + 1, "amicode.opencodePort + 1 (the service port)", (l) => opencodeChannel.appendLine(l)) || undefined : undefined;

    // #1145 (ADR 0020): adopt-or-spawn decision — read the handshake and run
    // the four-check gate BEFORE creating a ServerManager. On adopt, reuse the
    // recorded password and wire the event stream; on cold-spawn, proceed as
    // before; on error, surface it and skip server creation entirely.
    let adopted = false;
    let adoptedPort = 0;
    let adoptedPid = 0;
    // #1190: the adopted survivor's recorded binary/config hashes (from the
    // handshake) — captured here so the adopted path can compare them against
    // the on-disk build and surface a stale-engine notice.
    let adoptedHashes: { binaryHash: string; configHash: string } | undefined;
    // #1579: track whether the adopted engine is the hub's unarmed engine —
    // the audit must exempt unarmed engines from the config-hash comparison.
    let adoptedUnarmed = false;
    // #1579: on a role=server machine, the hub owns the engine — give it time
    // to boot before the extension gives up and cold-spawns a rival.
    const fleetState = readFleetTopology();
    const isServerMachine = fleetState.kind === "ok" && fleetState.role === "server";
    const hubPollBudget = isServerMachine ? 30_000 : undefined;
    // #1607 Slice 3: the hub engine port is needed both by the deterministic
    // probe below and by the local-fallback yield-back watcher, so hoist it here.
    const hubEnginePort = hubEnginePortFor(
      (fleetState.kind === "ok" ? fleetState.canonical?.port : undefined) ?? 4096,
    );

    // #1607 Slice 1: on a fleet server, find the hub DETERMINISTICALLY before
    // trusting the handshake. Probe the hub engine port (canonical −
    // HUB_ENGINE_PORT_OFFSET) and confirm it's the UNARMED hub (anonymous GET:
    // 200 = unarmed hub; 401/403 = armed peer; down = fall through). This makes
    // ride-hub survive a hub crash+respawn (stale handshake pid) and a deleted/
    // absent handshake — the incident's exact failure. The hub pid comes from
    // the hub's own PID file (not the clobberable handshake).
    if (isServerMachine) {
      const hubProbe = await probeUnarmedHub(hubEnginePort);
      opencodeChannel.appendLine(`[boot] #1607 deterministic hub probe 127.0.0.1:${hubEnginePort} → ${hubProbe}`);
      if (shouldRideDeterministicHub({ isServerMachine, hubProbe })) {
        const hubPid = (() => {
          try {
            return parseInt(fs.readFileSync(path.join(os.homedir(), ".amico", "amicode", "hub-engine.pid"), "utf8").trim(), 10) || 0;
          } catch {
            return 0;
          }
        })();
        adopted = true;
        adoptedPort = hubEnginePort;
        adoptedPid = hubPid;
        adoptedUnarmed = true;
        serverPassword = UNARMED_SENTINEL;
        serverAuthHeaders.Authorization = serverAuthHeader(serverPassword);
        opencodeReadyUrl = new URL(`http://127.0.0.1:${hubEnginePort}`);
        opencodeChannel.appendLine(
          `[boot] #1607 RIDING hub engine on ${hubEnginePort} (unarmed, deterministic probe; pid ${hubPid || "?"}) — no handshake dependency`,
        );
      }
    }
    try {
      if (!adopted) {
      const lifecycleResult = await adoptOrSpawn(
        handshakePath(),
        buildLiveDeps(async () => {
          // The cold-spawn callback is a no-op here — we handle the actual
          // spawn below via ServerManager. Return a sentinel so the lifecycle
          // function knows to proceed, but the real spawn is in the next block.
          return { port: configuredPort || 0, pid: 0, password: serverPassword };
        }, configuredPort > 0 ? configuredPort : 43117, (l) => opencodeChannel.appendLine(l), hubPollBudget),
      );
      if (lifecycleResult.outcome === "adopted") {
        adopted = true;
        adoptedPort = lifecycleResult.port;
        adoptedPid = lifecycleResult.pid;
        adoptedHashes = lifecycleResult.adoptedHashes;
        adoptedUnarmed = lifecycleResult.password === UNARMED_SENTINEL;
        // Replace the minted password with the recorded one — the surviving
        // server was spawned with it, so every auth surface must carry it.
        serverPassword = lifecycleResult.password;
        serverAuthHeaders.Authorization = serverAuthHeader(serverPassword);
        opencodeReadyUrl = new URL(`http://127.0.0.1:${lifecycleResult.port}`);
        opencodeChannel.appendLine(
          `[boot] ADOPTED surviving server on port ${lifecycleResult.port} (PID ${lifecycleResult.pid}) — no new spawn`,
        );
      } else if (lifecycleResult.outcome === "foreign-error" || lifecycleResult.outcome === "incompatible-error") {
        opencodeChannel.appendLine(`[boot] ${lifecycleResult.error}`);
        void vscode.window.showErrorMessage(`Amicode: ${lifecycleResult.error}`);
        // Do NOT spawn on the occupied port — fall through to the rest of
        // activation with no server. The user must fix the conflict.
      } else {
        // "cold-spawned" from the lifecycle's perspective — proceed to the
        // real ServerManager spawn below.
        opencodeChannel.appendLine(`[boot] no surviving server to adopt — cold-spawning`);
      }
      } // #1607: end if (!adopted) — skipped when the deterministic probe already rode the hub
    } catch (e) {
      // Adoption check failed — non-fatal, proceed to cold-spawn.
      opencodeChannel.appendLine(`[boot] adopt-or-spawn check failed: ${(e as Error).message} — cold-spawning`);
    }

    // #1576: the one-engine-per-serving-machine activation plan. On a fleet
    // SERVER the window rides the launchd hub engine (adopted, unarmed) — the
    // #1354 "ext-engine on FLEET_PORT-2" allocation is retired here. A server
    // must NEVER run the stray-engine sweep (the sweep SIGTERM-churned the hub —
    // the hub owns its own engine lifecycle via its PID file, #1578) and NEVER
    // write the shared handshake (the hub's record is authoritative; a window
    // write is the clobber that points the next reload at a PEER window's engine
    // instead of the hub). A server that could NOT adopt (hub genuinely down
    // past the 30s poll budget) falls back to a local spawn with an honest
    // banner — never engine-less on the daily driver. A standalone machine is
    // byte-for-byte unchanged (own-engine: spawn + sweep + handshake).
    // #1607: hubReachable means "adopted the UNARMED hub" — NOT "adopted
    // anything". A clobbered handshake pointing {port, armed} at a PEER window's
    // engine must NOT enter ride-hub; adoptedTheHub maps an armed adopt to
    // false → local-fallback.
    const activationPlan = planServerActivation({
      isServerMachine,
      hubReachable: adoptedTheHub({ adopted, adoptedUnarmed }),
    });
    opencodeChannel.appendLine(
      `[boot] #1576 activation: ${activationPlan.mode} (server=${isServerMachine} adopted=${adopted} ` +
      `spawn=${activationPlan.spawnLocalEngine} sweep=${activationPlan.runStraySweep} writeHandshake=${activationPlan.writeHandshake})`,
    );
    if (activationPlan.hubDownBanner) {
      opencodeChannel.appendLine(
        `[boot] #1576 hub engine unreachable after the poll budget — running a LOCAL engine (fallback). ` +
        `Reload the window to re-adopt the hub once launchd brings it back.`,
      );
      const hubDownItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);
      hubDownItem.text = "$(warning) Amicode: hub down — local engine";
      hubDownItem.tooltip =
        "The fleet hub engine is unreachable, so this window is running its own local engine as a fallback (#1576). " +
        "Reload the window to switch back to the shared hub engine once it returns.";
      hubDownItem.show();
      ctx.subscriptions.push(hubDownItem);

      // #1607 Slice 3: live yield-back. While in local-fallback, poll the hub
      // engine port; when the UNARMED hub returns, yield back WITHOUT a manual
      // reload. planHubYieldBack decides: a drained fallback switches quiesced
      // (reload → the deterministic probe rides the hub, tearing down the local
      // engine as the window restarts); a BUSY fallback gets an actionable prompt
      // instead — never a silent hot-swap that would drop a live turn (AC3). We
      // cannot cheaply read the local engine's in-flight/SSE counts from the
      // extension host, so unknown busy-state is treated as BUSY (→ prompt): the
      // conservative choice never interrupts a running turn.
      let yieldBackHandled = false;
      const readFallbackBusy = (): { inFlightTurns: number; activeEventStreamSubscribers: number } => {
        // Honest conservative default: assume busy (→ prompt) unless a future
        // seam supplies drained counts. Never returns drained on a guess.
        return { inFlightTurns: 1, activeEventStreamSubscribers: 0 };
      };
      const doSwitchToHub = () => {
        hubDownItem.hide();
        opencodeChannel.appendLine(`[yield-back] #1607 hub returned — switching this window back to the hub engine`);
        void vscode.commands.executeCommand("workbench.action.reloadWindow");
      };
      const yieldBackTimer = setInterval(() => {
        if (yieldBackHandled) return;
        void (async () => {
          const hubProbe = await probeUnarmedHub(hubEnginePort);
          const busy = readFallbackBusy();
          const yieldPlan = planHubYieldBack({
            mode: activationPlan.mode,
            hubProbe,
            inFlightTurns: busy.inFlightTurns,
            activeEventStreamSubscribers: busy.activeEventStreamSubscribers,
          });
          if (yieldPlan.action === "stay") return;
          yieldBackHandled = true;
          if (yieldPlan.clearHubDownBanner) hubDownItem.hide();
          if (yieldPlan.action === "switch-quiesced") {
            doSwitchToHub();
          } else {
            // "prompt": an actionable notification; the user picks the moment.
            const pick = await vscode.window.showInformationMessage(
              "Amicode: the fleet hub engine is back. Switch this window to the shared hub engine? " +
                "This reloads the window; finish any in-flight turn first.",
              "Switch to hub",
              "Not now",
            );
            if (pick === "Switch to hub") {
              doSwitchToHub();
            } else {
              // User deferred — keep watching, re-offer on the next return.
              yieldBackHandled = false;
            }
          }
        })();
      }, 15_000);
      ctx.subscriptions.push({ dispose: () => clearInterval(yieldBackTimer) });
    }

    // #1592: machine-wide stray-engine sweep. adopt-or-spawn only guards the
    // configured port; a stale install or a dead workspace can leave an engine
    // orphaned on ANOTHER port. Reap every `opencode serve` that is neither the
    // engine we kept nor still serving a live client. keepEnginePid is filled in
    // once the surviving/spawned engine's PID is known (adopted path: now; cold-
    // spawn path: after the handshake is written in onReady).
    // #1576: GATED — a fleet server never sweeps (see activationPlan above). One
    // guard here covers every call site (the adopt path below and wireReadyState).
    const runStrayEngineSweep = async (keepPid: number | undefined) => {
      if (!activationPlan.runStraySweep) {
        opencodeChannel.appendLine(
          `[sweep] skipped — ${activationPlan.mode}: a fleet server never reaps engines (the hub owns lifecycle) [#1576]`,
        );
        return;
      }
      try {
        const res = await sweepStrayEngines({
          keepPid,
          // #1607 Slice 4: HARD hub protection — even though this closure is
          // already gated (a fleet server never sweeps), pass the hub PID so the
          // sweep itself will never reap the hub. Defense-in-depth: a future call
          // site that bypasses the guard still cannot SIGTERM the hub.
          hubEnginePid: (() => {
            try {
              return parseInt(fs.readFileSync(path.join(os.homedir(), ".amico", "amicode", "hub-engine.pid"), "utf8").trim(), 10) || undefined;
            } catch {
              return undefined;
            }
          })(),
          listOpencodeEngines,
          hasLiveClient,
          killEngine: reclaimEnginePid,
          log: (l) => opencodeChannel.appendLine(l),
        });
        if (res.reaped.length > 0) {
          opencodeChannel.appendLine(`[sweep] reaped stray engine(s): ${res.reaped.join(", ")}`);
        }
        if (res.failed.length > 0) {
          opencodeChannel.appendLine(`[sweep] could not confirm reap of: ${res.failed.join(", ")}`);
        }
      } catch (e) {
        opencodeChannel.appendLine(`[sweep] stray-engine sweep failed (non-fatal): ${(e as Error).message}`);
      }
    };
    if (adopted) {
      const hs = readHandshake(handshakePath());
      void runStrayEngineSweep(hs.status === "ok" ? hs.record.pid : undefined);
    }

    // #1147 (ADR 0020): keepalive helper — starts the ping loop for the
    // given port/password. Called from BOTH the cold-spawn onReady and the
    // adoption path so every active window pings the detached server.
    const wireKeepalive = (keepalivePort: number, pw: string) => {
      const graceSeconds = readGraceSeconds(vscode.workspace.getConfiguration("amicode"));
      // #1187: pass the recorded server PID so the keepalive confirms the server
      // is genuinely dead (isPidAlive) before deleting the handshake — a transient
      // ping blip must not strand a still-alive daemonized server (which would
      // force the next reload to cold-spawn onto the occupied port).
      const hs = readHandshake(handshakePath());
      const recordedPid = hs.status === "ok" ? hs.record.pid : undefined;
      startKeepalive({
        port: keepalivePort,
        password: pw,
        graceSeconds,
        pid: recordedPid,
        deps: {
          pingServer: pingKeepalive,
          pidAlive: isPidAlive,
          onServerGone: () => {
            // #1607 Slice 2: on a fleet server the window must NOT delete the
            // shared handshake — the hub owns its lifecycle (launchd respawns +
            // rewrites). Deleting it here strands the next reload (the incident:
            // hub crashed → this delete fired → window couldn't find the live
            // hub → fell back to a rival engine). Symmetric to never-write.
            if (activationPlan.mayDeleteHandshake) {
              opencodeChannel.appendLine(`[keepalive] server gone — deleting handshake`);
              deleteHandshake();
            } else {
              opencodeChannel.appendLine(
                `[keepalive] server gone — NOT deleting the shared handshake (${activationPlan.mode}: the hub owns it) [#1607]`,
              );
            }
            statusBar?.setServerReady(false);
            opencodeReadyUrl = undefined;
            // #1598: push engine-off to the app toggle.
            pushEngineState("off");
          },
          log: (line) => opencodeChannel.appendLine(line),
        },
      });
      opencodeChannel.appendLine(
        `[keepalive] started (port=${keepalivePort}, grace=${graceSeconds}s, pid=${recordedPid ?? "?"})`,
      );
    };

    // #1181/#1190 (ADR 0020): compute the config content ABOVE the adopt/
    // cold-spawn split so BOTH paths can hash it — cold-spawn records it in the
    // handshake, and the adopted path compares it against the survivor's
    // recorded hash (auditAdoptedEngine) to detect a stale engine.
    const configContent = buildOpencodeConfigContent(
      opencodeProject.agentsPath,
      opencodeProject.templatePath,
      runsRoot,
      undefined,
      undefined,
      opencodeProject.skillPaths,
      opencodeProject.skillsStageDir,
      opencodeProject.vaultDir,
      // Armonia mount stack (spec-20260707-002846 C1): per-mount read grants.
      opencodeProject.mounts,
      // Model pin. ONLY an explicit `amicode.defaultModel` pins config.model
      // (which is authoritative — it outranks the user's recent pick). Empty
      // → resolveModelPin() is undefined (NO forced pin), so opencode uses
      // the user's recent selection, else the provider default. A hardcoded
      // fallback here used to override the user's own choice. The in-chat
      // picker still overrides per session.
      // Validate: don't inject a pin that references an unconnected provider —
      // it causes 500s when the server tries to resolve it.
      validatedModelPin(vscode.workspace.getConfiguration("amicode").get<string>("defaultModel", "").trim() || resolveModelPin()),
      // Telemetry gate → experimental.openTelemetry (span generation), coupled
      // to the exporter env this same spawnEnv resolves.
      telemetryOpen(),
      // Context plugin: injects live stack state (solver mode, routing,
      // active problem, live runs) per system-prompt build.
      [path.resolve(ctx.extensionPath, "opencode-plugin", "amicode_context.ts")],
    );

    // #1181/#1595: the hashes the handshake records — computed once, BEFORE the
    // adopt/cold-spawn split so both paths can use them (cold-spawn records them;
    // the adopted path compares them in the stale-engine audit AND passes them to
    // the seeded manager's afterHealthy for restart-cycle handshakes).
    const bootBinaryHash = await hashFile(binary).catch(() => "");
    const bootConfigHash = hashString(configContent);

    // #1576: the handshake-write hook, GATED on the activation plan. On a fleet
    // server (ride-hub OR local-fallback) writeHandshake is false → undefined
    // afterHealthy → the window NEVER writes the shared handshake, so the hub's
    // record stays authoritative and the clobber that mis-pointed reloads is
    // gone. A standalone machine (own-engine) writes it exactly as before.
    const handshakeAfterHealthy = activationPlan.writeHandshake
      ? coldSpawnHandshakeHook({
          binaryHash: bootBinaryHash,
          configHash: bootConfigHash,
          password: serverPassword,
          log: (l) => opencodeChannel.appendLine(l),
        })
      : undefined;

    // #1595: shared ready-wiring — called from BOTH the cold-spawn onReady
    // handler AND the adopted path's inline boot. The `isFirstReady` flag
    // gates chat-open so it fires on boot but NOT on restart cycles.
    let isFirstReady = true;
    const wireReadyState = (url: URL) => {
      opencodeReadyUrl = url;
      statusBar?.setServerReady(true);
      // #1598: push engine-on to the app toggle on every ready (boot + restart).
      pushEngineState("on");
      sseClient?.connect(url);
      // keepalive
      const readyPort = parseInt(url.port || "0", 10);
      if (readyPort > 0) wireKeepalive(readyPort, serverPassword);
      // stray-engine sweep
      {
        const hs = readHandshake(handshakePath());
        void runStrayEngineSweep(hs.status === "ok" ? hs.record.pid : undefined);
      }
      // chat-open — only on first-ready (boot), not restart
      if (isFirstReady) {
        isFirstReady = false;
        if (!isModelConfigured() && vscode.workspace.getConfiguration("amicode").get<boolean>("chat.autoOpen", true)) {
          void vscode.commands.executeCommand("amicode.onboarding.open");
          onOnboardingCancelled(() => {
            ChatPanel.openOrReveal(ctx, frameUrl() ?? url, serverAuthToken(serverPassword), opencodeProject.projectDir);
          });
        } else if (vscode.workspace.getConfiguration("amicode").get<boolean>("chat.autoOpen", true)) {
          if (ChatPanel.consumePendingOnboardingGreeting()) {
            const onboardPanel = getOnboardingPanel();
            if (onboardPanel) {
              releaseOnboardingPanel();
              const panel = ChatPanel.adopt(onboardPanel, ctx, frameUrl() ?? url, serverAuthToken(serverPassword), opencodeProject.projectDir);
              panel.postOnboardingGreeting();
            } else {
              const panel = ChatPanel.openOrReveal(ctx, frameUrl() ?? url, serverAuthToken(serverPassword), opencodeProject.projectDir);
              panel.postOnboardingGreeting();
            }
          } else {
            ChatPanel.openOrReveal(ctx, frameUrl() ?? url, serverAuthToken(serverPassword), opencodeProject.projectDir);
          }
        }
      }
      // LLM-provider signal — fires on every ready (including restart, for diagnostics)
      void fetchProviderSignal(url.toString(), { headers: serverAuthHeaders }).then((sig) => {
        opencodeChannel.appendLine(
          sig.ok
            ? `[boot] LLM provider: configured (${sig.provider}${sig.source ? ` via ${sig.source}` : ""})`
            : `[boot] LLM provider: ${sig.reason} → ${sig.fix}`,
        );
        if (sig.ok && sig.warning) {
          opencodeChannel.appendLine(`[boot] LLM provider warning: ${sig.warning}`);
        }
      });
    };

    if (!adopted) {
    serverManager = new ServerManager({
      binary,
      cwd: opencodeProject.projectDir,
      port: configuredPort > 0 ? configuredPort : undefined,
      env: spawnEnv({
        amicoRunBinDir,
        serverPassword,
        // Inject the amico solve workflow as opencode `instructions` (loaded for
        // every session regardless of its cwd) — merges over the user's global
        // config, so the model/provider are preserved. This is what makes the
        // chat actually author + run solves instead of behaving like vanilla
        // opencode (the session cwd is the workspace, not opencodeProject.projectDir).
        configContent,
      }),
      channel: opencodeChannel,
      // #1146 (ADR 0020): detached spawn — stdio goes to the log file;
      // the output channel tails it. The server survives the host's exit.
      logFile: serverLogPath(),
      // #1181 (ADR 0020): write the handshake once the server is healthy — the
      // durable record a later reload adopts (the linchpin the feature was
      // missing). Best-effort; a failed write logs and never blocks boot.
      // #1576: GATED — undefined on a fleet server (never write the handshake).
      afterHealthy: handshakeAfterHealthy,
    });
    ctx.subscriptions.push({ dispose: () => serverManager?.detach() });

    // #1410 (ADR 0030 §D3): boot-time attachment pointer recovery. Read the
    // on-disk attachment pointer and, when valid, spin up the per-attachment
    // transport so the D3 resolver routes to the attached device after a
    // window reload. Never throws — all failures degrade to local sessions
    // with a log line.
    const bootRecovery = await recoverBootAttachment({
      bringUpTransport: bringUpSshAttachment,
      log: opencodeChannel,
    });
    if (bootRecovery) {
      ctx.subscriptions.push({ dispose: () => { void bootRecovery.stop(); } });
    }

    // Amicode service (#451 M1; #822 added the shelf + the engine proxy; #823
    // is the M3 cutover): the extension-host owner of the 31 ported amicode
    // routes — the vendored engine is now STOCK canonical opencode, which
    // serves no /amicode/* (M0 gate (a)), so this service is the framed app's
    // origin, its /amicode/* surface, and the engine's front (the proxy).
    // Consumers frame it (frameUrl below); the extension's own engine calls
    // (SSE client, provider probes) keep their direct header-authenticated
    // path. Stateless — no restart coupling with solver-mode switches or
    // config re-preps. The engine context is LATE-BOUND (the module-level
    // serverManager is REPLACED on solver-mode switches / vault respawns
    // while this service keeps running, so the getter reads it per request; a
    // restart gap reads as the honest 503), and the engine mint is accepted
    // alongside the service's own (the framed app bootstraps with the
    // engine credential — the ?auth_token= carrier the service parses for
    // document GETs, per the #823 bootstrap seam).
    const serviceBoot = await startAmicodeService(opencodeChannel, {
      engine: {
        password: serverPassword,
        getUrl: () => serverManager?.url?.toString(),
      },
      // S3 subagent model routing (#860): the settings surface's inputs —
      // the shipped role cards (the suggestion source + the hand-set tier)
      // and the LIVE-provider getter over the running engine's
      // /config/providers (key-free ids only — the no-leak boundary lives in
      // llm_creds). LATE-BOUND per call: the engine restarts under the
      // service's feet, so the URL is re-read per refresh, never a boot
      // snapshot. A failed read is undefined — the resolver reads unknown as
      // unknown, never as "no credentials".
      modelRouting: {
        agentsDir: path.join(ctx.extensionPath, "agents"),
        getProviders: async () => {
          const engineUrl = serverManager?.url?.toString();
          if (!engineUrl) return undefined;
          return fetchProviderIds(engineUrl, { headers: serverAuthHeaders });
        },
      },
      // #1985 (#1979 S2): the model-reachability cache's engine seams — the
      // key-free catalog + the one-token probe over the SAME late-bound
      // engine URL and credential the routing refresh uses.
      modelReachability: engineReachabilityDeps({
        getUrl: () => serverManager?.url?.toString(),
        headers: serverAuthHeaders,
      }),
      appDistRoot: resolveAppDistRoot(
        vscode.workspace.getConfiguration("amicode").get<string>("appBundleDir", ""),
        ctx.extensionPath,
      ),
      // #398 (slice 4e): the fleet plane's activation — config/env-driven.
      // The LATE-BOUND resolver is re-read per request (a config change or
      // a cleared hub URL is the honest upstream absence, not a stale boot
      // snapshot). NO activation config → resolveFleetActivation is not
      // armed → the fleet option is NEVER passed → the base posture stays
      // byte-identical (the H3 discipline extends to activation). The
      // entitlement-staged gate still decides whether fleet surfaces exist.
      fleetActivation: () =>
        resolveFleetActivation({ config: readFleetActivationConfig(vscode.workspace.getConfiguration("amicode")) }),
      // #1260: the pluggable transport provider selector (default ssh).
      fleetTransport: readFleetTransportOption(vscode.workspace.getConfiguration("amicode")),
      // Derive a fixed service port from the engine port so the iframe origin
      // stays stable across window reloads — preserving localStorage (settings,
      // titlebar positions, developer tool paths). Falls back to ephemeral if
      // the derived port is busy.
      port: configuredServicePort,
      // #1410 (ADR 0030 §D3): boot-time attachment recovery. When a prior
      // attachment pointer was found on disk, pass the recovered transport's
      // getUrl so the fleet plane's D3 resolver routes to the attached device.
      ...(bootRecovery ? { bootAttached: { getUrl: bootRecovery.getUrl } } : {}),
      // #1447 (W2): this machine's stable id — flips the fleet-sessions route
      // to the machine-keyed N-peer projection (undefined → legacy 2-source).
      localMachineId: resolveLocalMachineId(),
      // #1522 (ADR 0033 decision A): the real focus snapshot provider for the
      // SSE fan-in connect frame. Adapts the fleet_focus.ts UI-level store into
      // the structural getFocus interface the wiring needs. The UI store has
      // `focused`/`isHome`/`scopedMachineId` — this closure computes `absent`
      // from `availablePeers` at call time (LATE, per connect).
      focusStore: {
        getFocus(availablePeers?: ReadonlySet<string>) {
          const mid = fleetFocusStore.scopedMachineId;
          if (mid === undefined) {
            return { machineId: undefined, isHome: true, absent: false };
          }
          const absent = availablePeers !== undefined && !availablePeers.has(mid);
          return {
            machineId: mid,
            isHome: false,
            absent,
            ...(absent ? { reason: "peer-unavailable" } : {}),
          };
        },
      },
    });
    amicodeService = serviceBoot ?? undefined;
    ctx.subscriptions.push(amicodeServiceDisposal(serviceBoot));

    // #1188: the chat frame origin is the amicode service shelf when the service
    // is up, else the engine origin (stock opencode). On a reload a panel can
    // come up on the engine fallback before the service is ready — re-frame any
    // such live panel now that the service handle is resolved, and again whenever
    // a panel signals app-ready (a straggler that mounted during the boot window).
    // Both are idempotent: a no-op once a panel is already on the service origin.
    ChatPanel.reframeAll(amicodeService?.url);
    ChatPanel.onAppReadyPersistent(() => ChatPanel.reframeAll(amicodeService?.url));

    // Solver-mode switcher (rchari/solver-wire): the app's toggle POSTs
    // {status:"switching"}; we do the REAL switch — grant/revoke the issimo
    // entitlement, re-prep the session project (skills/scores/allowlist follow
    // the entitlement), restart the server, and only then report ready (the
    // watcher writes it). The app's switch wizard polls through the gap.
    ctx.subscriptions.push(
      watchSolverMode(async (mode) => {
        opencodeChannel.appendLine(`[solver] switching → ${mode}`);
        applyEntitlementForMode(mode, path.join(os.homedir(), ".amico", "amicode"));
        const project2 = prepareOpencodeProject({
          agentsSrc: path.resolve(ctx.extensionPath, "AGENTS.md"),
          // Same mode-selection as boot; `mode` is the requested target of THIS
          // switch (the state file still reads status:"switching" here).
          templateSrc: path.resolve(
            ctx.extensionPath,
            "templates",
            mode === "hp" ? "solve_template_hp.jl" : "solve_template.jl",
          ),
          juliaProject: resolveJuliaProject(
            vscode.workspace.getConfiguration("amicode").get<string>("juliaProject", ""),
          ),
          skillRoots: cfgArr("skillRoots"),
          skillLibraryRoots: cfgLibraryRoots(),
          vaultDir: vscode.workspace.getConfiguration("amicode").get<string>("vaultDir", "") || undefined,
          projectDir: path.join((ctx.storageUri ?? ctx.globalStorageUri).fsPath, "opencode-project"),
          workspaceFolders: vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath),
        });
        ChatPanel.setBugReportAvailable(bugReportSkillStaged(project2.skillPaths)); // #250 AC5
        await serverManager?.stop();
        serverManager = new ServerManager({
          binary: binary!,
          cwd: project2.projectDir,
          port: configuredPort > 0 ? configuredPort : undefined,
          env: spawnEnv({
            amicoRunBinDir,
            serverPassword, // per-boot value survives the switch (chat iframe keeps its credential)
            configContent: buildOpencodeConfigContent(
              project2.agentsPath,
              project2.templatePath,
              runsRoot,
              undefined,
              undefined,
              project2.skillPaths,
              project2.skillsStageDir,
              project2.vaultDir,
              // Armonia mount stack (spec-20260707-002846 C1): per-mount read grants.
              project2.mounts,
              // Same pin rule as boot: only an explicit amicode.defaultModel pins.
              validatedModelPin(vscode.workspace.getConfiguration("amicode").get<string>("defaultModel", "").trim() || resolveModelPin()),
              telemetryOpen(), // gate → experimental.openTelemetry (span generation)
              // Context plugin: injects live stack state per system-prompt build.
              [path.resolve(ctx.extensionPath, "opencode-plugin", "amicode_context.ts")],
        ),
      }),
      channel: opencodeChannel,
      // #1146 (ADR 0020): detached spawn — stdio goes to the log file;
      // the output channel tails it. The server survives the host's exit.
      logFile: serverLogPath(),
    });
        serverManager.onReady((url) => {
          opencodeReadyUrl = url;
        });
        await serverManager.start();
        opencodeChannel.appendLine(`[solver] switched → ${mode} (server back up)`);
        void vscode.window.showInformationMessage(
          mode === "hp"
            ? "Amicode: High-Performance + Cloud active (Piccolissimo + Altissimo — solves run in the cloud; connect an API key if you haven't)."
            : "Amicode: back on the Piccolo stack (free, local).",
        );
      }),
    );

    // Harness switcher (#1549): the composer control POSTs {harness} to the
    // engine's /amicode/harness route, which writes {harness,
    // status:"switching"}; we do the REAL switch — the registry gate (the
    // same decideHarnessSwitch the palette consults), the `amicode.harness`
    // setting persist, the restartServer respawn — and the watcher settles
    // status:"ready" at the harness onSwitch reports. A refused switch (the
    // gate blocked it between the UI's read and the watcher's run) settles
    // ready at the STILL-CURRENT harness — never a ready file claiming a
    // switch that didn't happen.
    ctx.subscriptions.push(
      watchHarnessSwitch(async (harness) => {
        opencodeChannel.appendLine(`[harness] switching → ${harness}`);
        const cfg = vscode.workspace.getConfiguration("amicode");
        const decision = decideHarnessSwitch({
          requested: harness,
          current: cfg.get<string>("harness", "opencode"),
          entitlements: readLocalEntitlements(path.join(os.homedir(), ".amico", "amicode")).entitlements,
          settingsBag: {
            opencodeBinary: cfg.get<string>("opencodeBinary", ""),
            telaioBinary: cfg.get<string>("telaioBinary", ""),
            telaioAppDir: cfg.get<string>("telaioAppDir", ""),
          },
        });
        if (!decision.allowed) {
          opencodeChannel.appendLine(`[harness] switch to "${harness}" refused — ${decision.reason ?? "blocked"}`);
          void vscode.window.showWarningMessage(`Amicode: harness switch refused — ${decision.reason ?? "blocked"}`);
          return cfg.get<string>("harness", "opencode");
        }
        if (decision.noop) return cfg.get<string>("harness", "opencode");
        await cfg.update("harness", harness, vscode.ConfigurationTarget.Global);
        // Republish BEFORE the restart: the fresh server's first GET must
        // already show the new current.
        publishHarnessOptions(cfg, (line) => opencodeChannel.appendLine(line));
        await vscode.commands.executeCommand("amicode.restartServer");
        opencodeChannel.appendLine(`[harness] switched → ${harness} (server back up)`);
        return harness;
      }),
    );

    // Slack credential watcher (#1037 v2): dynamically add/remove the
    // slack-mcp-server via the engine's MCP API when the credential file
    // (~/.amico/slack.json) is created or deleted. No server restart needed.
    // Falls back to a full restart if the API call fails (server not ready).
    // Retries up to 5 times (1s apart) if the server isn't ready yet — the
    // token write often happens right after a restart or window reload, before
    // opencodeReadyUrl is set.
    ctx.subscriptions.push(
      watchSlackCredential(({ exists }) => {
        const attempt = (retries: number) => {
          if (!opencodeReadyUrl) {
            if (retries > 0) {
              setTimeout(() => attempt(retries - 1), 1000);
              return;
            }
            opencodeChannel.appendLine("[slack] credential changed but server not ready after retries — skipping");
            return;
          }
          const baseUrl = opencodeReadyUrl.toString().replace(/\/$/, "");
          if (exists) {
            const slackCred = readCredential("slack");
            if (!slackCred?.token) {
              opencodeChannel.appendLine("[slack] credential file exists but unreadable — skipping");
              return;
            }
            opencodeChannel.appendLine("[slack] credential file created — adding MCP server dynamically");
            fetch(`${baseUrl}/mcp`, {
              method: "POST",
              headers: { ...serverAuthHeaders, "Content-Type": "application/json" },
              body: JSON.stringify({
                name: "slack",
                config: {
                  type: "local",
                  command: ["npx", "-y", "slack-mcp-server"],
                  enabled: true,
                  environment: {
                    SLACK_MCP_XOXP_TOKEN: slackCred.token,
                    SLACK_MCP_ADD_MESSAGE_TOOL: "true",
                  },
                },
              }),
            }).then((r) => {
              if (r.ok) opencodeChannel.appendLine("[slack] MCP server added successfully");
              else throw new Error(`HTTP ${r.status}`);
            }).catch((err) => {
              opencodeChannel.appendLine(`[slack] dynamic add failed (${err}) — falling back to restart`);
              void vscode.commands.executeCommand("amicode.restartServer");
            });
          } else {
            opencodeChannel.appendLine("[slack] credential file deleted — removing MCP server dynamically");
            fetch(`${baseUrl}/mcp/slack`, {
              method: "DELETE",
              headers: serverAuthHeaders,
            }).then((r) => {
              if (r.ok) opencodeChannel.appendLine("[slack] MCP server removed successfully");
              else throw new Error(`HTTP ${r.status}`);
            }).catch((err) => {
              opencodeChannel.appendLine(`[slack] dynamic remove failed (${err}) — falling back to restart`);
              void vscode.commands.executeCommand("amicode.restartServer");
            });
          }
        };
        attempt(5);
      }),
    );

    // Distiller transport (spec-20260705-002847 §4): written once per
    // activation so every spawner — the run-finished trigger here, the plugin's
    // onboarding trigger, and the batch shell — produces identical headless
    // distillers. Requires a resolved personal vault; without one the distiller
    // stays disabled and the session is simply unpersonalized.
    if (opencodeProject.vaultDir) {
      try {
        distillerSetup = {
          binary,
          distillerMdPath: path.resolve(ctx.extensionPath, "DISTILLER.md"),
          vaultDir: opencodeProject.vaultDir,
          opsDir: amicodeOpsDir(),
          problemsRoot: path.join(os.homedir(), ".amico", "problems"),
          runsRoot,
          model: vscode.workspace.getConfiguration("amicode").get<string>("distillerModel", "opencode/big-pickle"),
        };
        initDistillerTransport(distillerSetup);
        opencodeChannel.appendLine(
          `[boot] distiller armed (vault: ${opencodeProject.vaultDir}, model: ${distillerSetup.model})`,
        );
      } catch (e) {
        opencodeChannel.appendLine(`[boot] distiller transport failed (memory disabled this session): ${e}`);
        distillerSetup = undefined;
      }
    } else {
      opencodeChannel.appendLine(`[boot] no personal vault resolved — distiller disabled, session unpersonalized`);
    }

    // SSE event channel — opens once opencode is healthy. Carries the per-boot
    // credential (#163): the fork 401s an anonymous /event.
    sseClient = new OpencodeEventClient({
      channel: opencodeChannel,
      statusBar,
      authorization: serverAuthHeaders.Authorization,
      // #1788 (S3): the watcher observes this stream — never a new connection.
      onEvent: (e) => followedSessionWatcher?.observe(e),
    });
    ctx.subscriptions.push(sseClient);

    serverManager.onReady((url) => {
      wireReadyState(url);
    });

    serverManager.start().catch((err) => {
      vscode.window.showErrorMessage(`Amicode: opencode failed to start — ${err.message}`);
      opencodeChannel.appendLine(`[boot] start failed: ${err.stack ?? err.message}`);
    });
    } // end if (!adopted)

    // #1145/#1595: adopted path — the server is already running. Seed a
    // ServerManager so stop()/start() work (Restart kills the adopted engine
    // by PID, then cold-spawns fresh with a valid handshake).
    if (adopted && opencodeReadyUrl) {
      // #1595: seed the manager with the SAME options a cold-spawn would use —
      // so start() after stop() produces an identical fresh engine.
      serverManager = ServerManager.seed({
        binary,
        cwd: opencodeProject.projectDir,
        port: configuredPort > 0 ? configuredPort : undefined,
        env: spawnEnv({
          amicoRunBinDir,
          serverPassword,
          configContent,
        }),
        channel: opencodeChannel,
        logFile: serverLogPath(),
        // #1576: GATED — undefined on a fleet server (never write the handshake).
        afterHealthy: handshakeAfterHealthy,
      }, { port: adoptedPort, pid: adoptedPid });
      ctx.subscriptions.push({ dispose: () => serverManager?.detach() });

      sseClient = new OpencodeEventClient({
        channel: opencodeChannel,
        statusBar,
        authorization: serverAuthHeaders.Authorization,
        // #1788 (S3): the watcher observes this stream — never a new connection.
        onEvent: (e) => followedSessionWatcher?.observe(e),
      });
      ctx.subscriptions.push(sseClient);

      // Register onReady for restart cycles — wireReadyState handles
      // SSE reconnect, keepalive, sweep, and provider signal.
      serverManager.onReady((url) => {
        wireReadyState(url);
      });

      // #1190 (ADR 0020): the gate matched only protocolVersion, so the adopted
      // survivor may be running a DIFFERENT build than what is now on disk.
      // Compare hashes and, if they diverge, surface a non-blocking notice that
      // offers a restart onto the current build (kill survivor → drop handshake
      // → reload → clean cold-spawn). Adopt-then-notice keeps in-flight turns.
      if (binary && adoptedHashes && adoptedPort > 0) {
        // #1571: the persistent status-bar indicator's click runs the SAME restart.
        const restartStale = (): Promise<void> => restartAdoptedEngine({
          port: adoptedPort,
          reclaimPort: reclaimOrphanPort,
          deleteHandshake,
          reloadWindow: () => void vscode.commands.executeCommand("workbench.action.reloadWindow"),
          log: (l) => opencodeChannel.appendLine(l),
        });
        staleEngineRestart = restartStale;
        void auditAdoptedEngine(
          adoptedHashes,
          { binaryPath: binary, configContent },
          {
            hashFile,
            hashString,
            notify: {
              showInformationMessage: (m, ...items) => vscode.window.showInformationMessage(m, ...items),
              onRestartRequested: restartStale,
              setStaleIndicator: (state) => statusBar?.setEngineStale(state?.detail),
            },
          },
          adoptedUnarmed,
        );
      }
      // #1192: the amicode service (the branded app shelf on configuredPort+1)
      // runs INSIDE the extension host — it dies with every window reload and
      // must be re-created every activation, regardless of whether the engine
      // was adopted or cold-spawned. Without this, frameUrl() returns the raw
      // engine origin (stock opencode) because amicodeService is undefined.
      const adoptedServiceBoot = await startAmicodeService(opencodeChannel, {
        engine: {
          password: serverPassword,
          getUrl: () => opencodeReadyUrl?.toString(),
        },
        modelRouting: {
          agentsDir: path.join(ctx.extensionPath, "agents"),
          getProviders: async () => {
            const engineUrl = opencodeReadyUrl?.toString();
            if (!engineUrl) return undefined;
            return fetchProviderIds(engineUrl, { headers: serverAuthHeaders });
          },
        },
        // #1985: same reachability seams on the adopted-engine path.
        modelReachability: engineReachabilityDeps({
          getUrl: () => opencodeReadyUrl?.toString(),
          headers: serverAuthHeaders,
        }),
        appDistRoot: resolveAppDistRoot(
          vscode.workspace.getConfiguration("amicode").get<string>("appBundleDir", ""),
          ctx.extensionPath,
        ),
        fleetActivation: () =>
          resolveFleetActivation({ config: readFleetActivationConfig(vscode.workspace.getConfiguration("amicode")) }),
        // #1260: the pluggable transport provider selector (default ssh).
        fleetTransport: readFleetTransportOption(vscode.workspace.getConfiguration("amicode")),
        port: configuredServicePort,
        // #1447 (W2): this machine's stable id — flips the fleet-sessions route
        // to the machine-keyed N-peer projection (undefined → legacy 2-source).
        localMachineId: resolveLocalMachineId(),
        // #1522 (ADR 0033 decision A): the real focus snapshot provider (same
        // adapter as the primary boot path above).
        focusStore: {
          getFocus(availablePeers?: ReadonlySet<string>) {
            const mid = fleetFocusStore.scopedMachineId;
            if (mid === undefined) {
              return { machineId: undefined, isHome: true, absent: false };
            }
            const absent = availablePeers !== undefined && !availablePeers.has(mid);
            return {
              machineId: mid,
              isHome: false,
              absent,
              ...(absent ? { reason: "peer-unavailable" } : {}),
            };
          },
        },
      });
      amicodeService = adoptedServiceBoot ?? undefined;
      ctx.subscriptions.push(amicodeServiceDisposal(adoptedServiceBoot));
      // #1188: re-frame any panel that came up on the engine fallback before
      // the service was ready, and hook app-ready for stragglers.
      ChatPanel.reframeAll(amicodeService?.url);
      ChatPanel.onAppReadyPersistent(() => ChatPanel.reframeAll(amicodeService?.url));
      opencodeChannel.appendLine(
        `[boot] amicode service started on adopted path${amicodeService?.url ? ` (${amicodeService.url})` : ""}`,
      );
      // #1595: wire readiness — SSE connect, keepalive, sweep, chat-open,
      // provider signal. The same function handles restart cycles via onReady.
      wireReadyState(opencodeReadyUrl);
    }
  }

  // ── #663: workspace-projects bridge ──────────────────────────────────────
  // Push workspace folder data to the chat iframe's project selector.
  // Sent on app-ready (initial paint) and on workspace-folder change (live).
  const readResearchToml = (dir: string): { name?: string; status?: string } => {
    try {
      const tomlPath = path.join(dir, "research-project.toml");
      const content = fs.readFileSync(tomlPath, "utf8");
      const name = content.match(/^\s*name\s*=\s*"([^"]*)"/m)?.[1];
      const status = content.match(/^\s*status\s*=\s*"([^"]*)"/m)?.[1];
      return { name, status };
    } catch { return {}; }
  };

  const workspaceProjectDeps: WorkspaceProjectDeps = {
    getWorkspaceFolders: () => vscode.workspace.workspaceFolders ?? [],
    detectProjectType,
    readToml: readResearchToml,
  };

  /** Build and push the workspace-projects message to all live chat panels (#870). */
  const pushWorkspaceProjects = () => {
    const projects = getWorkspaceProjects(workspaceProjectDeps);
    ChatPanel.postToAll({
      source: "amicode",
      kind: "workspace-projects",
      projects,
    });
  };

  // On app-ready: push the initial project list. Persistent (#870) — fires
  // on EVERY app-ready (new panels, re-activations), not just the first.
  ChatPanel.onAppReadyPersistent(pushWorkspaceProjects);

  // #1598: push engine state + fleet role to every new/re-activated app panel.
  // Persistent so newly opened panels get the current state immediately.
  ChatPanel.onAppReadyPersistent(() => {
    // Engine state: on if we have a ready URL, off otherwise.
    pushEngineState(opencodeReadyUrl ? "on" : "off");
    pushFleetRole();
  });

  // On workspace folder change: push the updated list.
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      pushWorkspaceProjects();
    }),
  );

  // Vault setup (#13): first-run popup + `amicode.setupVault` command that creates
  // a LOCAL personal vault (dotfolder-style; no GitHub). This is the first step of
  // a broader workspace setup — synced tiers (team/public) and the Julia env are
  // intended follow-ups. Hot-refresh (no window reload): re-prep + respawn the
  // server + re-arm the distiller, mirroring the solver-mode switch above.
  const respawnForVault = async (): Promise<void> => {
    if (!binary || !serverManager) {
      const c = await vscode.window.showInformationMessage(
        "Amicode: personal vault created. Reload the window to activate it.",
        "Reload window",
      );
      if (c === "Reload window") void vscode.commands.executeCommand("workbench.action.reloadWindow");
      return;
    }
    // #1760 P4: same reserved-hub-port guard on the respawn's own port read.
    const port = guardReservedHubPort(
      vscode.workspace.getConfiguration("amicode").get<number>("opencodePort", 0),
      "amicode.opencodePort",
      (line) => opencodeChannel.appendLine(line),
    );
    const project2 = prepareOpencodeProject({
      agentsSrc: path.resolve(ctx.extensionPath, "AGENTS.md"),
      templateSrc: path.resolve(
        ctx.extensionPath,
        "templates",
        readSolverModeState().mode === "hp" ? "solve_template_hp.jl" : "solve_template.jl",
      ),
      juliaProject: resolveJuliaProject(vscode.workspace.getConfiguration("amicode").get<string>("juliaProject", "")),
      skillRoots: cfgArr("skillRoots"),
      skillLibraryRoots: cfgLibraryRoots(),
      vaultDir: vscode.workspace.getConfiguration("amicode").get<string>("vaultDir", "") || undefined,
      projectDir: path.join((ctx.storageUri ?? ctx.globalStorageUri).fsPath, "opencode-project"),
      workspaceFolders: vscode.workspace.workspaceFolders?.map((f) => f.uri.fsPath),
    });
    ChatPanel.setBugReportAvailable(bugReportSkillStaged(project2.skillPaths)); // #250 AC5
    await serverManager.stop();
    serverManager = new ServerManager({
      binary,
      cwd: project2.projectDir,
      port: port > 0 ? port : undefined,
      env: spawnEnv({
        amicoRunBinDir,
        serverPassword, // per-boot value survives the vault respawn too
        configContent: buildOpencodeConfigContent(
          project2.agentsPath,
          project2.templatePath,
          runsRoot,
          undefined,
          undefined,
          project2.skillPaths,
          project2.skillsStageDir,
          project2.vaultDir,
          project2.mounts,
          validatedModelPin(vscode.workspace.getConfiguration("amicode").get<string>("defaultModel", "").trim() || resolveModelPin()),
          telemetryOpen(), // gate → experimental.openTelemetry (span generation)
        ),
      }),
      channel: opencodeChannel,
      logFile: serverLogPath(),
    });
    serverManager.onReady((url) => {
      opencodeReadyUrl = url;
      statusBar?.setServerReady(true);
      sseClient?.connect(url);
    });
    await serverManager.start();
    if (project2.vaultDir) {
      try {
        distillerSetup = {
          binary,
          distillerMdPath: path.resolve(ctx.extensionPath, "DISTILLER.md"),
          vaultDir: project2.vaultDir,
          opsDir: amicodeOpsDir(),
          problemsRoot: path.join(os.homedir(), ".amico", "problems"),
          runsRoot,
          model: vscode.workspace.getConfiguration("amicode").get<string>("distillerModel", "opencode/big-pickle"),
        };
        initDistillerTransport(distillerSetup);
        opencodeChannel.appendLine(`[vault] distiller armed (vault: ${project2.vaultDir})`);
      } catch (e) {
        opencodeChannel.appendLine(`[vault] distiller transport failed: ${e}`);
        distillerSetup = undefined;
      }
    }
  };

  const runVaultSetup = async (fromCommand: boolean): Promise<void> => {
    if (personalMount(resolveMountStack())) {
      if (fromCommand) void vscode.window.showInformationMessage("Amicode: a personal vault is already set up.");
      return;
    }
    if (!fromCommand && ctx.globalState.get<boolean>("amicode.vaultSetup.dismissed") === true) return;
    if (!fromCommand) {
      const choice = await vscode.window.showInformationMessage(
        "Set up a personal vault? Amico will remember your systems, results, and problems across sessions — stored locally under ~/.amico/vaults.",
        "Create vault",
        "Not now",
        "Don't ask again",
      );
      if (choice === "Don't ask again") {
        await ctx.globalState.update("amicode.vaultSetup.dismissed", true);
        return;
      }
      if (choice !== "Create vault") return;
    }
    const raw = await vscode.window.showInputBox({
      title: "Set up a personal vault",
      prompt: "Name your vault — created locally at ~/.amico/vaults/<name> (no GitHub)",
      value: suggestVaultName(),
      validateInput: (v) => (v && sanitizeVaultName(v) ? undefined : "enter a name"),
    });
    if (!raw) return;
    let created;
    try {
      created = createLocalPersonalVault(defaultVaultsRoot(), raw);
    } catch (e) {
      void vscode.window.showErrorMessage(`Amicode: vault setup failed — ${(e as Error).message}`);
      return;
    }
    opencodeChannel.appendLine(`[vault] created local personal vault: ${created.path} (git=${created.gitInit})`);
    await respawnForVault();
    void vscode.window.showInformationMessage(`Amicode: personal vault "${created.name}" created and active.`);
  };
  ctx.subscriptions.push(vscode.commands.registerCommand("amicode.setupVault", () => void runVaultSetup(true)));
  // Personal vault by default. The onboarding wizard (opencode-side) writes the
  // profile but NOT a vault, and a genuine first-timer has none — so Amico would
  // have nowhere to remember them (distiller disabled, session unpersonalized).
  // Silently provision a LOCAL personal vault on first run when none resolves —
  // no modal, like the Julia project. The `amicode.setupVault` command remains
  // for naming / re-creating; the wizard finale offers attaching other vaults.
  // Failure-tolerant: a creation error just leaves the session unpersonalized.
  const ensureDefaultPersonalVault = async (): Promise<void> => {
    if (personalMount(resolveMountStack())) return;
    let created;
    try {
      created = createLocalPersonalVault(defaultVaultsRoot(), suggestVaultName());
    } catch (e) {
      opencodeChannel.appendLine(`[vault] default personal vault not created: ${(e as Error).message}`);
      return;
    }
    opencodeChannel.appendLine(
      `[vault] auto-provisioned local personal vault: ${created.path} (git=${created.gitInit})`,
    );
    await respawnForVault();
  };
  void ensureDefaultPersonalVault();

  // Julia setup (#8): amicode manages the Julia toolchain via juliaup — install
  // juliaup if absent, add the channel pinned to the Manifest's MINOR, and
  // instantiate the Piccolo project. Runs in a visible terminal (the consent
  // surface for the network installer). We pin the MINOR channel (latest patch,
  // e.g. 1.12.6 vs the Manifest's 1.12.3) — a patch drift install.sh already
  // treats as fine. Resolve juliaup and its sibling launcher together so a
  // standalone Julia earlier on PATH cannot intercept the `+<minor>` argument.
  // Manual-only (`amicode.setupJulia` palette command): no activation-time
  // auto-offer — the agent surfaces setup when a task actually needs the
  // toolchain (Setup state in the context stream), never proactively.
  const runJuliaSetup = async (): Promise<void> => {
    const manifestSrc = path.resolve(ctx.extensionPath, "julia", "Manifest.toml");
    const projectSrc = path.resolve(ctx.extensionPath, "julia", "Project.toml");
    const minor = pinnedJuliaMinor(manifestSrc);
    const projectFingerprint = juliaProjectFingerprint(projectSrc, manifestSrc);
    if (!minor || !projectFingerprint) {
      void vscode.window.showErrorMessage("Amicode: could not fingerprint the bundled Julia project.");
      return;
    }
    const project = resolveJuliaProject(vscode.workspace.getConfiguration("amicode").get<string>("juliaProject", ""));
    const juliaupCommands = resolveJuliaupCommands();
    const juliaupPresent = hasJuliaup(undefined, juliaupCommands);
    const channelPresent = juliaupPresent && hasChannel(minor, undefined, juliaupCommands);
    const projectStatus = juliaProjectStatus(project, projectFingerprint);
    const ready = juliaupPresent && channelPresent && projectStatus === "current";
    if (ready) {
      void vscode.window.showInformationMessage(`Amicode: Julia ${minor} is already set up.`);
      return;
    }
    const steps = buildSetupSteps({
      minor,
      juliaupPresent,
      channelPresent,
      project,
      projectSrc,
      manifestSrc,
      projectFingerprint,
      juliaupCommands: juliaupCommands ?? undefined,
    });
    // Run in a visible terminal: the user watches the network installer + the
    // precompile, and cancels by closing it. We deliberately DON'T pipe to a
    // hidden task — transparency is the consent.
    const term = vscode.window.createTerminal({ name: "Amicode: Julia setup" });
    term.show();
    term.sendText(steps.map((s) => `echo '[amicode] ${s.label}...' && ${s.command}`).join(" && \\\n"));
    opencodeChannel.appendLine(`[julia] setup started (channel ${minor}, ${steps.length} step(s)) — see the terminal`);
    void vscode.window.showInformationMessage(
      projectStatus === "stale"
        ? `Amicode: upgrading your Julia project to the Piccolo stack this Amicode ships, in the terminal. When it finishes, run "Amicode: Healthcheck" (Command Palette) to verify.`
        : `Amicode: setting up Julia ${minor} in the terminal. When it finishes, run "Amicode: Healthcheck" (Command Palette) to verify.`,
    );
  };
  ctx.subscriptions.push(vscode.commands.registerCommand("amicode.setupJulia", () => void runJuliaSetup()));

  // Healthcheck (the real `amicode.healthcheck`): verify the managed Julia
  // toolchain (Piccolo loads), the opencode server, and LLM creds. This is what
  // the Julia-setup notification points users at to confirm setup worked.
  const runHealthcheck = async (): Promise<void> => {
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: "Amicode: running healthcheck…" },
      async () => {
        const results: HealthResult[] = [];

        // Julia: managed toolchain + `using Piccolo` loads (async; can precompile for minutes).
        const manifestSrc = path.resolve(ctx.extensionPath, "julia", "Manifest.toml");
        const projectSrc = path.resolve(ctx.extensionPath, "julia", "Project.toml");
        const minor = pinnedJuliaMinor(manifestSrc);
        const projectFingerprint = juliaProjectFingerprint(projectSrc, manifestSrc);
        const project = resolveJuliaProject(
          vscode.workspace.getConfiguration("amicode").get<string>("juliaProject", ""),
        );
        const projectStatus = projectFingerprint ? juliaProjectStatus(project, projectFingerprint) : "missing";
        if (!minor || !projectFingerprint) {
          results.push({ name: "Julia", ok: false, detail: "could not fingerprint bundled Julia project" });
        } else if (projectStatus !== "current") {
          // #2180: an env set up from an older bundled pin is told to upgrade.
          results.push({ name: "Julia", ok: false, detail: juliaProjectHealthDetail(projectStatus) });
        } else {
          const juliaupCommands = resolveJuliaupCommands();
          const channel =
            hasJuliaup(undefined, juliaupCommands) && hasChannel(minor, undefined, juliaupCommands);
          const args = channel
            ? [`+${minor}`, `--project=${project}`, "-e", "using Piccolo"]
            : [`--project=${project}`, "-e", "using Piccolo"];
          const t0 = Date.now();
          const r = await probeCommand(channel && juliaupCommands ? juliaupCommands.julia : "julia", args, 180_000);
          results.push({
            name: "Julia",
            ok: r.ok,
            ms: Date.now() - t0,
            detail: r.ok
              ? `Piccolo loads (${channel ? `juliaup ${minor}` : "system julia"})`
              : `Piccolo did not load (${r.err ?? `exit ${r.code}`})`,
            log: r.ok ? undefined : r.output || r.err, // #19: the actual Julia error, not just the exit code
          });
        }

        // opencode server (in-extension readiness state).
        results.push({
          name: "opencode server",
          ok: opencodeReadyUrl !== undefined,
          detail: opencodeReadyUrl
            ? `up at ${opencodeReadyUrl.toString()}`
            : 'down — try "Amicode: Restart opencode server"',
        });

        // opencode TUI (#565): verify ~/.local/bin/opencode symlink is healthy.
        results.push(probeOpencodeTui());

        // LLM provider (opencode's own resolution).
        if (opencodeReadyUrl) {
          const t1 = Date.now();
          try {
            const sig = await fetchProviderSignal(opencodeReadyUrl.toString(), { headers: serverAuthHeaders });
            results.push({
              name: "LLM creds",
              ok: sig.ok,
              ms: Date.now() - t1,
              detail: sig.ok ? `configured (${sig.provider})` : `${sig.reason} → ${sig.fix}`,
            });
          } catch (e) {
            results.push({ name: "LLM creds", ok: false, ms: Date.now() - t1, detail: `check failed: ${(e as Error).message}` });
          }
        } else {
          results.push({ name: "LLM creds", ok: false, detail: "skipped (server down)" });
        }

        // Fleet (ADR 0005, #279, #324): guard + settings + tunnel. Only enforced on
        // darwin (the fleet is Mac fleet); elsewhere these checks self-skip as OK.
        // Synchronous file reads; never throws — a bad read is a failed check, not a crash.
        try {
          const repoGuardPath = path.resolve(ctx.extensionPath, FLEET_GUARD_REL);
          const plistPath = path.join(os.homedir(), "Library", "LaunchAgents", "co.harmoniqs.amico-tunnel.plist");
          let plistContent: string | null = null;
          try {
            plistContent = fs.readFileSync(plistPath, "utf8");
          } catch {
            plistContent = null;
          }
          const fleetChecks = fleetHealthReport({
            repoGuardPath,
            configuredBinary: vscode.workspace.getConfiguration("amicode").get<string>("opencodeBinary", ""),
            configuredPort: vscode.workspace.getConfiguration("amicode").get<number>("opencodePort", 0),
            plistContent,
            // #1775: every per-peer SSH forward agent, enumerated by label convention.
            launchAgentsDir: path.join(os.homedir(), "Library", "LaunchAgents"),
          });
          for (const c of fleetChecks) {
            results.push({ name: c.name, ok: c.ok, detail: c.ok ? c.detail : `${c.detail} → ${c.fix ?? ""}`.trim() });
          }
        } catch (e) {
          results.push({ name: "Fleet", ok: false, detail: `check failed: ${(e as Error).message}` });
        }

        // Refresh the Setup-state snapshot — a healthcheck is the natural
        // post-setup moment (the user just ran the toolchain through its paces).
        writeSetupStateFile(
          computeSetupState({
            extensionPath: ctx.extensionPath,
            juliaProject: resolveJuliaProject(vscode.workspace.getConfiguration("amicode").get<string>("juliaProject", "")),
            labTomlSetting: vscode.workspace.getConfiguration("amicode").get<string>("labToml", ""),
          }),
        );
        const report = formatHealthReport(results);
        opencodeChannel.appendLine(`[healthcheck] ${new Date().toISOString()}`);
        report.lines.forEach((l) => opencodeChannel.appendLine(`  ${l}`));
        if (report.allOk) {
          void vscode.window.showInformationMessage(report.summary);
        } else {
          const c = await vscode.window.showWarningMessage(report.summary, "Show details");
          if (c === "Show details") opencodeChannel.show();
        }
      },
    );
  };
  ctx.subscriptions.push(vscode.commands.registerCommand("amicode.healthcheck", () => void runHealthcheck()));

  // Fleet repair: reinstall guard + tunnel + machine settings (idempotent).
  // Exposed for the fleet health warning's "Fix fleet" action and palette.
  const runFleetRepair = async (): Promise<void> => {
    const script = path.resolve(ctx.extensionPath, "tools", "fleet", "install.sh");
    if (!fs.existsSync(script)) {
      void vscode.window.showErrorMessage(`Amicode: fleet installer not found at ${script} — git pull?`);
      return;
    }
    const term = vscode.window.createTerminal({ name: "Amicode: Fleet repair" });
    term.show();
    term.sendText(`bash "${script}"`);
    opencodeChannel.appendLine(`[fleet] repair started: bash ${script} — watch the terminal`);
  };
  ctx.subscriptions.push(vscode.commands.registerCommand("amicode.fleet.repair", () => void runFleetRepair()));
  ctx.subscriptions.push(
    vscode.commands.registerCommand("amicode.repo.sync", async () => {
      const repoRoot = path.resolve(ctx.extensionPath, "..", "..");
      // Prefer the repo-root script when running from a checked-out workspace (F5), else the packaged copy.
      const target = fs.existsSync(path.join(repoRoot, "scripts", "repo-sync.sh")) ? path.join(repoRoot, "scripts", "repo-sync.sh") : path.resolve(ctx.extensionPath, "scripts", "repo-sync.sh");
      if (!fs.existsSync(target)) {
        void vscode.window.showErrorMessage(`Amicode: repo-sync not found at ${target} — git pull?`);
        return;
      }
      const term = vscode.window.createTerminal({ name: "Amicode: Repo Sync" });
      term.show();
      term.sendText(`bash "${target}" --fix`);
      opencodeChannel.appendLine(`[repo-sync] started: bash ${target} --fix`);
    }),
  );

  // Amicode terminal — bundles the canonical opencode (vendored + fleet-aware)
  // so `opencode` in the terminal is the same binary + same OPENCODE_CONFIG_CONTENT
  // the chat server was spawned with. That terminal can `pnpm sync`, `bash tools/fleet/install.sh --check`,
  // `amico` etc., and its `opencode` knows about fleet/fallback and can be used
  // to diagnose the same panel the user sees.
  registerAmicodeTerminal(ctx, {
    extensionPath: ctx.extensionPath,
    getConfigContent: () => currentSpawnEnv?.OPENCODE_CONFIG_CONTENT,
    getSpawnEnv: () => currentSpawnEnv,
    channel: opencodeChannel,
    getAmicodeService: () => amicodeService,
    // #1149 (ADR 0020): the terminal reads the server password from the
    // handshake (the surviving server's actual credential), not the stale
    // spawn environment. After a window reload the spawn env carries the OLD
    // boot's password; the handshake carries the LIVE server's.
    getHandshakePassword: () => {
      const hs = readHandshake();
      return hs.status === "ok" ? hs.record.password : undefined;
    },
  });

  // Canonical-opencode runtime updater (#451 M4): managed install under
  // ~/.amico/opencode/canonical (first-activation bootstrap, daily checks,
  // adopt gate per the spec). The Amicode terminal's `opencode` resolves to
  // it (managed-canonical-wins); `opencode-amicode` shims the vendored fork.
  registerOpencodeUpdater(ctx, opencodeChannel);

  // Fleet mode — "Go Standalone" per CONTEXT.md (#338).
  // Config: ~/.amico/ops/fleet/fleet.json (no file = standalone) — the WRITER's
  // destination; every READ flows through the projection cache (#1106).
  // Migrate legacy fallback.json on activation.
  migrateLegacyFallback();

  const fleetStatusItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 99);
  ctx.subscriptions.push(fleetStatusItem);
  /** #1106: the status bar renders the projection topology — role, canonical
   *  target, and the D1 freshness verdict SURFACE here (stale/unknown get a
   *  badge; unknown means force-refetch, and a fresh read with no previous
   *  renders no badge — no noise). */
  let lastFleetProjection: ReturnType<typeof readFleetTopology> | undefined;
  const refreshFleetStatus = (): void => {
    const previous = lastFleetProjection !== undefined && lastFleetProjection.kind === "ok" ? lastFleetProjection.projection : null;
    const state = readFleetTopology({ previous });
    lastFleetProjection = state;
    if (state.kind === "ok" && state.role === "client") {
      const badge = state.verdict === undefined || state.verdict === "fresh" ? "" : ` (${state.verdict})`;
      fleetStatusItem.text = `$(cloud) Fleet: client${badge}`;
      fleetStatusItem.tooltip = `Fleet client → ${state.canonical?.host ?? "unknown"}:${state.canonical?.port ?? 4096}`
        + (state.advisory === undefined ? "" : `\n${state.advisory}`);
      fleetStatusItem.command = "amicode.fleet.goStandalone";
      fleetStatusItem.show();
    } else {
      if (state.kind === "broken") {
        opencodeChannel.appendLine(`[fleet] ${state.detail}`);
      }
      fleetStatusItem.hide();
    }
  };
  refreshFleetStatus();

  const runFleetGoStandalone = async (): Promise<void> => {
    // #1760 P4: hub client → standalone means CLEARING the posture setting
    // first (the setting is the explicit record — the local spawn below must
    // never run while it still names a hub), stopping the hub poll, then the
    // existing standalone flow (fresh local server, ephemeral port) proceeds.
    const hubCfgNow = vscode.workspace.getConfiguration("amicode");
    if (readHubClientConfig(hubCfgNow.get<string>("hubServerUrl", "")).armed) {
      try {
        await hubCfgNow.update("hubServerUrl", "", vscode.ConfigurationTarget.Global);
      } catch (e) {
        opencodeChannel.appendLine(`[hub] Go Standalone: clearing amicode.hubServerUrl failed: ${(e as Error).message}`);
      }
      hubSession?.stop();
      hubSession = undefined;
      opencodeChannel.appendLine(`[hub] Go Standalone — amicode.hubServerUrl cleared, spawning a local server`);
    }
    const topology = readFleetTopology();
    if (topology.kind === "ok" && topology.role === "standalone") {
      void vscode.window.showInformationMessage("Amicode: already in standalone mode (local server).");
      return;
    }
    const choice = await vscode.window.showWarningMessage(
      "Go Standalone? This machine will leave the fleet and run its own local server permanently. You will see local sessions only.",
      { modal: true },
      "Go Standalone",
      "Cancel",
    );
    if (choice !== "Go Standalone") return;
    const cfg = vscode.workspace.getConfiguration("amicode");
    const prevBinary = cfg.get<string>("opencodeBinary", "");
    const prevPort = cfg.get<number>("opencodePort", 0);
    goStandalone({ previousBinary: prevBinary, previousPort: prevPort });
    // #1265 (Slice 5): the manual fallback is an attach-state TRANSITION too —
    // persist the standalone posture through #780's single writer class so the
    // context render stops claiming "attached" the instant the user chooses
    // standalone (AC1: never a stale "attached" claim). Same writer discipline
    // as the checkFleet loop (transition-only, atomic, never throws) — NOT a
    // second write mechanism. The hub identity is the projection's canonical.
    try {
      const canonical = topology.kind === "ok" ? topology.canonical : undefined;
      const host = canonical?.host;
      recordPostureState(
        "standalone",
        { hostname: os.hostname(), hub: { name: host ?? null, base_url: host ? `http://${host}:${canonical?.port ?? 4096}` : null } },
        new FleetPostureStateWriter({ log: (m) => opencodeChannel.appendLine(m) }),
      );
    } catch (e) {
      opencodeChannel.appendLine(`[fleet] go standalone: posture-state write skipped — ${(e as Error).message}`);
    }
    // #1106: the write changed the file amicissimo's ONE parser reads — refresh
    // the projection cache through the verb NOW so the guard + status bar + health
    // checks see role=standalone immediately (the coherence rule: every fleet.json
    // writer is followed by a cache refresh). A failed refresh is stated, never
    // silent: until it lands, the consumers' cache still shows the old role.
    try {
      const refreshed = readFleetTopologyWithRefresh({ runVerb: fleetVerbRunner });
      if (refreshed.state.kind === "ok" && refreshed.state.role === "standalone") {
        opencodeChannel.appendLine("[fleet] go standalone: projection cache refreshed (role=standalone)");
      } else if (refreshed.bootstrap !== null) {
        opencodeChannel.appendLine(`[fleet] go standalone: projection refresh bootstrapped — ${refreshed.bootstrap.stated}`);
      } else {
        opencodeChannel.appendLine(`[fleet] go standalone: projection refresh did not confirm standalone — ${refreshed.state.kind === "broken" ? refreshed.state.detail : `role=${refreshed.state.kind === "ok" ? refreshed.state.role : "unknown"}`}`);
      }
    } catch (e) {
      opencodeChannel.appendLine(`[fleet] go standalone: projection refresh failed — ${(e as Error).message}`);
    }
    try {
      // Clear the fleet guard override → vendored binary, ephemeral port
      await cfg.update("opencodeBinary", "", vscode.ConfigurationTarget.Global);
      await cfg.update("opencodePort", 0, vscode.ConfigurationTarget.Global);
    } catch (e) {
      opencodeChannel.appendLine(`[fleet] go standalone: settings update failed: ${(e as Error).message}`);
    }
    // Unload tunnel plist if present (best-effort, darwin only)
    if (process.platform === "darwin") {
      try {
        const plistPath = path.join(os.homedir(), "Library", "LaunchAgents", "co.harmoniqs.amico-tunnel.plist");
        const { execFileSync } = require("node:child_process") as typeof import("node:child_process");
        execFileSync("launchctl", ["unload", plistPath], { timeout: 5000, stdio: "ignore" });
        opencodeChannel.appendLine(`[fleet] unloaded tunnel plist ${plistPath}`);
      } catch {
        // plist may not exist or already unloaded — fine
      }
    }
    refreshFleetStatus();
    opencodeChannel.appendLine(`[fleet] Go Standalone — restarting server locally (was binary=${prevBinary || "(vendored)"} port=${prevPort})`);
    try {
      await serverManager?.stop();
      statusBar?.setServerReady(false);
      opencodeReadyUrl = undefined;
      // Stop the fleet client poll if running
      if (fleetClientPoll) { clearInterval(fleetClientPoll); fleetClientPoll = undefined; }
      // Spawn a fresh local server (selected harness, fresh resolution — the
      // standalone path deliberately re-resolves, ephemeral port)
      const standaloneCfg = vscode.workspace.getConfiguration("amicode");
      const standaloneLaunch = resolveSelectedLaunch({
        harnessId: standaloneCfg.get<string>("harness", "opencode"),
        opencodeBinary: "", // standalone drops the override by design
        telaioBinary: standaloneCfg.get<string>("telaioBinary", ""),
        telaioAppDir: standaloneCfg.get<string>("telaioAppDir", ""),
        extensionPath: ctx.extensionPath,
      });
      harnessEnvCurrent = standaloneLaunch.descriptor.spawnEnvAdditions({
        telaioAppDir: standaloneCfg.get<string>("telaioAppDir", ""),
      });
      harnessConsumesOpencodeConfig = standaloneLaunch.descriptor.consumesOpencodeConfig;
      const amicoRunBinDir2 = resolveAmicoRunBinDir(ctx.extensionPath);
      const freshManager = new ServerManager({
        binary: standaloneLaunch.binary,
        cwd: opencodeProject.projectDir,
        port: undefined, // ephemeral — standalone
        env: spawnEnv({
          amicoRunBinDir: amicoRunBinDir2,
          serverPassword,
          configContent: buildOpencodeConfigContent(
            opencodeProject.agentsPath,
            opencodeProject.templatePath,
            runsRoot,
            undefined,
            undefined,
            opencodeProject.skillPaths,
            opencodeProject.skillsStageDir,
            opencodeProject.vaultDir,
            opencodeProject.mounts,
            validatedModelPin(vscode.workspace.getConfiguration("amicode").get<string>("defaultModel", "").trim() || resolveModelPin()),
            telemetryOpen(),
          ),
        }),
        channel: opencodeChannel,
        logFile: serverLogPath(),
      });
      serverManager = freshManager;
      ctx.subscriptions.push({ dispose: () => freshManager.detach() });
      freshManager.onReady((url) => {
        opencodeReadyUrl = url;
        statusBar?.setServerReady(true);
        sseClient?.connect(url);
        if (vscode.workspace.getConfiguration("amicode").get<boolean>("chat.autoOpen", true)) {
          ChatPanel.openOrReveal(ctx, frameUrl() ?? url, serverAuthToken(serverPassword), opencodeProject.projectDir);
        }
      });
      await freshManager.start();
      void vscode.window.showInformationMessage("Amicode: Standalone mode — running locally. Your local sessions are now visible.");
    } catch (e) {
      void vscode.window.showErrorMessage(`Amicode: go standalone failed — ${(e as Error).message}`);
      opencodeChannel.appendLine(`[fleet] go standalone failed: ${(e as Error).message}`);
    }
  };

  ctx.subscriptions.push(vscode.commands.registerCommand("amicode.fleet.goStandalone", () => void runFleetGoStandalone()));

  // amicode#1319: "Amicode: Fleet — Enroll" — join THIS machine to a fleet by
  // redeeming a join token from the server (`amico fleet enroll --as-server`).
  // The handler delegates the whole flow to the enroll VERB (which writes
  // fleet.json + the roster row, sets the transport, runs the installer that
  // installs the never-fork guard, and verify-attaches) — it NEVER cold-spawns
  // a local engine (ADR 0005 never-fork). The join token is a SECRET: collected
  // masked, written to a 0600 temp file (never on the shell argv/history), and
  // never logged. The visible terminal is the transparency surface, exactly like
  // Fleet — Repair.
  const runFleetEnroll = async (): Promise<void> => {
    const token = await vscode.window.showInputBox({
      title: "Amicode: Fleet — Enroll",
      prompt:
        "Paste the join token from the server (run `amico fleet enroll --as-server` there). It is a secret — handled at 0600, never logged.",
      password: true,
      ignoreFocusOut: true,
    });
    if (!token || token.trim() === "") return; // cancelled / empty
    if (amicoRunBinDir === undefined) {
      void vscode.window.showErrorMessage("Amicode: cannot enroll — the amico launcher is unavailable on this install.");
      return;
    }
    const amico = path.join(amicoRunBinDir, "amico");
    // The token is a secret: land it in a 0600 temp file so it never rides the
    // shell argv/history; the terminal command removes it after enroll runs.
    const tokenFile = path.join(os.tmpdir(), `amico-join-${process.pid}-${Date.now()}.json`);
    fs.writeFileSync(tokenFile, token, { mode: 0o600 });
    try { fs.chmodSync(tokenFile, 0o600); } catch { /* best-effort tighten */ }
    const term = vscode.window.createTerminal({ name: "Amicode: Fleet enroll" });
    term.show();
    term.sendText(`"${amico}" fleet enroll --join-token "${tokenFile}"; rm -f "${tokenFile}"`);
    // The token value is redacted from the log — only the flow is recorded.
    opencodeChannel.appendLine("[fleet] enroll started (join token redacted) — watch the terminal; the projection refreshes on the next status tick");
  };
  ctx.subscriptions.push(vscode.commands.registerCommand("amicode.fleet.enroll", () => void runFleetEnroll()));

  // amicode#649: "Amicode: Restart Hub Server" — fleet clients restart the
  // canonical hub over SSH by driving ops/hub-restart.sh (the one restart-safe
  // path: atomic rename swap, single-verb restart, trap-verified). Initiated
  // from the CLIENT's extension host, which is not hosted on the hub, so the
  // restart can never kill its own runtime — the 2026-08-30 self-host trap.
  const runRestartHub = async (): Promise<void> => {
    // #1106: the client check + hub target come from the projection topology
    // (the ONE read path) — a broken/absent projection renders honestly here.
    const topology = readFleetTopology();
    if (topology.kind === "broken") {
      void vscode.window.showErrorMessage(`Amicode: fleet projection is broken — ${topology.detail}`);
      return;
    }
    if (topology.kind !== "ok" || topology.role !== "client") {
      void vscode.window.showInformationMessage(
        "Amicode: this machine is not a fleet client — use 'Amicode: Restart opencode server' for the local server.",
      );
      return;
    }
    const target = resolveHubTarget(fleetConfigOf(topology));
    if (!target) {
      void vscode.window.showErrorMessage("Amicode: fleet config has no canonical sshAlias — run 'Amicode: Fleet Repair'.");
      return;
    }
    const runSsh = async (cmd: string[]): Promise<{ code: number; stdout: string; stderr: string }> => {
      const { execFile } = await import("node:child_process");
      return new Promise((resolve) => {
        execFile(
          cmd[0]!,
          cmd.slice(1),
          { timeout: 90_000, encoding: "utf8" },
          (error: (Error & { code?: number | string }) | null, stdout: string | Buffer, stderr: string | Buffer) => {
            const code = error ? (typeof error.code === "number" ? error.code : 1) : 0;
            resolve({ code, stdout: String(stdout ?? ""), stderr: String(stderr ?? "") });
          },
        );
      });
    };
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: "Amicode: restarting hub", cancellable: false },
      async (progress) => {
        progress.report({ message: `verifying ${target.alias}…` });
        const result = await restartHub(
          target,
          runSsh,
          async (url) => {
            try {
              const r = await fetch(url);
              return r.status;
            } catch {
              return 0;
            }
          },
        );
        for (const step of result.steps) progress.report({ message: `${step.step}: ${step.detail}` });
        if (result.ok) {
          void vscode.window.showInformationMessage("Amicode: hub restarted and verified (unit active, tunnel answering).");
        } else {
          const detail = result.steps.map((s) => `${s.step}: ${s.detail}`).join(" | ");
          void vscode.window.showErrorMessage(`Amicode: hub restart failed — ${detail}`);
        }
        opencodeChannel.appendLine(`[hub-restart] ${result.steps.map((s) => `${s.step} ok=${s.ok} ${s.detail}`).join(" | ")}`);
      },
    );
  };
  ctx.subscriptions.push(vscode.commands.registerCommand("amicode.restartHub", () => void runRestartHub()));

  // #1271 (ADR 0025): "Amicode: Connect to Hub over Remote-SSH" — the opt-in
  // ENTRY into the Remote-SSH posture. The hub coordinates come from the
  // projection (the ONE topology reader, ADR 0023 — never a hand-built host
  // string); a missing/broken/alias-less projection renders an honest,
  // actionable message and opens NO window (AC2). The attach/adoption mechanics
  // run host-side on activation (#1270) — this command is only the entry.
  const runConnectRemoteSsh = async (): Promise<void> => {
    const workspacePath = vscode.workspace.getConfiguration("amicode").get<string>("fleet.hubWorkspacePath", "");
    const resolution = await connectToHubOverRemoteSsh({ workspacePath });
    if (resolution.ok) {
      opencodeChannel.appendLine(`[fleet] connect-remote-ssh → opening ${resolution.uri}`);
    } else {
      opencodeChannel.appendLine(`[fleet] connect-remote-ssh not resolved (${resolution.reason}): ${resolution.detail}`);
    }
  };
  ctx.subscriptions.push(vscode.commands.registerCommand("amicode.fleet.connectRemoteSsh", () => void runConnectRemoteSsh()));

  // Activation-time fleet health warning. If the health report surfaces a
  // failure (e.g. a client missing the guard or tunnel), show ONE warning with
  // a Troubleshoot action that opens a new chat session invoking the
  // troubleshoot-fleet skill — the same path the sidebar's Troubleshoot button
  // takes. The detail is always logged to the output channel.
  void (() => {
    try {
      const repoGuardPath = path.resolve(ctx.extensionPath, FLEET_GUARD_REL);
      // The launchd tunnel plist is darwin-only; on linux/WSL this stays null
      // and checkFleetTunnel self-skips (deferring the linux tunnel to #1260).
      let plistContent: string | null = null;
      if (process.platform === "darwin") {
        const plistPath = path.join(os.homedir(), "Library", "LaunchAgents", "co.harmoniqs.amico-tunnel.plist");
        try {
          plistContent = fs.readFileSync(plistPath, "utf8");
        } catch {
          plistContent = null;
        }
      }
      const checks = fleetHealthReport({
        repoGuardPath,
        configuredBinary: vscode.workspace.getConfiguration("amicode").get<string>("opencodeBinary", ""),
        configuredPort: vscode.workspace.getConfiguration("amicode").get<number>("opencodePort", 0),
        plistContent,
        // #1775: per-peer forward agents (checkPeerForwards self-skips off darwin).
        launchAgentsDir: path.join(os.homedir(), "Library", "LaunchAgents"),
      });
      const failed = checks.filter((c) => !c.ok);
      if (failed.length === 0) return;
      const detail = failed.map((c) => `${c.name}: ${c.detail}`).join("; ");
      opencodeChannel.appendLine(`[fleet] drift detected: ${detail}`);
      void vscode.window
        .showWarningMessage(
          `Amicode fleet issue — ${failed.map((c) => c.name).join(", ")}: ${failed[0].detail}`,
          "Troubleshoot",
        )
        .then((pick) => {
          if (pick === "Troubleshoot") {
            // #1764 — opens the chat panel when it is closed (the launcher).
            chatSessionLauncher.launch("/troubleshoot-fleet");
          }
        });
    } catch (e) {
      opencodeChannel.appendLine(`[fleet] drift check failed: ${(e as Error).message}`);
    }
  })();

  // Connect Cloud (amicode.setCloudKey): prompt for the cloud API key and POST
  // it to the local server's connections submit route (#171) — the SERVER owns
  // validate → write ~/.amico/cloud.json → HP flip (#165/#167), so this command
  // and the panel share ONE write path and ONE flip path (ADR 0001). No direct
  // file write, entitlement grant, or switch request remains here, and there is
  // no direct-write fallback when the server is down (AC4).
  // SECURITY: the token never enters a log line or the opencodeChannel — it
  // rides only in the request body of the #163-authenticated local call.
  const runSetCloudKey = (): Promise<void> =>
    runSetCloudKeyCommand({
      ui: {
        showInputBox: (options) => vscode.window.showInputBox(options),
        withProgress: (title, task) =>
          vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, task),
        showInformationMessage: (m) => void vscode.window.showInformationMessage(m),
        showWarningMessage: (m) => void vscode.window.showWarningMessage(m),
        showErrorMessage: (m) => void vscode.window.showErrorMessage(m),
      },
      cloudUrl: vscode.workspace.getConfiguration("amicode").get<string>("cloudUrl", ""),
      // #823: the connections routes are native on the amicode service (the
      // stock engine serves none) — the fallback submit targets the SERVICE,
      // and only when the service is up; an engine-only boot has no route to
      // POST to (the panel flow is the primary path anyway).
      server: amicodeService
        ? { url: amicodeService.url, authorization: amicodeService.authHeader }
        : undefined,
      log: (line) => opencodeChannel.appendLine(line),
    });
  // amicode#200 AC6: the solver toggle owns the connect flow — the palette
  // command deep-links the chat's defaults capsule into it, so command, panel,
  // and agent copy converge on ONE ui flow. The legacy input-box prompt stays
  // only as the fallback when no ready server exists to host the panel.
  ctx.subscriptions.push(
    vscode.commands.registerCommand("amicode.setCloudKey", () => {
      const readyUrl = opencodeReadyUrl;
      if (readyUrl) {
        ChatPanel.openOrReveal(ctx, frameUrl() ?? readyUrl, serverAuthToken(serverPassword), opencodeProject.projectDir).postComputeConnect();
        return;
      }
      void runSetCloudKey();
    }),
  );

  // 5. Commands
  ctx.subscriptions.push(
    // The harness picker (ADR-0011, #659; #1549): the registry IS the menu —
    // rendered from harnessMenu, the SAME serialization the composer control
    // renders, and gated by decideHarnessSwitch, the SAME decision the
    // composer's watcher path consults (one registry, two fronts). Entries
    // carry honest availability + the entitlement read-side gate as
    // disabled-with-reason; a blocked pick routes to guidance instead of
    // switching. The disclosure rides every entry: sessions are harness-local
    // — switching harnesses switches session history. Switch = persist + the
    // existing restartServer respawn path.
    vscode.commands.registerCommand("amicode.selectHarness", async () => {
      const cfg = vscode.workspace.getConfiguration("amicode");
      const menu = currentHarnessMenu(cfg);
      const items = menu.options.map((option) => {
        const isCurrent = option.id === menu.current;
        return {
          option,
          isCurrent,
          label: isCurrent ? `$(check) ${option.displayName}` : option.displayName,
          description: isCurrent ? "current" : option.disabled ? "unavailable" : option.state,
          detail: `${option.detail} Sessions are harness-local — switching switches session history.`,
        };
      });
      const pick = await vscode.window.showQuickPick(items, {
        placeHolder: "Amicode: select the chat harness",
      });
      if (!pick || pick.isCurrent) return;
      if (pick.option.disabled) {
        const needsSetup = pick.option.state === "needs-setup";
        const action = await vscode.window.showWarningMessage(
          `${pick.option.displayName} isn't available — ${pick.option.reason ?? "unavailable"}`,
          { modal: false },
          ...(needsSetup ? ["Open Settings"] : []),
        );
        if (action === "Open Settings") {
          void vscode.commands.executeCommand(
            "workbench.action.openSettings",
            pick.option.id === "telaio" ? "amicode.telaioBinary" : "amicode.harness",
          );
        }
        return;
      }
      const confirm = await vscode.window.showWarningMessage(
        `Switch to ${pick.option.displayName}? Sessions are harness-local — the new harness starts with its own (empty) history.`,
        { modal: true },
        "Switch & Restart",
      );
      if (confirm !== "Switch & Restart") return;
      // The SAME gate the composer's watcher path consults — if state changed
      // between the menu render and this confirm, the decision, not the stale
      // menu, decides. The persist + restart below is the palette front of
      // the same state the watcher lands.
      const decision = decideHarnessSwitch({
        requested: pick.option.id,
        current: cfg.get<string>("harness", "opencode"),
        entitlements: readLocalEntitlements(path.join(os.homedir(), ".amico", "amicode")).entitlements,
        settingsBag: {
          opencodeBinary: cfg.get<string>("opencodeBinary", ""),
          telaioBinary: cfg.get<string>("telaioBinary", ""),
          telaioAppDir: cfg.get<string>("telaioAppDir", ""),
        },
      });
      if (!decision.allowed) {
        void vscode.window.showWarningMessage(`Amicode: harness switch refused — ${decision.reason ?? "blocked"}`);
        return;
      }
      if (decision.noop) return;
      await cfg.update("harness", pick.option.id, vscode.ConfigurationTarget.Global);
      publishHarnessOptions(cfg, (line) => opencodeChannel.appendLine(line));
      opencodeChannel.appendLine(`[harness] selected: ${pick.option.id} — restarting the server`);
      void vscode.commands.executeCommand("amicode.restartServer");
    }),
  );

  ctx.subscriptions.push(
    vscode.commands.registerCommand("amicode.openChat", async () => {
      // Snapshot the ready URL before any await: restartServer nulls
      // opencodeReadyUrl, so a restart racing this handler would otherwise reach
      // openOrReveal as undefined (or reveal a panel bound to a stale server).
      const readyUrl = opencodeReadyUrl;
      if (!readyUrl) {
        vscode.window.showWarningMessage(
          "Amicode: opencode server isn't ready yet. Check the 'Amicode — opencode' output channel.",
        );
        return;
      }
      // Creds gate — opencode serves HTTP 200 (→ "ready") even with zero
      // providers, so a missing credential would otherwise sail past the ready
      // check and silently hang at the chat box (Q129). Ask opencode's own live
      // resolution (/config/providers, same signal the healthcheck uses) so the
      // cause is named, not hidden. Key-free. A model/provider mismatch is a
      // soft warning (ok:true + warning) — the chat still opens.
      const creds = await fetchProviderSignal(readyUrl.toString(), { headers: serverAuthHeaders });
      if (!creds.ok) {
        vscode.window.showWarningMessage(`Amicode: ${creds.reason} → ${creds.fix}`);
        return;
      }
      if (creds.warning) {
        opencodeChannel.appendLine(`[openChat] ${creds.warning}`);
      }
      ChatPanel.openOrReveal(ctx, frameUrl() ?? readyUrl, serverAuthToken(serverPassword), opencodeProject.projectDir);
    }),
    // Side-by-side sessions: ALWAYS a fresh editor tab (ViewColumn.Beside, so
    // it splits next to whatever is focused) pinned to the app's /new-session
    // draft route — each tab owns its conversation over the one server. Same
    // ready/creds gates as openChat: a second tab that can't chat is worse
    // than a named warning.
    vscode.commands.registerCommand("amicode.newChat", async () => {
      const readyUrl = opencodeReadyUrl;
      if (!readyUrl) {
        vscode.window.showWarningMessage(
          "Amicode: opencode server isn't ready yet. Check the 'Amicode — opencode' output channel.",
        );
        return;
      }
      const creds = await fetchProviderSignal(readyUrl.toString(), { headers: serverAuthHeaders });
      if (!creds.ok) {
        vscode.window.showWarningMessage(`Amicode: ${creds.reason} → ${creds.fix}`);
        return;
      }
      // The draft tab rides the FRAME origin (#823): the /new-session route is
      // the shelf's SPA fallback at the service origin, a plain engine route
      // on the degraded path.
      const draftUrl = new URL((frameUrl() ?? readyUrl).href);
      draftUrl.pathname = "/new-session";
      draftUrl.search = "";
      draftUrl.hash = "";
      ChatPanel.openNew(ctx, draftUrl, serverAuthToken(serverPassword), opencodeProject.projectDir);
    }),
    // New Project: sidebar button → save dialog (user types folder name) →
    // mkdir → workspace → session with /create-research-project auto-sent.
    // Session opens in the CURRENT chat tab (openOrReveal); the navigate
    // envelope tells the iframe's AmicodeNavigateBridge to create a new
    // in-app draft tab. Dual-send: immediate (existing panel) + onAppReady
    // (new panel). Only one path fires per case.
    vscode.commands.registerCommand("amicode.newProject", () =>
      createNewProject({
        isServerReady: () => !!opencodeReadyUrl,
        launchSession: (prompt: string) => {
          const readyUrl = opencodeReadyUrl;
          if (!readyUrl) return;
          const panel = ChatPanel.openOrReveal(ctx, frameUrl() ?? readyUrl, serverAuthToken(serverPassword), opencodeProject.projectDir);
          const encodedPrompt = encodeURIComponent(prompt);
          const navPath = `/new-session?prompt=${encodedPrompt}&autoSend=1`;
          const envelope = { source: "amicode", kind: "navigate", path: navPath };
          const send = () => void panel.postMessage(envelope);
          send();                        // immediate — existing panel (app loaded)
          ChatPanel.onAppReady(send);    // deferred — new panel (app mounting)
        },
      }),
    ),
    // New Environment: Command Palette → save dialog → mkdir → workspace → session
    // with /create-research-environment auto-sent. Mirrors amicode.newProject. (#892)
    vscode.commands.registerCommand("amicode.newEnvironment", () =>
      createNewEnvironment({
        isServerReady: () => !!opencodeReadyUrl,
        launchSession: (prompt: string) => {
          const readyUrl = opencodeReadyUrl;
          if (!readyUrl) return;
          const panel = ChatPanel.openOrReveal(ctx, frameUrl() ?? readyUrl, serverAuthToken(serverPassword), opencodeProject.projectDir);
          const encodedPrompt = encodeURIComponent(prompt);
          const navPath = `/new-session?prompt=${encodedPrompt}&autoSend=1`;
          const envelope = { source: "amicode", kind: "navigate", path: navPath };
          const send = () => void panel.postMessage(envelope);
          send();
          ChatPanel.onAppReady(send);
        },
      }),
    ),
    // Bind to Environment: Command Palette → quick-pick from registry → amico env bind. (#892)
    vscode.commands.registerCommand("amicode.bindToEnvironment", async () => {
      const readyUrl = opencodeReadyUrl;
      if (!readyUrl) {
        vscode.window.showWarningMessage(
          "Amicode: opencode server isn't ready yet. Check the 'Amicode — opencode' output channel.",
        );
        return;
      }
      const panel = ChatPanel.openOrReveal(ctx, frameUrl() ?? readyUrl, serverAuthToken(serverPassword), opencodeProject.projectDir);
      const encodedPrompt = encodeURIComponent("/amico env bind");
      const navPath = `/new-session?prompt=${encodedPrompt}&autoSend=1`;
      const envelope = { source: "amicode", kind: "navigate", path: navPath };
      const send = () => void panel.postMessage(envelope);
      send();
      ChatPanel.onAppReady(send);
    }),
    // Promote to Environment: Command Palette → active file → amico env promote in terminal. (#892)
    vscode.commands.registerCommand("amicode.promoteToEnvironment", async () => {
      const activeFile = vscode.window.activeTextEditor?.document.uri.fsPath;
      if (!activeFile) {
        void vscode.window.showWarningMessage("Amicode: no active file to promote.");
        return;
      }
      const terminal = vscode.window.createTerminal("Amicode: promote");
      terminal.show();
      terminal.sendText(`amico env promote "${activeFile}"`);
    }),
    // Chat Deck: MANY panes inside ONE editor tab — tab strips, drag-to-split,
    // merge-back, sashes (dist/deck_shell.js). Same ready/creds gates as the
    // other chat entries. The deck shares the one server with every ChatPanel.
    vscode.commands.registerCommand("amicode.chatDeck", async () => {
      const readyUrl = opencodeReadyUrl;
      if (!readyUrl) {
        vscode.window.showWarningMessage(
          "Amicode: opencode server isn't ready yet. Check the 'Amicode — opencode' output channel.",
        );
        return;
      }
      const creds = await fetchProviderSignal(readyUrl.toString(), { headers: serverAuthHeaders });
      if (!creds.ok) {
        vscode.window.showWarningMessage(`Amicode: ${creds.reason} → ${creds.fix}`);
        return;
      }
      DeckPanel.openOrReveal(ctx, frameUrl() ?? readyUrl, serverAuthToken(serverPassword), opencodeProject.projectDir);
    }),
    // Report a Bug (amicode#250): the palette entry + the composer bug button's
    // bridge command share this one handler — the manager owns create/arm/open,
    // the lifecycle, and the single-open invariant. The composer's live model
    // selection (provider/model/variant) rides the bridge as an optional arg
    // (amicode#277) — already validated at the trust boundary — and takes
    // precedence over the configured default.
    vscode.commands.registerCommand(REPORT_BUG_COMMAND, (model?: import("./bug_report").ReportBugModel) => void bugReport.reportBug(model)),
    // Run picker: switch the Work Column Run Inspector between tracked runs.
    // Now posts to the bridge (no bottom panel to reveal).
    vscode.commands.registerCommand("amicode.selectRun", async () => {
      const runs = runsManager?.runs() ?? [];
      if (runs.length === 0) {
        void vscode.window.showInformationMessage("Amicode: no runs tracked yet.");
        return;
      }
      const items: (vscode.QuickPickItem & { runId?: string; follow?: boolean })[] = [
        {
          label: "$(radio-tower) Follow latest",
          description: "auto-follow the newest run (release pin)",
          follow: true,
        },
        ...[...runs].reverse().map((r) => {
          const stalled = r.phase === "live" && stopPlan(r.runDir) === "force";
          return {
            label: `${r.phase === "live" ? (stalled ? "$(warning)" : "$(pulse)") : r.status === "completed" ? "$(pass)" : r.status === "stopped" ? "$(debug-pause)" : "$(error)"} ${r.runId}`,
            description: [
              r.phase === "live"
                ? stalled
                  ? `stalled · iter ${r.latestIter ?? 0}`
                  : `live · iter ${r.latestIter ?? 0}`
                : r.status,
              r.fidelity !== undefined ? `F=${r.fidelity.toFixed(5)}` : undefined,
              r.scriptPath ? path.basename(r.scriptPath) : undefined,
            ]
              .filter(Boolean)
              .join(" · "),
            runId: r.runId,
          };
        }),
      ];
      const pick = await vscode.window.showQuickPick(items, { placeHolder: "Amicode: select the run to inspect" });
      if (!pick) return;
      if (pick.follow) runsManager?.resumeAutoFollow();
      else if (pick.runId) runsManager?.selectRun(pick.runId);
    }),
    vscode.commands.registerCommand("amicode.stopRun", async () => {
      const dir = runsManager?.getActiveRunDir();
      if (!dir) {
        vscode.window.showWarningMessage("Amicode: no active run to stop.");
        return;
      }
      // Escalation ladder: cooperative STOP only works while a solver is alive
      // to poll it — a stalled run gets the hard path immediately, a healthy
      // one gets a grace window and then an explicit Force-stop offer (never a
      // silent kill: one long Ipopt iteration can look wedged).
      const label = path.basename(dir); // every toast names the run — stop A, start B, a nameless dialog at t+120s reads as "B is wedged"
      if (pendingStops.has(dir)) {
        vscode.window.showInformationMessage(`Amicode: stop already in progress for ${label}.`);
        return;
      }
      const plan = stopPlan(dir);
      if (plan === "already-finished") {
        vscode.window.showInformationMessage(`Amicode: run ${label} has already finished.`);
        return;
      }
      // Best-effort: a deleted run dir throws ENOENT here, and the force path
      // below must still be reachable to clear the registry/UI entry.
      try {
        writeStopFile(dir);
      } catch {
        /* dir gone — force path handles it */
      }
      if (plan === "force") {
        await forceStop(dir);
        vscode.window.showInformationMessage(`Amicode: run ${label} was stalled — force-stopped and marked aborted.`);
        return;
      }
      vscode.window.showInformationMessage(
        `Amicode: stop requested for ${label} — the solve will halt at the next iteration.`,
      );
      const mtimeAtStop = runLogMtime(dir);
      pendingStops.add(dir);
      const timer = setTimeout(async () => {
        pendingStops.delete(dir);
        if (stopPlan(dir) === "already-finished") return; // cooperative stop landed
        if (runLogMtime(dir) !== mtimeAtStop) return; // still iterating — let it reach the callback
        const pick = await vscode.window.showWarningMessage(
          `Amicode: run ${label} hasn't responded to stop.`,
          "Force stop",
          "Keep waiting",
        );
        if (pick === "Force stop") {
          await forceStop(dir);
          vscode.window.showInformationMessage(`Amicode: run ${label} force-stopped and marked aborted.`);
        }
      }, 120_000);
      ctx.subscriptions.push({
        dispose: () => {
          clearTimeout(timer);
          pendingStops.delete(dir);
        },
      });
    }),
    vscode.commands.registerCommand("amicode.openRunDir", async () => {
      const dir = runsManager?.getActiveRunDir();
      if (!dir) {
        vscode.window.showWarningMessage("Amicode: no active run.");
        return;
      }
      // revealFileInOS wants a FILE (a bare directory errors on macOS) — reveal
      // the manifest, which every run dir has from birth; fall back to opening
      // the folder externally if the reveal still fails.
      const manifest = path.join(dir, "run.toml");
      try {
        await vscode.commands.executeCommand(
          "revealFileInOS",
          vscode.Uri.file(fs.existsSync(manifest) ? manifest : dir),
        );
      } catch {
        await vscode.env.openExternal(vscode.Uri.file(dir));
      }
    }),
    // Save-pulse command retired (ADR 0008): the save/promote flow is now
    // handled by the agent via the design-a-pulse skill, not a VS Code command.
    // Distill trigger 3 (manual): coarse idempotent sweep — safe to mash.
    vscode.commands.registerCommand("amicode.distillNow", () => {
      if (!distillerSetup) {
        void vscode.window.showWarningMessage("Amicode: distiller disabled (no personal vault resolved).");
        return;
      }
      triggerSweep(distillerSetup, true);
      void vscode.window.showInformationMessage("Amicode: distilling recent sessions in the background.");
    }),
    vscode.commands.registerCommand("amicode.restartStaleEngine", async () => {
      if (staleEngineRestart) await staleEngineRestart();
      else void vscode.commands.executeCommand("amicode.restartServer");
    }),
    vscode.commands.registerCommand("amicode.restartServer", async () => {
      // Fix #382: error page's Restart now posts this from the iframe
      // (opencode#210's entry.tsx posts amicode.restartServer before reload);
      // the bridge allowlist already permits it, so the server restart here
      // clears the "Something went wrong" state instead of being a no-op.
      opencodeChannel.appendLine(`[boot] restart requested`);
      // #1760 P4: hub client — NOTHING local to restart (no spawn ever ran);
      // poke the hub session's probe (hysteresis-correct re-attach). Live
      // setting read: a mid-session disarm falls through to the local path
      // honestly instead of poking a session that no longer exists.
      if (
        readHubClientConfig(vscode.workspace.getConfiguration("amicode").get<string>("hubServerUrl", "")).armed
      ) {
        opencodeChannel.appendLine(`[hub] restart requested — hub client mode: re-probing the hub`);
        hubSession?.poke();
        return;
      }


      // #1598/#1354: the restart must be FLEET-AWARE, or "toggle on" re-creates
      // the two-engine split. Decide the path from this window's role:
      //   - fleet client      → re-probe the tunnel (no local engine to restart)
      //   - riding unarmed hub → reclaim + re-adopt (kill the shared hub engine;
      //                          launchd respawns it; re-adopt — NEVER cold-spawn
      //                          a rival on the editor port)
      //   - window owns engine → stop() then start() a fresh one
      const isFleetClient =
        binary !== undefined && isFleetClientGuard(binary, (line) => opencodeChannel.appendLine(line));
      const hubRecord = (() => {
        const hs = readHandshake(handshakePath());
        return hs.status === "ok" && isUnarmedHandshake(hs.record) ? hs.record : undefined;
      })();
      const plan = planEngineRestart({ isFleetClient, ridingUnarmedHub: hubRecord !== undefined });
      opencodeChannel.appendLine(`[boot] restart plan: ${plan}`);

      if (plan === "reprobe-tunnel") {
        const topologyRestart = readFleetTopology();
        const restartPort = topologyRestart.kind === "ok" ? (topologyRestart.canonical?.port ?? 4096) : 4096;
        opencodeChannel.appendLine(`[fleet] client restart — re-probing tunnel 127.0.0.1:${restartPort}`);
        statusBar?.setServerReady(false);
        opencodeReadyUrl = undefined;
        // poke the poll immediately — it will re-attach when the forward is back
        try {
          const r = await fetch(`http://127.0.0.1:${restartPort}/`, { signal: AbortSignal.timeout(1500), headers: serverAuthHeaders });
          if (r.ok || (r.status >= 200 && r.status < 400)) {
            opencodeReadyUrl = new URL(`http://127.0.0.1:${restartPort}`);
            statusBar?.setServerReady(true);
            sseClient?.connect(opencodeReadyUrl);
            opencodeChannel.appendLine(`[fleet] tunnel up at ${opencodeReadyUrl}`);
          } else {
            opencodeChannel.appendLine(`[fleet] tunnel still down (status ${r.status}) — go standalone to work locally`);
          }
        } catch (e) {
          opencodeChannel.appendLine(`[fleet] tunnel still down — ${(e as Error).message} — go standalone to work locally`);
        }
        return;
      }

      if (plan === "reclaim-and-readopt") {
        // Riding the launchd hub's shared engine: killing it via serverManager and
        // cold-spawning would murder the hub AND spawn a rival on the editor port
        // (the exact split the owner-guard fixes). Instead reclaim the hub engine's
        // port (launchd KeepAlive respawns a fresh hub), then re-adopt it.
        // #1615: re-adopt IN PLACE (poll the respawned hub → reattach SSE → push
        // `on`, no reload) for a seamless toggle-on; fall back to the reload path
        // only if the respawned hub does not answer within the poll budget.
        opencodeChannel.appendLine(`[boot] restart: reclaiming hub engine on port ${hubRecord!.port} — launchd will respawn; re-adopting in place`);
        pushEngineState("booting");
        statusBar?.setServerReady(false);
        opencodeReadyUrl = undefined;
        await readoptHubInPlace({
          port: hubRecord!.port,
          reclaimPort: reclaimOrphanPort,
          // Poll the respawned hub with a bounded budget; resolve to the ready
          // URL once it answers, else undefined on timeout (→ reload fallback).
          pollHub: async (port) => {
            const deadline = Date.now() + 30_000;
            while (Date.now() < deadline) {
              const probe = await probeUnarmedHub(port);
              if (probe === "unarmed") return `http://127.0.0.1:${port}`;
              await new Promise((r) => setTimeout(r, 500));
            }
            return undefined;
          },
          reattachSse: (url) => {
            opencodeReadyUrl = new URL(url);
            statusBar?.setServerReady(true);
            sseClient?.connect(opencodeReadyUrl);
            opencodeChannel.appendLine(`[boot] hub re-adopted in place at ${opencodeReadyUrl}`);
          },
          pushEngineState: (state) => pushEngineState(state),
          deleteHandshake: () => deleteHandshake(),
          reloadWindow: () => void vscode.commands.executeCommand("workbench.action.reloadWindow"),
          log: (line) => opencodeChannel.appendLine(line),
        });
        return;
      }

      // plan === "stop-and-respawn": the window owns its engine — the simple kill
      // and fresh spawn.
      // #1420: the restart marker is held from before the handshake is deleted
      // until the new engine has started, so a second window's adopt-or-spawn
      // waits for the new handshake instead of cold-spawning a rival.
      const restartHandshake = handshakePath();
      try {
        await restartOwnedEngine({
          markRestart: () => writeRestartMarker(restartHandshake),
          clearRestart: () => clearRestartMarker(restartHandshake),
          stop: async () => {
            await serverManager?.stop();
          },
          // #1146 (ADR 0020): Restart is the deliberate kill — delete the
          // handshake so the next activation cold-spawns instead of adopting
          // the (now-dead) old server.
          deleteHandshake: () => deleteHandshake(),
          start: async () => {
            statusBar?.setServerReady(false);
            opencodeReadyUrl = undefined;
            // #1598: push booting before start (wireReadyState pushes "on" on ready).
            pushEngineState("booting");
            await serverManager?.start();
          },
        });
      } catch (err) {
        // #1598: start failed — push off so the toggle reflects the real state.
        pushEngineState("off");
        vscode.window.showErrorMessage(`Amicode: restart failed — ${(err as Error).message}`);
      }
    }),
    // #1149 (ADR 0020): Stop server — the deliberate kill alongside Restart.
    // #1598: the deliberate kill — no confirmation (a toggle IS the intent).
    // Always clears the handshake (#1144's primitive) so no stale record
    // survives the kill.
    vscode.commands.registerCommand("amicode.stopServer", () =>
      void stopServer({
        stop: async () => {
          await serverManager?.stop();
          statusBar?.setServerReady(false);
          opencodeReadyUrl = undefined;
          opencodeChannel.appendLine("[server] stopped by user (amicode.stopServer)");
        },
        deleteHandshake: () => deleteHandshake(),
        // #1608 AC7: narrate the deliberate off — `stopping` before the kill,
        // `off` in a finally so a throwing stop never strands the toggle.
        pushState: (state) => pushEngineState(state),
      }),
    ),
    // #1597: Quit — stop engine + close window in one action.
    // CRITICAL: stop() runs BEFORE closeWindow(). Closing first triggers
    // deactivate's detach() (not kill) — the engine would survive until
    // the idle timer fires.
    vscode.commands.registerCommand("amicode.quit", async () => {
      await quitAmicode({
        stop: async () => {
          await serverManager?.stop();
          statusBar?.setServerReady(false);
          opencodeReadyUrl = undefined;
        },
        deleteHandshake: () => deleteHandshake(),
        closeWindow: () => vscode.commands.executeCommand("workbench.action.closeWindow"),
      });
    }),
    // Issue #573: skill provider changes take effect on next session start.
    // Live hot-reload (rewriting AGENTS.md while the server reads it) was
    // causing crashes — deferred until the engine supports atomic reload.
    vscode.commands.registerCommand("amicode.reprepSkills", () => {
      // no-op placeholder; providers.json is read at next session prep
    }),
    // On-site fallback (β.6): stage the bundled pre-baked solve into the runs
    // root. Under the multi-run RunsManager (#57) a run that is FINISHED at
    // discovery registers quietly (no auto-display), so the demo is shown by
    // EXPLICIT selection: poke the index tail (same-tick registration), then
    // selectRun → the display replay renders the converged solve — no Julia,
    // no opencode, no creds. Promote stays suppressed (finished at discovery).
    vscode.commands.registerCommand("amicode.replayDemo", async () => {
      const demoDir = path.join(ctx.extensionPath, "demo", "run");
      if (!fs.existsSync(path.join(demoDir, "FINISHED"))) {
        void vscode.window.showErrorMessage("Amicode: demo run not bundled — reinstall the VSIX.");
        return;
      }
      try {
        const runDir = stageDemoRun(demoDir, runsRoot, ctx.extensionPath);
        runsManager?.pokeDiscovery();
        runsManager?.selectRun(path.basename(runDir));
        runsChannel.appendLine(`[demo] replayed → ${runDir}`);
      } catch (e) {
        void vscode.window.showErrorMessage(`Amicode: replay failed — ${(e as Error).message}`);
      }
    }),
  );

  // Device Inspector poll loop — now posts to the Work Column bridge.
  ctx.subscriptions.push(
    vscode.commands.registerCommand("amicode.device.refresh", () => {
      void refreshDeviceInspector(devicesChannel);
    }),
  );
  // Fixed-cadence poll; DORMANT (early-return) until a device is configured, so
  // this is always safe to run. Cleared on deactivate.
  devicePollTimer = setInterval(() => void refreshDeviceInspector(devicesChannel), DEVICE_POLL_MS);
  ctx.subscriptions.push({
    dispose: () => {
      if (devicePollTimer) {
        clearInterval(devicePollTimer);
        devicePollTimer = undefined;
      }
    },
  });

  // Redo Onboarding (developer tool): reset onboarding state and re-open the
  // Stage 0 webview. For existing users, preserves current model config.
  ctx.subscriptions.push(
    vscode.commands.registerCommand("amicode.redoOnboarding", async () => {
      // Reset onboarding state files
      const onboardDir = path.join(amicodeOpsDir(), "onboarding");
      const eventsFile = path.join(onboardDir, "events.jsonl");
      const stateFile = path.join(amicodeOpsDir(), "onboarding_state.json");
      try { fs.unlinkSync(eventsFile); } catch { /* may not exist */ }
      try { fs.unlinkSync(stateFile); } catch { /* may not exist */ }
      try { fs.unlinkSync(path.join(os.homedir(), ".amico", "profile.json")); } catch { /* may not exist */ }
      // Close the chat panel so the onboarding panel is visible
      ChatPanel.disposeCurrent();
      // Open the onboarding panel
      void vscode.commands.executeCommand("amicode.onboarding.open");
    }),
  );

  // #878: Shift+Tab agent cycle — VS Code intercepts Tab keys before they
  // reach the webview, so we catch the keybinding here and bridge it to the
  // app via the lane 2 relay (extension → iframe postMessage).
  ctx.subscriptions.push(
    vscode.commands.registerCommand("amicode.cycleAgent", () => {
      ChatPanel.postToAll({ source: "amicode", kind: "agent-cycle" });
    }),
  );

  opencodeChannel.appendLine(`[boot] activated; runsRoot=${runsRoot}; amicoRunBinDir=${amicoRunBinDir ?? "(none)"}`);
}

export function deactivate(): void {
  if (hubSession) {
    hubSession.stop();
    hubSession = undefined;
  }
  if (fleetClientPoll) {
    clearInterval(fleetClientPoll);
    fleetClientPoll = undefined;
  }
  fleetHeartbeat?.dispose();
  fleetHeartbeat = undefined;
  if (devicePollTimer) {
    clearInterval(devicePollTimer);
    devicePollTimer = undefined;
  }
  // Distill trigger 2 (session close): queue-only — a drain must not delay
  // shutdown; the next activation or trigger drains the queue.
  if (distillerSetup) triggerSweep(distillerSetup, false);
  // #1147 (ADR 0020): stop the keepalive ping loop — the server's self-shutdown
  // timer will handle exit after the grace window expires (if no other window
  // is still pinging).
  stopKeepalive();
  sseClient?.dispose();
  // #1146 (ADR 0020): detach, not kill — the server survives the extension
  // host's exit and is re-adopted on the next activation (#1145).
  // Deliberate kills come from Restart (#1146) or Stop (#1149).
  serverManager?.detach();
  runsManager?.dispose();
  statusBar?.dispose();
}
