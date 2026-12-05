import test from "node:test";
import assert from "node:assert/strict";
import { footprint } from "../src/footprints.js";
import { PARTS, MCUS, SUPPORT } from "../src/catalog.js";

const adcCount = (id) => MCUS[id].pins.filter((p) => p.caps.includes("adc")).length;

test("pico footprint has 40 pads on a 2.54 pitch", () => {
  const f = footprint("module_pico");
  assert.equal(f.pads.length, 40);
  assert.equal(Math.round((f.pads[1].y - f.pads[0].y) * 100) / 100, 2.54);
});

test("mx switch pads match KiCad SW_Cherry_MX", () => {
  const p = footprint("mx_switch").pads.filter((x) => x.num !== "");
  assert.deepEqual([p[0].x, p[0].y, p[1].x, p[1].y], [-3.81, -2.54, 2.54, -5.08]);
});

test("generic header resolves any size", () => {
  assert.equal(footprint("header_1x7").pads.length, 7);
  assert.equal(footprint("header_2x5").pads.length, 10);
});

test("unknown footprint throws", () => assert.throws(() => footprint("nope")));

test("rp2040 ADC pins", () => {
  const adc = MCUS.rp2040.pins.filter((p) => p.caps.includes("adc"));
  assert.deepEqual(adc.map((p) => [p.name, p.pad]), [["GP26", 31], ["GP27", 32], ["GP28", 34]]);
});

test("ADC counts per spec", () => {
  assert.equal(adcCount("esp32c3"), 5);
  assert.equal(adcCount("atmega32u4"), 9);
  assert.equal(adcCount("esp32s3"), 9); // GPIO1-10 minus strap pin GPIO3
});

test("every MCU pin pad exists on its footprint and no pad is used twice", () => {
  for (const m of Object.values(MCUS)) {
    const pads = new Set(footprint(m.footprint).pads.map((p) => Number(p.num)));
    const used = [...m.pins.map((p) => p.pad), ...m.power.gnd, m.power.v3, m.power.vin];
    for (const pad of used) assert.ok(pads.has(pad), `${m.id} pad ${pad}`);
    assert.equal(new Set(used).size, used.length, `${m.id} duplicate pad`);
    for (const name of [m.i2c.sda, m.i2c.scl, m.spi.sck, m.spi.mosi, m.spi.miso]) {
      assert.ok(m.pins.some((p) => p.name === name), `${m.id} bus pin ${name}`);
    }
  }
});

test("every part pinout covers its signals and has a footprint", () => {
  for (const p of [...Object.values(PARTS), ...Object.values(SUPPORT)]) {
    for (const s of p.signals) assert.ok(p.pinout.includes(s.name), `${p.id}.${s.name}`);
    assert.ok(footprint(p.footprint).pads.filter((x) => x.num !== "").length >= p.pinout.length, p.id);
  }
});

test("all 18 spec parts exist", () => assert.equal(Object.keys(PARTS).length, 18));
