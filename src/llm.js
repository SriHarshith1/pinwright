// Model providers. Claude runs through the Claude Agent SDK. Every other model runs through an
// OpenAI-compatible /chat/completions endpoint (OpenAI, Gemini, OpenRouter, Ollama, LM Studio, ...).
// Every provider gets the same system prompt and JSON schema, so the agent code does not change.

export class LlmConfigError extends Error {}

export const PROVIDERS = {
  claude: { label: "Claude (your Claude Code login)", kind: "claude", defaultModel: "claude-haiku-5-5", localOnly: true },
  anthropic: { label: "Claude (API key)", kind: "claude", defaultModel: "claude-haiku-5-5", needsKey: true },
  openai: { label: "OpenAI", kind: "openai", baseUrl: "https://api.openai.com/v1", needsKey: true },
  gemini: { label: "Google Gemini", kind: "openai", baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai", needsKey: true },
  openrouter: { label: "OpenRouter", kind: "openai", baseUrl: "https://openrouter.ai/api/v1", needsKey: true },
  ollama: { label: "Ollama (local)", kind: "openai", baseUrl: "http://localhost:11434/v1", localOnly: true },
  custom: { label: "Other OpenAI-compatible URL", kind: "openai", localOnly: true },
};

// input: what the person chose in the page. env: the server's defaults.
// The server's API key goes only to the provider the server owner set.
export function resolveLlm(input = {}, env = process.env) {
  const hosted = Boolean(env.PINWRIGHT_HOSTED);
  const provider = input.provider || env.PINWRIGHT_PROVIDER || (hosted ? "anthropic" : "claude");
  const p = PROVIDERS[provider];
  if (!p) throw new LlmConfigError(`Unknown provider "${provider}".`);
  if (hosted && p.localOnly) throw new LlmConfigError(`${p.label} is off on a hosted server. Pick a provider and use your own API key.`);
  const sameAsServer = provider === (env.PINWRIGHT_PROVIDER || "claude");
  const model = String(input.model || (sameAsServer && env.PINWRIGHT_MODEL) || p.defaultModel || "").trim();
  const apiKey = String(input.apiKey || (sameAsServer && env.PINWRIGHT_API_KEY) || "").trim();
  const baseUrl = String((provider === "custom" && input.baseUrl) || (sameAsServer && env.PINWRIGHT_BASE_URL) || p.baseUrl || "").replace(/\/+$/, "");
  if (!model) throw new LlmConfigError(`${p.label} needs a model name.`);
  if (p.needsKey && !apiKey) throw new LlmConfigError(`${p.label} needs an API key.`);
  if (p.kind === "openai" && !/^https?:\/\//.test(baseUrl)) throw new LlmConfigError(`${p.label} needs a base URL that starts with http:// or https://.`);
  return { provider, kind: p.kind, model, apiKey, baseUrl };
}

export function parseJsonReply(text) {
  const s = String(text ?? "");
  const start = s.indexOf("{"), end = s.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error(`The model did not reply with JSON: ${s.slice(0, 80)}`);
  return JSON.parse(s.slice(start, end + 1));
}

async function claudeCall(cfg, system, prompt, schema, sdkQuery) {
  const query = sdkQuery ?? (await import("@anthropic-ai/claude-agent-sdk")).query;
  // With an API key the SDK bills that key. Without one it uses the local Claude Code login.
  const env = cfg.apiKey ? { ...process.env, ANTHROPIC_API_KEY: cfg.apiKey } : undefined;
  const run = query({
    prompt,
    options: {
      model: cfg.model, effort: "low", systemPrompt: system, tools: [], settingSources: [], persistSession: false, maxTurns: 3,
      outputFormat: { type: "json_schema", schema }, ...(env && { env }),
    },
  });
  for await (const message of run) {
    if (message.type !== "result") continue;
    if (message.subtype !== "success" || !message.structured_output) throw new Error(`No answer from Claude (${message.subtype})`);
    return message.structured_output;
  }
  throw new Error("Claude ended without a result");
}

async function openaiCall(cfg, system, prompt, schema, fetchFn) {
  const res = await fetchFn(`${cfg.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cfg.apiKey && { authorization: `Bearer ${cfg.apiKey}` }) },
    body: JSON.stringify({
      model: cfg.model,
      messages: [
        // The schema also goes in the prompt: some compatible servers ignore response_format.
        { role: "system", content: `${system}\n\nReply with one JSON object only. It must match this JSON schema:\n${JSON.stringify(schema)}` },
        { role: "user", content: prompt },
      ],
      response_format: { type: "json_schema", json_schema: { name: "reply", schema } },
    }),
  });
  if (!res.ok) throw new Error(`${cfg.provider} HTTP ${res.status}: ${(await res.text()).slice(0, 120)}`);
  const data = await res.json();
  return parseJsonReply(data?.choices?.[0]?.message?.content);
}

// Returns queryFn(system, prompt, schema) -> parsed object. queryFn.label names the provider.
export function makeQuery(cfg, { fetchFn = globalThis.fetch, sdkQuery } = {}) {
  const fn = cfg.kind === "claude" || PROVIDERS[cfg.provider]?.kind === "claude"
    ? (system, prompt, schema) => claudeCall(cfg, system, prompt, schema, sdkQuery)
    : (system, prompt, schema) => openaiCall(cfg, system, prompt, schema, fetchFn);
  fn.label = cfg.provider;
  return fn;
}
