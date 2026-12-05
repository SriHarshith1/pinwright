// Board evals: drive each board with inputs and check that separate sources agree.
// Sources: the netlist (copper), the pin map, the firmware text and the simulator.
// The checks trace the netlist by pads only (never by net names), and parse the firmware as text,
// so a bug in one writer does not hide itself. No LLM; deterministic.
import { MCUS, PARTS, SUPPORT } from "../src/catalog.js";
import { createSim } from "../public/sim-core.js";

const PASS_THROUGH = new Set(["resistor", "level_shifter"]); // parts a signal may cross on its way to the MCU
const ANALOG = new Set(["hall_key", "potentiometer", "soil_moisture", "light"]);
const TOGGLES = { pir: "OUT", led: "A", relay: "IN", buzzer: "SIG" };

export function checkBoard(design) {
  const out = [];
  const add = (check, ref, message) => out.push({ check, ref, message });
  const mcu = MCUS[design.mcu];
  const { assignment, spec } = design;

  // ---- netlist graph, by pads ----
  const partOf = new Map(design.parts.map((p) => [p.ref, p.part]));
  const defOf = (ref) => PARTS[partOf.get(ref)] ?? SUPPORT[partOf.get(ref)];
  const padNo = (ref, name) => String(defOf(ref).pinout.indexOf(name) + 1);
  const netAt = new Map();
  for (const n of design.nets) for (const x of n.nodes) netAt.set(`${x.ref}:${x.pad}`, n);
  const netOf = (ref, name) => netAt.get(`${ref}:${padNo(ref, name)}`);
  const pinAtPad = new Map(mcu.pins.map((p) => [String(p.pad), p]));
  const powerPads = new Set([...mcu.power.gnd, mcu.power.v3, mcu.power.vin].map(String));
  const isPower = (net) => net.nodes.some((x) => x.ref === "U1" && powerPads.has(String(x.pad)));
  const mcuPinsOn = (net) => (net?.nodes ?? []).filter((x) => x.ref === "U1").map((x) => pinAtPad.get(String(x.pad))?.name).filter(Boolean);
  const has = (net, ref, name) => Boolean(net?.nodes.some((x) => x.ref === ref && String(x.pad) === padNo(ref, name)));

  // MCU pins a part pad reaches, crossing at most two resistors or level shifters, never a power net.
  function reach(ref, padName) {
    const start = netOf(ref, padName);
    const pins = new Set();
    if (!start) return pins;
    const seen = new Set([start]);
    let frontier = [start];
    for (let depth = 0; depth <= 2 && frontier.length; depth++) {
      const next = [];
      for (const net of frontier) {
        for (const p of mcuPinsOn(net)) pins.add(p);
        for (const x of net.nodes) {
          if (!PASS_THROUGH.has(partOf.get(x.ref))) continue;
          for (const n2 of design.nets) if (!seen.has(n2) && !isPower(n2) && n2.nodes.some((y) => y.ref === x.ref)) { seen.add(n2); next.push(n2); }
        }
      }
      frontier = next;
    }
    return pins;
  }

  // ---- 1. wiring: every direct pin-map entry is real copper to a pin that can do the job ----
  const direct = assignment.entries.filter((e) => e.ref !== "MATRIX" && e.ref !== "MUX");
  for (const e of direct) {
    const pins = reach(e.ref, e.signal);
    if (!pins.has(e.pin)) add("wiring", e.ref, `${e.ref}.${e.signal} should reach ${e.pin}, but the copper reaches ${[...pins].join(", ") || "no MCU pin"}`);
    else if (pins.size > 1) add("wiring", e.ref, `${e.ref}.${e.signal} touches more than one MCU pin: ${[...pins].join(", ")}`);
    const caps = pinAtPad.get(String(mcu.pins.find((p) => p.name === e.pin)?.pad))?.caps ?? [];
    const busOk = (e.cap === "i2c" || e.cap === "spi") && Object.values(mcu[e.cap]).includes(e.pin);
    const need = e.cap === "cs" ? "gpio" : e.cap; // chip-select is a plain GPIO
    if (!busOk && !caps.includes(need)) add("wiring", e.ref, `${e.pin} cannot do ${e.cap} for ${e.ref}.${e.signal}`);
  }
  const inMatrix = new Set(assignment.matrix?.cells.map((c) => c.ref) ?? []);
  const inMux = new Set(assignment.mux?.channels.map((c) => c.ref) ?? []);
  for (const p of design.parts.filter((x) => PARTS[x.part])) {
    if (inMatrix.has(p.ref) || inMux.has(p.ref)) continue;
    for (const s of PARTS[p.part].signals) {
      if (!direct.some((e) => e.ref === p.ref && e.signal === s.name)) add("wiring", p.ref, `${p.ref}.${s.name} has no pin`);
    }
  }

  // ---- 2. matrix: switch on its column, diode from switch (anode) to its row (cathode) ----
  const m = assignment.matrix;
  const matrixPins = new Map(); // ref -> [col pin, row pin] from copper
  if (m) {
    const diodes = new Set();
    for (const c of m.cells) {
      const colPins = mcuPinsOn(netOf(c.ref, "SW"));
      const com = netOf(c.ref, "COM");
      const d = com?.nodes.find((x) => partOf.get(x.ref) === "diode");
      if (!colPins.includes(m.colPins[c.col])) add("matrix", c.ref, `${c.ref} should sit on column ${m.colPins[c.col]}, copper gives ${colPins.join(", ") || "none"}`);
      if (!d) { add("matrix", c.ref, `${c.ref} has no diode`); continue; }
      if (diodes.has(d.ref)) add("matrix", c.ref, `${d.ref} is shared by two keys (ghosting)`);
      diodes.add(d.ref);
      if (!has(com, d.ref, "A")) add("matrix", c.ref, `${d.ref} is turned the wrong way (the switch must meet the anode)`);
      const rowPins = mcuPinsOn(netOf(d.ref, "K"));
      if (!rowPins.includes(m.rowPins[c.row])) add("matrix", c.ref, `${c.ref} should reach row ${m.rowPins[c.row]}, copper gives ${rowPins.join(", ") || "none"}`);
      matrixPins.set(c.ref, [colPins[0], rowPins[0]]);
    }
  }

  // ---- 3. mux: key -> channel, SIG -> ADC pin, selects -> select pins ----
  const mx = assignment.mux;
  if (mx) {
    const muxes = design.parts.filter((p) => p.part === "mux").map((p) => p.ref);
    muxes.forEach((u, i) => {
      if (!mcuPinsOn(netOf(u, "SIG")).includes(mx.adcPins[i])) add("mux", u, `${u}.SIG should reach ${mx.adcPins[i]}`);
      for (let s = 0; s < 4; s++) if (!mcuPinsOn(netOf(u, `S${s}`)).includes(mx.selectPins[s])) add("mux", u, `${u}.S${s} should reach ${mx.selectPins[s]}`);
    });
    for (const c of mx.channels) if (!has(netOf(c.ref, "OUT"), muxes[c.mux], `C${c.ch}`)) add("mux", c.ref, `${c.ref} should reach ${muxes[c.mux]} C${c.ch}`);
  }

  // ---- 4. firmware text ----
  const fw = design.files?.firmware ?? "";
  const defines = new Map([...fw.matchAll(/^#define (\w+) (\w+)$/gm)].map((x) => [x[1], x[2]]));
  const reverseAlias = Object.fromEntries(Object.entries(mcu.adcAlias ?? {}).map(([d, a]) => [a, d]));
  const toPin = (v) => {
    if (reverseAlias[v]) return reverseAlias[v];
    if (/^A\d+$/.test(v)) return v;
    return { rp2040: "GP", esp32s3: "GPIO", esp32c3: "GPIO", atmega32u4: "D" }[mcu.id] + v;
  };
  const BUS = { SDA: "I2C_SDA", SCL: "I2C_SCL", SCK: "SPI_SCK", MOSI: "SPI_MOSI", MISO: "SPI_MISO" };
  for (const e of assignment.entries) {
    const name = (e.cap === "i2c" || e.cap === "spi") && BUS[e.signal] ? BUS[e.signal] : e.ref === "MATRIX" ? e.signal : e.ref === "MUX" ? `MUX_${e.signal}` : `${e.ref}_${e.signal}`;
    const v = defines.get(name);
    if (v == null) add("firmware", e.ref, `no #define for ${name}`);
    else if (toPin(v) !== e.pin) add("firmware", e.ref, `#define ${name} ${v} is ${toPin(v)}, the board uses ${e.pin}`);
  }
  const buttons = design.parts.filter((p) => p.part === "button").map((p) => p.ref);
  const keys = (/const uint8_t KEYS\[BUTTONS\] = \{ ([^}]*) \}/.exec(fw)?.[1] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (buttons.length) {
    if (keys.length !== buttons.length) add("firmware", "KEYS", `KEYS has ${keys.length} entries for ${buttons.length} buttons`);
    const dup = keys.filter((k, i) => keys.indexOf(k) !== i);
    if (dup.length) add("firmware", "KEYS", `keys used twice: ${[...new Set(dup)].join(", ")}`);
    // which button each pressed[i] reads, and through which pins
    const read = new Map();
    let lowRow = null;
    for (const line of fw.split("\n")) {
      const row = /digitalWrite\(ROW(\d+), LOW\)/.exec(line);
      if (row) lowRow = Number(row[1]);
      if (/digitalWrite\(ROW\d+, HIGH\)/.test(line) && !/pinMode/.test(line)) lowRow = null;
      const dm = /pressed\[(\d+)\] = !digitalRead\((\w+)_SW\);/.exec(line);
      if (dm) read.set(dm[2], { i: Number(dm[1]) });
      const mm = /pressed\[(\d+)\] = !digitalRead\(COL(\d+)\);\s*\/\/ (\w+)/.exec(line);
      if (mm) read.set(mm[3], { i: Number(mm[1]), row: lowRow, col: Number(mm[2]) });
    }
    buttons.forEach((ref, i) => {
      const r = read.get(ref);
      if (!r) return add("firmware", ref, `the firmware never reads ${ref}`);
      if (r.i !== i) add("firmware", ref, `${ref} is read into pressed[${r.i}], expected pressed[${i}]`);
      const cell = m?.cells.find((c) => c.ref === ref);
      if (cell && (r.row !== cell.row || r.col !== cell.col)) add("firmware", ref, `${ref} is scanned at row ${r.row} col ${r.col}, the board has row ${cell.row} col ${cell.col}`);
    });
  }
  for (const p of design.parts.filter((x) => ANALOG.has(x.part) && !inMux.has(x.ref))) {
    const sig = PARTS[p.part].signals[0].name;
    if (!fw.includes(`analogRead(${p.ref}_${sig})`)) add("firmware", p.ref, `the firmware never reads ${p.ref} with analogRead`);
  }
  for (const c of mx?.channels ?? []) if (!fw.includes(`readMux(MUX_SIG${c.mux}, ${c.ch})`)) add("firmware", c.ref, `the firmware never reads ${c.ref} through the mux`);
  if (spec.usbHid && buttons.length && !/Keyboard\.press\(/.test(fw)) add("firmware", "HID", "a USB HID board that never sends a key");

  // ---- 5. SOCD in the firmware ----
  const names = (/^\/\/ (SW\d+=\S+(?: SW\d+=\S+)*)$/m.exec(fw)?.[1] ?? "").split(" ").map((t) => t.split("=")[1]?.split(":")[0]);
  if (spec.socd !== "none") {
    if (names.slice(0, 4).join() !== "LEFT,DOWN,RIGHT,UP") add("socd", "names", `the first four buttons are ${names.slice(0, 4).join(", ")}, expected LEFT, DOWN, RIGHT, UP`);
    if (!/^\s*socd\(0, 2\);/m.test(fw) || !/^\s*socd\(1, 3\);/m.test(fw)) add("socd", "loop", "the loop does not clean both direction pairs");
    const rule = spec.socd === "neutral" ? /pressed\[a\] = pressed\[b\] = false;/ : /pressedAt\[a\] > pressedAt\[b\]/;
    if (!rule.test(fw)) add("socd", "rule", `the socd() function does not do ${spec.socd}`);
  } else if (/socd\(0, 2\)/.test(fw)) add("socd", "loop", "SOCD cleaning on a board that should not have it");

  // ---- 6. simulator: drive inputs, the pin that moves must be the pin the copper reaches ----
  let sim;
  try { sim = createSim(design); } catch (err) { add("sim", "init", `the simulator does not start: ${err.message}`); return out; }
  const snap = () => new Map(sim.pins().map((p) => [`${p.pin}|${p.ref}|${p.signal}`, p.value]));
  const moved = (before) => { const after = snap(); return [...after].filter(([k, v]) => before.get(k) !== v).map(([k]) => k.split("|")[0]); };
  const same = (a, b) => [...new Set(a)].sort().join() === [...new Set(b)].sort().join();

  for (const ref of buttons) {
    const want = m && inMatrix.has(ref) ? matrixPins.get(ref) ?? [] : [...reach(ref, "SW")];
    const before = snap();
    sim.press(ref, true);
    const got = moved(before);
    if (!same(got, want)) add("sim", ref, `pressing ${ref} moves ${got.join(", ") || "no pin"} in the simulator, the copper says ${want.join(", ")}`);
    if (spec.usbHid) {
      const h = sim.hid();
      if (h.buttons.length !== 1) add("sim", ref, `pressing ${ref} alone reports ${h.buttons.length} buttons`);
    }
    sim.press(ref, false);
  }
  if (spec.usbHid && buttons.length) {
    const seen = new Map();
    for (const ref of buttons) {
      sim.press(ref, true);
      const code = sim.hid().report[2];
      if (seen.has(code)) add("sim", ref, `${ref} and ${seen.get(code)} send the same HID key 0x${code.toString(16)}`);
      seen.set(code, ref);
      sim.press(ref, false);
    }
  }
  if (spec.usbHid && spec.socd !== "none" && buttons.length >= 4) {
    for (const [first, second] of [[0, 2], [2, 0], [1, 3], [3, 1]]) {
      sim.press(buttons[first], true); sim.press(buttons[second], true);
      const got = sim.hid().buttons;
      const want = spec.socd === "neutral" ? [] : [names[second]];
      if (!same(got, want)) add("sim", "socd", `${names[first]} then ${names[second]} reports [${got.join(", ")}], expected [${want.join(", ")}]`);
      sim.press(buttons[first], false); sim.press(buttons[second], false);
    }
  }

  const maxCount = 2 ** mcu.adcBits - 1;
  for (const p of design.parts.filter((x) => ANALOG.has(x.part))) {
    const { min, max } = PARTS[p.part].sim;
    const read = () => {
      if (!inMux.has(p.ref)) return Number(sim.pins().find((x) => x.ref === p.ref)?.value);
      const c = mx.channels.find((x) => x.ref === p.ref);
      const order = mx.channels.filter((x) => x.mux === c.mux);
      return Number(sim.pins().find((x) => x.ref === "MUX" && x.signal === `SIG${c.mux}`)?.value.split(" ")[order.indexOf(c)]);
    };
    const values = [0, 0.25, 0.5, 0.75, 1].map((f) => { sim.set(p.ref, min + f * (max - min)); return read(); });
    if (values.some((v, i) => Number.isNaN(v) || (i && v < values[i - 1]))) add("sim", p.ref, `${p.ref} sweep is not rising: ${values.join(" ")}`);
    else if (values[0] !== 0 || values.at(-1) !== maxCount) add("sim", p.ref, `${p.ref} sweep runs ${values[0]}..${values.at(-1)}, expected 0..${maxCount}`);
    if (!inMux.has(p.ref)) {
      const before = snap(); sim.set(p.ref, min);
      const got = moved(before), want = [...reach(p.ref, PARTS[p.part].signals[0].name)];
      if (got.length && !same(got, want)) add("sim", p.ref, `moving ${p.ref} moves ${got.join(", ")}, the copper says ${want.join(", ")}`);
    }
  }
  for (const p of design.parts.filter((x) => TOGGLES[x.part])) {
    const before = snap();
    sim.toggle(p.ref);
    const got = moved(before), want = [...reach(p.ref, TOGGLES[p.part])];
    if (!same(got, want)) add("sim", p.ref, `switching ${p.ref} moves ${got.join(", ") || "no pin"}, the copper says ${want.join(", ")}`);
    sim.toggle(p.ref);
  }
  for (const p of design.parts.filter((x) => x.part === "encoder")) {
    const ab = () => ["A", "B"].map((s) => sim.pins().find((x) => x.ref === p.ref && x.signal === s)?.value);
    const steps = [ab()];
    for (let i = 0; i < 4; i++) { sim.turn(p.ref, 1); steps.push(ab()); }
    const bad = steps.slice(1).some((s, i) => (s[0] !== steps[i][0]) + (s[1] !== steps[i][1]) !== 1);
    if (bad || steps[4].join() !== steps[0].join()) add("sim", p.ref, `${p.ref} is not a clean quadrature sequence: ${steps.map((s) => s.join("/")).join(" → ")}`);
  }
  return out;
}
