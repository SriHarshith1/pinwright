import test from "node:test";
import assert from "node:assert/strict";
import { resolveLlm, makeQuery, parseJsonReply, LlmConfigError } from "../src/llm.js";

test("defaults to the local Claude login with Haiku", () => {
  const c = resolveLlm({}, {});
  assert.equal(c.provider, "claude");
  assert.equal(c.model, "claude-haiku-5-5");
});

test("env picks the server default provider and key", () => {
  const c = resolveLlm({}, { PINWRIGHT_PROVIDER: "openai", PINWRIGHT_MODEL: "m1", PINWRIGHT_API_KEY: "k" });
  assert.deepEqual([c.provider, c.model, c.apiKey, c.baseUrl], ["openai", "m1", "k", "https://api.openai.com/v1"]);
});

test("the server key is not given to a different provider the user picks", () => {
  assert.throws(() => resolveLlm({ provider: "gemini", model: "g" }, { PINWRIGHT_PROVIDER: "openai", PINWRIGHT_API_KEY: "k" }), /API key/);
});

test("a hosted server refuses the owner's Claude login and custom URLs", () => {
  assert.throws(() => resolveLlm({}, { PINWRIGHT_HOSTED: "1" }), LlmConfigError);
  assert.throws(() => resolveLlm({ provider: "custom", baseUrl: "http://10.0.0.1", model: "x" }, { PINWRIGHT_HOSTED: "1" }), /hosted/);
});

test("OpenAI-style providers need a model, and custom needs a URL", () => {
  assert.throws(() => resolveLlm({ provider: "ollama" }, {}), /model/);
  assert.throws(() => resolveLlm({ provider: "custom", model: "x" }, {}), /URL/);
  assert.equal(resolveLlm({ provider: "ollama", model: "qwen3" }, {}).apiKey, "");
});

test("an OpenAI-compatible call sends the schema and parses the reply", async () => {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url, init });
    return { ok: true, json: async () => ({ choices: [{ message: { content: '```json\n{"action":"ask"}\n```' } }] }) };
  };
  const q = makeQuery({ provider: "openai", model: "m", apiKey: "k", baseUrl: "https://x/v1" }, { fetchFn });
  assert.deepEqual(await q("SYS", "hello", { type: "object" }), { action: "ask" });
  assert.equal(calls[0].url, "https://x/v1/chat/completions");
  assert.equal(calls[0].init.headers.authorization, "Bearer k");
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.model, "m");
  assert.equal(body.response_format.type, "json_schema");
  assert.match(body.messages[0].content, /SYS/);
  assert.equal(q.label, "openai");
});

test("an HTTP error names the status", async () => {
  const fetchFn = async () => ({ ok: false, status: 401, text: async () => "bad key" });
  const q = makeQuery({ provider: "openai", model: "m", apiKey: "k", baseUrl: "https://x/v1" }, { fetchFn });
  await assert.rejects(q("s", "p", {}), /401.*bad key/);
});

test("JSON replies are read with or without prose around them", () => {
  assert.deepEqual(parseJsonReply('Sure! {"a":1} done'), { a: 1 });
  assert.throws(() => parseJsonReply("no json here"), /JSON/);
});
