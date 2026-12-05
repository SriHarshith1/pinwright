// Builds a Design without files, for writer tests (Tasks 7-8).
import { MCUS } from "../src/catalog.js";
import { parseOffline } from "../src/spec.js";
import { expandParts } from "../src/solver/needs.js";
import { assignPins } from "../src/solver/pins.js";
import { buildNetlist } from "../src/solver/netlist.js";
import { runChecks } from "../src/solver/checks.js";
import { place } from "../src/solver/place.js";

export function buildDesign(text, mcuId) {
  const spec = parseOffline(text);
  const mcu = MCUS[mcuId];
  const instances = expandParts(spec);
  const assignment = assignPins(mcu, spec, instances);
  if (!assignment.ok) throw new Error(assignment.reason);
  const { parts, nets } = buildNetlist(mcu, spec, instances, assignment);
  return {
    id: mcuId, label: "Test", mcu: mcuId, spec, assignment, parts, nets,
    placement: place(parts), checks: runChecks(mcu, spec, instances, assignment, parts), files: {},
  };
}
