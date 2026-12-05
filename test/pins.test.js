import test from "node:test";
import assert from "node:assert/strict";
import { MCUS } from "../src/catalog.js";
import { normalizeSpec } from "../src/spec.js";
import { expandParts } from "../src/solver/needs.js";
import { assignPins } from "../src/solver/pins.js";

const assign = (mcu, raw) => {
  const spec = normalizeSpec(raw);
  return assignPins(MCUS[mcu], spec, expandParts(spec));
};
const btn = (n) => ({ blocks: [{ part: "button", count: n }] });

test("expandParts numbers refs per prefix and keeps U1 for the MCU", () => {
  const refs = expandParts(normalizeSpec({ blocks: [{ part: "button", count: 2 }, { part: "oled", count: 1 }, { part: "soil_moisture", count: 2 }] }))
    .map((i) => i.ref);
  assert.deepEqual(refs, ["SW1", "SW2", "U2", "J1", "J2"]);
});

test("ADC parts get ADC pins", () => {
  const a = assign("rp2040", { blocks: [{ part: "soil_moisture", count: 2 }] });
  assert.equal(a.entries.length, 2);
  assert.ok(a.entries.every((e) => e.cap === "adc" && ["GP26", "GP27", "GP28"].includes(e.pin)));
});

test("I2C parts share one bus on the MCU's default pins", () => {
  const a = assign("rp2040", { blocks: [{ part: "oled", count: 1 }, { part: "temp_humidity", count: 1 }] });
  const sda = a.entries.filter((e) => e.signal === "SDA").map((e) => e.pin);
  assert.deepEqual([...new Set(sda)], ["GP4"]);
  assert.equal(sda.length, 2);
});

test("no non-bus pin used twice", () => {
  const a = assign("rp2040", { blocks: [{ part: "button", count: 8 }, { part: "oled", count: 1 }, { part: "microsd", count: 1 },
    { part: "servo", count: 2 }, { part: "soil_moisture", count: 2 }] });
  assert.equal(a.ok, true);
  const solo = a.entries.filter((e) => !["i2c", "spi"].includes(e.cap)).map((e) => e.pin);
  assert.equal(solo.length, new Set(solo).size);
});

test("16 buttons on pico are direct", () => assert.equal(assign("rp2040", btn(16)).matrix, null));

test("64 buttons make an 8x8 matrix", () => {
  const a = assign("rp2040", btn(64));
  assert.deepEqual([a.matrix.rows, a.matrix.cols], [8, 8]);
  assert.equal(a.matrix.cells.length, 64);
  assert.equal(a.used, 16);
});

test("hall keys over the ADC count use a mux", () => {
  const a = assign("rp2040", { blocks: [{ part: "hall_key", count: 12 }] });
  assert.equal(a.mux.count, 1);
  assert.equal(a.mux.selectPins.length, 4);
  assert.equal(a.mux.channels.length, 12);
});

test("too many pins fails with a reason", () => {
  const a = assign("esp32c3", { blocks: [{ part: "relay", count: 20 }] });
  assert.equal(a.ok, false);
  assert.match(a.reason, /GPIO/);
});

test("PWM parts only on PWM pins (32u4)", () => {
  const a = assign("atmega32u4", { blocks: [{ part: "servo", count: 2 }] });
  assert.ok(a.entries.every((e) => ["D3", "D5", "D6", "D9", "D10"].includes(e.pin)));
});

test("SPI parts share the bus and each gets its own CS", () => {
  const a = assign("rp2040", { blocks: [{ part: "microsd", count: 2 }] });
  const cs = a.entries.filter((e) => e.signal === "CS").map((e) => e.pin);
  assert.equal(new Set(cs).size, 2);
  assert.deepEqual([...new Set(a.entries.filter((e) => e.signal === "SCK").map((e) => e.pin))], ["GP18"]);
});

test("fix: GPIO shortage reason counts the pins left before plain GPIO", () => {
  const a = assign("esp32c3", { blocks: [{ part: "relay", count: 20 }] });
  assert.doesNotMatch(a.reason, /\b0 left/);
  assert.match(a.reason, /need 20, 11 left/);
});

test("fix: ESP32-C3 SPI does not use strap pin GPIO2", () => {
  const a = assign("esp32c3", { blocks: [{ part: "microsd", count: 1 }] });
  assert.ok(!a.entries.some((e) => e.pin === "GPIO2"));
});
