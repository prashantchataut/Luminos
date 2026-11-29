// Dumps the real module list, icon paths and performance stack from app/src into site/src/data/catalog.json,
// so the website grid is generated from the same source as the launcher and can never drift from it.
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
const root = path.resolve(import.meta.dirname, "..");
const tmp = path.join(root, "app/node_modules/.cache-catalog.mjs");
fs.writeFileSync(path.join(root, "app/node_modules/.entry-catalog.ts"), `export { MODULES } from "../src/data/modules"; export { ENGINE_STACK } from "../src/data/engine"; export { PATHS } from "../src/components/Icon";`);
await build({ entryPoints: [path.join(root, "app/node_modules/.entry-catalog.ts")], bundle: true, format: "esm", platform: "node", outfile: tmp, logLevel: "error", external: ["react"], jsx: "automatic" });
const m = await import(pathToFileURL(tmp).href);
const TAG = { hud: "HUD", visuals: "Visual", pvp: "PvP", world: "QoL", move: "QoL", qol: "QoL" };
const out = {
  modules: m.MODULES.map((x) => ({ id: x.id, name: x.name, blurb: x.blurb, tag: TAG[x.cat] ?? "QoL", path: m.PATHS[x.icon] ?? m.PATHS.bolt })),
  engine: m.ENGINE_STACK.map((x) => ({ name: x.name, role: x.role, area: x.area })),
};
fs.mkdirSync(path.join(root, "site/src/data"), { recursive: true });
fs.writeFileSync(path.join(root, "site/src/data/catalog.json"), JSON.stringify(out, null, 1));
fs.rmSync(tmp); fs.rmSync(path.join(root, "app/node_modules/.entry-catalog.ts"));
console.log(`catalog: ${out.modules.length} modules, ${out.engine.length} performance mods`);
