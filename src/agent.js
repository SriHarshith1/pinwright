// One chat turn: Claude either asks one follow-up question (with answer chips) or submits the Spec.
// Claude never chooses pins or chips; the solver does. The SDK uses the local Claude Code login (no API key).
import { z } from "zod/v4";
import { PARTS } from "./catalog.js";
import { SpecSchema, normalizeSpec, parseOffline } from "./spec.js";

export const DESIGN_NOW = "Design it now";
export const MAX_QUESTIONS = 10;
const MODEL = process.env.PINWRIGHT_MODEL ?? "claude-haiku-5-5";

export const ActionSchema = z.object({
  action: z.enum(["ask", "spec"]),
  question: z.string().optional(),
  chips: z.array(z.string()).optional(),
  allowText: z.boolean().optional(),
  spec: SpecSchema.optional(),
}).refine((a) => (a.action === "ask" ? Boolean(a.question && a.chips?.length) : Boolean(a.spec)), "fields must match the action");

const SYSTEM = `You are the requirements agent of Pinwright, a tool that designs microcontroller circuit boards.
You talk with a person who describes a product. Your only job is to fill a Spec. Code picks the chip, pins and layout.

Each turn, return exactly one action:
- {"action":"ask","question":"...","chips":["...","..."],"allowText":true}  one short question, 2 to 5 short answer chips.
- {"action":"spec","spec":{...}}  when you know enough.

Rules:
- Ask until you know the kind and count of every part, the power source (usb or battery) and wireless (none, wifi, ble).
- Also ask about choices that change the board: a screen? a status LED? analog (Hall) or normal keys?
- One question per turn. Never ask about something the person already said.
- Use only these part ids in spec.blocks:
${Object.values(PARTS).map((p) => `  ${p.id}: ${p.label}`).join("\n")}
- Leverless / hitbox / fight stick: 12 buttons (4 directions + 8 attack) plus any macro buttons, usbHid true, socd "neutral".
- Keyboards, macropads, game controllers: usbHid true. Everything else: usbHid false, socd "none".
- rgb_strip count is the number of LEDs.
- Phone alerts, apps, internet: wireless "wifi". Wireless controllers: "ble".
- A requested thing that matches no part id goes in "unsupported" (a short name). Never invent a part id.
- Every default you choose that the person did not state goes in "assumptions" as one short sentence.`;

export async function claudeQuery(system, prompt, schema) {
  const { query } = await import("@anthropic-ai/claude-agent-sdk");
  const run = query({
    prompt,
    options: {
      model: MODEL, effort: "low", systemPrompt: system, tools: [], settingSources: [], persistSession: false, maxTurns: 3,
      outputFormat: { type: "json_schema", schema },
    },
  });
  for await (const message of run) {
    if (message.type !== "result") continue;
    if (message.subtype !== "success" || !message.structured_output) throw new Error(`No answer from Claude (${message.subtype})`);
    return message.structured_output;
  }
  throw new Error("Claude ended without a result");
}

const SCHEMA = z.toJSONSchema(ActionSchema, { target: "draft-7" });

export async function runTurn({ messages = [], lastSpec = null }, { queryFn = claudeQuery } = {}) {
  const lastSpecAt = messages.findLastIndex((m) => m.kind === "spec");
  const asks = messages.slice(lastSpecAt + 1).filter((m) => m.role === "agent" && m.kind === "ask").length;
  const userTexts = messages.filter((m) => m.role === "user" && m.text !== DESIGN_NOW).map((m) => m.text);
  const force = messages.at(-1)?.text === DESIGN_NOW || asks >= MAX_QUESTIONS;
  const offline = (note) => {
    if (!lastSpec) return { action: "spec", spec: parseOffline(userTexts.join(". ")), source: "offline", note };
    // Editing an existing board: keep it, and add only the parts the newest message names.
    const added = parseOffline(userTexts.at(-1) ?? "");
    const spec = normalizeSpec({ ...lastSpec, blocks: [...lastSpec.blocks, ...added.blocks.filter((b) => b.part !== "battery" || lastSpec.power !== "battery")],
      power: added.power === "battery" ? "battery" : lastSpec.power, wireless: added.wireless !== "none" ? added.wireless : lastSpec.wireless });
    return { action: "spec", spec, source: "offline", note: `${note} The offline parser can only add parts to the current board.` };
  };

  const prompt = [
    messages.map((m) => `${m.role === "user" ? "User" : "Agent"}: ${m.text}`).join("\n"),
    lastSpec ? `\nThe board already exists. Current spec — edit this spec to apply the user's latest request, keep everything else:\n${JSON.stringify(lastSpec)}` : "",
    force ? `\nYou MUST submit_spec now (action "spec"). Fill anything unknown with sensible defaults and list them in assumptions.` : "",
  ].join("\n");

  let action;
  try {
    action = ActionSchema.parse(await queryFn(SYSTEM, prompt, SCHEMA));
  } catch (err) {
    return offline(`Claude unavailable, used the offline parser (${String(err.message).split("\n")[0].slice(0, 120)})`);
  }
  if (action.action === "spec") return { action: "spec", spec: normalizeSpec(action.spec), source: "claude" };
  if (force) return offline("Claude kept asking after the question limit, so the offline parser filled the spec.");
  const chips = action.chips.map((c) => c.trim()).filter((c) => c && c !== DESIGN_NOW).slice(0, 5);
  return { action: "ask", question: action.question, chips: [...chips, DESIGN_NOW], allowText: action.allowText ?? true };
}
