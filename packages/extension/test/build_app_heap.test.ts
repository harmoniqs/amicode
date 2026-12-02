import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs helper without type declarations
import { withHeapLimit, APP_BUILD_HEAP_MB } from "../scripts/build_app_heap.mjs";

// #2201 — the app's Vite build peaks near Node's default ~2 GB heap and ran out of
// memory at random in CI (vsix-gate). The build step gets a larger heap limit.
describe("withHeapLimit (#2201)", () => {
  it("adds a 4096 MB heap limit when NODE_OPTIONS is unset", () => {
    const env = withHeapLimit({ PATH: "/bin" });
    expect(APP_BUILD_HEAP_MB).toBe(4096);
    expect(env.NODE_OPTIONS).toBe("--max-old-space-size=4096");
    expect(env.PATH).toBe("/bin");
  });

  it("keeps the other NODE_OPTIONS flags and appends the limit", () => {
    const env = withHeapLimit({ NODE_OPTIONS: "--no-warnings" });
    expect(env.NODE_OPTIONS).toBe("--no-warnings --max-old-space-size=4096");
  });

  it("does not override a limit the caller already set", () => {
    const env = withHeapLimit({ NODE_OPTIONS: "--max-old-space-size=8192" });
    expect(env.NODE_OPTIONS).toBe("--max-old-space-size=8192");
  });

  it("does not change the input object", () => {
    const input = { NODE_OPTIONS: "--no-warnings" };
    withHeapLimit(input);
    expect(input.NODE_OPTIONS).toBe("--no-warnings");
  });
});
