import test from "node:test";
import assert from "node:assert/strict";
import { MCUS } from "../src/catalog.js";
import { normalizeSpec } from "../src/spec.js";
import { expandParts } from "../src/solver/needs.js";
import { assignPins } from "../src/solver/pins.js";
import { buildNetlist } from "../src/solver/netlist.js";
import { runChecks } from "../src/solver/checks.js";

const checks = (mcuId, raw) => {
  const spec = normalizeSpec(raw);
  const mcu = MCUS[mcuId];
  const inst = expandParts(spec);
  const a = assignPins(mcu, spec, inst);
  return runChecks(mcu, spec, inst, a, buildNetlist(mcu, spec, inst, a).parts);
};
const get = (list, id) => list.find((c) => c.id === id);

test("two BME280s pass on 0x76/0x77", () => {
  const c = get(checks("rp2040", { blocks: [{ part: "temp_humidity", count: 2 }] }), "i2c-address");
  assert.equal(c.level, "pass");
  assert.match(c.message, /0x76/);
});

test("three BME280s fail the address check", () => {
  const c = get(checks("rp2040", { blocks: [{ part: "temp_humidity", count: 3 }] }), "i2c-address");
  assert.equal(c.level, "fail");
  assert.match(c.message, /3/);
  assert.match(c.message, /2 addresses/);
});

test("current budget: 10-LED strip fails on USB, passes on battery limit", () => {
  assert.equal(get(checks("atmega32u4", { blocks: [{ part: "rgb_strip", count: 10 }] }), "current").level, "fail");
  assert.equal(get(checks("atmega32u4", { blocks: [{ part: "rgb_strip", count: 10 }, { part: "battery", count: 1 }], power: "battery" }), "current").level, "pass");
  assert.equal(get(checks("atmega32u4", { blocks: [{ part: "rgb_strip", count: 4 }] }), "current").level, "pass");
});

test("rgb strip on rp2040 warns and names the level shifter", () => {
  const c = get(checks("rp2040", { blocks: [{ part: "rgb_strip", count: 4 }] }), "voltage");
  assert.equal(c.level, "warn");
  assert.match(c.message, /level shifter/i);
});

test("zero blocks warns no-parts", () => assert.equal(get(checks("rp2040", { blocks: [] }), "no-parts").level, "warn"));

test("a normal design passes every check", () => {
  const list = checks("rp2040", { blocks: [{ part: "button", count: 12 }, { part: "oled", count: 1 }, { part: "soil_moisture", count: 1 }] });
  assert.deepEqual(list.map((c) => c.id).sort(), ["adc", "current", "i2c-address", "no-parts", "pins", "voltage"]);
  assert.ok(list.every((c) => c.level === "pass"), JSON.stringify(list));
});
