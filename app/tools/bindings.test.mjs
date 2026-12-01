// Fails when the TypeScript bindings and the Rust Tauri commands drift: every command the UI invokes must exist, be
// #[tauri::command], and be registered in generate_handler!.
//
// It reads the WHOLE UI and the WHOLE Tauri crate instead of a fixed list of files, because a command added in a new
// module (profiles.rs, server_cmds.rs, diagnostics.rs) is exactly where drift used to hide.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import assert from "node:assert/strict";

/** Every `.ts`/`.tsx` file under `dir`, recursively. */
const walk = (dir, ext) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p, ext) : ext.test(n) ? [p] : [];
});

const ts = walk("src", /\.tsx?$/).map((f) => readFileSync(f, "utf8")).join("\n");
const rustFiles = walk("src-tauri/src", /\.rs$/);
const rs = rustFiles.map((f) => readFileSync(f, "utf8")).join("\n");
const lib = readFileSync("src-tauri/src/lib.rs", "utf8");

// `invoke<T>("name"`, `safeInvoke("name"`, `safeWrite<T>("name"`, `invokeStrict("name"`.
const used = [...new Set([...ts.matchAll(/(?:invoke|invokeStrict|safeInvoke|safeWrite)(?:<[^>]*>)?\(\s*"([a-z0-9_]+)"/g)].map((m) => m[1]))];
const defined = new Set([...rs.matchAll(/#\[tauri::command(?:\s*\([^)]*\))?\]\s*(?:pub\s+)?(?:async\s+)?fn\s+([a-z0-9_]+)/g)].map((m) => m[1]));
// Handler entries may be bare (`home`) or module-qualified (`profiles::profiles_list`).
const registered = lib.match(/generate_handler!\[([\s\S]*?)\]\)/)[1]
  .split(",")
  .map((x) => x.trim().replace(/^(?:\w+::)+/, ""))
  .filter(Boolean);

let bad = 0;
for (const c of used) {
  if (!defined.has(c)) { console.log("MISSING Rust command:", c); bad++; }
  if (!registered.includes(c)) { console.log("NOT REGISTERED:", c); bad++; }
}
for (const c of registered) if (!defined.has(c)) { console.log("registered but not a command:", c); bad++; }
const dupes = registered.filter((c, i) => registered.indexOf(c) !== i);
for (const c of new Set(dupes)) { console.log("registered twice:", c); bad++; }
assert.equal(bad, 0, "the UI and the Tauri command list disagree");
assert.ok(registered.length > 0 && used.length > 0, "nothing was parsed: the scan is broken");
console.log(`ok   bindings: ${used.length} commands used by the UI, all defined and registered (${registered.length} registered across ${rustFiles.length} Rust files)`);
