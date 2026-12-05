import test from "node:test";
import assert from "node:assert/strict";
import { runTurn, DESIGN_NOW } from "../src/agent.js";

const fake = (reply) => {
  const calls = [];
  const fn = async (system, prompt) => {
    calls.push({ system, prompt });
    if (reply instanceof Error) throw reply;
    return typeof reply === "function" ? reply(prompt) : reply;
  };
  fn.calls = calls;
  return fn;
};
const ask = { action: "ask", question: "How many soil probes?", chips: ["1", "2", "4"], allowText: true };
const specReply = { action: "spec", spec: { product: "plant monitor", blocks: [{ part: "soil_moisture", count: 2, purpose: "pots" }],
  power: "usb", wireless: "wifi", usbHid: false, socd: "none", assumptions: [], unsupported: [] } };
const user = (text) => ({ role: "user", text });
const agentAsk = (text = "q?") => ({ role: "agent", text, kind: "ask" });

test("an ask comes back with the Design it now chip added once", async () => {
  const r = await runTurn({ messages: [user("a plant monitor")] }, { queryFn: fake(ask) });
  assert.equal(r.action, "ask");
  assert.deepEqual(r.chips, ["1", "2", "4", DESIGN_NOW]);
  const again = await runTurn({ messages: [user("x")] }, { queryFn: fake({ ...ask, chips: ["1", DESIGN_NOW] }) });
  assert.equal(again.chips.filter((c) => c === DESIGN_NOW).length, 1);
});

test("a spec comes back normalized from Claude", async () => {
  const r = await runTurn({ messages: [user("a plant monitor with 2 pots")] }, { queryFn: fake(specReply) });
  assert.equal(r.action, "spec");
  assert.equal(r.source, "claude");
  assert.equal(r.spec.blocks[0].count, 2);
});

test("Design it now forces a spec", async () => {
  const q = fake(ask);
  const r = await runTurn({ messages: [user("a plant monitor"), agentAsk(), user(DESIGN_NOW)] }, { queryFn: q });
  assert.match(q.calls[0].prompt, /MUST submit_spec/);
  assert.equal(r.action, "spec");
  assert.equal(r.source, "offline");
  assert.ok(r.spec.blocks.some((b) => b.part === "soil_moisture"));
});

test("ten questions force a spec", async () => {
  const messages = [user("motion alarm")];
  for (let i = 0; i < 10; i++) messages.push(agentAsk(), user("yes"));
  const q = fake(ask);
  const r = await runTurn({ messages }, { queryFn: q });
  assert.match(q.calls[0].prompt, /MUST submit_spec/);
  assert.equal(r.action, "spec");
});

test("a failing model falls back to the offline parser", async () => {
  const r = await runTurn({ messages: [user("motion alarm")] }, { queryFn: fake(new Error("not logged in")) });
  assert.equal(r.action, "spec");
  assert.equal(r.source, "offline");
  assert.match(r.note, /not logged in/);
});

test("invalid model output falls back to the offline parser", async () => {
  const r = await runTurn({ messages: [user("motion alarm")] }, { queryFn: fake({ action: "ask" }) });
  assert.equal(r.source, "offline");
});

test("lastSpec goes into the prompt as the spec to edit", async () => {
  const q = fake(specReply);
  await runTurn({ messages: [user("add an oled")], lastSpec: specReply.spec }, { queryFn: q });
  assert.match(q.calls[0].prompt, /edit this spec/);
  assert.match(q.calls[0].prompt, /soil_moisture/);
});

test("the system prompt lists every catalog part", async () => {
  const q = fake(ask);
  await runTurn({ messages: [user("x")] }, { queryFn: q });
  for (const id of ["button", "hall_key", "soil_moisture", "microsd", "battery"]) assert.match(q.calls[0].system, new RegExp(id));
});

test("fix: offline fallback on an edit keeps the current spec and adds new parts", async () => {
  const lastSpec = { ...specReply.spec, blocks: [{ part: "buzzer", count: 1, purpose: "" }] };
  const r = await runTurn({ messages: [user("motion alarm"), { role: "agent", text: "ok", kind: "spec" }, user("add an oled screen")], lastSpec },
    { queryFn: fake(new Error("down")) });
  assert.equal(r.source, "offline");
  assert.deepEqual(r.spec.blocks.map((b) => b.part).sort(), ["buzzer", "oled"]);
});

test("the reply source names the provider that answered", async () => {
  const q = fake(specReply);
  q.label = "ollama";
  const r = await runTurn({ messages: [user("a plant monitor")] }, { queryFn: q });
  assert.equal(r.source, "ollama");
});
