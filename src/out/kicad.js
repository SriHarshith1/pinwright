// KiCad 8 writers: a placed, unrouted .kicad_pcb (nets on pads, so KiCad draws the ratsnest) and a .net netlist.
import { createHash } from "node:crypto";
import { footprint } from "../footprints.js";
import { q, n } from "./sexpr.js";

const uuid = (seed) => {
  const h = createHash("sha1").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
};
const font = "(effects (font (size 1 1) (thickness 0.15)))";

const LAYERS = `  (layers
    (0 "F.Cu" signal)
    (31 "B.Cu" signal)
    (36 "B.SilkS" user "B.Silkscreen")
    (37 "F.SilkS" user "F.Silkscreen")
    (38 "B.Mask" user)
    (39 "F.Mask" user)
    (44 "Edge.Cuts" user)
    (46 "B.CrtYd" user "B.Courtyard")
    (47 "F.CrtYd" user "F.Courtyard")
    (49 "F.Fab" user)
  )`;

export function toKicadPcb(design) {
  const codes = new Map(design.nets.map((net, i) => [net.name, i + 1]));
  const padNet = new Map();
  for (const net of design.nets) for (const node of net.nodes) padNet.set(`${node.ref}.${node.pad}`, net.name);
  const at = new Map(design.placement.items.map((it) => [it.ref, it]));
  const { w, h } = design.placement.board;

  const footprints = design.parts.map((part) => {
    const f = footprint(part.footprint);
    const p = at.get(part.ref);
    const id = (what) => uuid(`${part.ref}/${what}`);
    const pads = f.pads.map((pad, i) => {
      const size = `(size ${n(pad.w)} ${n(pad.h)})`;
      if (pad.num === "") {
        return `    (pad "" np_thru_hole circle (at ${n(pad.x)} ${n(pad.y)}) ${size} (drill ${n(pad.drill)}) (layers "*.Cu" "*.Mask") (uuid "${id(`pad${i}`)}"))`;
      }
      const net = padNet.get(`${part.ref}.${pad.num}`);
      const netExpr = net ? ` (net ${codes.get(net)} ${q(net)})` : "";
      return `    (pad ${q(pad.num)} thru_hole ${pad.shape} (at ${n(pad.x)} ${n(pad.y)}) ${size} (drill ${n(pad.drill)}) (layers "*.Cu" "*.Mask")${netExpr} (uuid "${id(`pad${i}`)}"))`;
    });
    const box = (layer, width) =>
      `    (fp_rect (start ${n(-f.w / 2)} ${n(-f.h / 2)}) (end ${n(f.w / 2)} ${n(f.h / 2)}) (stroke (width ${width}) (type default)) (fill none) (layer ${q(layer)}) (uuid "${id(layer)}"))`;
    return [
      `  (footprint ${q(`Pinwright:${part.footprint}`)} (layer "F.Cu") (uuid "${id("fp")}") (at ${n(p.x)} ${n(p.y)} ${p.rot})`,
      `    (property "Reference" ${q(part.ref)} (at 0 ${n(-f.h / 2 - 1.2)} 0) (layer "F.SilkS") (uuid "${id("ref")}") ${font})`,
      `    (property "Value" ${q(part.value)} (at 0 ${n(f.h / 2 + 1.2)} 0) (layer "F.Fab") (uuid "${id("val")}") ${font})`,
      box("F.SilkS", 0.12),
      box("F.CrtYd", 0.05),
      ...pads,
      "  )",
    ].join("\n");
  });

  return [
    `(kicad_pcb (version 20240108) (generator "pinwright") (generator_version "0.1")`,
    "  (general (thickness 1.6) (legacy_teardrops no))",
    '  (paper "A4")',
    LAYERS,
    "  (setup (pad_to_mask_clearance 0))",
    '  (net 0 "")',
    ...design.nets.map((net) => `  (net ${codes.get(net.name)} ${q(net.name)})`),
    ...footprints,
    `  (gr_rect (start 0 0) (end ${n(w)} ${n(h)}) (stroke (width 0.1) (type default)) (fill none) (layer "Edge.Cuts") (uuid "${uuid("edge")}"))`,
    ")",
    "",
  ].join("\n");
}

export function toKicadNet(design) {
  const comps = design.parts.map((p) =>
    `    (comp (ref ${q(p.ref)}) (value ${q(p.value)}) (footprint ${q(`Pinwright:${p.footprint}`)}))`);
  const nets = design.nets.map((net, i) =>
    `    (net (code "${i + 1}") (name ${q(net.name)})\n${net.nodes.map((x) => `      (node (ref ${q(x.ref)}) (pin ${q(x.pad)}))`).join("\n")})`);
  return [
    '(export (version "E")',
    `  (design (source ${q(`${design.spec.product}.kicad_pcb`)}) (tool "pinwright 0.1"))`,
    "  (components",
    ...comps,
    "  )",
    "  (nets",
    ...nets,
    "  )",
    ")",
    "",
  ].join("\n");
}
