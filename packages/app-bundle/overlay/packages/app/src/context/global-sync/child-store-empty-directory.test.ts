import { beforeAll, describe, expect, mock, test } from "bun:test"
import { createRoot, getOwner, type Owner } from "solid-js"
import type { NormalizedProviderListResponse } from "@opencode-ai/session-ui/context"
import type { QueryOptionsApi } from "../server-sync"
import { ServerScope } from "@/utils/server-scope"

// #1534 — child("") used to log "No directory provided" and carry on: it turned the
// instance queries on and asked the server for directory=/. With no real project
// directory yet (a fresh onboarding connect), that is a wrong request. An empty
// directory now gets a store but no bootstrap and no instance queries.

type QueryOptions = () => { queryKey?: unknown[]; enabled?: boolean }
let createChildStoreManager: typeof import("./child-store").createChildStoreManager
const queries: QueryOptions[] = []
const persist: typeof import("@/utils/persist").persisted = (_target, store) => [
  store[0],
  store[1],
  null,
  Object.assign(() => true, { promise: undefined }),
]
const provider = { all: new Map(), connected: [], default: {} } satisfies NormalizedProviderListResponse
const queryOptionsApi = {
  globalConfig: () => ({ queryKey: ["globalConfig"], queryFn: async () => ({}) }),
  projects: () => ({ queryKey: ["projects"], queryFn: async () => [] }),
  providers: (d: string | null) => ({ queryKey: [d, "providers"], queryFn: async () => provider }),
  path: (d: string | null) => ({ queryKey: [d, "path"], queryFn: async () => ({}) }),
  agents: (d: string) => ({ queryKey: [d, "agents"], queryFn: async () => [] }),
  mcp: (d: string) => ({ queryKey: [d, "mcp"], queryFn: async () => ({}) }),
  mcpResources: (d: string) => ({ queryKey: [d, "mcpResources"], queryFn: async () => ({}) }),
  lsp: (d: string) => ({ queryKey: [d, "lsp"], queryFn: async () => [] }),
  references: (d: string) => ({ queryKey: [d, "references"], queryFn: async () => [] }),
  sessions: (d: string) => ({ queryKey: [d, "loadSessions"] as const }),
} as unknown as QueryOptionsApi

beforeAll(async () => {
  mock.module("@tanstack/solid-query", () => ({
    useQuery: (options: QueryOptions) => {
      queries.push(options)
      return {
        isLoading: false,
        get data() {
          return options().queryKey?.[1] === "providers" ? provider : undefined
        },
      }
    },
  }))
  createChildStoreManager = (await import("./child-store")).createChildStoreManager
})

function setup() {
  const bootstraps: string[] = []
  const offset = queries.length
  let manager: ReturnType<typeof createChildStoreManager> | undefined
  const dispose = createRoot((dispose) => {
    const owner = getOwner() as Owner
    manager = createChildStoreManager({
      owner,
      scope: ServerScope.local,
      persist,
      isBooting: () => false,
      isLoadingSessions: () => false,
      onBootstrap: (d) => void bootstraps.push(d),
      onMcp() {},
      onDispose() {},
      translate: (key) => key,
      queryOptions: queryOptionsApi,
      global: { provider },
    })
    return dispose
  })
  const instanceQueriesEnabled = () =>
    queries
      .slice(offset)
      .filter((q) => ["path", "providers", "lsp", "references"].includes(String(q().queryKey?.[1])))
      .map((q) => q().enabled)
  return { manager: manager!, bootstraps, instanceQueriesEnabled, dispose }
}

describe("child store with no directory (#1534)", () => {
  test("an empty directory is not bootstrapped and does not enable the instance queries", () => {
    const t = setup()
    try {
      const [store] = t.manager.child("")
      expect(store).toBeDefined()
      expect(t.bootstraps).toEqual([])
      expect(t.instanceQueriesEnabled().length).toBeGreaterThan(0)
      expect(t.instanceQueriesEnabled().every((enabled) => enabled === false)).toBe(true)
    } finally {
      t.dispose()
    }
  })

  test("peek on an empty directory does the same", () => {
    const t = setup()
    try {
      t.manager.peek("")
      expect(t.bootstraps).toEqual([])
      expect(t.instanceQueriesEnabled().every((enabled) => enabled === false)).toBe(true)
    } finally {
      t.dispose()
    }
  })

  test("a real directory still bootstraps and enables the instance queries", () => {
    const t = setup()
    try {
      t.manager.child("/project")
      expect(t.bootstraps).toEqual(["/project"])
      expect(t.instanceQueriesEnabled().some((enabled) => enabled === true)).toBe(true)
    } finally {
      t.dispose()
    }
  })
})
