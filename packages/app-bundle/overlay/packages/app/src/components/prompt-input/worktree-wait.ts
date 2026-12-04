// #1073: how long a new-workspace chat holds its first prompt for the engine's
// `worktree.ready` event. The engine sends it a few tens of ms after
// `worktree.create()` returns. If the event is lost (the event stream
// reconnected, the listener was not mounted), the old 5-minute wait left the
// prompt in the UI and never sent it. After this time the prompt goes anyway:
// the worktree already exists, and a real failure still arrives as a
// `worktree.failed` event.
export const WORKTREE_READY_TIMEOUT_MS = 20_000

type WorktreeState = { status: "pending" | "ready" } | { status: "failed"; message: string }

export type WorktreeWaitOutcome = "ready" | "timeout" | "aborted"

/**
 * Wait for the worktree to be ready, for at most `timeoutMs`.
 * - "ready": the engine said the worktree is ready.
 * - "timeout": no event arrived in time. The caller sends the prompt anyway.
 * - "aborted": the user cancelled. The caller restores the input.
 * Throws the engine's message when the worktree failed.
 */
export async function waitForWorktreeReady(input: {
  wait: Promise<WorktreeState>
  signal: AbortSignal
  timeoutMs?: number
}): Promise<WorktreeWaitOutcome> {
  if (input.signal.aborted) return "aborted"

  const timer: { id?: ReturnType<typeof setTimeout> } = {}
  let onAbort: (() => void) | undefined

  const timeout = new Promise<"timeout">((resolve) => {
    timer.id = setTimeout(() => resolve("timeout"), input.timeoutMs ?? WORKTREE_READY_TIMEOUT_MS)
  })
  const aborted = new Promise<"aborted">((resolve) => {
    onAbort = () => resolve("aborted")
    input.signal.addEventListener("abort", onAbort, { once: true })
  })

  try {
    const result = await Promise.race([input.wait, timeout, aborted])
    if (result === "timeout" || result === "aborted") return result
    if (result.status === "failed") throw new Error(result.message)
    return "ready"
  } finally {
    if (timer.id !== undefined) clearTimeout(timer.id)
    if (onAbort) input.signal.removeEventListener("abort", onAbort)
  }
}
