import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { WORKTREE_READY_TIMEOUT_MS, waitForWorktreeReady } from "./worktree-wait"

// #1073: a new-workspace chat holds its first prompt until the engine's
// `worktree.ready` event arrives. When that event is lost (a stream that
// reconnected, a listener that was not mounted), the wait lasted 5 minutes and
// then failed the send. The wait is now short, and a time-out lets the prompt
// go: the worktree already exists once `worktree.create()` has returned.

type State = { status: "ready" } | { status: "failed"; message: string }

const never = () => new Promise<State>(() => {})

describe("waitForWorktreeReady (#1073)", () => {
  test("the time-out is short (seconds, not minutes)", () => {
    expect(WORKTREE_READY_TIMEOUT_MS).toBeGreaterThanOrEqual(5_000)
    expect(WORKTREE_READY_TIMEOUT_MS).toBeLessThanOrEqual(30_000)
  })

  test("resolves 'ready' when the worktree becomes ready", async () => {
    const out = await waitForWorktreeReady({
      wait: Promise.resolve({ status: "ready" }),
      signal: new AbortController().signal,
      timeoutMs: 1_000,
    })
    expect(out).toBe("ready")
  })

  test("resolves 'timeout' (does not throw) when the ready event never arrives", async () => {
    const started = Date.now()
    const out = await waitForWorktreeReady({
      wait: never(),
      signal: new AbortController().signal,
      timeoutMs: 30,
    })
    expect(out).toBe("timeout")
    expect(Date.now() - started).toBeLessThan(1_000)
  })

  test("throws the engine's message when the worktree failed", async () => {
    await expect(
      waitForWorktreeReady({
        wait: Promise.resolve({ status: "failed", message: "checkout failed" }),
        signal: new AbortController().signal,
        timeoutMs: 1_000,
      }),
    ).rejects.toThrow("checkout failed")
  })

  test("resolves 'aborted' when the user cancels while it waits", async () => {
    const controller = new AbortController()
    const run = waitForWorktreeReady({ wait: never(), signal: controller.signal, timeoutMs: 5_000 })
    controller.abort()
    expect(await run).toBe("aborted")
  })

  test("resolves 'aborted' at once when the signal is already aborted", async () => {
    const controller = new AbortController()
    controller.abort()
    const out = await waitForWorktreeReady({ wait: never(), signal: controller.signal, timeoutMs: 5_000 })
    expect(out).toBe("aborted")
  })

  test("clears its timer when the worktree is ready first", async () => {
    // A leaked 20 s timer would keep a test process (and a browser tab) busy.
    const timers = new Set<unknown>()
    const realSet = globalThis.setTimeout
    const realClear = globalThis.clearTimeout
    globalThis.setTimeout = ((fn: () => void, ms?: number) => {
      const id = realSet(fn, ms)
      timers.add(id)
      return id
    }) as unknown as typeof setTimeout
    globalThis.clearTimeout = ((id: unknown) => {
      timers.delete(id)
      realClear(id as never)
    }) as unknown as typeof clearTimeout
    try {
      await waitForWorktreeReady({
        wait: Promise.resolve({ status: "ready" }),
        signal: new AbortController().signal,
        timeoutMs: 60_000,
      })
      expect(timers.size).toBe(0)
    } finally {
      globalThis.setTimeout = realSet
      globalThis.clearTimeout = realClear
    }
  })
})

describe("submit.ts uses the bounded wait (#1073)", () => {
  const source = readFileSync(join(import.meta.dir, "submit.ts"), "utf8")

  test("imports the helper", () => {
    expect(source).toContain('from "./worktree-wait"')
  })

  test("no longer holds a 5-minute inline time-out", () => {
    expect(source).not.toContain("5 * 60 * 1000")
  })

  test("a time-out marks the worktree ready so later prompts do not wait again", () => {
    expect(source).toMatch(/outcome === "timeout"[\s\S]{0,300}WorktreeState\.ready\(/)
  })

  test("a time-out lets the prompt go instead of failing the send", () => {
    expect(source).toMatch(/outcome === "aborted"/)
    expect(source).not.toContain("stillPreparing")
  })
})
