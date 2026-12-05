import test from "node:test";
import assert from "node:assert/strict";
import { createSim } from "../public/sim-core.js";
import { solve, designFor } from "../src/solver/index.js";
import { normalizeSpec, parseOffline } from "../src/spec.js";

const design = (raw, mcu) => {
  const spec = raw.blocks ? normalizeSpec(raw) : parseOffline(raw);
  return mcu ? designFor(spec, { id: mcu, label: "Test", mcu }) : solve(spec).designs[0];
};
const row = (sim, ref, signal) => sim.pins().find((p) => p.ref === ref && p.signal === signal);

test("direct button reads LOW when pressed, HIGH when released", () => {
  const sim = createSim(design({ blocks: [{ part: "button", count: 2 }] }));
  assert.equal(row(sim, "SW1", "SW").value, "HIGH");
  sim.press("SW1", true);
  assert.equal(row(sim, "SW1", "SW").value, "LOW");
  assert.ok(sim.active().has("SW1"));
  sim.press("SW1", false);
  assert.equal(row(sim, "SW1", "SW").value, "HIGH");
});

test("matrix key pulls its row and column low during the scan", () => {
  const d = design({ blocks: [{ part: "button", count: 64 }] }, "rp2040");
  const sim = createSim(d);
  const cell = d.assignment.matrix.cells.find((c) => c.ref === "SW10");
  sim.press("SW10", true);
  assert.equal(row(sim, "MATRIX", `ROW${cell.row}`).value, "LOW (scan)");
  assert.equal(row(sim, "MATRIX", `COL${cell.col}`).value, "LOW (scan)");
  assert.equal(row(sim, "MATRIX", `ROW${(cell.row + 1) % 8}`).value, "HIGH");
});

test("soil slider at 50% reads 2048 on 12-bit and 512 on the 10-bit 32U4", () => {
  const raw = { blocks: [{ part: "soil_moisture", count: 1 }] };
  const a = createSim(design(raw, "rp2040"));
  a.set("J1", 50);
  assert.equal(row(a, "J1", "SIG").value, "2048");
  const b = createSim(design(raw, "atmega32u4"));
  b.set("J1", 50);
  assert.equal(row(b, "J1", "SIG").value, "512");
});

test("BME280 shows its reading and address on SDA", () => {
  const sim = createSim(design({ blocks: [{ part: "temp_humidity", count: 1 }] }, "rp2040"));
  sim.set("U2", 24.5);
  assert.equal(row(sim, "U2", "SDA").value, "24.5 °C @0x76");
});

test("toggling a relay turns it ON", () => {
  const sim = createSim(design({ blocks: [{ part: "relay", count: 1 }] }));
  assert.equal(row(sim, "K1", "IN").value, "OFF");
  sim.toggle("K1");
  assert.equal(row(sim, "K1", "IN").value, "ON");
});

test("SOCD neutral: LEFT + RIGHT cancel in the HID report", () => {
  const d = design("leverless controller with 4 macro buttons", "rp2040");
  const sim = createSim(d);
  sim.press("SW1", true); // LEFT
  assert.deepEqual(sim.hid().buttons, ["LEFT"]);
  assert.equal(sim.hid().report[2], 0x04); // 'a'
  sim.press("SW3", true); // RIGHT
  assert.deepEqual(sim.hid().buttons, []);
  sim.press("SW5", true); // B1
  assert.deepEqual(sim.hid().buttons, ["B1"]);
});

test("a non-HID design has no HID report", () => {
  assert.equal(createSim(design("motion alarm")).hid(), null);
});

test("PIR toggle reads HIGH on motion", () => {
  const sim = createSim(design("motion alarm"));
  const pir = sim.pins().find((p) => p.signal === "OUT");
  assert.equal(pir.value, "LOW");
  sim.toggle(pir.ref);
  assert.equal(row(sim, pir.ref, "OUT").value, "HIGH");
});

test("encoder turns walk the quadrature code", () => {
  const sim = createSim(design({ blocks: [{ part: "encoder", count: 1 }] }));
  const seen = [];
  for (let i = 0; i < 4; i++) { seen.push(row(sim, "ENC1", "A").value + row(sim, "ENC1", "B").value); sim.turn("ENC1", 1); }
  assert.deepEqual(seen, ["LOWLOW", "HIGHLOW", "HIGHHIGH", "LOWHIGH"]);
});

test("fix: SOCD neutral also cancels UP + DOWN", () => {
  const sim = createSim(design("leverless controller with 4 macro buttons", "rp2040"));
  sim.press("SW2", true); // DOWN
  sim.press("SW4", true); // UP
  assert.deepEqual(sim.hid().buttons, []);
});
