// Every command the UI invokes must be registered in tauri::generate_handler![...] and every #[tauri::command] must use rename_all = "camelCase".
// node scripts/audit-ipc.mjs
import fs from "node:fs";
import path from "node:path";
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const rs = walk("app/src-tauri/src").filter((f) => f.endsWith(".rs")).map((f) => fs.readFileSync(f, "utf8")).join("\n");
const lib = fs.readFileSync("app/src-tauri/src/lib.rs", "utf8");
const block = lib.slice(lib.indexOf("generate_handler!["));
const registered = new Set(block.slice("generate_handler![".length, block.indexOf("])")).split(",").map((x) => x.replace(/\/\/.*$/gm, "").trim()).filter(Boolean).map((x) => x.split("::").pop()));
const used = new Map();
for (const f of walk("app/src").filter((f) => /\.(ts|tsx)$/.test(f))) {
  const t = fs.readFileSync(f, "utf8");
  for (const m of t.matchAll(/\b(?:invoke|safeInvoke|invokeStrict|call)\s*(?:<[^>(]*>)?\(\s*["'`]([a-z_0-9]+)["'`]/g)) used.set(m[1], f);
}
const missing = [...used].filter(([n]) => !registered.has(n));
const bare = (rs.match(/#\[tauri::command\]/g) || []).length;
console.log(`registered handlers: ${registered.size}; commands called by the UI: ${used.size}; missing: ${missing.length}; commands without rename_all: ${bare}`);
for (const [n, f] of missing) console.log("  MISSING", n, "(" + f + ")");
process.exit(missing.length || bare ? 1 : 0);
