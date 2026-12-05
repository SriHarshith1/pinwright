// Agent evals: a second model plays a person with a hidden persona and chats with the Pinwright agent.
// Then the finished spec is scored against the case and solved.
//
//   node evals/run.js [--provider claude] [--model claude-haiku-5-5] [--user-model claude-haiku-5-5]
//                     [--cases id,id] [--limit N] [--concurrency 2] [--key ...] [--base-url ...]
//
// Writes evals/results/<time>-<provider>-<model>.json and .md. The offline parser baseline is in the same table.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { z } from "zod/v4";
import { runTurn, DESIGN_NOW } from "../src/agent.js";
import { makeQuery, resolveLlm } from "../src/llm.js";
import { parseOffline } from "../src/spec.js";
import { solve } from "../src/solver/index.js";
import { scoreSpec, repeatedQuestions } from "./score.js";

const MAX_TURNS = 12;
const arg = (name, dflt) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : dflt; };

const agentCfg = resolveLlm({ provider: arg("provider"), model: arg("model"), apiKey: arg("key"), baseUrl: arg("base-url") });
const userCfg = resolveLlm({ provider: "claude", model: arg("user-model", "claude-haiku-5-5") });
const agentQuery = makeQuery(agentCfg);
const userQuery = makeQuery(userCfg);

const UserReply = z.object({ reply: z.string() });
const USER_SCHEMA = z.toJSONSchema(UserReply, { target: "draft-7" });
const userSystem = (c) => `You play a person who wants to build a device. You chat with a design assistant.
Your first message was: "${c.opening}"
What you know (do not say it all at once, answer only what is asked):
${c.persona.map((p) => `- ${p}`).join("\n")}
Rules:
- Answer the assistant's latest question in one short sentence.
- If one of the offered chips matches your answer, reply with that chip text exactly.
- If the question is about something your facts do not cover, say you have no preference, or "no" for optional extras.
- Never say "${DESIGN_NOW}". Never invent facts that conflict with the list.
Return {"reply": "..."}.`;

async function runCase(c) {
  const t0 = Date.now();
  const messages = [{ role: "user", text: c.opening }];
  const questions = [];
  let turn;
  for (let i = 0; i < MAX_TURNS; i++) {
    turn = await runTurn({ messages }, { queryFn: agentQuery });
    if (turn.action === "spec") break;
    questions.push(turn.question);
    messages.push({ role: "agent", text: turn.question, kind: "ask" });
    const chat = messages.map((m) => `${m.role === "user" ? "You" : "Assistant"}: ${m.text}`).join("\n");
    const { reply } = UserReply.parse(await userQuery(userSystem(c), `${chat}\nChips offered: ${turn.chips.filter((x) => x !== DESIGN_NOW).join(" | ")}\nYour reply:`, USER_SCHEMA));
    // Some models wrap the reply in JSON a second time: unwrap it.
    let text = reply;
    try { text = JSON.parse(reply).reply ?? reply; } catch {}
    messages.push({ role: "user", text: String(text) });
  }
  const done = turn?.action === "spec";
  const spec = done ? turn.spec : null;
  const result = spec ? solve(spec) : { designs: [] };
  const checksFail = result.designs.flatMap((d) => d.checks.filter((k) => k.level === "fail").map((k) => k.id));
  return {
    id: c.id, done, source: turn?.source ?? null, fallbackNote: turn?.note ?? null,
    ...(spec ? scoreSpec(c.expect, spec) : { pass: false, score: 0, misses: ["no spec"] }),
    questions: questions.length, repeats: repeatedQuestions(questions),
    designs: result.designs.length, checksFail, seconds: (Date.now() - t0) / 1000,
    baseline: scoreSpec(c.expect, parseOffline(c.opening)),
    transcript: messages, spec,
  };
}

async function pool(items, n, fn) {
  const out = []; let next = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i]); } catch (err) { out[i] = { id: items[i].id, error: String(err.message).slice(0, 200), pass: false, score: 0 }; }
      const r = out[i];
      console.log(`${r.pass ? "PASS" : "FAIL"} ${r.id}  score ${r.score?.toFixed(2)}  q ${r.questions ?? "-"}  ${r.error ?? (r.misses ?? []).join("; ")}`);
    }
  }));
  return out;
}

let cases = JSON.parse(await readFile(new URL("./cases.json", import.meta.url), "utf8"));
const only = arg("cases");
if (only) cases = cases.filter((c) => only.split(",").includes(c.id));
cases = cases.slice(0, Number(arg("limit", cases.length)));
console.log(`Agent ${agentCfg.provider}/${agentCfg.model}, simulated user ${userCfg.model}, ${cases.length} cases`);

const results = await pool(cases, Number(arg("concurrency", 2)), runCase);
const ok = results.filter((r) => !r.error);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const summary = {
  agent: `${agentCfg.provider}/${agentCfg.model}`, user: userCfg.model, cases: results.length,
  passRate: mean(results.map((r) => (r.pass ? 1 : 0))), meanScore: mean(results.map((r) => r.score ?? 0)),
  baselinePassRate: mean(ok.map((r) => (r.baseline.pass ? 1 : 0))), baselineScore: mean(ok.map((r) => r.baseline.score)),
  meanQuestions: mean(ok.map((r) => r.questions)), repeats: ok.reduce((a, r) => a + r.repeats, 0),
  offlineFallbacks: ok.filter((r) => r.source === "offline").length, errors: results.length - ok.length,
  solved: ok.filter((r) => r.designs > 0).length, checkFails: ok.filter((r) => r.checksFail.length).length,
  meanSeconds: mean(ok.map((r) => r.seconds)),
};

const pct = (x) => `${Math.round(x * 100)}%`;
const md = [
  `# Pinwright agent eval — ${summary.agent}`, "",
  `Simulated user: ${summary.user}. Cases: ${summary.cases}. ${new Date().toISOString()}`, "",
  "| Metric | Agent | Offline parser |", "|---|---|---|",
  `| Spec exact (pass) | ${pct(summary.passRate)} | ${pct(summary.baselinePassRate)} |`,
  `| Field score | ${pct(summary.meanScore)} | ${pct(summary.baselineScore)} |`,
  `| Questions per case | ${summary.meanQuestions.toFixed(1)} | 0 |`,
  `| Repeated questions | ${summary.repeats} | – |`,
  `| Offline fallbacks / errors | ${summary.offlineFallbacks} / ${summary.errors} | – |`,
  `| Solved / check fails | ${summary.solved} / ${summary.checkFails} | – |`,
  `| Seconds per case | ${summary.meanSeconds.toFixed(1)} | – |`, "",
  "| Case | Pass | Score | Q | Misses |", "|---|---|---|---|---|",
  ...results.map((r) => `| ${r.id} | ${r.pass ? "yes" : "no"} | ${(r.score ?? 0).toFixed(2)} | ${r.questions ?? "-"} | ${r.error ?? (r.misses ?? []).join("; ")} |`),
  "",
].join("\n");

const dir = new URL("./results/", import.meta.url);
await mkdir(dir, { recursive: true });
const name = `${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}-${agentCfg.provider}-${agentCfg.model.replace(/[^\w.-]/g, "_")}`;
await writeFile(new URL(`${name}.json`, dir), JSON.stringify({ summary, results }, null, 2));
await writeFile(new URL(`${name}.md`, dir), md);
console.log(`\n${md.split("\n").slice(4, 14).join("\n")}\n\nSaved evals/results/${name}.md`);
