// Builds docs/demo/index.html from template.html with real solver output inlined (no network at view time).
//   node docs/demo/build.mjs
import { readFile, writeFile } from "node:fs/promises";
import { solve } from "../../src/solver/index.js";
import { parseOffline } from "../../src/spec.js";
import { footprint } from "../../src/footprints.js";
import { buttonNames } from "../../src/names.js";
import { MCUS } from "../../src/catalog.js";

const PROMPT = "leverless controller with 4 macro buttons";
const r = solve(parseOffline(PROMPT));
const d = r.designs[0];
const at = new Map(d.placement.items.map((i) => [i.ref, i]));
const place = (ref, x, y) => {
  const i = at.get(ref); const a = ((i.rot ?? 0) * Math.PI) / 180;
  return [+(i.x + x * Math.cos(a) - y * Math.sin(a)).toFixed(2), +(i.y + x * Math.sin(a) + y * Math.cos(a)).toFixed(2)];
};
const parts = d.parts.map((p) => {
  const f = footprint(p.footprint); const i = at.get(p.ref);
  return { ref: p.ref, part: p.part, x: i.x, y: i.y, rot: i.rot ?? 0, w: f.w, h: f.h,
    pads: f.pads.filter((q) => q.num).map((q) => [q.x, q.y, +(q.w / 2).toFixed(2), q.shape === "rect" ? 1 : 0, q.num]) };
});
const POWER = new Set(["GND", "3V3", "5V", "VIN"]);
const lines = [];
for (const n of d.nets) {
  if (POWER.has(n.name)) continue;
  const pts = n.nodes.map((x) => {
    const p = parts.find((q) => q.ref === x.ref); const pad = p.pads.find((q) => String(q[4]) === String(x.pad));
    return pad ? place(x.ref, pad[0], pad[1]) : null;
  }).filter(Boolean);
  const inTree = [pts[0]]; const rest = pts.slice(1); // Prim MST
  while (rest.length) {
    let best = null;
    for (const a of inTree) rest.forEach((b, j) => { const dd = Math.hypot(a[0] - b[0], a[1] - b[1]); if (!best || dd < best.d) best = { a, j, d: dd }; });
    const b = rest.splice(best.j, 1)[0]; inTree.push(b); lines.push([n.name, ...best.a, ...b]);
  }
}
const names = buttonNames(d);
const pinOf = (ref) => d.assignment.entries.find((e) => e.ref === ref)?.pin;
const data = {
  prompt: PROMPT, board: d.placement.board, parts, lines,
  buttons: names.map((b) => ({ ref: b.ref, name: b.name, key: b.key, hid: b.hid, pin: pinOf(b.ref) })),
  variants: r.designs.map((x) => ({ label: x.label, module: MCUS[x.mcu].module, cost: x.cost, spare: MCUS[x.mcu].pins.length - x.assignment.entries.length,
    checks: x.checks.filter((c) => c.level === "pass").length + "/" + x.checks.length })),
  firmware: (() => {
    const L = d.files.firmware.split("\n");
    const block = (start) => { const i = L.findIndex((l) => l.startsWith(start)); const j = L.indexOf("}", i); return L.slice(i, j + 1); };
    return [...block("// SOCD cleaning"), "", ...block("void loop()")].join("\n");
  })(),
  label: d.label, module: MCUS[d.mcu].module, chip: d.mcu.toUpperCase(),
};
const tpl = await readFile(new URL("./template.html", import.meta.url), "utf8");
await writeFile(new URL("./index.html", import.meta.url), tpl.replace("/*DATA*/null", JSON.stringify(data)));
console.log("wrote docs/demo/index.html", parts.length, "parts", lines.length, "ratsnest lines");
