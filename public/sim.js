// Simulator controls (one per part), the live pin table and the USB HID line.
import { PARTS } from "../src/catalog.js";
import { buttonNames } from "../src/names.js";

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") n.className = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const k of kids.flat()) if (k != null) n.append(k);
  return n;
};

export function renderSim({ controls, table, hid }, sim, design, { onChange = () => {}, onHover = () => {} } = {}) {
  let lit = null;
  const update = () => {
    renderTable();
    const report = sim.hid();
    hid.hidden = !report;
    if (report) {
      hid.textContent = `USB HID report [${report.report.map((b) => b.toString(16).padStart(2, "0")).join(" ")}]  ${report.buttons.join(" + ") || "no keys"}`;
    }
    onChange(sim.active());
  };

  // Keys as keycaps.
  const names = buttonNames(design);
  const keyEls = new Map();
  const keys = el("div", { class: "keys" }, names.map((b) => {
    const k = el("button", { type: "button", class: "key", "aria-pressed": "false", title: `${b.ref} sends '${b.key}'` }, b.name, el("br"), b.ref);
    const down = (v) => { sim.press(b.ref, v); k.classList.toggle("down", v); k.setAttribute("aria-pressed", String(v)); update(); };
    k.addEventListener("pointerdown", (e) => { e.preventDefault(); k.setPointerCapture(e.pointerId); down(true); });
    k.addEventListener("pointerup", () => down(false));
    k.addEventListener("pointercancel", () => down(false));
    k.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); down(true); } });
    k.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") down(false); });
    k.addEventListener("mouseenter", () => onHover(b.ref));
    k.addEventListener("mouseleave", () => onHover(null));
    keyEls.set(b.ref, k);
    return k;
  }));

  const rows = design.parts.filter((p) => PARTS[p.part] && p.part !== "button").map((p) => {
    const def = PARTS[p.part];
    const st = sim.get(p.ref);
    const val = el("span", { class: "val" });
    let input;
    const show = () => { val.textContent = def.sim.unit ? `${st.value.toFixed(def.sim.unit === "°C" ? 1 : 0)} ${def.sim.unit}` : ""; };
    if (def.sim.control === "slider" || p.part === "servo") {
      const [min, max, step] = p.part === "servo" ? [0, 180, 1] : [def.sim.min, def.sim.max, (def.sim.max - def.sim.min) / 100];
      input = el("input", { type: "range", min, max, step, value: st.value, "aria-label": `${p.ref} ${def.label}`,
        oninput: (e) => { sim.set(p.ref, e.target.value); show(); if (p.part === "servo") val.textContent = `${Math.round(st.value)}°`; update(); } });
      show();
      if (p.part === "servo") val.textContent = `${Math.round(st.value)}°`;
    } else if (def.sim.control === "encoder") {
      const push = el("button", { type: "button", class: "toggle", "aria-pressed": "false" }, "push");
      push.addEventListener("pointerdown", () => { sim.press(p.ref, true); push.setAttribute("aria-pressed", "true"); update(); });
      push.addEventListener("pointerup", () => { sim.press(p.ref, false); push.setAttribute("aria-pressed", "false"); update(); });
      input = el("span", {},
        el("button", { type: "button", class: "toggle", "aria-label": `${p.ref} turn left`, onclick: () => { sim.turn(p.ref, -1); update(); } }, "◀"), " ",
        el("button", { type: "button", class: "toggle", "aria-label": `${p.ref} turn right`, onclick: () => { sim.turn(p.ref, 1); update(); } }, "▶"), " ", push);
    } else if (p.part === "battery") {
      input = el("span", { class: "val" }, "powers VIN");
    } else {
      const label = def.sim.control === "toggle" ? "motion" : "drive";
      input = el("button", { type: "button", class: "toggle", "aria-pressed": "false",
        onclick: (e) => { sim.toggle(p.ref); e.target.setAttribute("aria-pressed", String(st.toggled)); update(); } }, label);
    }
    const r = el("div", { class: "ctl" }, el("span", { class: "r" }, p.ref), el("span", { class: "what", title: def.label }, def.label), el("span", {}, input, " ", val));
    r.addEventListener("mouseenter", () => onHover(p.ref));
    r.addEventListener("mouseleave", () => onHover(null));
    return r;
  });

  controls.replaceChildren(...(names.length ? [keys] : []), ...rows);
  if (!names.length && !rows.length) controls.append(el("p", { class: "what" }, "No parts to simulate yet."));

  function renderTable() {
    const body = sim.pins().map((p) => el("tr", { class: lit && p.ref === lit ? "lit" : "", "data-ref": p.ref },
      el("td", {}, p.pin), el("td", {}, p.ref), el("td", {}, p.signal), el("td", { class: /^LOW/.test(p.value) ? "low" : "" }, p.value)));
    table.replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, el("th", {}, "Pin"), el("th", {}, "Part"), el("th", {}, "Signal"), el("th", {}, "Reads"))),
      el("tbody", {}, body.length ? body : [el("tr", {}, el("td", { colspan: 4 }, "No pins used."))])));
  }
  update();

  return {
    highlight(ref) {
      lit = ref;
      for (const tr of table.querySelectorAll("tr[data-ref]")) tr.classList.toggle("lit", tr.dataset.ref === ref);
    },
  };
}
