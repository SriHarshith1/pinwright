// Builds index.html and architecture.svg: Pinwright's tech flowchart.
// Run: node docs/architecture/build.mjs
import { writeFileSync } from "node:fs";

const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const out = [];
const box = (x, y, w, h, c = 4) => `M${x + c},${y}H${x + w - c}V${y + c}H${x + w}V${y + h - c}H${x + w - c}V${y + h}H${x + c}V${y + h - c}H${x}V${y + c}H${x + c}Z`;

// lines: first line bold title, rest plain. "**a** b" marks a bold lead in a line.
function text(x, y, lines, { anchor = "middle", size = 15, lh = 20.4 } = {}) {
  lines.forEach((ln, i) => {
    const m = ln.match(/^\*\*(.+?)\*\*(.*)$/);
    const body = i === 0 && !m ? `<tspan class="b">${esc(ln)}</tspan>` : m ? `<tspan class="b">${esc(m[1])}</tspan>${esc(m[2])}` : esc(ln);
    out.push(`<text x="${x}" y="${(y + i * lh).toFixed(1)}" font-size="${size}" text-anchor="${anchor}">${body}</text>`);
  });
}
function node(kind, x, y, w, h, lines, opts = {}) {
  out.push(`<path class="n ${kind}" d="${box(x, y, w, h)}"/>`);
  const size = opts.size ?? 15, lh = size * 1.36;
  const top = y + h / 2 - ((lines.length - 1) * lh) / 2 + size * 0.35;
  text(opts.anchor === "start" ? x + 12 : x + w / 2, top, lines, { size, lh, anchor: opts.anchor ?? "middle" });
}
function loop(x, y, w, h, title) {
  out.push(`<path class="loop" d="${box(x, y, w, h)}"/>`);
  text(x + 14, y + 26, [title], { anchor: "start" });
}
// Pixel diamond like Tappy's: stepped edges.
function diamond(kind, cx, cy, hw, hh, label) {
  const steps = 11, pts = [];
  const sx = hw / steps, sy = hh / steps;
  for (let i = 0; i < steps; i++) pts.push([cx + i * sx, cy - hh + i * sy], [cx + (i + 1) * sx, cy - hh + i * sy]);
  for (let i = 0; i < steps; i++) pts.push([cx + hw - i * sx, cy + i * sy], [cx + hw - (i + 1) * sx, cy + i * sy]);
  for (let i = 0; i < steps; i++) pts.push([cx - i * sx, cy + hh - i * sy], [cx - (i + 1) * sx, cy + hh - i * sy]);
  for (let i = 0; i < steps; i++) pts.push([cx - hw + i * sx, cy - i * sy], [cx - hw + (i + 1) * sx, cy - i * sy]);
  out.push(`<path class="n ${kind}" d="M${pts.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join("L")}Z"/>`);
  text(cx, cy + 5, [label]);
}
// Edge from a list of points; arrowhead at the end unless head = false.
function edge(pts, { dash = false, head = true } = {}) {
  const p = pts.slice();
  const [x2, y2] = p.at(-1), [x1, y1] = p.at(-2);
  const dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1);
  if (head) p[p.length - 1] = [x2 - dx * 8, y2 - dy * 8];
  out.push(`<path class="edge${dash ? " dash" : ""}" d="M${p.map(([a, b]) => `${a},${b}`).join("L")}"/>`);
  if (!head) return;
  const h = dy ? `M${x2},${y2}L${x2 - 5},${y2 - dy * 9}L${x2 + 5},${y2 - dy * 9}Z` : `M${x2},${y2}L${x2 - dx * 9},${y2 - 5}L${x2 - dx * 9},${y2 + 5}Z`;
  out.push(`<path class="head" d="${h}"/>`);
}
const label = (x, y, s, anchor = "start", cls = "lbl") => out.push(`<text class="${cls}" x="${x}" y="${y}" font-size="13" text-anchor="${anchor}">${esc(s)}</text>`);

// 1. Request
node("ask", 455, 0, 250, 62, ["Describe a device", "“a plant monitor that waters itself”"], { size: 14 });
edge([[580, 62], [580, 102]]);
node("code", 395, 102, 370, 62, ["Node server (node:http, no framework)", "POST /api/chat · POST /api/solve · GET /api/llm"], { size: 14 });
node("code", 830, 92, 300, 82, ["Model picker (in the page)", "Provider and model: localStorage", "API key: sessionStorage, per request"], { size: 14 });
edge([[830, 133], [765, 133]], { dash: true });

// 2. Agent
edge([[580, 164], [580, 204]]);
node("code", 380, 204, 400, 82, ["Chat agent (agent.js)", "System prompt + part catalog + chat so far", "Reply must match a Zod schema: ask or spec"], { size: 14 });
edge([[580, 286], [580, 310]]);
diamond("code", 580, 360, 120, 50, "Model reachable?");
edge([[460, 360], [290, 360]]);
label(375, 351, "no", "middle");
node("code", 30, 318, 260, 84, ["Offline parser (spec.js)", "Keyword rules make the spec", "The page shows an offline badge"], { size: 14 });
edge([[580, 410], [580, 450]]);
label(590, 434, "yes");

