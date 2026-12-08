// #2111 — the VSIX notices file is GENERATED at package time from the real
// production dependency closure of every shipped bundle, and packaging fails
// when a bundled package has no resolvable license. A hand-kept list drifts.
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  packageDirFromPath,
  packageDirsFromMetafile,
  packageDirsFromSourceMap,
  readPackageLicense,
  productionClosure,
  buildNotices,
  STATIC_SECTIONS,
} from "../scripts/notices_lib.mjs";

let root: string;

function pkg(
  name: string,
  fields: Record<string, unknown> = {},
  files: Record<string, string> = {},
  at = root,
): string {
  const dir = join(at, "node_modules", ...name.split("/"));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0", ...fields }));
  for (const [f, text] of Object.entries(files)) writeFileSync(join(dir, f), text);
  return dir;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "notices-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("packageDirFromPath", () => {
  it("takes the package root from a plain, scoped or pnpm-nested module path", () => {
    expect(packageDirFromPath("node_modules/left-pad/index.js")).toBe("node_modules/left-pad");
    expect(packageDirFromPath("../../node_modules/@scope/pkg/lib/a.js")).toBe("../../node_modules/@scope/pkg");
    expect(packageDirFromPath("node_modules/.pnpm/a@1.0.0/node_modules/a/dist/x.js")).toBe(
      "node_modules/.pnpm/a@1.0.0/node_modules/a",
    );
  });

  it("returns null for first-party source", () => {
    expect(packageDirFromPath("src/extension.ts")).toBeNull();
  });
});

describe("packageDirsFromMetafile", () => {
  it("lists each bundled package once, from the metafile inputs", () => {
    const meta = {
      inputs: {
        "src/a.ts": {},
        "node_modules/x/index.js": {},
        "node_modules/x/lib.js": {},
        "node_modules/@s/y/index.js": {},
      },
    };
    expect(packageDirsFromMetafile(meta).sort()).toEqual(["node_modules/@s/y", "node_modules/x"]);
  });
});

describe("packageDirsFromSourceMap", () => {
  const norm = (d: string) => d.split("\\").join("/");

  it("finds each inlined package once under the given node_modules roots, ignoring the map's relative prefix", () => {
    pkg("x");
    pkg("@s/y");
    const map = {
      // the ../ depth is wrong on purpose: only the part after node_modules/ counts
      sources: ["../../../../src/a.ts", "../../../node_modules/x/index.js", "../node_modules/x/lib.js", "node_modules/@s/y/i.js"],
    };
    const dirs = packageDirsFromSourceMap(map, [join(root, "node_modules")]).map(norm);
    expect(dirs.sort()).toEqual([join(root, "node_modules/@s/y"), join(root, "node_modules/x")].map(norm).sort());
  });

  it("finds a pnpm-nested package by its path after the first node_modules", () => {
    pkg("a");
    const nested = join(root, "node_modules", ".pnpm", "a@1.0.0", "node_modules");
    mkdirSync(join(nested, "a"), { recursive: true });
    writeFileSync(join(nested, "a", "package.json"), JSON.stringify({ name: "a", version: "1.0.0" }));
    const map = { sources: ["../../node_modules/.pnpm/a@1.0.0/node_modules/a/dist/i.js"] };
    expect(packageDirsFromSourceMap(map, [join(root, "node_modules")]).map(norm)).toEqual([
      norm(join(root, "node_modules", ".pnpm", "a@1.0.0", "node_modules", "a")),
    ]);
  });

  it("fails when a bundled package is not installed under any root", () => {
    expect(() => packageDirsFromSourceMap({ sources: ["node_modules/ghost/i.js"] }, [join(root, "node_modules")])).toThrow(/ghost/);
  });
});

