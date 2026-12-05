import test from "node:test";
import assert from "node:assert/strict";
import { MCUS } from "../src/catalog.js";
import { footprint } from "../src/footprints.js";
import { normalizeSpec, parseOffline } from "../src/spec.js";
import { expandParts } from "../src/solver/needs.js";
import { assignPins } from "../src/solver/pins.js";
import { buildNetlist } from "../src/solver/netlist.js";
import { place } from "../src/solver/place.js";

const layout = (mcuId, spec) => {
  const mcu = MCUS[mcuId];
  const inst = expandParts(spec);
  const a = assignPins(mcu, spec, inst);
  assert.equal(a.ok, true, a.reason);
  const { parts } = buildNetlist(mcu, spec, inst, a);
  return { parts, placement: place(parts, inst) };
};
const box = (parts, item) => {
  const f = footprint(parts.find((p) => p.ref === item.ref).footprint);
  const [w, h] = item.rot % 180 ? [f.h, f.w] : [f.w, f.h];
  return { x0: item.x - w / 2, x1: item.x + w / 2, y0: item.y - h / 2, y1: item.y + h / 2 };
};
const overlap = (a, b) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

const CASES = [
  ["rp2040", parseOffline("leverless controller with 4 macro buttons")],
  ["esp32s3", parseOffline("plant monitor that waters itself and sends a phone alert")],
  ["esp32c3", parseOffline("motion alarm")],
  ["rp2040", parseOffline("weather station with an oled screen")],
  ["rp2040", parseOffline("macropad with 12 keys and 2 knobs")],
  ["rp2040", normalizeSpec({ blocks: [{ part: "button", count: 64 }] })],
  ["rp2040", normalizeSpec({ blocks: [{ part: "hall_key", count: 12 }, { part: "rgb_strip", count: 8 }, { part: "ultrasonic", count: 1 }] })],
];

for (const [mcu, spec] of CASES) {
  test(`placement is clean: ${spec.product} (${spec.blocks.map((b) => b.count + " " + b.part).join(", ")})`, () => {
    const { parts, placement } = layout(mcu, spec);
    assert.equal(placement.items.length, parts.length);
    const boxes = placement.items.map((i) => ({ ref: i.ref, ...box(parts, i) }));
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      assert.ok(b.x0 >= 5 - 1e-6 && b.y0 >= 5 - 1e-6, `${b.ref} inside margin`);
      assert.ok(b.x1 <= placement.board.w - 5 + 1e-6 && b.y1 <= placement.board.h - 5 + 1e-6, `${b.ref} inside board`);
      for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlap(b, boxes[j]), `${b.ref} overlaps ${boxes[j].ref}`);
    }
    const keys = placement.items.filter((i) => parts.find((p) => p.ref === i.ref).part === "button");
    for (const k of keys) {
      const dx = (k.x - keys[0].x) / 19.05, dy = (k.y - keys[0].y) / 19.05;
      assert.ok(Math.abs(dx - Math.round(dx)) < 1e-6 && Math.abs(dy - Math.round(dy)) < 1e-6, `${k.ref} on 19.05 grid`);
    }
  });
}

test("placement is deterministic", () => {
  const spec = parseOffline("macropad with 12 keys and 2 knobs");
  assert.deepEqual(layout("rp2040", spec).placement, layout("rp2040", spec).placement);
});
