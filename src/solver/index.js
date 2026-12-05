// solve(spec): the whole pipeline, one Design per variant.
import { MCUS, PARTS, SUPPORT } from "../catalog.js";
import { expandParts } from "./needs.js";
import { assignPins } from "./pins.js";
import { buildNetlist } from "./netlist.js";
import { runChecks } from "./checks.js";
import { place } from "./place.js";
import { evaluate, pickVariants } from "./mcu.js";
import { toKicadPcb, toKicadNet } from "../out/kicad.js";
import { toArduino } from "../out/firmware.js";
import { toWokwi } from "../out/wokwi.js";

const money = (v) => Math.round(v * 100) / 100;

function bomOf(parts, instances) {
  const units = new Map(instances.map((i) => [i.ref, i.units ?? 1]));
  const rows = new Map();
  for (const p of parts) {
    const unit = MCUS[p.part]?.cost ?? PARTS[p.part]?.cost ?? SUPPORT[p.part].cost;
    const qty = units.get(p.ref) ?? 1;
    const key = `${p.part}|${p.value}`;
    const row = rows.get(key) ?? { part: p.part, value: p.value, qty: 0, cost: 0 };
    row.qty += qty;
    row.cost = money(row.cost + unit * qty);
    rows.set(key, row);
  }
  return [...rows.values()];
}

export function designFor(spec, variant) {
  const mcu = MCUS[variant.mcu];
  const instances = expandParts(spec);
  const assignment = assignPins(mcu, spec, instances);
  const { parts, nets } = buildNetlist(mcu, spec, instances, assignment);
  const bom = bomOf(parts, instances);
  const design = {
    id: variant.id, label: variant.label, mcu: mcu.id, spec, assignment, parts, nets,
    placement: place(parts), bom, cost: money(bom.reduce((s, r) => s + r.cost, 0)),
    checks: runChecks(mcu, spec, instances, assignment, parts),
  };
  design.files = { kicadPcb: toKicadPcb(design), netlist: toKicadNet(design), firmware: toArduino(design), wokwi: toWokwi(design) };
  return design;
}

export function solve(spec) {
  const variants = pickVariants(spec);
  const results = evaluate(spec);
  const failed = results.filter((r) => !r.ok);
  if (!variants.length) {
    const soft = failed.filter((r) => !r.hard).sort((a, b) => b.mcu.pins.length - a.mcu.pins.length)[0];
    const unmet = soft ? `${soft.mcu.module} comes closest, but: ${soft.reason}.`
      : `No MCU in the catalog has ${[...new Set(failed.map((r) => r.reason.replace(/^no /, "")))].join(" and ")} together.`;
    return { designs: [], unmet, note: null };
  }
  const designs = variants.map((v) => designFor(spec, v));
  const note = designs.length === 1
    ? `Only the ${MCUS[designs[0].mcu].module} (${MCUS[designs[0].mcu].label}) fits: ${failed.map((r) => `${r.mcu.label}: ${r.reason}`).join("; ")}.`
    : null;
  return { designs, unmet: null, note };
}
