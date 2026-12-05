// The Spec: what the product needs, in catalog parts. Claude or the offline parser fills it; the solver reads it.
import { z } from "zod/v4";
import { PARTS } from "./catalog.js";

export const PART_IDS = Object.keys(PARTS);

export const SpecSchema = z.object({
  product: z.string(),
  blocks: z.array(z.object({ part: z.enum(PART_IDS), count: z.number().int(), purpose: z.string() })),
  power: z.enum(["usb", "battery"]),
  wireless: z.enum(["none", "wifi", "ble"]),
  usbHid: z.boolean(),
  socd: z.enum(["none", "neutral", "last_win"]),
  assumptions: z.array(z.string()),
  unsupported: z.array(z.string()),
});

const pick = (v, allowed, fallback) => (allowed.includes(v) ? v : fallback);

export function normalizeSpec(raw = {}) {
  const blocks = [];
  const capped = [];
  const unsupported = [...(Array.isArray(raw.unsupported) ? raw.unsupported.map(String) : [])];
  for (const b of Array.isArray(raw.blocks) ? raw.blocks : []) {
    if (!PARTS[b?.part]) {
      if (b?.part) unsupported.push(String(b.part));
      continue;
    }
    const asked = Math.max(1, Math.round(Number(b.count) || 1));
    const n = Math.min(64, asked);
    if (asked > 64) capped.push(`${PARTS[b.part].label}: you asked for ${asked}, the limit is 64 per part, so the board has 64.`);
    const same = blocks.find((x) => x.part === b.part);
    if (same) {
      same.count = Math.min(64, same.count + n);
      if (b.purpose) same.purpose = [same.purpose, b.purpose].filter(Boolean).join("; ");
    } else blocks.push({ part: b.part, count: n, purpose: String(b.purpose ?? "") });
  }
  const usbHid = Boolean(raw.usbHid);
  return {
    product: String(raw.product ?? "device").slice(0, 80) || "device",
    blocks,
    power: pick(raw.power, ["usb", "battery"], "usb"),
    wireless: pick(raw.wireless, ["none", "wifi", "ble"], "none"),
    usbHid,
    socd: usbHid ? pick(raw.socd, ["none", "neutral", "last_win"], "none") : "none",
    assumptions: [...new Set([...(Array.isArray(raw.assumptions) ? raw.assumptions.map(String) : []), ...capped])],
    unsupported: [...new Set(unsupported)],
  };
}

// ---------- offline parser ----------

const TEMPLATES = [
  { re: /\b(leverless|hit ?box|fight ?stick|arcade (controller|stick))\b/, product: "leverless controller", usbHid: true, socd: "neutral",
    blocks: [["button", 12, "4 directions (Left, Down, Right, Up) + 8 attack"]],
    note: "A leverless layout has 12 buttons: 4 directions and 8 attack buttons." },
  { re: /\b(macro ?pad|keypad|stream ?deck|numpad)\b/, product: "macropad", usbHid: true,
    blocks: [["button", 9, "keys"]], note: "A macropad has 9 keys unless you say otherwise." },
  { re: /\bkeyboard\b/, product: "keyboard", usbHid: true, blocks: [["button", 60, "keys"]], note: "A keyboard has 60 keys unless you say otherwise." },
  { re: /\bplant\b/, product: "plant monitor", blocks: [["soil_moisture", 1, "soil"], ["relay", 1, "water pump"]],
    note: "One soil probe and a relay for the water pump." },
  { re: /\bweather\b/, product: "weather station", blocks: [["temp_humidity", 1, "temperature and humidity"], ["light", 1, "daylight"]],
    note: "A BME280 for temperature and humidity and an LDR for light." },
  { re: /\balarm\b/, product: "alarm", blocks: [["pir", 1, "motion"], ["buzzer", 1, "siren"], ["led", 1, "armed indicator"]],
    note: "A PIR sensor, a buzzer and a status LED." },
];

