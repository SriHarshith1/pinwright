import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { normalizeSpec, parseOffline } from "../src/spec.js";
import { solve } from "../src/solver/index.js";
import { parse } from "../src/out/sexpr.js";
import { MCUS } from "../src/catalog.js";

const GOLDEN = [
  "leverless controller with 4 macro buttons",
  "plant monitor that waters itself and sends a phone alert",
  "motion alarm",
  "weather station with an oled screen",
  "macropad with 12 keys and 2 knobs",
];

test("leverless + 4 macros: USB HID chips only", () => {
  const r = solve(parseOffline(GOLDEN[0]));
  assert.ok(r.designs.length >= 2);
  assert.ok(r.designs.every((d) => MCUS[d.mcu].usbHid));
});

test("plant monitor wants wifi: every variant has a radio", () => {
  const r = solve(parseOffline(GOLDEN[1]));
  assert.ok(r.designs.length >= 1);
  assert.ok(r.designs.every((d) => MCUS[d.mcu].radio.includes("wifi")));
});

test("a wireless variant is offered only when the spec has no wireless", () => {
  assert.ok(solve(parseOffline("motion alarm")).designs.some((d) => d.label.includes("Wireless")));
  assert.ok(!solve(parseOffline(GOLDEN[1])).designs.some((d) => d.label.includes("Wireless")));
});

test("variants are unique by MCU and labels merge", () => {
  for (const text of GOLDEN) {
    const ds = solve(parseOffline(text)).designs;
    assert.equal(new Set(ds.map((d) => d.mcu)).size, ds.length, text);
    for (const d of ds) assert.match(d.label, /^(Best fit|Budget|Wireless)( · (Best fit|Budget|Wireless))*$/);
  }
});

for (const text of GOLDEN) {
  test(`golden: ${text}`, () => {
    const r = solve(parseOffline(text));
    assert.equal(r.unmet, null);
    for (const d of r.designs) {
      assert.equal(parse(d.files.kicadPcb)[0], "kicad_pcb");
      assert.equal(parse(d.files.netlist)[0], "export");
      assert.match(d.files.firmware, /void loop/);
      assert.equal(d.files.wokwi.version, 1);
      assert.ok(d.checks.length === 6);
      assert.ok(!d.checks.some((c) => c.level === "fail"), JSON.stringify(d.checks));
    }
  });
}

test("no MCU fits → no designs and a reason", () => {
  const r = solve(normalizeSpec({ blocks: [{ part: "hall_key", count: 64 }, { part: "relay", count: 30 }], wireless: "wifi", usbHid: true }));
  assert.equal(r.designs.length, 0);
  assert.match(r.unmet, /ESP32-S3/);
});

test("zero blocks → MCU-only designs with a no-parts warning", () => {
  const r = solve(parseOffline("asdf"));
  assert.ok(r.designs.length >= 1);
  for (const d of r.designs) {
    assert.equal(d.parts.length, 1);
    assert.equal(d.checks.find((c) => c.id === "no-parts").level, "warn");
  }
});

test("cost = MCU + parts + supports", () => {
  const d = solve(normalizeSpec({ blocks: [{ part: "led", count: 2 }] })).designs.find((x) => x.mcu === "rp2040");
  // Pico 4 + 2 LEDs 0.1 + 2 resistors 0.02
  assert.equal(d.cost, 4.24);
  assert.deepEqual(d.bom.map((b) => [b.part, b.qty]), [["rp2040", 1], ["led", 2], ["resistor", 2]]);
});

test("only one MCU fits → one design and a note that says why", () => {
  const r = solve(normalizeSpec({ blocks: [{ part: "button", count: 8 }], usbHid: true, wireless: "wifi" }));
  assert.equal(r.designs.length, 1);
  assert.equal(r.designs[0].mcu, "esp32s3");
  assert.match(r.note, /ESP32-S3/);
});

test("cli prints one line per variant", () => {
  const out = execFileSync("node", ["cli.js", "motion alarm"], { cwd: new URL("..", import.meta.url), encoding: "utf8" });
  assert.ok(out.trim().split("\n").length >= 2);
  assert.match(out, /\$/);
});
