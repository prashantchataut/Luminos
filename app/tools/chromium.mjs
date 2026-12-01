// Resolves a Chromium binary for Playwright when the CDN is unreachable (sandboxes without cdn.playwright.dev).
// Order: PLAYWRIGHT_CHROMIUM / CHROMIUM_PATH env var, then @sparticuz/chromium (a Chromium build shipped inside an
// npm tarball), whose glibc/SwiftShader companions come from its own al2023 bundle. The local `playwright install`
// download stays the first choice whenever it is available.
import fs from "node:fs";
import zlib from "node:zlib";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require_ = createRequire(import.meta.url);

/** Extract the al2023 shared-library bundle (libnss3, libnspr4, libexpat, ...) once; returns the LD_LIBRARY_PATH entry. */
function sparticuzLibs(binDir) {
  if (process.platform !== "linux" || !binDir) return null;
  const out = path.join(os.tmpdir(), "luminos-chromium-libs");
  const stamp = path.join(out, ".ok");
  if (fs.existsSync(stamp)) return out;
  const br = path.join(binDir, "al2023.tar.br");
  if (!fs.existsSync(br)) return null;
  const tar = zlib.brotliDecompressSync(fs.readFileSync(br));
  fs.mkdirSync(out, { recursive: true });
  // A tiny tar reader: 512-byte headers, name at 0..100, octal size at 124..136, data padded to 512 bytes.
  let off = 0;
  while (off + 512 <= tar.length) {
    const name = tar.subarray(off, off + 100).toString().replace(/\0[\s\S]*$/, "");
    if (!name) break;
    const size = parseInt(tar.subarray(off + 124, off + 136).toString().replace(/\0[\s\S]*$/, "").trim() || "0", 8);
    if (size > 0) fs.writeFileSync(path.join(out, path.basename(name)), tar.subarray(off + 512, off + 512 + size));
    off += 512 + Math.ceil(size / 512) * 512;
  }
  fs.writeFileSync(stamp, "ok");
  return out;
}

/** `{ executablePath, env }` for Playwright, or null when no local Chromium can be found. */
export async function localChromium() {
  const given = process.env.PLAYWRIGHT_CHROMIUM || process.env.CHROMIUM_PATH;
  if (given && fs.existsSync(given)) return { executablePath: given, env: {} };
  try {
    const m = await import("@sparticuz/chromium");
    const executablePath = await m.default.executablePath();
    // The package's `exports` map hides package.json, so resolve its entry point and step up to the package root.
    const entry = require_.resolve("@sparticuz/chromium");
    const root = entry.slice(0, entry.lastIndexOf(`${path.sep}build${path.sep}`));
    const libDir = sparticuzLibs(path.join(root, "bin"));
    const env = libDir ? { LD_LIBRARY_PATH: [libDir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") } : {};
    return { executablePath, env };
  } catch {
    return null;
  }
}

export const CHROMIUM_ARGS = ["--no-sandbox", "--disable-gpu-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--enable-webgl", "--hide-scrollbars", "--font-render-hinting=none"];