const SYNONYMS = {
  button: /^(buttons?|keys?|switch(es)?|macros?)$/,
  hall_key: /^(hall|magnetic|analog)$/,
  encoder: /^(knobs?|encoders?|dials?)$/,
  potentiometer: /^(pots?|potentiometers?|faders?|sliders?)$/,
  pir: /^(pir|motion)$/,
  ultrasonic: /^(ultrasonic|distance|sonar|hc-sr04)$/,
  soil_moisture: /^(soil|moisture)$/,
  light: /^(ldr|light|brightness)$/,
  temp_humidity: /^(temperature|temp|humidity|bme280|thermometer)$/,
  imu: /^(imu|accelerometer|gyro|gyroscope|tilt|mpu-?6050)$/,
  oled: /^(oled|screen|display|lcd)$/,
  led: /^(leds?)$/,
  rgb_strip: /^(rgb|neopixels?|ws2812b?|underglow|strip)$/,
  buzzer: /^(buzzers?|beeper|siren|speaker)$/,
  relay: /^(relays?|pump|valve)$/,
  servo: /^(servos?)$/,
  microsd: /^(sd|microsd|logger|logging)$/,
};
const ADDITIVE = /^macros?$/;
const NUMBER_WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, sixteen: 16, twenty: 20 };
const asNumber = (w) => (/^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w]);

export function parseOffline(text) {
  const t = String(text).toLowerCase();
  const raw = { product: "device", blocks: [], usbHid: false, socd: "none", assumptions: [] };
  const counts = new Map();
  const purposes = new Map();

  for (const tpl of TEMPLATES) {
    if (!tpl.re.test(t)) continue;
    if (raw.product === "device") raw.product = tpl.product;
    if (tpl.usbHid) raw.usbHid = true;
    if (tpl.socd) raw.socd = tpl.socd;
    for (const [part, n, purpose] of tpl.blocks) {
      if (!counts.has(part)) { counts.set(part, n); purposes.set(part, purpose); }
    }
    raw.assumptions.push(tpl.note);
  }
  const fromTemplate = new Set(counts.keys());

  const words = t.split(/[^a-z0-9-]+/).filter(Boolean);
  let prevPart = null;
  words.forEach((w, i) => {
    let part = Object.keys(SYNONYMS).find((p) => SYNONYMS[p].test(w));
    const next = words[i + 1] ?? "";
    // Compound nouns name one part: "hall keys", "led strip", "led neopixel".
    if (part === "led" && SYNONYMS.rgb_strip.test(next)) part = "rgb_strip";
    if (part === "hall_key" && SYNONYMS.button.test(next)) words[i + 1] = "hall";
    if (!part) { prevPart = null; return; }
    if (part === prevPart) return; // "macro buttons", "oled screen": one mention
    prevPart = part;
    const n = [words[i - 1], words[i - 2]].map((x) => x && asNumber(x)).find((x) => x);
    if (n && ADDITIVE.test(w)) counts.set(part, (counts.get(part) ?? 0) + n);
    else if (n) counts.set(part, n);
    else if (!counts.has(part)) counts.set(part, 1);
    if (ADDITIVE.test(w)) purposes.set(part, [purposes.get(part), `${n ?? 1} macro`].filter(Boolean).join(" + "));
  });

  raw.blocks = [...counts].map(([part, count]) => ({ part, count, purpose: purposes.get(part) ?? "" }));
  if (/\b(bluetooth|ble|wireless)\b/.test(t)) raw.wireless = "ble";
  if (/\b(wi-?fi|phone|alerts?|app|internet|online|cloud|notify|notification)\b/.test(t)) raw.wireless = "wifi";
  if (/\bbattery\b/.test(t)) {
    raw.power = "battery";
    counts.has("battery") || raw.blocks.push({ part: "battery", count: 1, purpose: "power" });
  }
  if (fromTemplate.size === 0 && raw.product === "device" && raw.blocks.length) raw.product = "custom device";
  return normalizeSpec(raw);
}
