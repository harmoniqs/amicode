import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runInNewContext } from "node:vm";
import * as vscode from "vscode";
import { ChatPanel } from "../src/chat_panel";

// #1534 — the adopt() splash used to fade only on `app-ready`. If the chat app
// stalled (a failed boot request, a hung server), the user saw "Getting Amico
// ready…" forever with no way out. The overlay now shows a message and a Reload
// button after a time-out. These tests run the overlay's own script against a
// small fake DOM, under fake timers.

type Panel = { webview: { html: string }; dispose(): void };

class FakeEl {
  classes = new Set<string>();
  textContent = "";
  hidden = false;
  removed = false;
  listeners: Record<string, Array<() => void>> = {};
  classList = {
    add: (c: string) => void this.classes.add(c),
    remove: (c: string) => void this.classes.delete(c),
    contains: (c: string) => this.classes.has(c),
  };
  addEventListener(type: string, fn: () => void) {
    (this.listeners[type] ??= []).push(fn);
  }
  remove() {
    this.removed = true;
  }
  fire(type: string) {
    for (const fn of this.listeners[type] ?? []) fn();
  }
}

function loadOverlay(html: string) {
  const script = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/)?.[1];
  expect(script).toBeTruthy();
  const splash = new FakeEl();
  const text = new FakeEl();
  text.textContent = "Getting Amico ready...";
  const reload = new FakeEl();
  reload.hidden = true;
  const srcWrites: string[] = [];
  const iframe = {
    _src: "http://127.0.0.1:43117/?x=1",
    get src() {
      return this._src;
    },
    set src(v: string) {
      srcWrites.push(v);
      this._src = v;
    },
    contentWindow: { postMessage: () => undefined },
  };
  const byId: Record<string, FakeEl> = { splash, "splash-text": text, "splash-reload": reload };
  const handlers: Array<(e: unknown) => void> = [];
  const posted: unknown[] = [];
  runInNewContext(script!, {
    document: { getElementById: (id: string) => byId[id] ?? null, querySelector: (s: string) => (s === "iframe" ? iframe : null) },
    window: { addEventListener: (_t: string, fn: (e: unknown) => void) => handlers.push(fn) },
    acquireVsCodeApi: () => ({ postMessage: (m: unknown) => posted.push(m) }),
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms),
    clearTimeout: (id: unknown) => clearTimeout(id as never),
    Date: { now: () => Date.now() },
  });
  const origin = "http://127.0.0.1:43117";
  return {
    splash,
    text,
    reload,
    srcWrites,
    posted,
    appReady: () => handlers.forEach((h) => h({ origin, data: { source: "amicode", kind: "app-ready" } })),
  };
}

describe("ChatPanel.adopt splash time-out (#1534)", () => {
  let panel: Panel | undefined;
  let html = "";

  beforeEach(() => {
    vi.useFakeTimers();
    panel = vscode.window.createWebviewPanel(
      "amicode.onboarding", "Amicode Setup", vscode.ViewColumn.One, { enableScripts: true },
    ) as unknown as Panel;
    ChatPanel.adopt(
      panel as unknown as import("vscode").WebviewPanel,
      { extensionUri: { fsPath: "/ext" } } as unknown as vscode.ExtensionContext,
      new URL("http://127.0.0.1:43117/"),
    );
    html = panel.webview.html;
  });
  afterEach(() => {
    panel?.dispose();
    vi.useRealTimers();
  });

  it("ships a hidden Reload button and a message slot in the overlay", () => {
    expect(html).toContain('id="splash-text"');
    expect(html).toContain('id="splash-reload"');
  });

  it("keeps the normal splash for a while when app-ready has not arrived", () => {
    const o = loadOverlay(html);
    vi.advanceTimersByTime(10_000);
    expect(o.text.textContent).toBe("Getting Amico ready...");
    expect(o.reload.hidden).toBe(true);
  });

  it("shows a message and the Reload button when app-ready never arrives", () => {
    const o = loadOverlay(html);
    vi.advanceTimersByTime(31_000);
    expect(o.text.textContent).toMatch(/taking longer than expected/i);
    expect(o.reload.hidden).toBe(false);
    expect(o.splash.classes.has("fade-out")).toBe(false); // the splash stays; it is not a blank panel
  });

  it("does not show the message when app-ready arrives in time", () => {
    const o = loadOverlay(html);
    vi.advanceTimersByTime(1_000);
    o.appReady();
    vi.advanceTimersByTime(60_000);
    expect(o.splash.classes.has("fade-out")).toBe(true);
    expect(o.text.textContent).toBe("Getting Amico ready...");
    expect(o.reload.hidden).toBe(true);
  });

  it("a late app-ready still fades the splash and hides the message", () => {
    const o = loadOverlay(html);
    vi.advanceTimersByTime(31_000);
    o.appReady();
    vi.advanceTimersByTime(5_000);
    expect(o.splash.classes.has("fade-out")).toBe(true);
    expect(o.reload.hidden).toBe(true);
  });

  it("Reload reloads the iframe, resets the splash and arms the time-out again", () => {
    const o = loadOverlay(html);
    vi.advanceTimersByTime(31_000);
    o.reload.fire("click");
    expect(o.srcWrites).toHaveLength(1);
    expect(o.text.textContent).toBe("Getting Amico ready...");
    expect(o.reload.hidden).toBe(true);
    vi.advanceTimersByTime(31_000);
    expect(o.text.textContent).toMatch(/taking longer than expected/i);
    expect(o.reload.hidden).toBe(false);
  });

  it("still relays app-ready to the extension", () => {
    const o = loadOverlay(html);
    o.appReady();
    expect(o.posted).toContainEqual({ source: "amicode", kind: "app-ready" });
  });
});
