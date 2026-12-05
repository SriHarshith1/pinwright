import test from "node:test";
import assert from "node:assert/strict";
import { createChat } from "../public/chat.js";

const deferred = () => { let resolve; const p = new Promise((r) => (resolve = r)); return { p, resolve }; };
const SPEC_REPLY = { action: "spec", spec: { product: "alarm", blocks: [] }, source: "claude", designs: [{ id: "rp2040" }], unmet: null, note: null };

test("a second submit while busy sends nothing", async () => {
  const d = deferred();
  let calls = 0;
  const chat = createChat({ send: () => { calls++; return d.p; } });
  const first = chat.submit("motion alarm");
  assert.equal(chat.state.busy, true);
  assert.equal(await chat.submit("again"), false);
  assert.equal(await chat.choose("Design it now"), false);
  d.resolve({ action: "ask", question: "Battery?", chips: ["Yes", "No", "Design it now"] });
  await first;
  assert.equal(calls, 1);
  assert.equal(chat.state.busy, false);
  assert.equal(chat.state.messages.at(-1).kind, "ask");
  assert.deepEqual(chat.state.messages.at(-1).chips, ["Yes", "No", "Design it now"]);
});

test("choose appends the chip as a user message", async () => {
  const chat = createChat({ send: async () => SPEC_REPLY });
  await chat.choose("Design it now");
  assert.deepEqual(chat.state.messages[0], { role: "user", text: "Design it now" });
});

test("a spec reply sets lastSpec and designs, and the next turn sends lastSpec", async () => {
  const seen = [];
  const chat = createChat({ send: async (messages, lastSpec) => { seen.push(lastSpec); return SPEC_REPLY; } });
  await chat.submit("motion alarm");
  assert.equal(chat.state.lastSpec.product, "alarm");
  assert.equal(chat.state.designs.length, 1);
  assert.equal(chat.state.source, "claude");
  await chat.submit("add an oled");
  assert.deepEqual(seen, [null, SPEC_REPLY.spec]);
});

test("an unmet reply keeps the reason and clears designs", async () => {
  const chat = createChat({ send: async () => ({ ...SPEC_REPLY, designs: [], unmet: "Pico comes closest, but: not enough GPIO" }) });
  await chat.submit("x");
  assert.equal(chat.state.designs.length, 0);
  assert.match(chat.state.unmet, /GPIO/);
});

test("a network error becomes an error message and frees the chat", async () => {
  const chat = createChat({ send: async () => { throw new Error("offline"); } });
  await chat.submit("x");
  assert.equal(chat.state.busy, false);
  assert.equal(chat.state.messages.at(-1).kind, "error");
});

test("empty text sends nothing", async () => {
  let calls = 0;
  const chat = createChat({ send: async () => { calls++; return SPEC_REPLY; } });
  assert.equal(await chat.submit("   "), false);
  assert.equal(calls, 0);
});

test("fix: chat shows the server's sourceNote", async () => {
  const chat = createChat({ send: async () => ({ ...SPEC_REPLY, source: "offline", sourceNote: "Claude unavailable" }) });
  await chat.submit("x");
  assert.equal(chat.state.sourceNote, "Claude unavailable");
});
