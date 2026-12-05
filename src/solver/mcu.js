// Which MCUs can build this spec, and which of them become the Best fit / Budget / Wireless variants.
import { MCUS } from "../catalog.js";
import { expandParts } from "./needs.js";
import { assignPins } from "./pins.js";

export function evaluate(spec) {
  const instances = expandParts(spec);
  return Object.values(MCUS).map((mcu) => {
    if (spec.wireless !== "none" && !mcu.radio.includes(spec.wireless)) {
      return { mcu, ok: false, reason: `no ${spec.wireless === "wifi" ? "Wi-Fi" : "Bluetooth"}`, hard: true };
    }
    if (spec.usbHid && !mcu.usbHid) return { mcu, ok: false, reason: "no USB HID", hard: true };
    const a = assignPins(mcu, spec, instances);
    return a.ok ? { mcu, ok: true, assignment: a, spare: mcu.pins.length - a.used } : { mcu, ok: false, reason: a.reason };
  });
}

export function pickVariants(spec) {
  const fits = evaluate(spec).filter((e) => e.ok);
  if (!fits.length) return [];
  const roles = [];
  const best = [...fits].sort((a, b) => b.spare - a.spare || a.mcu.cost - b.mcu.cost)[0];
  roles.push(["Best fit", best.mcu.id]);
  roles.push(["Budget", [...fits].sort((a, b) => a.mcu.cost - b.mcu.cost)[0].mcu.id]);
  if (spec.wireless === "none") {
    const radio = evaluate({ ...spec, wireless: "ble" }).filter((e) => e.ok).sort((a, b) => a.mcu.cost - b.mcu.cost)[0];
    if (radio) roles.push(["Wireless", radio.mcu.id]);
  }
  const byMcu = new Map();
  for (const [label, id] of roles) byMcu.set(id, [...(byMcu.get(id) ?? []), label]);
  return [...byMcu].map(([id, labels]) => ({ id, label: labels.join(" · "), mcu: id }));
}
