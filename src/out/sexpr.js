// Minimal s-expression helpers for KiCad files: quote strings when writing, parse to nested arrays when checking.

export const q = (s) => `"${String(s).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

export const n = (v) => String(Math.round(v * 10000) / 10000);

export function parse(text) {
  let i = 0;
  const stack = [[]];
  while (i < text.length) {
    const c = text[i];
    if (c === "(") { stack.push([]); i++; }
    else if (c === ")") {
      if (stack.length < 2) throw new Error(`Unexpected ")" at ${i}`);
      const done = stack.pop();
      stack[stack.length - 1].push(done);
      i++;
    } else if (c === '"') {
      let s = "";
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === "\\") i++;
        s += text[i++];
      }
      if (i >= text.length) throw new Error("Unterminated string");
      stack[stack.length - 1].push(s);
      i++;
    } else if (/\s/.test(c)) i++;
    else {
      let s = "";
      while (i < text.length && !/[\s()"]/.test(text[i])) s += text[i++];
      stack[stack.length - 1].push(s);
    }
  }
  if (stack.length !== 1 || stack[0].length !== 1) throw new Error("Unbalanced s-expression");
  return stack[0][0];
}