describe("readPackageLicense", () => {
  it("reads the SPDX id and the license file text", () => {
    const dir = pkg("a", { license: "MIT" }, { LICENSE: "MIT text A" });
    expect(readPackageLicense(dir)).toMatchObject({ name: "a", version: "1.0.0", license: "MIT", text: "MIT text A" });
  });

  it("accepts the object and array forms of the license field", () => {
    expect(readPackageLicense(pkg("b", { license: { type: "ISC" } }, { LICENSE: "t" })).license).toBe("ISC");
    expect(readPackageLicense(pkg("c", { licenses: [{ type: "MIT" }, { type: "Apache-2.0" }] }, { LICENSE: "t" })).license).toBe(
      "(MIT OR Apache-2.0)",
    );
  });

  it("finds LICENCE, LICENSE.md and COPYING spellings", () => {
    expect(readPackageLicense(pkg("d", { license: "MIT" }, { "LICENCE.md": "t" })).text).toBe("t");
    expect(readPackageLicense(pkg("e", { license: "MIT" }, { COPYING: "t" })).text).toBe("t");
  });

  it("marks a package with no declared license as unresolved", () => {
    const r = readPackageLicense(pkg("nolic", {}, { LICENSE: "t" }));
    expect(r.unresolved).toMatch(/no license/i);
  });

  it("builds the standard text for a permissive license the package declares but does not ship", () => {
    const r = readPackageLicense(pkg("notext", { license: "MIT", author: "Jane Roe <jane@example.com> (https://example.com)" }));
    expect(r.unresolved).toBeUndefined();
    expect(r.text).toContain("Permission is hereby granted, free of charge");
    expect(r.text).toContain("Copyright (c) Jane Roe");
    expect(r.text).not.toContain("jane@example.com");
    expect(r.reason).toMatch(/synthesized/i);
  });

  it("names the contributors when a synthesized notice has no author", () => {
    expect(readPackageLicense(pkg("anon", { license: "ISC" })).text).toContain("Copyright (c) the anon contributors");
  });

  it("covers MIT, ISC, BSD-2-Clause, BSD-3-Clause and Apache-2.0 only", () => {
    for (const id of ["MIT", "ISC", "BSD-2-Clause", "BSD-3-Clause"]) {
      expect(readPackageLicense(pkg("p-" + id, { license: id })).unresolved, id).toBeUndefined();
    }
    const apache = readPackageLicense(pkg("apache", { license: "apache-2.0" }));
    expect(apache.unresolved).toBeUndefined();
    expect(apache.text).toContain("TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION");
    expect(readPackageLicense(pkg("lgpl", { license: "LGPL-3.0" })).unresolved).toMatch(/no license text/i);
  });

  it("takes the license from an override when the package declares none", () => {
    const dir = pkg("poe-oauth", {}, {});
    const r = readPackageLicense(dir, {
      "poe-oauth": { license: "MIT", text: "confirmed MIT text", reason: "upstream confirmed 2026-12" },
    });
    expect(r.unresolved).toBeUndefined();
    expect(r).toMatchObject({ license: "MIT", text: "confirmed MIT text" });
  });
});

