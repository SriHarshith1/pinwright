import test from "node:test";
import assert from "node:assert/strict";
import { scoreSpec, repeatedQuestions } from "../evals/score.js";

const spec = (o = {}) => ({ product: "x", blocks: [{ part: "button", count: 16 }], power: "usb", wireless: "none", usbHid: true, socd: "neutral", assumptions: [], unsupported: [], ...o });
const expect = { blocks: { button: 16 }, power: "usb", wireless: "none", usbHid: true, socd: "neutral" };

test("an exact spec passes every field", () => {
  const s = scoreSpec(expect, spec());
  assert.equal(s.pass, true);
  assert.equal(s.score, 1);
});

test("a wrong count and a wrong field are named", () => {
  const s = scoreSpec(expect, spec({ blocks: [{ part: "button", count: 12 }], wireless: "ble" }));
  assert.equal(s.pass, false);
  assert.deepEqual(s.misses.sort(), ["button: want 16, got 12", "wireless: want none, got ble"].sort());
});

test("an extra part fails unless the case allows it", () => {
  const extra = spec({ blocks: [{ part: "button", count: 16 }, { part: "led", count: 1 }] });
  assert.match(scoreSpec(expect, extra).misses.join(), /extra parts: led/);
  assert.equal(scoreSpec({ ...expect, optional: ["led"] }, extra).pass, true);
});

test("a count range is accepted", () => {
  assert.equal(scoreSpec({ ...expect, blocks: { button: [14, 16] } }, spec({ blocks: [{ part: "button", count: 14 }] })).pass, true);
});

test("unsupported names match by substring and fields left out are not scored", () => {
  const s = scoreSpec({ blocks: { button: 16 }, unsupported: ["gps"] }, spec({ unsupported: ["GPS module"], wireless: "wifi" }));
  assert.equal(s.pass, true);
});

test("near-identical questions count as repeats", () => {
  assert.equal(repeatedQuestions(["How many buttons do you want?", "How is it powered?", "How many buttons do you want in total?"]), 1);
});

test("questions that share only filler words are not repeats", () => {
  assert.equal(repeatedQuestions(["Should the controller have a status LED?", "Should the controller have a small OLED screen to show status or the active profile?"]), 0);
});
