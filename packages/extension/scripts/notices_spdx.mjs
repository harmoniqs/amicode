// notices_spdx.mjs — standard texts of the permissive licenses, for a package that
// declares one of them in package.json but ships no license file (#2111).
// The copyright line comes from the package's author field. Other licenses
// (Apache-2.0, LGPL, MPL, ...) need the real file or a reviewed override: their
// obligations do not fit a template.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APACHE_2_0 = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "notices", "Apache-2.0.txt"), "utf8")
  .split("\r\n")
  .join("\n")
  .trim();

const AS_IS = [
  'THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR',
  "IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,",
  "FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE",
  "AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER",
  "LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,",
  "OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE",
  "SOFTWARE.",
].join("\n");

const BSD_WARRANTY = [
  'THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"',
  "AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE",
  "IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE",
  "DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE",
  "FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL",
  "DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR",
  "SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER",
  "CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,",
  "OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE",
  "OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.",
].join("\n");

const BSD_REDIST = [
  "Redistribution and use in source and binary forms, with or without",
  "modification, are permitted provided that the following conditions are met:",
].join("\n");

const BSD_1 = [
  "1. Redistributions of source code must retain the above copyright notice, this",
  "   list of conditions and the following disclaimer.",
].join("\n");

const BSD_2 = [
  "2. Redistributions in binary form must reproduce the above copyright notice,",
  "   this list of conditions and the following disclaimer in the documentation",
  "   and/or other materials provided with the distribution.",
].join("\n");

const BSD_3 = [
  "3. Neither the name of the copyright holder nor the names of its",
  "   contributors may be used to endorse or promote products derived from",
  "   this software without specific prior written permission.",
].join("\n");

export const SPDX_TEMPLATES = {
  // The Apache License is one fixed text. A NOTICE file, when the package ships one, is added by the caller.
  "Apache-2.0": () => APACHE_2_0,
  MIT: (copyright) =>
    [
      "MIT License",
      "",
      copyright,
      "",
      "Permission is hereby granted, free of charge, to any person obtaining a copy",
      'of this software and associated documentation files (the "Software"), to deal',
      "in the Software without restriction, including without limitation the rights",
      "to use, copy, modify, merge, publish, distribute, sublicense, and/or sell",
      "copies of the Software, and to permit persons to whom the Software is",
      "furnished to do so, subject to the following conditions:",
      "",
      "The above copyright notice and this permission notice shall be included in all",
      "copies or substantial portions of the Software.",
      "",
      AS_IS,
    ].join("\n"),
  ISC: (copyright) =>
    [
      "ISC License",
      "",
      copyright,
      "",
      "Permission to use, copy, modify, and/or distribute this software for any",
      "purpose with or without fee is hereby granted, provided that the above",
      "copyright notice and this permission notice appear in all copies.",
      "",
      AS_IS,
    ].join("\n"),
  "BSD-2-Clause": (copyright) =>
    ["BSD 2-Clause License", "", copyright, "", BSD_REDIST, "", BSD_1, "", BSD_2, "", BSD_WARRANTY].join("\n"),
  "BSD-3-Clause": (copyright) =>
    ["BSD 3-Clause License", "", copyright, "", BSD_REDIST, "", BSD_1, "", BSD_2, "", BSD_3, "", BSD_WARRANTY].join("\n"),
};

/** Template for a declared license id (SPDX ids are case-insensitive in practice), or undefined. */
export function templateFor(license) {
  const key = Object.keys(SPDX_TEMPLATES).find((k) => k.toLowerCase() === String(license).toLowerCase());
  return key ? SPDX_TEMPLATES[key] : undefined;
}

/** Copyright holder from package.json `author` ("Name <email> (url)" → "Name"), or undefined. */
export function authorName(pkg) {
  const a = pkg.author;
  const raw = typeof a === "string" ? a : a && typeof a === "object" ? a.name : undefined;
  if (!raw) return undefined;
  const name = raw
    .replace(/<[^>]*>/g, "")
    .replace(/\([^)]*\)/g, "")
    .trim();
  return name || undefined;
}
