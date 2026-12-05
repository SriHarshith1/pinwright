#!/usr/bin/env node
// node cli.js "<product description>" [--json]  — offline parser, then the solver.
import { parseOffline } from "./src/spec.js";
import { solve } from "./src/solver/index.js";
import { MCUS } from "./src/catalog.js";

const args = process.argv.slice(2);
const json = args.includes("--json");
const text = args.filter((a) => a !== "--json").join(" ");
if (!text) {
  console.error('usage: node cli.js "<product description>" [--json]');
  process.exit(2);
}
const spec = parseOffline(text);
const result = solve(spec);
if (json) {
  console.log(JSON.stringify({ spec, ...result }, null, 2));
} else if (!result.designs.length) {
  console.log(`No board: ${result.unmet}`);
} else {
  for (const d of result.designs) {
    const count = (lvl) => d.checks.filter((c) => c.level === lvl).length;
    console.log(`${d.label.padEnd(26)} ${MCUS[d.mcu].module.padEnd(20)} $${d.cost.toFixed(2).padStart(6)}  ✓${count("pass")} !${count("warn")} ✗${count("fail")}  ${d.parts.length} parts, board ${d.placement.board.w}×${d.placement.board.h} mm`);
  }
  if (result.note) console.log(result.note);
}
