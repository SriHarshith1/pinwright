// Pin-level simulator state, no DOM. It shows what the MCU reads and drives at each pin.
// It does not run firmware and does not model analog circuits.
import { MCUS, PARTS } from "../src/catalog.js";
import { buttonNames } from "../src/names.js";

const HID_CODE = (ch) => (/[a-z]/.test(ch) ? 0x04 + ch.charCodeAt(0) - 97 : ch === "0" ? 0x27 : 0x1e + Number(ch) - 1);
const hex = (n) => `0x${n.toString(16).toUpperCase()}`;
const QUAD = [["LOW", "LOW"], ["HIGH", "LOW"], ["HIGH", "HIGH"], ["LOW", "HIGH"]];

export function createSim(design) {
  const mcu = MCUS[design.mcu];
  const maxCount = 2 ** mcu.adcBits - 1;
  const parts = design.parts.filter((p) => PARTS[p.part]);
  const partOf = new Map(parts.map((p) => [p.ref, p.part]));
  const state = new Map(parts.map((p) => {
    const sim = PARTS[p.part].sim;
    const value = p.part === "hall_key" ? 0 : p.part === "servo" ? 90 : sim.min != null ? (sim.min + sim.max) / 2 : 0;
    return [p.ref, { pressed: false, toggled: false, value, pos: 0 }];
  }));
  const order = []; // press order, for SOCD last-win
  const names = buttonNames(design);
  const i2cIndex = new Map();
  for (const p of parts) if (PARTS[p.part].i2cAddrs) i2cIndex.set(p.ref, parts.filter((x) => x.part === p.part).indexOf(p));

  const counts = (ref) => {
    const sim = PARTS[partOf.get(ref)].sim;
    const frac = (state.get(ref).value - sim.min) / (sim.max - sim.min);
    return Math.round(Math.min(1, Math.max(0, frac)) * maxCount);
  };

  function valueOf(e) {
    const m = design.assignment.matrix;
    if (e.ref === "MATRIX") {
      const [, kind, n] = /^(ROW|COL)(\d+)$/.exec(e.signal);
      const hit = m.cells.some((c) => state.get(c.ref).pressed && (kind === "ROW" ? c.row : c.col) === Number(n));
      return hit ? "LOW (scan)" : "HIGH";
    }
    if (e.ref === "MUX") {
      if (e.signal.startsWith("S")) return "select";
      const chans = design.assignment.mux.channels.filter((c) => `SIG${c.mux}` === e.signal);
      return chans.map((c) => counts(c.ref)).join(" ");
    }
    const st = state.get(e.ref);
    const part = partOf.get(e.ref);
    switch (part) {
      case "button": return st.pressed ? "LOW" : "HIGH";
      case "hall_key": case "potentiometer": case "soil_moisture": case "light": return String(counts(e.ref));
      case "pir": return st.toggled ? "HIGH" : "LOW";
      case "ultrasonic": return e.signal === "TRIG" ? "10 µs pulse" : `${Math.round(st.value * 58)} µs echo`;
      case "encoder": {
        if (e.signal === "S1") return st.pressed ? "LOW" : "HIGH";
        const q = QUAD[((st.pos % 4) + 4) % 4];
        return e.signal === "A" ? q[0] : q[1];
      }
      case "temp_humidity": case "imu": case "oled": {
        if (e.signal === "SCL") return "clock";
        const addr = hex(PARTS[part].i2cAddrs[i2cIndex.get(e.ref)] ?? PARTS[part].i2cAddrs[0]);
        if (part === "temp_humidity") return `${st.value.toFixed(1)} °C @${addr}`;
        if (part === "imu") return `${Math.round(st.value)}° tilt @${addr}`;
        return `display @${addr}`;
      }
      case "led": return st.toggled ? "HIGH" : "LOW";
      case "relay": return st.toggled ? "ON" : "OFF";
      case "buzzer": return st.toggled ? "PWM 2 kHz" : "0%";
      case "servo": return `${Math.round(st.value)}° (${Math.round(1000 + (st.value / 180) * 1000)} µs)`;
      case "rgb_strip": return st.toggled ? "data" : "idle";
      case "microsd": return e.signal === "CS" ? (st.toggled ? "LOW (active)" : "HIGH (idle)") : "SPI";
      default: return "";
    }
  }

  return {
    press(ref, down) {
      state.get(ref).pressed = down;
      const i = order.indexOf(ref);
      if (i >= 0) order.splice(i, 1);
      if (down) order.push(ref);
    },
    set(ref, value) { state.get(ref).value = Number(value); },
    toggle(ref) { state.get(ref).toggled = !state.get(ref).toggled; },
    turn(ref, step) { state.get(ref).pos += step; },
    get(ref) { return state.get(ref); },
    pins() { return design.assignment.entries.map((e) => ({ pin: e.pin, ref: e.ref, signal: e.signal, value: valueOf(e) })); },
    active() {
      const on = new Set();
      for (const [ref, st] of state) {
        if (st.pressed || st.toggled || (partOf.get(ref) === "hall_key" && st.value > 0.5)) on.add(ref);
      }
      return on;
    },
    hid() {
      if (!design.spec.usbHid) return null;
      let down = names.filter((b) => state.get(b.ref).pressed);
      if (design.spec.socd !== "none") {
        const left = down.find((b) => b.name === "LEFT"), right = down.find((b) => b.name === "RIGHT");
        if (left && right) {
          const keep = design.spec.socd === "last_win" ? (order.indexOf(left.ref) > order.indexOf(right.ref) ? left : right) : null;
          down = down.filter((b) => (b !== left && b !== right) || b === keep);
        }
      }
      const keys = down.slice(0, 6).map((b) => HID_CODE(b.key));
      return { buttons: down.map((b) => b.name), report: [0, 0, ...keys, ...Array(6 - keys.length).fill(0)] };
    },
  };
}
