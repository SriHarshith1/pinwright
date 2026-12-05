// Chat state without the DOM: one turn in flight at a time, so a double click sends one turn.

export function createChat({ send, onChange = () => {} }) {
  const state = { messages: [], busy: false, lastSpec: null, designs: [], unmet: null, note: null, source: null, sourceNote: null };

  async function submit(text) {
    const t = String(text ?? "").trim();
    if (state.busy || !t) return false;
    state.messages.push({ role: "user", text: t });
    state.busy = true;
    onChange(state);
    try {
      const res = await send(state.messages.map(({ role, text, kind }) => ({ role, text, kind })), state.lastSpec);
      if (res.action === "ask") {
        state.messages.push({ role: "agent", text: res.question, kind: "ask", chips: res.chips ?? [], allowText: res.allowText !== false });
      } else {
        state.lastSpec = res.spec;
        state.designs = res.designs ?? [];
        state.unmet = res.unmet ?? null;
        state.note = res.note ?? null;
        state.source = res.source;
        state.sourceNote = res.note && res.source === "offline" ? res.note : null;
        const n = state.designs.length;
        state.messages.push({
          role: "agent", kind: "spec",
          text: n ? `Here ${n === 1 ? "is 1 board" : `are ${n} boards`} for your ${res.spec.product}. Ask me to change anything.`
            : `I could not fit this on any chip: ${state.unmet}`,
        });
      }
    } catch (err) {
      state.messages.push({ role: "agent", kind: "error", text: `Something went wrong: ${err.message}` });
    } finally {
      state.busy = false;
      onChange(state);
    }
    return true;
  }

  return { state, submit, choose: submit };
}
