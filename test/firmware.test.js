import test from "node:test";
import assert from "node:assert/strict";
import { buildDesign } from "./helpers.js";
import { toArduino, arduinoPin, pinLabel } from "../src/out/firmware.js";
import { MCUS } from "../src/catalog.js";
import { toWokwi } from "../src/out/wokwi.js";
import { buttonNames } from "../src/names.js";

const CASES = [
  ["leverless controller with 4 macro buttons", "rp2040"],
  ["macropad with 12 keys and 2 knobs", "atmega32u4"],
  ["weather station with an oled screen", "esp32c3"],
  ["plant monitor that waters itself and sends a phone alert", "esp32s3"],
  ["motion alarm", "esp32c3"],
];

test("arduino pin names per core", () => {
  assert.equal(arduinoPin("GP26"), "26");
  assert.equal(arduinoPin("GPIO5"), "5");
  assert.equal(arduinoPin("D10"), "10");
  assert.equal(arduinoPin("A2"), "A2");
});

test("leverless buttons start with the four directions", () => {
  const d = buildDesign("leverless controller with 4 macro buttons", "rp2040");
  assert.deepEqual(buttonNames(d).slice(0, 5).map((b) => b.name), ["LEFT", "DOWN", "RIGHT", "UP", "B1"]);
});

for (const [text, mcu] of CASES) {
  test(`sketch covers every pin: ${text} on ${mcu}`, () => {
    const d = buildDesign(text, mcu);
    const ino = toArduino(d);
    assert.match(ino, /void setup\(\)/);
    assert.match(ino, /void loop\(\)/);
    for (const e of d.assignment.entries) {
      assert.match(ino, new RegExp(`#define \\w+ ${pinLabel(MCUS[mcu], e)}\\b`), `${e.ref}.${e.signal} on ${e.pin}`);
    }
    if (d.spec.usbHid) assert.match(ino, /Keyboard/);
    else assert.doesNotMatch(ino, /Keyboard/);
    assert.equal(/socd\(/.test(ino), d.spec.socd !== "none");
  });

  test(`wokwi diagram is consistent: ${text} on ${mcu}`, () => {
    const w = toWokwi(buildDesign(text, mcu));
    assert.equal(w.version, 1);
    const ids = new Set(w.parts.map((p) => p.id));
    assert.ok(ids.has("mcu"));
    for (const [a, b] of w.connections) {
      for (const end of [a, b]) assert.ok(ids.has(end.split(":")[0]), `connection end ${end}`);
    }
  });
}

test("parts without a Wokwi model are listed on the board part", () => {
  const w = toWokwi(buildDesign("weather station with an oled screen", "esp32c3"));
  const board = w.parts.find((p) => p.id === "mcu");
  assert.match(board.attrs.notSimulated, /U2/); // the BME280
});

test("matrix designs scan rows", () => {
  const d = buildDesign("keyboard", "rp2040");
  assert.ok(d.assignment.matrix);
  assert.match(toArduino(d), /ROW0/);
});

test("fix: Pro Micro analog pins use their A-channel names, and A0-A3 come first", async () => {
  const { designFor } = await import("../src/solver/index.js");
  const { normalizeSpec } = await import("../src/spec.js");
  const d = designFor(normalizeSpec({ blocks: [{ part: "potentiometer", count: 6 }] }), { id: "atmega32u4", label: "T", mcu: "atmega32u4" });
  const adc = d.assignment.entries.filter((e) => e.cap === "adc").map((e) => e.pin);
  assert.deepEqual(adc.slice(0, 4), ["A0", "A1", "A2", "A3"]);
  const ino = toArduino(d);
  assert.match(ino, /#define RV5_WIPER A6\b/); // D4 = A6
  assert.match(ino, /#define RV6_WIPER A7\b/); // D6 = A7
});

test("fix: SOCD tracks the newest press and cleans the vertical pair", () => {
  const ino = toArduino(buildDesign("leverless controller with 4 macro buttons", "rp2040"));
  assert.match(ino, /socd\(0, 2\)/);
  assert.match(ino, /socd\(1, 3\)/);
  assert.match(ino, /wasPressed/);
});

test("fix: 64 buttons get 64 different keys", () => {
  const d = buildDesign("keyboard with 64 keys", "rp2040");
  const keys = buttonNames(d).map((b) => b.key);
  assert.equal(keys.length, 64);
  assert.equal(new Set(keys.map(String)).size, 64);
});
