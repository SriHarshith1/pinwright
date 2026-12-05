// Deterministic layout: MCU top-left, key grid to its right on 19.05 mm pitch, then rows of other parts and supports.
import { footprint } from "../footprints.js";

const MARGIN = 5;
const KEY = 19.05;
const GAP = 2.54;
const GRID_PARTS = new Set(["button", "hall_key", "encoder"]);
const SUPPORT_PARTS = new Set(["diode", "resistor", "mux", "level_shifter"]);
const ceil1 = (v) => Math.ceil(v * 10 - 1e-9) / 10;
const r3 = (v) => Math.round(v * 1000) / 1000;

export function place(parts) {
  const items = [];
  const size = (p) => footprint(p.footprint);
  const [mcu, ...rest] = parts;
  const mf = size(mcu);
  items.push({ ref: mcu.ref, x: r3(MARGIN + mf.w / 2), y: r3(MARGIN + mf.h / 2), rot: 0 });

  const x0 = MARGIN + mf.w + 5;
  const grid = rest.filter((p) => GRID_PARTS.has(p.part));
  const cols = grid.length ? Math.min(8, Math.ceil(Math.sqrt(grid.length * 1.5))) : 0;
  grid.forEach((p, i) => {
    items.push({ ref: p.ref, x: r3(x0 + KEY / 2 + (i % cols) * KEY), y: r3(MARGIN + KEY / 2 + Math.floor(i / cols) * KEY), rot: 0 });
  });
  const gridRows = cols ? Math.ceil(grid.length / cols) : 0;
  const maxX = Math.max(x0 + cols * KEY, x0 + 120);

  // Flow rows: other inputs and outputs, then the support parts on their own rows.
  let y = MARGIN + gridRows * KEY + (gridRows ? 4 : 0);
  const flow = (list) => {
    let x = x0, rowH = 0;
    for (const p of list) {
      const f = size(p);
      if (x > x0 && x + f.w > maxX) { y += rowH + GAP * 2; x = x0; rowH = 0; }
      items.push({ ref: p.ref, x: r3(x + f.w / 2), y: r3(y + f.h / 2), rot: 0 });
      x += f.w + GAP;
      rowH = Math.max(rowH, f.h);
    }
    if (list.length) y += rowH + GAP * 2;
  };
  flow(rest.filter((p) => !GRID_PARTS.has(p.part) && !SUPPORT_PARTS.has(p.part)));
  flow(rest.filter((p) => SUPPORT_PARTS.has(p.part)));

  let right = 0, bottom = 0;
  const byRef = new Map(parts.map((p) => [p.ref, p]));
  items.forEach((it) => {
    const f = size(byRef.get(it.ref));
    right = Math.max(right, it.x + f.w / 2);
    bottom = Math.max(bottom, it.y + f.h / 2);
  });
  return { items, board: { w: ceil1(right + MARGIN), h: ceil1(bottom + MARGIN) } };
}
