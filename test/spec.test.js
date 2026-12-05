import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSpec, parseOffline, SpecSchema, PART_IDS } from "../src/spec.js";

const count = (s, part) => s.blocks.find((b) => b.part === part)?.count ?? 0;

test("clamps counts and moves unknown parts", () => {
  const s = normalizeSpec({ blocks: [{ part: "button", count: 0 }, { part: "led", count: 500 }, { part: "gps", count: 1 }] });
  assert.deepEqual(s.blocks.map((b) => b.count), [1, 64]);
  assert.deepEqual(s.unsupported, ["gps"]);
  assert.equal(s.power, "usb");
  assert.equal(s.wireless, "none");
  assert.equal(s.socd, "none");
});

test("merges blocks of the same part", () => {
  const s = normalizeSpec({ blocks: [{ part: "button", count: 12 }, { part: "button", count: 4 }] });
  assert.deepEqual(s.blocks.map((b) => [b.part, b.count]), [["button", 16]]);
});

test("normalized spec passes the schema", () => {
  assert.doesNotThrow(() => SpecSchema.parse(normalizeSpec({})));
  assert.equal(PART_IDS.length, 18);
});

test("leverless + macros", () => {
  const s = parseOffline("leverless controller with 4 macro buttons");
  assert.equal(count(s, "button"), 16);
  assert.equal(s.usbHid, true);
  assert.equal(s.socd, "neutral");
  assert.ok(s.assumptions.length > 0);
});

test("plant monitor with phone alert", () => {
  const s = parseOffline("plant monitor that waters itself and sends a phone alert");
  assert.ok(count(s, "soil_moisture") >= 1);
  assert.equal(count(s, "relay"), 1);
  assert.equal(s.wireless, "wifi");
});

test("motion alarm", () => {
  const s = parseOffline("motion alarm");
  assert.ok(count(s, "pir") && count(s, "buzzer"));
});

test("weather station with oled", () => {
  const s = parseOffline("weather station with an oled screen");
  assert.ok(count(s, "temp_humidity") && count(s, "oled"));
});

test("macropad 12 keys 2 knobs", () => {
  const s = parseOffline("macropad with 12 keys and 2 knobs");
  assert.equal(count(s, "button"), 12);
  assert.equal(count(s, "encoder"), 2);
  assert.equal(s.usbHid, true);
});

test("number words count", () => assert.equal(count(parseOffline("a box with three leds"), "led"), 3));

test("nonsense gives zero blocks", () => assert.equal(parseOffline("asdf").blocks.length, 0));

test("battery", () => assert.equal(parseOffline("battery powered motion alarm").power, "battery"));

test("bluetooth", () => assert.equal(parseOffline("bluetooth macropad").wireless, "ble"));

test("fix: the 64 cap is reported as an assumption", () => {
  const s = normalizeSpec({ blocks: [{ part: "rgb_strip", count: 144 }] });
  assert.equal(s.blocks[0].count, 64);
  assert.ok(s.assumptions.some((a) => /144/.test(a) && /64/.test(a)));
});

test("fix: 'hall keys' is one part, not hall keys plus buttons", () => {
  const s = parseOffline("40 hall keys with wifi");
  assert.equal(count(s, "hall_key"), 40);
  assert.equal(count(s, "button"), 0);
});

test("fix: 'led neopixel strip' is one strip, not LEDs plus a strip", () => {
  const s = parseOffline("30 led neopixel strip");
  assert.equal(count(s, "rgb_strip"), 30);
  assert.equal(count(s, "led"), 0);
});
