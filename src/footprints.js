// Footprint geometry in millimetres, KiCad axes (x right, y down), origin at the footprint centre.
// Pad numbers are strings; mounting holes have num "".

const PITCH = 2.54;
const round = (v) => Math.round(v * 1000) / 1000;
const pad = (num, x, y, shape = "oval", size = 1.7, drill = 1.0) =>
  ({ num: String(num), x: round(x), y: round(y), w: size, h: size, shape, drill });

// Single or double row pin header, pins along x, pad 1 square.
function header(rows, n) {
  const pads = [];
  const x0 = -((n - 1) * PITCH) / 2;
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < n; i++) {
      const num = r * n + i + 1;
      const y = rows === 1 ? 0 : (r - 0.5) * PITCH;
      pads.push(pad(num, x0 + i * PITCH, y, num === 1 ? "rect" : "oval"));
    }
  }
  return { w: round(n * PITCH), h: round(rows * PITCH), pads };
}

// Dual-row module (dev board) with DIP numbering: pads 1..n down the left side, n+1..2n up the right side.
function module(n, rowSpacing, w, h) {
  const pads = [];
  const y0 = -((n - 1) * PITCH) / 2;
  for (let i = 0; i < n; i++) pads.push(pad(i + 1, -rowSpacing / 2, y0 + i * PITCH, i === 0 ? "rect" : "oval"));
  for (let i = 0; i < n; i++) pads.push(pad(n + i + 1, rowSpacing / 2, y0 + (n - 1 - i) * PITCH));
  return { w, h, pads };
}

const TWO_PIN = (gap, w, h, firstRect = false) => ({
  w, h,
  pads: [pad(1, -gap / 2, 0, firstRect ? "rect" : "circle", 1.8, 0.9), pad(2, gap / 2, 0, "circle", 1.8, 0.9)],
});

const TABLE = {
  // Raspberry Pi Pico datasheet: 21 x 51 mm, header rows 17.78 mm apart.
  module_pico: module(20, 17.78, 21, 51),
  // ESP32-S3-DevKitC-1 (Espressif user guide): ~25.4 x 62.7 mm board, 2 x 22 headers, rows 22.86 mm apart (verify against drawing).
  module_esp32s3_devkitc: module(22, 22.86, 25.4, 62.7),
  // ESP32-C3 SuperMini (common clone drawing): 18 x 22.5 mm, 2 x 8 headers, rows 15.24 mm apart.
  module_esp32c3_supermini: module(8, 15.24, 18, 22.5),
  // SparkFun Pro Micro: 18 x 33 mm, 2 x 12 headers, rows 15.24 mm (0.6 in) apart.
  module_promicro: module(12, 15.24, 18, 33),
  // KiCad SW_Cherry_MX_PCB: pads relative to the switch centre.
  mx_switch: {
    w: 14, h: 14,
    pads: [
      pad(1, -3.81, -2.54, "circle", 2.2, 1.5),
      pad(2, 2.54, -5.08, "circle", 2.2, 1.5),
      { num: "", x: 0, y: 0, w: 4, h: 4, shape: "circle", drill: 4.0 },
      { num: "", x: -5.08, y: 0, w: 1.7, h: 1.7, shape: "circle", drill: 1.7 },
      { num: "", x: 5.08, y: 0, w: 1.7, h: 1.7, shape: "circle", drill: 1.7 },
    ],
  },
  // Alps EC11 rotary encoder with push switch: pinout A, C, B, S1, S2.
  ec11: {
    w: 12, h: 16,
    pads: [pad(1, -2.5, 7, "rect", 1.8), pad(2, 0, 7, "circle", 1.8), pad(3, 2.5, 7, "circle", 1.8),
      pad(4, -2.5, -7, "circle", 1.8), pad(5, 2.5, -7, "circle", 1.8)],
  },
  led_5mm: TWO_PIN(2.54, 6, 6, true),
  buzzer_12mm: TWO_PIN(7.6, 12, 12, true),
  diode_do35: TWO_PIN(7.62, 10, 2.5, true), // pad 1 square = cathode
  r_axial: TWO_PIN(10.16, 12.5, 2.5),
};

export function footprint(id) {
  if (TABLE[id]) return TABLE[id];
  const m = /^header_([12])x(\d+)$/.exec(id);
  if (m) return (TABLE[id] = header(Number(m[1]), Number(m[2])));
  throw new Error(`Unknown footprint "${id}"`);
}
