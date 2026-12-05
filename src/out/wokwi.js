// Wokwi diagram.json: nearest Wokwi board and parts, wired from the pin map.
// Paste it with firmware.ino into wokwi.com to run the real firmware on an emulated chip.
// Pin names follow docs.wokwi.com/parts; check them there when a part looks unwired.
import { MCUS, PARTS } from "../catalog.js";
import { arduinoPin } from "./firmware.js";

// Part signal / pad name -> Wokwi pin name, per Wokwi part type.
const PINS = {
  "wokwi-pushbutton": { SW: "1.l", COM: "2.l" },
  "wokwi-potentiometer": { WIPER: "SIG", OUT: "SIG", SIG: "SIG", VCC: "VCC", GND: "GND" },
  "wokwi-ky-040": { A: "CLK", B: "DT", S1: "SW", GND: "GND" },
  "wokwi-pir-motion-sensor": { OUT: "OUT", VCC: "VCC", GND: "GND" },
  "wokwi-hc-sr04": { TRIG: "TRIG", ECHO: "ECHO", VCC: "VCC", GND: "GND" },
  "wokwi-photoresistor-sensor": { SIG: "AO", VCC: "VCC", GND: "GND" },
  "wokwi-mpu6050": { SDA: "SDA", SCL: "SCL", VCC: "VCC", GND: "GND" },
  "board-ssd1306": { SDA: "SDA", SCL: "SCL", VCC: "VCC", GND: "GND" },
  "wokwi-led": { A: "A", K: "C" },
  "wokwi-neopixel": { DIN: "DIN", VCC: "VDD", GND: "VSS" },
  "wokwi-buzzer": { SIG: "1", GND: "2" },
  "wokwi-relay-module": { IN: "IN", VCC: "VCC", GND: "GND" },
  "wokwi-servo": { PWM: "PWM", VCC: "V+", GND: "GND" },
  "wokwi-microsd-card": { CS: "CS", SCK: "SCK", MOSI: "DI", MISO: "DO", VCC: "VCC", GND: "GND" },
};

const boardPin = (mcu, pin) => (mcu.id === "rp2040" ? pin : arduinoPin(pin));
const GND = { rp2040: "GND.1", esp32s3: "GND.1", esp32c3: "GND.1", atmega32u4: "GND.1" };

export function toWokwi(design) {
  const mcu = MCUS[design.mcu];
  const at = new Map(design.placement.items.map((i) => [i.ref, i]));
  const px = (mm) => Math.round(mm * 4);
  const parts = [];
  const connections = [];
  const missing = [];

  const board = { type: mcu.wokwi.type, id: "mcu", top: 0, left: 0, attrs: {} };
  parts.push(board);

  for (const p of design.parts.filter((x) => PARTS[x.part])) {
    const w = PARTS[p.part].wokwi;
    const pins = w && PINS[w.type];
    if (!pins) { missing.push(`${p.ref} (${PARTS[p.part].label})`); continue; }
    const pos = at.get(p.ref);
    const attrs = w.standIn ? { label: `${p.ref} stand-in for ${PARTS[p.part].label}` } : {};
    if (p.part === "rgb_strip") attrs.pixels = /×(\d+)/.exec(p.value)?.[1] ?? "1";
    parts.push({ type: w.type, id: p.ref, top: px(pos.y), left: px(pos.x), attrs });

    for (const e of design.assignment.entries.filter((x) => x.ref === p.ref)) {
      if (pins[e.signal]) connections.push([`mcu:${boardPin(mcu, e.pin)}`, `${p.ref}:${pins[e.signal]}`, "green", []]);
    }
    const cell = design.assignment.matrix?.cells.find((c) => c.ref === p.ref);
    if (cell) missing.push(`${p.ref} matrix wiring (row ${cell.row}, col ${cell.col})`);
    for (const pad of ["GND", "COM", "K"]) {
      if (pins[pad] && PARTS[p.part].pinout.includes(pad) && !cell) connections.push([`mcu:${GND[mcu.id]}`, `${p.ref}:${pins[pad]}`, "black", []]);
    }
  }
  if (mcu.wokwi.note) board.attrs.note = mcu.wokwi.note;
  if (missing.length) board.attrs.notSimulated = missing.join(", ");
  return { version: 1, author: "Pinwright", editor: "wokwi", parts, connections, dependencies: {} };
}