// 3. LLM layer
loop(290, 450, 580, 150, "LLM layer (llm.js): one prompt and schema for all");
node("model", 306, 488, 268, 100, ["Claude Agent SDK", "Haiku by default", "Claude Code login or API key", "outputFormat: json_schema"], { size: 14 });
node("model", 586, 488, 268, 100, ["OpenAI-compatible API", "OpenAI, Gemini, OpenRouter,", "Ollama or any URL", "response_format: json_schema"], { size: 14 });

// 4. Spec complete?
edge([[580, 600], [580, 620]]);
diamond("code", 580, 670, 120, 50, "Spec complete?");
edge([[700, 670], [830, 670]]);
label(765, 661, "no", "middle");
node("ask", 830, 628, 300, 84, ["Ask you with answer chips", "Pick a chip or type an answer", "Max 10 questions, or “Design it now”"], { size: 14 });
edge([[980, 628], [980, 245], [780, 245]]);
label(990, 400, "your answer");
edge([[580, 720], [580, 770]]);
label(590, 750, "yes");
node("code", 380, 770, 400, 82, ["Spec (spec.js)", "Catalog parts + counts, power, wireless,", "USB HID, SOCD · 18 part types"], { size: 14 });
edge([[160, 402], [160, 811], [380, 811]]);
label(170, 600, "spec");

// 5. Solver
edge([[580, 852], [580, 900]]);
loop(20, 900, 1100, 172, "Solver (src/solver, plain JS, no model): runs once per board variant");
const sol = [
  ["Expand parts", "One instance per part", "KiCad refs: SW1, J2, U1"],
  ["Pick MCUs", "RP2040, ESP32-S3,", "ESP32-C3, ATmega32U4", "→ Best fit, Budget, Wireless"],
  ["Assign pins", "Greedy: buses, ADC, PWM,", "GPIO, then buttons", "(direct or matrix)"],
  ["Build netlist", "Adds diodes, resistors,", "I2C pull-ups, level", "shifter, analog mux"],
  ["Place + check", "Keys on a 19.05 mm grid", "Electrical and fit checks,", "each with a reason"],
];
sol.forEach((l, i) => {
  const x = 34 + i * 218;
  node("code", x, 944, 204, 112, l, { size: 14 });
  if (i < sol.length - 1) edge([[x + 204, 1000], [x + 218, 1000]]);
});

// 6. Files
edge([[580, 1072], [580, 1092]], { head: false });
edge([[140, 1092], [990, 1092]], { head: false });
const files = [
  ["KiCad 8 files", ".kicad_pcb: parts placed,", "nets on pads (ratsnest)", ".net netlist · not routed"],
  ["Arduino firmware", "Templates, no model", "Every pin from the solver", "HID keys, SOCD, sensors"],
  ["Wokwi diagram.json", "Paste it with the sketch", "into wokwi.com to run it"],
  ["BOM and cost", "Parts, counts, prices", "Example: ESP32-C3, $9.12"],
];
files.forEach((l, i) => {
  const x = 25 + i * 280, cx = x + 125;
  edge([[cx, 1092], [cx, 1112]]);
  node("free", x, 1112, 250, 100, l, { size: 14 });
  edge([[cx, 1212], [cx, 1232]], { head: false });
});
edge([[150, 1232], [990, 1232]], { head: false });
edge([[580, 1232], [580, 1262]]);

// 7. Page + edit loop
node("code", 330, 1262, 500, 100, ["The page shows each variant", "Board view (SVG) + pin-level simulator (sim-core.js)", "Press a key: see pins go LOW and the HID report", "Download the files, or change it in chat"], { size: 14 });
edge([[330, 1312], [8, 1312], [8, 230], [380, 230]], { dash: true });
label(170, 1303, "edit: “add an OLED”", "middle");

// 8. Evals
edge([[580, 1362], [580, 1402]], { dash: true });
label(590, 1386, "checked by");
loop(20, 1402, 1100, 152, "Evals: npm run eval (chat) · npm run eval:board (boards)");
node("model", 36, 1442, 528, 100, ["Chat evals (20 cases: Sonnet 14/20 exact, Haiku 13/20)", "A second model plays the person from a persona", "Scores the spec fields, compares with the offline parser,", "counts repeated questions"], { size: 14 });
node("code", 576, 1442, 528, 100, ["Board evals (no model)", "Netlist traced pad to pad + firmware text + simulator", "stimulus per part type: all three must agree", "Mutation tests plant bugs · 3,109 boards, 0 findings"], { size: 14 });