describe("productionClosure", () => {
  it("follows dependencies and optionalDependencies, never devDependencies", () => {
    pkg("dep", { license: "MIT", dependencies: { "sub-dep": "1" } });
    pkg("sub-dep", { license: "MIT" });
    pkg("opt", { license: "MIT" });
    pkg("dev-only", { license: "MIT" });
    writeFileSync(
      join(root, "package.json"),
      JSON.stringify({
        name: "root",
        dependencies: { dep: "1" },
        optionalDependencies: { opt: "1" },
        devDependencies: { "dev-only": "1" },
      }),
    );
    const names = productionClosure(root).map((d: string) => JSON.parse(readFileSync(join(d, "package.json"), "utf8")).name);
    expect(names.sort()).toEqual(["dep", "opt", "sub-dep"]);
  });

  it("resolves a nested copy of a package before the hoisted one", () => {
    const dep = pkg("dep", { license: "MIT", dependencies: { shared: "2" } });
    pkg("shared", { version: "1.0.0", license: "MIT" });
    pkg("shared", { version: "2.0.0", license: "MIT" }, {}, dep);
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", dependencies: { dep: "1", shared: "1" } }));
    const versions = productionClosure(root)
      .map((d: string) => JSON.parse(readFileSync(join(d, "package.json"), "utf8")))
      .filter((p: { name: string }) => p.name === "shared")
      .map((p: { version: string }) => p.version)
      .sort();
    expect(versions).toEqual(["1.0.0", "2.0.0"]);
  });

  it("walks a first-party workspace package for its dependencies but does not list it", () => {
    const ws = join(root, "packages", "util");
    mkdirSync(ws, { recursive: true });
    writeFileSync(join(ws, "package.json"), JSON.stringify({ name: "@ws/util", dependencies: { leaf: "1" } }));
    mkdirSync(join(root, "node_modules", "@ws"), { recursive: true });
    symlinkSync(ws, join(root, "node_modules", "@ws", "util"), "dir");
    pkg("leaf", { license: "MIT" });
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", dependencies: { "@ws/util": "workspace:*" } }));
    const names = productionClosure(root).map((d: string) => JSON.parse(readFileSync(join(d, "package.json"), "utf8")).name);
    expect(names).toEqual(["leaf"]);
  });

  it("skips an optional package that is not installed", () => {
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", optionalDependencies: { absent: "1" } }));
    expect(productionClosure(root)).toEqual([]);
  });

  it("fails on a required dependency that is not installed", () => {
    writeFileSync(join(root, "package.json"), JSON.stringify({ name: "root", dependencies: { absent: "1" } }));
    expect(() => productionClosure(root)).toThrow(/absent/);
  });
});

