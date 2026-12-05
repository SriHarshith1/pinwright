import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../server.js";
import { solve } from "../src/solver/index.js";
import { parseOffline } from "../src/spec.js";

async function withServer(deps, fn) {
  const server = createApp(deps);
  await new Promise((r) => server.listen(0, r));
  const base = `http://localhost:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}
const post = (base, path, body) => fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body });

test("chat with a spec action returns designs", async () => {
  const runTurn = async () => ({ action: "spec", spec: parseOffline("motion alarm"), source: "claude" });
  await withServer({ runTurn, solve }, async (base) => {
    const res = await post(base, "/api/chat", JSON.stringify({ messages: [{ role: "user", text: "motion alarm" }] }));
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.action, "spec");
    assert.ok(body.designs.length >= 2);
    assert.equal(body.unmet, null);
  });
});

test("chat with an ask action passes it through", async () => {
  const runTurn = async () => ({ action: "ask", question: "q?", chips: ["a", "Design it now"], allowText: true });
  await withServer({ runTurn, solve }, async (base) => {
    const body = await (await post(base, "/api/chat", JSON.stringify({ messages: [] }))).json();
    assert.equal(body.question, "q?");
  });
});

test("solve endpoint", async () => {
  await withServer({ runTurn: null, solve }, async (base) => {
    const body = await (await post(base, "/api/solve", JSON.stringify({ spec: { blocks: [{ part: "led", count: 1 }] } }))).json();
    assert.ok(body.designs.length >= 1);
  });
});

test("bad requests get 400 and the server keeps running", async () => {
  await withServer({ runTurn: async () => ({ action: "ask" }), solve }, async (base) => {
    assert.equal((await post(base, "/api/chat", "{not json")).status, 400);
    assert.equal((await post(base, "/api/chat", JSON.stringify({ messages: "x".repeat(210_000) }))).status, 400);
    assert.equal((await post(base, "/api/chat", JSON.stringify({ messages: "nope" }))).status, 400);
    assert.equal((await fetch(base + "/public/../package.json")).status, 404);
    const root = await fetch(base + "/", { redirect: "manual" });
    assert.equal(root.status, 302);
    assert.equal(root.headers.get("location"), "/public/");
  });
});

test("fix: the offline reason reaches the client as sourceNote", async () => {
  const runTurn = async () => ({ action: "spec", spec: parseOffline("motion alarm"), source: "offline", note: "Claude unavailable" });
  await withServer({ runTurn, solve }, async (base) => {
    const body = await (await post(base, "/api/chat", JSON.stringify({ messages: [{ role: "user", text: "x" }] }))).json();
    assert.equal(body.sourceNote, "Claude unavailable");
  });
});

test("chat passes the chosen model provider to the agent", async () => {
  let got;
  const runTurn = async (_input, opts) => { got = opts.queryFn.label; return { action: "ask", question: "q?", chips: ["a"], allowText: true }; };
  await withServer({ runTurn, solve }, async (base) => {
    await post(base, "/api/chat", JSON.stringify({ messages: [], llm: { provider: "ollama", model: "qwen3" } }));
    assert.equal(got, "ollama");
  });
});

test("a bad model setting is a 400 with the reason", async () => {
  await withServer({ runTurn: async () => ({}), solve }, async (base) => {
    const res = await post(base, "/api/chat", JSON.stringify({ messages: [], llm: { provider: "openai", model: "m" } }));
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /API key/);
  });
});

test("the provider list never contains keys", async () => {
  await withServer({ runTurn: null, solve }, async (base) => {
    const body = await (await fetch(base + "/api/llm")).json();
    assert.ok(body.providers.some((p) => p.id === "gemini"));
    assert.ok(body.default.provider);
    assert.equal(JSON.stringify(body).includes("apiKey"), false);
  });
});
