// Electrical and fit checks. Every check returns one result, passed ones too, with a plain reason.
import { PARTS } from "../catalog.js";

const BASE_MA = 50;
const LIMIT_MA = { usb: 500, battery: 1000 };
const hex = (n) => `0x${n.toString(16).toUpperCase()}`;

export function runChecks(mcu, spec, instances, assignment, parts) {
  const out = [];
  const add = (id, level, message) => out.push({ id, level, message });

  // pins
  const solo = assignment.entries.filter((e) => e.cap !== "i2c" && e.cap !== "spi").map((e) => e.pin);
  if (new Set(solo).size !== solo.length) add("pins", "fail", "A pin is used twice.");
  else add("pins", "pass", `Uses ${assignment.used} of ${mcu.pins.length} free pins on the ${mcu.module}.`);

  // adc
  const capsOf = new Map(mcu.pins.map((p) => [p.name, p.caps]));
  const wrong = assignment.entries.filter((e) => e.cap === "adc" && !capsOf.get(e.pin)?.includes("adc"));
  const analog = assignment.entries.filter((e) => e.cap === "adc").length;
  add("adc", wrong.length ? "fail" : "pass",
    wrong.length ? `${wrong.map((e) => e.ref).join(", ")} on pins without ADC.` : `${analog} analog input${analog === 1 ? "" : "s"} on ADC pins.`);

  // i2c-address
  const i2cGroups = new Map();
  for (const i of instances) if (PARTS[i.part].i2cAddrs) i2cGroups.set(i.part, (i2cGroups.get(i.part) ?? 0) + 1);
  const clashes = [...i2cGroups].filter(([part, n]) => n > PARTS[part].i2cAddrs.length);
  if (clashes.length) {
    add("i2c-address", "fail", clashes.map(([part, n]) =>
      `${n} × ${PARTS[part].label} share ${PARTS[part].i2cAddrs.length} addresses (${PARTS[part].i2cAddrs.map(hex).join(", ")}).`).join(" "));
  } else if (i2cGroups.size) {
    add("i2c-address", "pass", [...i2cGroups].map(([part, n]) =>
      `${PARTS[part].label}: ${PARTS[part].i2cAddrs.slice(0, n).map(hex).join(", ")}`).join("; "));
  } else add("i2c-address", "pass", "No I²C parts.");

  // current
  const total = BASE_MA + instances.reduce((s, i) => s + PARTS[i.part].currentMa * (i.units ?? 1), 0);
  const limit = LIMIT_MA[spec.power];
  const source = spec.power === "battery" ? "the battery" : "USB";
  add("current", total > limit ? "fail" : "pass",
    `${total} mA worst case of ${limit} mA from ${source}.${total > limit ? " Lower the LED count or brightness, or add a separate supply." : ""}`);

  // voltage
  const fixes = [];
  if (mcu.logicV < 5) {
    if (parts.some((p) => p.part === "level_shifter")) fixes.push("WS2812 data needs 5 V logic: a 74AHCT125 level shifter is added.");
    if (instances.some((i) => i.part === "ultrasonic")) fixes.push("HC-SR04 ECHO is 5 V: a 1k/2k divider is added.");
  }
  add("voltage", fixes.length ? "warn" : "pass", fixes.length ? fixes.join(" ") : `All signals match ${mcu.logicV} V logic.`);

  // no-parts
  add("no-parts", instances.length ? "pass" : "warn",
    instances.length ? `${instances.length} part${instances.length === 1 ? "" : "s"} on the board.` : "The spec has no parts yet: only the MCU is on the board.");

  return out;
}
