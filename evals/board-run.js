// Board evals over many boards: the 20 chat-eval devices, the offline templates and random specs.
// No LLM. Every design (every variant) goes through checkBoard.
//
//   node evals/board-run.js [--random 300] [--seed 1] [--verbose]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { solve } from "../src/solver/index.js";
import { normalizeSpec, parseOffline } from "../src/spec.js";
import { checkBoard } from "./board.js";

const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };
const RANDOM = Number(arg("random", 300));
let seed = Number(arg("seed", 1));
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (xs) => xs[Math.floor(rand() * xs.length)];
const int = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

const specs = [];
const cases = JSON.parse(await readFile(new URL("./cases.json", import.meta.url), "utf8"));
for (const c of cases) {
  const e = c.expect;
  specs.push({ source: `case:${c.id}`, spec: normalizeSpec({
    product: c.id, blocks: Object.entries(e.blocks).map(([part, n]) => ({ part, count: Array.isArray(n) ? n[0] : n, purpose: "" })),
    power: e.power ?? "usb", wireless: e.wireless ?? "none", usbHid: e.usbHid ?? false, socd: e.socd ?? "none", assumptions: [], unsupported: [] }) });
}
for (const t of ["leverless controller", "leverless with 8 macro buttons and an oled", "macropad", "60 percent keyboard", "plant monitor",
  "weather station", "motion alarm", "macropad with 20 hall keys", "led strip with 60 leds and a knob", "2 servos and 2 potentiometers"]) {
  specs.push({ source: `text:${t}`, spec: parseOffline(t) });
}
const SMALL = ["hall_key", "encoder", "potentiometer", "pir", "ultrasonic", "soil_moisture", "light", "temp_humidity", "imu", "oled", "led", "buzzer", "relay", "servo", "microsd"];
for (let i = 0; i < RANDOM; i++) {
  const blocks = [];
  const usbHid = rand() < 0.4;
  if (usbHid || rand() < 0.3) blocks.push({ part: "button", count: int(1, 64), purpose: "" });
  for (let k = int(usbHid ? 0 : 1, 3); k > 0; k--) blocks.push({ part: pick(SMALL), count: int(1, 4), purpose: "" });
  if (rand() < 0.2) blocks.push({ part: "rgb_strip", count: int(1, 60), purpose: "" });
  const buttons = blocks.find((b) => b.part === "button")?.count ?? 0;
  specs.push({ source: `random:${i}`, spec: normalizeSpec({
    product: `random ${i}`, blocks, power: pick(["usb", "battery"]), wireless: pick(["none", "wifi", "ble"]), usbHid,
    socd: usbHid && buttons >= 4 ? pick(["none", "neutral", "last_win"]) : "none", assumptions: [], unsupported: [] }) });
}

const rows = [];
let boards = 0, clean = 0, unmet = 0;
const byCheck = {};
for (const { source, spec } of specs) {
  const r = solve(spec);
  if (!r.designs.length) { unmet++; rows.push({ source, unmet: r.unmet }); continue; }
  for (const d of r.designs) {
    boards++;
    let findings;
    try { findings = checkBoard(d); } catch (err) { findings = [{ check: "crash", ref: "-", message: err.stack.split("\n").slice(0, 2).join(" ") }]; }
    if (!findings.length) clean++;
    for (const f of findings) byCheck[f.check] = (byCheck[f.check] ?? 0) + 1;
    if (findings.length) rows.push({ source, board: `${d.label} (${d.mcu})`, findings, spec });
  }
}

const failing = rows.filter((r) => r.findings);
const md = [
  "# Pinwright board eval", "",
  `${specs.length} specs (${cases.length} cases, 10 templates, ${RANDOM} random, seed ${arg("seed", 1)}). No LLM.`, "",
  "| Metric | Value |", "|---|---|",
  `| Boards checked | ${boards} |`, `| Clean boards | ${clean} (${boards ? Math.round((clean / boards) * 100) : 0}%) |`,
  `| Specs no chip fits | ${unmet} |`, `| Findings by check | ${Object.entries(byCheck).map(([k, v]) => `${k} ${v}`).join(", ") || "none"} |`, "",
  ...(failing.length ? ["| Spec | Board | First findings |", "|---|---|---|",
    ...failing.slice(0, 40).map((r) => `| ${r.source} | ${r.board} | ${r.findings.slice(0, 3).map((f) => `${f.check}: ${f.message}`).join("<br>")} |`)] : ["Every board passed every check."]),
  "",
].join("\n");

const dir = new URL("./results/", import.meta.url);
await mkdir(dir, { recursive: true });
const name = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-board`;
await writeFile(new URL(`${name}.json`, dir), JSON.stringify({ boards, clean, unmet, byCheck, failing }, null, 2));
await writeFile(new URL(`${name}.md`, dir), md);
console.log(md.split("\n").slice(0, 12).join("\n"));
if (process.argv.includes("--verbose")) for (const r of failing.slice(0, 15)) console.log(r.source, r.board, r.findings.slice(0, 3).map((f) => f.message));
console.log(`\nSaved evals/results/${name}.md`);
process.exitCode = failing.length ? 1 : 0;
