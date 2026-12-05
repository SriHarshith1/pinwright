import test from "node:test";
import assert from "node:assert/strict";
import { MCUS } from "../src/catalog.js";
import { normalizeSpec } from "../src/spec.js";
import { expandParts } from "../src/solver/needs.js";
import { assignPins } from "../src/solver/pins.js";
import { buildNetlist } from "../src/solver/netlist.js";

const build = (mcuId, raw) => {
  const spec = normalizeSpec(raw);
  const mcu = MCUS[mcuId];
  const instances = expandParts(spec);
  const a = assignPins(mcu, spec, instances);
  assert.equal(a.ok, true, a.reason);
  return buildNetlist(mcu, spec, instances, a);
};
const netOf = (nl, ref, pad) => nl.nets.find((n) => n.nodes.some((x) => x.ref === ref && x.pad === String(pad)))?.name;
const partsOf = (nl, part) => nl.parts.filter((p) => p.part === part);

test("direct button: SW on an MCU pin net, COM on GND", () => {
  const nl = build("rp2040", { blocks: [{ part: "button", count: 1 }] });
  const net = nl.nets.find((n) => n.name === netOf(nl, "SW1", 1));
  assert.ok(net.nodes.some((x) => x.ref === "U1"));
  assert.equal(netOf(nl, "SW1", 2), "GND");
  assert.equal(nl.parts[0].ref, "U1");
});

test("matrix: one diode per key, cathode on the row net", () => {
  const nl = build("rp2040", { blocks: [{ part: "button", count: 64 }] });
  const diodes = partsOf(nl, "diode");
  assert.equal(diodes.length, 64);
  assert.match(netOf(nl, diodes[0].ref, 1), /^ROW\d$/);
  assert.match(netOf(nl, "SW1", 1), /^COL\d$/);
});

test("LED goes through a 330R resistor", () => {
  const nl = build("rp2040", { blocks: [{ part: "led", count: 1 }] });
  const r = partsOf(nl, "resistor");
  assert.equal(r.length, 1);
  assert.equal(r[0].value, "330");
  assert.equal(netOf(nl, r[0].ref, 2), netOf(nl, "D1", 2)); // anode = pad 2
  assert.equal(netOf(nl, "D1", 1), "GND");
});

test("one pair of 4.7k I2C pull-ups for any number of I2C parts", () => {
  const nl = build("rp2040", { blocks: [{ part: "oled", count: 1 }, { part: "temp_humidity", count: 2 }, { part: "imu", count: 1 }] });
  const pulls = partsOf(nl, "resistor").filter((r) => r.value === "4.7k");
  assert.equal(pulls.length, 2);
  assert.equal(nl.nets.find((n) => n.name === "I2C_SDA").nodes.length, 1 + 4 + 1); // MCU + 4 parts + pull-up
});

test("ultrasonic on a 3.3V MCU gets a 1k/2k divider on ECHO", () => {
  const nl = build("rp2040", { blocks: [{ part: "ultrasonic", count: 1 }] });
  assert.deepEqual(partsOf(nl, "resistor").map((r) => r.value).sort(), ["1k", "2k"]);
  const plain = build("atmega32u4", { blocks: [{ part: "ultrasonic", count: 1 }] });
  assert.equal(partsOf(plain, "resistor").length, 0);
});

test("rgb strip on a 3.3V MCU gets a level shifter; on atmega32u4 it does not", () => {
  assert.equal(partsOf(build("rp2040", { blocks: [{ part: "rgb_strip", count: 10 }] }), "level_shifter").length, 1);
  assert.equal(partsOf(build("atmega32u4", { blocks: [{ part: "rgb_strip", count: 10 }] }), "level_shifter").length, 0);
});

test("rgb strip count is LEDs on one connector", () => {
  assert.equal(partsOf(build("atmega32u4", { blocks: [{ part: "rgb_strip", count: 10 }] }), "rgb_strip").length, 1);
});

test("battery OUT+ goes to the MCU vin pad net", () => {
  const nl = build("esp32c3", { blocks: [{ part: "battery", count: 1 }], power: "battery" });
  assert.equal(netOf(nl, "BT1", 3), "VIN");
  assert.equal(netOf(nl, "U1", MCUS.esp32c3.power.vin), "VIN");
});

test("hall keys on a mux: mux channels carry the key outputs", () => {
  const nl = build("rp2040", { blocks: [{ part: "hall_key", count: 12 }] });
  const mux = partsOf(nl, "mux");
  assert.equal(mux.length, 1);
  assert.equal(netOf(nl, mux[0].ref, 9), netOf(nl, "HK1", 2)); // C0 = pad 9
});

test("every signal net has at least 2 nodes and no pad is in two nets", () => {
  const nl = build("rp2040", { blocks: [{ part: "button", count: 20 }, { part: "oled", count: 1 }, { part: "led", count: 2 },
    { part: "encoder", count: 1 }, { part: "microsd", count: 1 }, { part: "soil_moisture", count: 1 }, { part: "ultrasonic", count: 1 }] });
  const seen = new Set();
  for (const n of nl.nets) {
    assert.ok(n.nodes.length >= 2, `net ${n.name} has ${n.nodes.length} node`);
    for (const x of n.nodes) {
      const k = `${x.ref}.${x.pad}`;
      assert.ok(!seen.has(k), `${k} in two nets`);
      seen.add(k);
    }
  }
});

test("unused power rails are not emitted as one-pad nets", () => {
  const nl = build("rp2040", { blocks: [{ part: "button", count: 4 }] });
  assert.equal(nl.nets.find((n) => n.name === "VIN"), undefined);
  assert.equal(nl.nets.find((n) => n.name === "3V3"), undefined);
});

test("fix: 5 V parts on the Pro Micro take VCC (5V), not RAW", () => {
  const nl = build("atmega32u4", { blocks: [{ part: "servo", count: 1 }] });
  assert.equal(netOf(nl, "J1", 2), "5V");
  assert.equal(netOf(nl, "U1", MCUS.atmega32u4.power.v3), "5V");
});

test("fix: LED cathode is the square pad 1", () => {
  const nl = build("rp2040", { blocks: [{ part: "led", count: 1 }] });
  assert.equal(netOf(nl, "D1", 1), "GND");
});