const svg = `<svg class="flow" viewBox="0 -6 1140 1566" role="img" aria-labelledby="t d">
<title id="t">How Pinwright works, with its tech stack</title>
<desc id="d">Flowchart. A device description goes to a Node server. The chat agent builds a prompt and calls a model through the LLM layer: the Claude Agent SDK or any OpenAI-compatible API, with a JSON schema. If no model answers, an offline parser makes the spec. Until the spec is complete, the agent asks questions with answer chips. The spec goes to a plain JavaScript solver that expands parts, picks microcontrollers, assigns pins, builds the netlist, places parts and runs checks, once per variant. Each variant gives KiCad 8 files, Arduino firmware, a Wokwi file and a bill of materials. The page shows a board view and a pin-level simulator. Chat and board evals check the system.</desc>
${out.join("\n")}
</svg>`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pinwright: how it works</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Chakra+Petch:wght@600&display=swap" rel="stylesheet">
<style>
:root { --paper:#fbfaff; --model:#e2d6ff; --line:#cfc3f2; --ink:#2b2140; --muted:#5d5575; --peach:#ffe0d9; --mint:#d6f1e2; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--paper); color: var(--ink); font-family: "Atkinson Hyperlegible", system-ui, sans-serif; }
main { max-width: 1180px; margin: 0 auto; padding: 2.5rem 1.25rem 4rem; }
h1 { font-family: "Chakra Petch", sans-serif; font-weight: 600; font-size: 2rem; margin: 0 0 .25rem; }
p.sub { margin: 0 0 1.5rem; color: var(--muted); font-size: 1.0625rem; max-width: 46rem; }
.legend { list-style: none; padding: 0; margin: 0 0 1.25rem; display: flex; flex-wrap: wrap; gap: .5rem 1.5rem; }
.legend li { display: flex; align-items: center; gap: .5rem; }
.sw { width: 1rem; height: 1rem; border: 2px solid var(--ink); }
.sw.model { background: var(--model); } .sw.code { background: #fff; } .sw.ask { background: var(--peach); } .sw.free { background: var(--mint); }
.scroll { overflow-x: auto; }
svg.flow { width: 100%; min-width: 900px; height: auto; font-family: "Atkinson Hyperlegible", system-ui, sans-serif; }
svg.flow text { fill: var(--ink); }
svg.flow .b { font-weight: 700; }
svg.flow .n { stroke: var(--ink); stroke-width: 2; }
svg.flow .code { fill: #fff; } svg.flow .model { fill: var(--model); } svg.flow .ask { fill: var(--peach); } svg.flow .free { fill: var(--mint); }
svg.flow .loop { fill: #f4f0ff; stroke: var(--line); stroke-width: 2; }
svg.flow .edge { fill: none; stroke: var(--ink); stroke-width: 2; }
svg.flow .dash { stroke-dasharray: 6 5; }
svg.flow .head { fill: var(--ink); }
svg.flow .lbl { fill: var(--muted); font-weight: 700; paint-order: stroke; stroke: var(--paper); stroke-width: 5px; stroke-linejoin: round; }
</style>
</head>
<body>
<main>
<h1>How Pinwright works</h1>
<p class="sub">A model only talks with you and fills in the spec. Plain code makes every electrical decision, writes the files and checks the board.</p>
<ul class="legend" aria-label="Colour key">
<li><span class="sw model"></span>A model answers</li>
<li><span class="sw code"></span>Code does it</li>
<li><span class="sw ask"></span>You</li>
<li><span class="sw free"></span>Files you get</li>
</ul>
<div class="scroll">
${svg}
</div>
</main>
</body>
</html>
`;
writeFileSync(new URL("./index.html", import.meta.url), html);

// Standalone SVG for the README: same drawing, styles inside, legend at the bottom.
const css = html.match(/svg\.flow \.b[\s\S]*?(?=<\/style>)/)[0]
  .replace(/var\(--(\w+)\)/g, (_, v) => ({ paper: "#fbfaff", model: "#e2d6ff", line: "#cfc3f2", ink: "#2b2140", muted: "#5d5575", peach: "#ffe0d9", mint: "#d6f1e2" })[v]);
const legend = [["model", "A model answers"], ["code", "Code does it"], ["ask", "You"], ["free", "Files you get"]]
  .map(([k, t], i) => `<path class="n ${k}" d="${box(20 + i * 190, 1574, 16, 16, 0)}"/><text x="${44 + i * 190}" y="1587" font-size="15">${t}</text>`).join("");
const standalone = svg
  .replace('<svg class="flow" viewBox="0 -6 1140 1566"', '<svg class="flow" xmlns="http://www.w3.org/2000/svg" width="1140" height="1612" viewBox="0 -6 1140 1612"')
  .replace("</desc>", `</desc>\n<style>svg.flow { font-family: "Atkinson Hyperlegible", "Segoe UI", Helvetica, Arial, sans-serif; } svg.flow text { fill: #2b2140; } ${css}</style>\n<rect x="0" y="-6" width="1140" height="1612" fill="#fbfaff"/>`)
  .replace("</svg>", `${legend}\n</svg>`);
writeFileSync(new URL("./architecture.svg", import.meta.url), standalone);
console.log("wrote index.html and architecture.svg");
