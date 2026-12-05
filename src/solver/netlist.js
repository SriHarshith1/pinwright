// Parts + pin assignment -> board parts and nets. Adds the support parts the circuit needs:
// matrix diodes, LED resistors, I2C pull-ups, an echo divider, a level shifter, analog muxes.
import { PARTS, SUPPORT } from "../catalog.js";
import { refAllocator } from "./needs.js";

const GROUND_PADS = new Set(["GND", "B-", "OUT-"]);
const BUS_NET = { SDA: "I2C_SDA", SCL: "I2C_SCL", SCK: "SPI_SCK", MOSI: "SPI_MOSI", MISO: "SPI_MISO" };

export function logicNet(mcu) {
  return mcu.logicV === 5 ? "5V" : "3V3";
}

export function buildNetlist(mcu, spec, instances, assignment) {
  const parts = [{ ref: "U1", part: mcu.id, value: mcu.module, footprint: mcu.footprint }];
  const nets = new Map();
  const connect = (name, ref, pad) => {
    if (!nets.has(name)) nets.set(name, []);
    nets.get(name).push({ ref, pad: String(pad) });
  };
  const padOf = (def, name) => def.pinout.indexOf(name) + 1;
  const newRef = refAllocator(["U1", ...instances.map((i) => i.ref)]);
  const addSupport = (id, value) => {
    const def = SUPPORT[id];
    const ref = newRef(def.refPrefix);
    parts.push({ ref, part: id, value: value ?? def.value, footprint: def.footprint });
    return { ref, pad: (name) => padOf(def, name) };
  };
  const resistor = (value, netA, netB) => {
    const r = addSupport("resistor", value);
    connect(netA, r.ref, 1);
    connect(netB, r.ref, 2);
  };
  const logic = logicNet(mcu);
  const low3v3 = mcu.logicV < 5;

  // MCU side: one net per used pin, plus power.
  const pinNet = new Map();
  for (const e of assignment.entries) {
    const name = BUS_NET[e.signal] && (e.cap === "i2c" || e.cap === "spi") ? BUS_NET[e.signal]
      : e.ref === "MATRIX" ? e.signal
      : e.ref === "MUX" ? `MUX_${e.signal}`
      : `${e.ref}_${e.signal}`;
    if (!pinNet.has(e.pin)) { pinNet.set(e.pin, name); connect(name, "U1", e.pad); }
  }
  for (const pad of mcu.power.gnd) connect("GND", "U1", pad);
  connect(logic, "U1", mcu.power.v3);
  connect("VIN", "U1", mcu.power.vin);
  const signalNet = (ref, signal) => pinNet.get(assignment.entries.find((e) => e.ref === ref && e.signal === signal).pin);

  const cellOf = new Map((assignment.matrix?.cells ?? []).map((c) => [c.ref, c]));
  const muxOf = new Map((assignment.mux?.channels ?? []).map((c) => [c.ref, c]));
  const muxRefs = [];
  for (let m = 0; m < (assignment.mux?.count ?? 0); m++) {
    const u = addSupport("mux");
    muxRefs.push(u);
    connect(`MUX_SIG${m}`, u.ref, u.pad("SIG"));
    for (let s = 0; s < 4; s++) connect(`MUX_S${s}`, u.ref, u.pad(`S${s}`));
    connect("GND", u.ref, u.pad("EN"));
    connect("GND", u.ref, u.pad("GND"));
    connect(logic, u.ref, u.pad("VCC"));
  }

  for (const inst of instances) {
    const def = PARTS[inst.part];
    parts.push({ ref: inst.ref, part: inst.part, value: inst.units ? `${def.label} ×${inst.units}` : def.label, footprint: def.footprint });
    const pad = (name) => padOf(def, name);
    const vcc = def.volts === 5 && mcu.logicV < 5 ? "VIN" : logic; // on a 5 V board, VCC is 5 V; RAW is only the regulator input

    if (inst.part === "button") {
      const cell = cellOf.get(inst.ref);
      if (cell) {
        const d = addSupport("diode");
        connect(`COL${cell.col}`, inst.ref, pad("SW"));
        connect(`${inst.ref}_D`, inst.ref, pad("COM"));
        connect(`${inst.ref}_D`, d.ref, d.pad("A"));
        connect(`ROW${cell.row}`, d.ref, d.pad("K"));
      } else {
        connect(signalNet(inst.ref, "SW"), inst.ref, pad("SW"));
        connect("GND", inst.ref, pad("COM"));
      }
      continue;
    }
    if (inst.part === "hall_key" && muxOf.has(inst.ref)) {
      const { mux, ch } = muxOf.get(inst.ref);
      connect(`${inst.ref}_OUT`, inst.ref, pad("OUT"));
      connect(`${inst.ref}_OUT`, muxRefs[mux].ref, muxRefs[mux].pad(`C${ch}`));
      connect(vcc, inst.ref, pad("VCC"));
      connect("GND", inst.ref, pad("GND"));
      continue;
    }

    for (const name of def.pinout) {
      const signal = def.signals.find((s) => s.name === name);
      if (signal) {
        const net = signalNet(inst.ref, name);
        if (inst.part === "led") {
          resistor("330", net, `${inst.ref}_LED`);
          connect(`${inst.ref}_LED`, inst.ref, pad(name));
        } else if (inst.part === "ultrasonic" && name === "ECHO" && low3v3) {
          connect(`${inst.ref}_ECHO5V`, inst.ref, pad(name));
          resistor("1k", `${inst.ref}_ECHO5V`, net);
          resistor("2k", net, "GND");
        } else if (inst.part === "rgb_strip" && low3v3) {
          const u = addSupport("level_shifter");
          connect(logic, u.ref, u.pad("LV"));
          connect("VIN", u.ref, u.pad("HV"));
          connect("GND", u.ref, u.pad("GND"));
          connect(net, u.ref, u.pad("IN"));
          connect(`${inst.ref}_DIN5V`, u.ref, u.pad("OUT"));
          connect(`${inst.ref}_DIN5V`, inst.ref, pad(name));
        } else {
          connect(net, inst.ref, pad(name));
        }
      } else if (name === "VCC") connect(vcc, inst.ref, pad(name));
      else if (name === "OUT+") connect("VIN", inst.ref, pad(name));
      else if (GROUND_PADS.has(name) || (inst.part === "led" && name === "K") || (inst.part === "encoder" && (name === "C" || name === "S2"))) {
        connect("GND", inst.ref, pad(name));
      }
      // B+ is left open: it is wired to the cell, not to the board.
    }
  }

  if (instances.some((i) => PARTS[i.part].signals.some((s) => s.cap === "i2c"))) {
    resistor("4.7k", "I2C_SDA", logic);
    resistor("4.7k", "I2C_SCL", logic);
  }

  // A rail nothing else uses would be a one-pad net: leave it out.
  return { parts, nets: [...nets].filter(([, nodes]) => nodes.length > 1).map(([name, nodes]) => ({ name, nodes })) };
}
