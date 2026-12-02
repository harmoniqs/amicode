// #2201 — heap limit for the app's Vite build.
//
// `bun run build` runs `vite build` in Node. Node's default heap (~2 GB) is close
// to the build's peak, so the build ran out of memory at random in CI (vsix-gate:
// "JavaScript heap out of memory" at ~2025 MB). The build step gets 4 GB unless the
// caller already set a limit in NODE_OPTIONS.

export const APP_BUILD_HEAP_MB = 4096;

export function withHeapLimit(env) {
  const current = env.NODE_OPTIONS ?? "";
  if (/--max[-_]old[-_]space[-_]size/.test(current)) return { ...env };
  const flag = `--max-old-space-size=${APP_BUILD_HEAP_MB}`;
  return { ...env, NODE_OPTIONS: current ? `${current} ${flag}` : flag };
}
