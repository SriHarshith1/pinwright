// Serves the page and two endpoints:
//   POST /api/chat  { messages, lastSpec? } -> ask action, or { action: "spec", spec, source, designs, unmet, note }
//   POST /api/solve { spec }                -> { designs, unmet, note }
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { normalizeSpec } from "./src/spec.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const STATIC = new Set(["public", "src"]);
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml" };
const MAX_BODY = 200_000;

class BadRequest extends Error {}

async function readJson(req) {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > MAX_BODY) throw new BadRequest("request body too large");
  }
  try { return JSON.parse(body || "{}"); } catch { throw new BadRequest("invalid JSON"); }
}

const send = (res, status, data) => res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(data));

export function createApp({ runTurn, solve }) {
  return createServer(async (req, res) => {
    try {
      if (req.method === "POST" && req.url === "/api/chat") {
        const { messages, lastSpec = null } = await readJson(req);
        if (!Array.isArray(messages) || messages.length > 200) throw new BadRequest("messages must be an array");
        const clean = messages.map((m) => ({ role: m?.role === "agent" ? "agent" : "user", text: String(m?.text ?? "").slice(0, 2000), kind: m?.kind }));
        const turn = await runTurn({ messages: clean, lastSpec: lastSpec ? normalizeSpec(lastSpec) : null });
        if (turn.action !== "spec") return send(res, 200, turn);
        return send(res, 200, { ...turn, ...solve(turn.spec), sourceNote: turn.note ?? null });
      }
      if (req.method === "POST" && req.url === "/api/solve") {
        const { spec } = await readJson(req);
        return send(res, 200, solve(normalizeSpec(spec)));
      }
      if (req.method !== "GET") return send(res, 405, { error: "method not allowed" });
      if (req.url === "/") return res.writeHead(302, { location: "/public/" }).end();
      let path = normalize(decodeURIComponent(req.url.split("?")[0]));
      if (path.endsWith("/")) path += "index.html";
      if (!STATIC.has(path.split("/")[1])) return res.writeHead(404).end();
      const file = await readFile(join(ROOT, path)).catch(() => null);
      if (!file) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": TYPES[extname(path)] ?? "application/octet-stream" }).end(file);
    } catch (err) {
      if (err instanceof BadRequest) return send(res, 400, { error: err.message });
      console.error(err);
      if (!res.headersSent) send(res, 500, { error: "server error" });
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { runTurn } = await import("./src/agent.js");
  const { solve } = await import("./src/solver/index.js");
  const port = Number(process.env.PORT) || 5173;
  createApp({ runTurn, solve }).listen(port, () => console.log(`Pinwright on http://localhost:${port}`));
}
