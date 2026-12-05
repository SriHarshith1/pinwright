// Spec blocks -> one Instance per physical part, with KiCad-style refs (SW1, J2, U2...). U1 is the MCU.
import { PARTS } from "../catalog.js";

export function expandParts(spec) {
  const next = { U: 2 };
  const instances = [];
  for (const block of spec.blocks) {
    const prefix = PARTS[block.part].refPrefix;
    if (PARTS[block.part].perUnitLeds) { // a strip: count = LEDs on one connector
      next[prefix] ??= 1;
      instances.push({ ref: `${prefix}${next[prefix]++}`, part: block.part, index: 0, purpose: block.purpose, units: block.count });
      continue;
    }
    for (let index = 0; index < block.count; index++) {
      next[prefix] ??= 1;
      instances.push({ ref: `${prefix}${next[prefix]++}`, part: block.part, index, purpose: block.purpose });
    }
  }
  return instances;
}

// Next free ref for a prefix, given the refs already taken.
export function refAllocator(taken) {
  const next = {};
  for (const ref of taken) {
    const m = /^([A-Z]+)(\d+)$/.exec(ref);
    if (m) next[m[1]] = Math.max(next[m[1]] ?? 1, Number(m[2]) + 1);
  }
  return (prefix) => `${prefix}${(next[prefix] = (next[prefix] ?? 1) + 1) - 1}`;
}
