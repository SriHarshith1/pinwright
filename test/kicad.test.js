import test from "node:test";
import assert from "node:assert/strict";
import { buildDesign } from "./helpers.js";
import { parse, q } from "../src/out/sexpr.js";
import { toKicadPcb, toKicadNet } from "../src/out/kicad.js";

const DESIGNS = [
  buildDesign("macropad with 12 keys and 2 knobs", "rp2040"),
  buildDesign("weather station with an oled screen", "esp32c3"),
];
const all = (node, head, out = []) => {
  if (!Array.isArray(node)) return out;
  if (node[0] === head) out.push(node);
  for (const c of node) all(c, head, out);
  return out;
};
const child = (node, head) => node.find((c) => Array.isArray(c) && c[0] === head);

test("parse rejects unbalanced input and reads quoted strings", () => {
  assert.throws(() => parse("(a (b)"));
  assert.deepEqual(parse('(a "b c" (d))'), ["a", "b c", ["d"]]);
  assert.equal(q('say "hi"\\'), '"say \\"hi\\"\\\\"');
});

for (const d of DESIGNS) {
  test(`kicad_pcb is valid for ${d.spec.product}`, () => {
    const tree = parse(toKicadPcb(d));
    assert.equal(tree[0], "kicad_pcb");
    assert.deepEqual(child(tree, "version"), ["version", "20240108"]);
    assert.equal(all(tree, "footprint").length, d.parts.length);

    const declared = new Map(tree.filter((c) => Array.isArray(c) && c[0] === "net").map((c) => [c[1], c[2]]));
    const use = new Map();
    for (const pad of all(tree, "pad")) {
      const net = child(pad, "net");
      if (!net) continue;
      assert.equal(declared.get(net[1]), net[2], `pad net ${net[2]} declared`);
      use.set(net[1], (use.get(net[1]) ?? 0) + 1);
    }
    for (const [code, name] of declared) if (code !== "0") assert.ok((use.get(code) ?? 0) >= 2, `net ${name} used twice`);

    const edge = all(tree, "gr_rect").find((r) => child(r, "layer")[1] === "Edge.Cuts");
    assert.deepEqual([child(edge, "end")[1], child(edge, "end")[2]].map(Number), [d.placement.board.w, d.placement.board.h]);
  });

  test(`netlist is valid for ${d.spec.product}`, () => {
    const tree = parse(toKicadNet(d));
    assert.equal(tree[0], "export");
    assert.deepEqual(child(tree, "version"), ["version", "E"]);
    assert.equal(all(tree, "comp").length, d.parts.length);
    const nets = all(child(tree, "nets"), "net");
    assert.equal(nets.length, d.nets.length);
    assert.equal(all(nets[0], "node").length, d.nets[0].nodes.length);
  });

  test(`writers are deterministic for ${d.spec.product}`, () => {
    assert.equal(toKicadPcb(d), toKicadPcb(d));
    assert.equal(toKicadNet(d), toKicadNet(d));
  });
}
