// The browser-preview built-in profiles (src/state/profiles.ts) must equal luminos-core's `profiles::builtin()`, and every module id must exist.
import { readFileSync } from "node:fs"; import assert from "node:assert/strict";
const rs = readFileSync("../launcher/crates/luminos-core/src/profiles.rs", "utf8");
const ts = readFileSync("src/state/profiles.ts", "utf8");
const list = (s) => [...s.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const R = [...rs.matchAll(/builtin_profile\(\s*"([^"]+)",\s*"([^"]+)",\s*"([^"]+)",\s*(\d+),\s*"([^"]+)",\s*&\[([^\]]*)\],\s*&\[([^\]]*)\]/g)].map((m) => [m[1], m[2], m[3], +m[4], m[5], list(m[6]), list(m[7])]);
const T = [...ts.matchAll(/^  \["([^"]+)", "([^"]+)", "([^"]+)", (\d+), "([^"]+)", \[([^\]]*)\], \[([^\]]*)\]\],$/gm)].map((m) => [m[1], m[2], m[3], +m[4], m[5], list(m[6]), list(m[7])]);
assert.equal(R.length, 4, "Rust has four built-in profiles"); assert.deepEqual(T, R, "TS built-ins match Rust built-ins");
const ids = new Set([...readFileSync("src/data/modules.ts", "utf8").matchAll(/^  M\("([a-z0-9]+)"/gm)].map((m) => m[1]));
for (const p of R) for (const m of p[5]) assert.ok(ids.has(m), `${p[0]}: module "${m}" does not exist in data/modules.ts`);
for (const p of R) assert.ok(p[3] >= 2048 && p[3] <= 16384, `${p[0]} RAM in 2-16 GB`);
// server showcase parity
const srv = readFileSync("../launcher/crates/luminos-core/src/servers.rs", "utf8");
const sh = [...srv.slice(srv.indexOf("pub fn showcase"), srv.indexOf("pub fn join_args")).matchAll(/\("([^"]+)", "([a-z.]+)"\)/g)].map((m) => m[2]);
const tsSh = [...readFileSync("src/state/servers.ts", "utf8").matchAll(/address: "([^"]+)"/g)].map((m) => m[1]).slice(0, 3);
assert.deepEqual(tsSh, sh);
console.log(`ok   profiles: ${R.length} built-ins identical in Rust and TS, ${new Set(R.flatMap((p) => p[5])).size} module ids valid; server showcase identical (${sh.join(", ")})`);
