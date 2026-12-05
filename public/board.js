// Draws a design as a PCB: purple mask, gold pads, silkscreen refs and ratsnest lines.
// Geometry comes from design.placement + footprint(), the same data the .kicad_pcb uses.
import { footprint } from "/src/footprints.js";

const NS = "http://www.w3.org/2000/svg";
const POWER = new Set(["GND", "3V3", "5V", "VIN"]);
const s = (tag, attrs = {}) => {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
};

// Minimum spanning tree over points (Prim), as index pairs.
function mst(points) {
  const inTree = new Set([0]);
  const edges = [];
  while (inTree.size < points.length) {
    let best = null;
    for (const i of inTree) {
      for (let j = 0; j < points.length; j++) {
        if (inTree.has(j)) continue;
        const d = (points[i].x - points[j].x) ** 2 + (points[i].y - points[j].y) ** 2;
        if (!best || d < best.d) best = { i, j, d };
      }
    }
    edges.push([best.i, best.j]);
    inTree.add(best.j);
  }
  return edges;
}

export function renderBoard(svg, design, { onHover = () => {} } = {}) {
  const { w, h } = design.placement.board;
  svg.replaceChildren();
  svg.setAttribute("viewBox", `-2 -2 ${w + 4} ${h + 4}`);
  svg.append(s("rect", { class: "pcb", x: 0, y: 0, width: w, height: h, rx: 1.5 }));

  const at = new Map(design.placement.items.map((i) => [i.ref, i]));
  const partEls = new Map();
  const ratsLayer = s("g", { class: "rats" });

  for (const part of design.parts) {
    const f = footprint(part.footprint);
    const p = at.get(part.ref);
    const g = s("g", { class: "part", "data-ref": part.ref, transform: `translate(${p.x} ${p.y})`, tabindex: 0 });
    const isModule = part.footprint.startsWith("module_");
    g.append(s("rect", { class: isModule ? "module" : "court", x: -f.w / 2, y: -f.h / 2, width: f.w, height: f.h, rx: isModule ? 1 : 0.5 }));
    for (const pad of f.pads) {
      if (pad.num === "") { g.append(s("circle", { class: "hole", cx: pad.x, cy: pad.y, r: pad.drill / 2 })); continue; }
      g.append(pad.shape === "circle"
        ? s("circle", { class: "pad", cx: pad.x, cy: pad.y, r: pad.w / 2 })
        : s("rect", { class: "pad", x: pad.x - pad.w / 2, y: pad.y - pad.h / 2, width: pad.w, height: pad.h, rx: pad.shape === "oval" ? pad.w / 2 : 0.15 }));
      if (pad.drill) g.append(s("circle", { class: "hole", cx: pad.x, cy: pad.y, r: pad.drill / 2.6 }));
    }
    const label = s("text", { class: "ref", x: 0, y: f.h > 6 ? -f.h / 2 + 2.2 : -f.h / 2 - 0.7 });
    label.textContent = isModule ? `${part.ref} ${part.value}` : part.ref;
    g.append(label);
    const title = s("title");
    title.textContent = `${part.ref} — ${part.value}`;
    g.append(title);
    g.addEventListener("mouseenter", () => { api.highlight(part.ref); onHover(part.ref); });
    g.addEventListener("mouseleave", () => { api.highlight(null); onHover(null); });
    g.addEventListener("focus", () => { api.highlight(part.ref); onHover(part.ref); });
    g.addEventListener("blur", () => { api.highlight(null); onHover(null); });
    partEls.set(part.ref, g);
    svg.append(g);
  }

  const padPos = (ref, num) => {
    const part = design.parts.find((p) => p.ref === ref);
    const pad = footprint(part.footprint).pads.find((x) => x.num === num);
    const p = at.get(ref);
    return { x: p.x + pad.x, y: p.y + pad.y };
  };
  const ratEls = [];
  for (const net of design.nets) {
    const pts = net.nodes.map((n) => padPos(n.ref, n.pad));
    for (const [i, j] of mst(pts)) {
      const line = s("line", { class: "rat", x1: pts[i].x, y1: pts[i].y, x2: pts[j].x, y2: pts[j].y });
      ratEls.push({ line, net, refs: new Set(net.nodes.map((n) => n.ref)) });
      ratsLayer.append(line);
    }
  }
  svg.append(ratsLayer);

  const api = {
    highlight(ref) {
      for (const [r, g] of partEls) g.classList.toggle("lit", r === ref);
      for (const r of ratEls) r.line.classList.toggle("lit", Boolean(ref) && r.refs.has(ref));
    },
    setActive(refs) {
      for (const [r, g] of partEls) g.classList.toggle("on", refs.has(r));
      for (const r of ratEls) r.line.classList.toggle("on", !POWER.has(r.net.name) && [...r.refs].some((x) => refs.has(x)));
    },
  };
  return api;
}
