import test from "node:test";
import assert from "node:assert/strict";
import { checkBoard } from "../evals/board.js";
import { solve } from "../src/solver/index.js";
import { parseOffline } from "../src/spec.js";

const designs = (text) => solve(parseOffline(text)).designs;
const clone = (d) => structuredClone(d);
const kinds = (findings) => [...new Set(findings.map((f) => f.check))].sort();

for (const text of ["leverless controller with 4 macro buttons", "a 60 percent keyboard", "macropad with 20 hall keys and a knob",
  "plant monitor with 3 soil sensors and a relay", "parking sensor with an ultrasonic sensor and a 10 led strip", "battery motion alarm with a buzzer and an led", "temperature logger with an sd card and an oled"]) {
  test(`clean boards pass every check: ${text}`, () => {
    for (const d of designs(text)) assert.deepEqual(checkBoard(d), [], `${d.label} ${d.mcu}`);
  });
}

test("a button wired to the wrong MCU pad is caught", () => {
  const d = clone(designs("leverless controller")[0]);
  const a = d.nets.find((n) => n.nodes.some((x) => x.ref === "SW1"));
  const b = d.nets.find((n) => n.nodes.some((x) => x.ref === "SW2") && n !== a);
  const sw1 = a.nodes.find((x) => x.ref === "SW1"), sw2 = b.nodes.find((x) => x.ref === "SW2");
  a.nodes[a.nodes.indexOf(sw1)] = sw2; b.nodes[b.nodes.indexOf(sw2)] = sw1;
  assert.ok(kinds(checkBoard(d)).includes("wiring"));
});

test("a matrix diode turned the wrong way is caught", () => {
  const d = clone(designs("a 60 percent keyboard")[0]);
  for (const n of d.nets) for (const x of n.nodes) if (x.ref === "D1") x.pad = x.pad === "1" ? "2" : "1";
  assert.ok(kinds(checkBoard(d)).includes("matrix"));
});

test("two buttons with the same key are caught", () => {
  const d = clone(designs("macropad with 9 keys")[0]);
  d.files.firmware = d.files.firmware.replace(/const uint8_t KEYS\[BUTTONS\] = \{ (0x[0-9a-f]+), (0x[0-9a-f]+)/, "const uint8_t KEYS[BUTTONS] = { $1, $1");
  assert.ok(kinds(checkBoard(d)).includes("firmware"));
});

test("firmware without SOCD on a leverless is caught", () => {
  const d = clone(designs("leverless controller")[0]);
  d.files.firmware = d.files.firmware.replace(/\s*socd\(0, 2\);.*\n/, "\n");
  assert.ok(kinds(checkBoard(d)).includes("socd"));
});

test("a pin map that disagrees with the netlist is caught by the simulator check", () => {
  const d = clone(designs("leverless controller")[0]);
  const e = d.assignment.entries.find((x) => x.ref === "SW1");
  const spare = d.assignment.entries.find((x) => x.ref === "SW2");
  [e.pin, spare.pin] = [spare.pin, e.pin];
  assert.ok(kinds(checkBoard(d)).includes("sim"));
});
