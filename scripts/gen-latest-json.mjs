#!/usr/bin/env node
// Writes latest.json, the small manifest the launcher's own update check reads first.
//
// It is generated from the files that were really staged for the release (never hand-written), so a name or a
// checksum in it can never point at an asset that does not exist. The GitHub API remains the fallback, which is why
// `tag`, `releasePage` and `windows.portable` are all present.
//
// usage: gen-latest-json.mjs <tag> <releaseDir>   -> stdout
import { readdirSync, readFileSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";

const [tag, dir] = process.argv.slice(2);
if (!tag || !dir) {
  console.error("usage: gen-latest-json.mjs <tag> <releaseDir>");
  process.exit(2);
}
const version = tag.replace(/^v/, "");
const base = `https://github.com/prashantchataut/Luminos/releases/download/${tag}`;
const files = readdirSync(dir).filter((f) => statSync(path.join(dir, f)).isFile());
const pick = (re) => files.filter((f) => re.test(f)).sort()[0];
const asset = (name) => {
  if (!name) return null;
  const buf = readFileSync(path.join(dir, name));
  return { name, url: `${base}/${name}`, size: buf.length, sha256: createHash("sha256").update(buf).digest("hex") };
};

const setup = pick(/^Luminos-Setup\.exe$/) ?? pick(/^Luminos_\d+\.\d+\.\d+_x64-setup\.exe$/);
const msi = pick(/^Luminos_\d+\.\d+\.\d+_x64.*\.msi$/);
const portable = pick(/^Luminos-Portable\.zip$/);
const jar = pick(/^luminos-client-\d+\.\d+\.\d+\.jar$/);
const apk = pick(/^Luminos-\d+\.\d+\.\d+\.apk$/);

const manifest = {
  schema: 1,
  tag,
  version,
  prerelease: tag.includes("-"),
  publishedAt: new Date().toISOString().replace(/\.\d+Z$/, "Z"),
  releasePage: `https://github.com/prashantchataut/Luminos/releases/tag/${tag}`,
  windows: {
    installer: asset(setup),
    msi: asset(msi),
    portable: asset(portable),
    // Honest: nothing is code-signed yet (docs/WINDOWS_SECURITY.md), so SmartScreen says "unknown publisher".
    signed: false,
  },
  client: asset(jar),
  android: asset(apk),
  // SHA256SUMS.txt is written after this file, so it may not exist yet: the URL is stable either way.
  checksums: files.includes("SHA256SUMS.txt") ? asset("SHA256SUMS.txt") : { name: "SHA256SUMS.txt", url: `${base}/SHA256SUMS.txt` },
};
if (!manifest.windows.installer) {
  console.error(`no Luminos-Setup.exe in ${dir}: refusing to write a latest.json without an installer`);
  process.exit(1);
}
process.stdout.write(JSON.stringify(manifest, null, 2) + "\n");
