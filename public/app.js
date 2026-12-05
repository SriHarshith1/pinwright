// Page wiring: chat on the left, the selected variant's board, simulator, pins and checks on the right.
import { createChat } from "./chat.js";
import { renderBoard } from "./board.js";
import { createSim } from "./sim-core.js";
import { renderSim } from "./sim.js";
import { MCUS } from "/src/catalog.js";
import { setupLlmSettings } from "./llm-settings.js";

const $ = (id) => document.getElementById(id);
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k);
  return n;
};

const llm = setupLlmSettings({ button: $("model-btn"), dialog: $("model-dialog") });

async function send(messages, lastSpec) {
  const settings = (await llm).get();
  const res = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messages, lastSpec, llm: settings }) });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
  return res.json();
}

let selected = 0;
let shownDesigns = null;
const chat = createChat({ send, onChange: render });

$("composer").addEventListener("submit", (e) => {
  e.preventDefault();
  const t = $("text").value;
  if (chat.state.busy || !t.trim()) return;
  $("text").value = "";
  chat.submit(t);
});
$("text").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("composer").requestSubmit(); }
});
for (const b of $("examples").querySelectorAll("button")) b.addEventListener("click", () => chat.submit(b.textContent));

function render(state) {
  renderMessages(state);
  $("send").disabled = state.busy;
  const badge = $("source");
  badge.hidden = !state.source;
  const NAMES = { claude: "Claude", anthropic: "Claude", openai: "OpenAI", gemini: "Gemini", openrouter: "OpenRouter", ollama: "Ollama", custom: "custom model", offline: "offline parser" };
  badge.textContent = NAMES[state.source] ?? state.source ?? "";
  badge.className = `badge ${state.source === "offline" ? "offline" : "claude"}`;
  badge.title = state.sourceNote ?? "";

  $("empty").hidden = Boolean(state.lastSpec);
  $("unmet").hidden = !(state.lastSpec && !state.designs.length);
  $("result").hidden = !state.designs.length;
  if (state.lastSpec && !state.designs.length) $("unmet").textContent = `No chip in the catalog fits this spec. ${state.unmet ?? ""}`;
  if (state.designs !== shownDesigns) {
    shownDesigns = state.designs;
    selected = Math.min(selected, Math.max(0, state.designs.length - 1));
    if (state.designs.length) renderResult(state);
  }
}

function renderMessages(state) {
  const list = $("messages");
  list.replaceChildren();
  state.messages.forEach((m, i) => {
    const last = i === state.messages.length - 1;
    const li = el("li", { class: `msg ${m.role} ${m.kind ?? ""}` }, m.text);
    if (m.kind === "ask" && last) {
      li.append(el("div", { class: "chips" }, m.chips.map((c) =>
        el("button", { type: "button", class: c === "Design it now" ? "now" : "", disabled: state.busy, onclick: () => chat.choose(c) }, c))));
    }
    list.append(li);
  });
  if (state.busy) list.append(el("li", { class: "msg agent typing" }, "Thinking…"));
  list.scrollTop = list.scrollHeight;
}

function renderResult(state) {
  const tabs = $("tabs");
  tabs.replaceChildren(...state.designs.map((d, i) => {
    const n = (lvl) => d.checks.filter((c) => c.level === lvl).length;
    return el("button", { class: "tab", role: "tab", "aria-selected": String(i === selected), onclick: () => { selected = i; renderResult(state); } },
      el("span", { class: "label" }, d.label),
      el("span", { class: "chip" }, MCUS[d.mcu].label),
      el("span", { class: "meta" }, `${MCUS[d.mcu].module} · $${d.cost.toFixed(2)} · ✓${n("pass")} !${n("warn")} ✗${n("fail")}`));
  }));
  $("note").hidden = !state.note;
  $("note").textContent = state.note ?? "";
  renderDesign(state.designs[selected]);
}

function renderDesign(d) {
  const sim = createSim(d);
  const board = renderBoard($("board"), d, { onHover: (ref) => pins.highlight(ref) });
  $("board-caption").textContent = `${d.placement.board.w} × ${d.placement.board.h} mm · ${d.parts.length} parts · ${d.nets.length} nets · placed, not routed`;
  const pins = renderSim({ controls: $("sim"), table: $("pin-table"), hid: $("hid") }, sim, d, {
    onChange: (activeRefs) => board.setActive(activeRefs),
    onHover: (ref) => board.highlight(ref),
  });

  $("checks").replaceChildren(...d.checks.map((c) => el("li", { class: c.level }, c.message)));
  $("assumptions").replaceChildren(
    ...d.spec.assumptions.map((a) => el("li", {}, a)),
    ...d.spec.unsupported.map((u) => el("li", { class: "unsupported" }, `Not supported yet: ${u}`)),
  );
  if (!d.spec.assumptions.length && !d.spec.unsupported.length) $("assumptions").append(el("li", {}, "None: you stated everything."));

  const base = `${d.spec.product.replace(/\W+/g, "-")}-${d.mcu}`;
  const files = [
    [`${base}.kicad_pcb`, d.files.kicadPcb, "text/plain"],
    [`${base}.net`, d.files.netlist, "text/plain"],
    [`${base}.ino`, d.files.firmware, "text/plain"],
    ["diagram.json", JSON.stringify(d.files.wokwi, null, 2), "application/json"],
    [`${base}.design.json`, JSON.stringify({ ...d, files: undefined }, null, 2), "application/json"],
  ];
  $("downloads").replaceChildren(...files.map(([name, text, type]) => el("button", {
    type: "button",
    onclick: () => {
      const a = el("a", { href: URL.createObjectURL(new Blob([text], { type })), download: name });
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    },
  }, name.replace(base, "").replace(/^\./, "") || name)));
}

render(chat.state);
