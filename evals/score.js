// Scores one finished spec against a case's expectations. Fields the case leaves out are not scored.
// expect.blocks: { part: count | [min, max] }. expect.optional: parts that may appear or not.

const FIELDS = ["power", "wireless", "usbHid", "socd"];

export function scoreSpec(expect, spec) {
  const misses = [];
  let total = 0;
  const got = Object.fromEntries((spec?.blocks ?? []).map((b) => [b.part, b.count]));
  for (const [part, want] of Object.entries(expect.blocks ?? {})) {
    total++;
    const [lo, hi] = Array.isArray(want) ? want : [want, want];
    const n = got[part] ?? 0;
    if (n < lo || n > hi) misses.push(`${part}: want ${lo === hi ? lo : `${lo}-${hi}`}, got ${n}`);
  }
  total++;
  const allowed = new Set([...Object.keys(expect.blocks ?? {}), ...(expect.optional ?? [])]);
  const extra = Object.keys(got).filter((p) => !allowed.has(p));
  if (extra.length) misses.push(`extra parts: ${extra.join(", ")}`);
  for (const f of FIELDS) {
    if (!(f in expect)) continue;
    total++;
    if (spec?.[f] !== expect[f]) misses.push(`${f}: want ${expect[f]}, got ${spec?.[f]}`);
  }
  for (const name of expect.unsupported ?? []) {
    total++;
    if (!(spec?.unsupported ?? []).some((u) => u.toLowerCase().includes(name.toLowerCase()))) misses.push(`unsupported: ${name} not flagged`);
  }
  return { pass: misses.length === 0, score: (total - misses.length) / total, misses };
}

const FILLER = new Set("the and you your should would want will does with for from have that this what which how many much any are can board controller device".split(" "));
const words = (s) => new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2 && !FILLER.has(w)));

// A question counts as a repeat when most of its words match an earlier question.
export function repeatedQuestions(questions) {
  const seen = [];
  let repeats = 0;
  for (const q of questions) {
    const w = words(q);
    if (seen.some((s) => {
      const both = [...w].filter((x) => s.has(x)).length;
      return both / Math.min(w.size, s.size) >= 0.75;
    })) repeats++;
    seen.push(w);
  }
  return repeats;
}
