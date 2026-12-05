// Greedy pin assignment. Scarce resources go first: buses, ADC, PWM, plain GPIO, then buttons (direct or matrix).
import { PARTS } from "../catalog.js";

const MUX_CHANNELS = 16;

export function assignPins(mcu, spec, instances) {
  const free = [...mcu.pins];
  const entries = [];
  const fail = (reason) => ({ ok: false, reason });
  const has = (p, cap) => p.caps.includes(cap);
  const takeName = (name) => {
    const i = free.findIndex((p) => p.name === name);
    return i < 0 ? null : free.splice(i, 1)[0];
  };
  // Prefer pins without ADC so ADC pins stay available.
  const take = (cap) => {
    const ok = free.filter((p) => has(p, cap));
    const pin = cap === "adc"
      ? ok.find((p) => mcu.adcFirst?.includes(p.name)) ?? ok[0]
      : ok.find((p) => !has(p, "adc")) ?? ok[0];
    if (pin) free.splice(free.indexOf(pin), 1);
    return pin ?? null;
  };
  const add = (ref, signal, pin, cap) => entries.push({ ref, signal, pin: pin.name, pad: pin.pad, cap });

  const signalsOf = (inst) => PARTS[inst.part].signals.map((s) => ({ ...s, inst }));
  const all = instances.flatMap(signalsOf);
  const buttons = instances.filter((i) => i.part === "button");
  const halls = instances.filter((i) => i.part === "hall_key");
  const capCount = (cap) => all.filter((s) => s.cap === cap && s.inst.part !== "button").length;
  const gpioNeed = capCount("gpio") + capCount("cs") + capCount("pwm") + buttons.length;
  let gpioLeft = mcu.pins.length;
  const noGpio = () => fail(`not enough GPIO (need ${gpioNeed}, ${gpioLeft} left after buses and analog)`);

  // 1. Buses: reserve the MCU's default pins once, share them across parts.
  const bus = {};
  for (const [kind, names] of [["i2c", ["sda", "scl"]], ["spi", ["sck", "mosi", "miso"]]]) {
    if (!all.some((s) => s.cap === kind)) continue;
    for (const n of names) {
      const pin = takeName(mcu[kind][n]);
      if (!pin) return fail(`${kind.toUpperCase()} pin ${mcu[kind][n]} is not free`);
      bus[n.toUpperCase()] = pin;
    }
  }
  for (const s of all.filter((x) => x.cap === "i2c" || x.cap === "spi")) add(s.inst.ref, s.name, bus[s.name], s.cap);

  // 2. ADC: analog parts first, Hall keys direct when they fit, otherwise all Hall keys on muxes.
  const analog = all.filter((s) => s.cap === "adc" && s.inst.part !== "hall_key");
  const adcFree = () => free.filter((p) => has(p, "adc")).length;
  const adcHave = adcFree();
  for (const s of analog) {
    const pin = take("adc");
    if (!pin) return fail(`not enough ADC pins (need ${analog.length + halls.length}, have ${adcHave})`);
    add(s.inst.ref, s.name, pin, "adc");
  }
  let mux = null;
  if (halls.length && halls.length <= adcFree()) {
    for (const h of halls) add(h.ref, "OUT", take("adc"), "adc");
  } else if (halls.length) {
    const count = Math.ceil(halls.length / MUX_CHANNELS);
    if (adcFree() < count) return fail(`not enough ADC pins for ${count} analog mux (have ${adcFree()})`);
    const adcPins = [];
    for (let m = 0; m < count; m++) {
      const pin = take("adc");
      adcPins.push(pin.name);
      add("MUX", `SIG${m}`, pin, "adc");
    }
    const selectPins = [];
    for (let s = 0; s < 4; s++) {
      const pin = take("gpio");
      if (!pin) return noGpio();
      selectPins.push(pin.name);
      add("MUX", `S${s}`, pin, "gpio");
    }
    const channels = halls.map((h, i) => ({ ref: h.ref, mux: Math.floor(i / MUX_CHANNELS), ch: i % MUX_CHANNELS }));
    mux = { count, selectPins, adcPins, channels };
  }

  gpioLeft = free.length;
  // 3. PWM, then 4. plain GPIO and chip selects.
  for (const cap of ["pwm", "gpio", "cs"]) {
    for (const s of all.filter((x) => x.cap === cap && x.inst.part !== "button")) {
      const pin = take(cap === "pwm" ? "pwm" : "gpio");
      if (!pin) return cap === "pwm" ? fail(`not enough PWM pins (need ${capCount("pwm")})`) : noGpio();
      add(s.inst.ref, s.name, pin, cap === "cs" ? "cs" : "gpio");
    }
  }

  // 5. Buttons: direct when they fit, otherwise a diode matrix.
  let matrix = null;
  if (buttons.length && buttons.length <= free.length) {
    for (const b of buttons) add(b.ref, "SW", take("gpio"), "gpio");
  } else if (buttons.length) {
    const rows = Math.ceil(Math.sqrt(buttons.length));
    const cols = Math.ceil(buttons.length / rows);
    if (rows + cols > free.length) return noGpio();
    const rowPins = [], colPins = [];
    for (let r = 0; r < rows; r++) { const p = take("gpio"); rowPins.push(p.name); add("MATRIX", `ROW${r}`, p, "gpio"); }
    for (let c = 0; c < cols; c++) { const p = take("gpio"); colPins.push(p.name); add("MATRIX", `COL${c}`, p, "gpio"); }
    const cells = buttons.map((b, i) => ({ ref: b.ref, row: Math.floor(i / cols), col: i % cols }));
    matrix = { rows, cols, rowPins, colPins, cells };
  }

  return { ok: true, entries, used: new Set(entries.map((e) => e.pin)).size, matrix, mux };
}