describe("buildNotices", () => {
  const bundles = (dirs: string[], label = "extension bundle") => [{ label, dirs }];

  it("lists every package with its license text and the bundles that carry it", () => {
    const a = pkg("a", { license: "MIT" }, { LICENSE: "TEXT-A" });
    const b = pkg("b", { license: "ISC" }, { LICENSE: "TEXT-B" });
    const r = buildNotices({ bundles: [...bundles([a, b]), { label: "engine", dirs: [b] }] });
    expect(r.unresolved).toEqual([]);
    expect(r.markdown).toContain("## a@1.0.0");
    expect(r.markdown).toContain("TEXT-A");
    expect(r.markdown).toContain("TEXT-B");
    // b sits in two bundles but is listed once
    expect(r.markdown.match(/## b@1\.0\.0/g)).toHaveLength(1);
    expect(r.markdown).toMatch(/b@1\.0\.0[\s\S]*extension bundle, engine/);
  });

  it("reports every unresolved package instead of stopping at the first", () => {
    const a = pkg("a", {}, { LICENSE: "t" });
    const b = pkg("b", { license: "GPL-3.0-only" });
    const r = buildNotices({ bundles: bundles([a, b]) });
    expect(r.unresolved.map((u: { name: string }) => u.name).sort()).toEqual(["a", "b"]);
  });

  it("keeps CC-BY attribution text for a CC-BY package", () => {
    const c = pkg("caniuse-lite", { license: "CC-BY-4.0" }, { LICENSE: "Attribution 4.0 International" });
    expect(buildNotices({ bundles: bundles([c]) }).markdown).toContain("Attribution 4.0 International");
  });

  it("is deterministic: same input, same bytes", () => {
    const a = pkg("a", { license: "MIT" }, { LICENSE: "t" });
    const b = pkg("b", { license: "MIT" }, { LICENSE: "t" });
    expect(buildNotices({ bundles: bundles([a, b]) }).markdown).toBe(buildNotices({ bundles: bundles([b, a]) }).markdown);
  });
});

describe("static sections", () => {
  const md = buildNotices({ bundles: [] }).markdown;

  it("carries the opencode MIT notice", () => {
    expect(md).toContain("Copyright (c) 2025 opencode");
  });

  it("carries the Bun MIT license and the JavaScriptCore LGPL notice with the source location", () => {
    expect(STATIC_SECTIONS.map((s: { id: string }) => s.id)).toEqual(expect.arrayContaining(["opencode", "bun", "javascriptcore"]));
    expect(md).toMatch(/Bun/);
    expect(md).toMatch(/JavaScriptCore/);
    expect(md).toMatch(/LGPL/);
    expect(md).toContain("https://github.com/oven-sh/bun");
  });

  it("describes the engine as built from the committed overlay, not a private fork", () => {
    expect(md).not.toMatch(/maintained privately/i);
    expect(md).toMatch(/overlay/i);
    expect(md).toContain("https://github.com/anomalyco/opencode");
  });
});

describe("generate_notices.mjs (packaging gate)", () => {
  const SCRIPT = join(__dirname, "..", "scripts", "generate_notices.mjs");

  // A fixture: one bundled package (via a source map), one app and one engine tree.
  function fixture(bundledFields: Record<string, unknown>, bundledFiles: Record<string, string>) {
    const ext = join(root, "ext");
    mkdirSync(join(ext, "dist"), { recursive: true });
    const cli = join(root, "cli-dist");
    mkdirSync(cli, { recursive: true });
    pkg("bundled", bundledFields, bundledFiles, root);
    writeFileSync(join(ext, "dist", "extension.js.map"), JSON.stringify({ sources: [join(root, "node_modules", "bundled", "i.js")] }));
    writeFileSync(join(cli, "amico.js.map"), JSON.stringify({ sources: [join(root, "node_modules", "bundled", "i.js")] }));
    const tree = join(root, "tree");
    for (const p of ["app", "opencode"]) {
      mkdirSync(join(tree, "packages", p), { recursive: true });
      writeFileSync(join(tree, "packages", p, "package.json"), JSON.stringify({ name: p, dependencies: { bundled: "1" } }));
    }
    mkdirSync(join(tree, "node_modules"), { recursive: true });
    const out = join(root, "out.md");
    const run = () =>
      spawnSync(process.execPath, [SCRIPT, "--ext-root", ext, "--cli-dist", cli, "--tree", tree, "--out", out, "--overrides", join(root, "none.json")], {
        encoding: "utf8",
      });
    return { out, run };
  }

  it("writes the notices file when every bundled package resolves", () => {
    const { out, run } = fixture({ license: "MIT" }, { LICENSE: "BUNDLED-LICENSE-TEXT" });
    const r = run();
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(out, "utf8")).toContain("BUNDLED-LICENSE-TEXT");
  });

  it("accepts a reviewed override file for a package that declares no license", () => {
    const { out, run } = fixture({}, {});
    mkdirSync(join(root, "ext", "notices", "overrides"), { recursive: true });
    writeFileSync(join(root, "ext", "notices", "overrides", "bundled.txt"), "OVERRIDE-TEXT");
    writeFileSync(join(root, "none.json"), JSON.stringify({ bundled: { license: "MIT", file: "bundled.txt", reason: "checked upstream" } }));
    const r = run();
    expect(r.status, r.stderr).toBe(0);
    expect(readFileSync(out, "utf8")).toContain("OVERRIDE-TEXT");
    expect(readFileSync(out, "utf8")).toContain("checked upstream");
  });

  it("fails packaging, names the package, and writes nothing when a license cannot be resolved", () => {
    const { out, run } = fixture({}, {});
    const r = run();
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("bundled@1.0.0");
    expect(() => readFileSync(out, "utf8")).toThrow();
  });
});

describe("packaging hook", () => {
  it("runs the notices generator before every `vsce package` (CI and release call vsce directly)", () => {
    const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"));
    expect(pkg.scripts["vscode:prepublish"]).toContain("scripts/generate_notices.mjs");
  });
});
