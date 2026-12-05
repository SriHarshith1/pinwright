// Model picker. Provider, model and URL stay in localStorage. The API key stays in sessionStorage
// (gone when the tab closes) and goes to this page's own server with each chat request only.
const LS = "pinwright.llm", SS = "pinwright.llm.key";

export async function setupLlmSettings({ button, dialog, onChange = () => {} }) {
  const info = await fetch("/api/llm").then((r) => r.json()).catch(() => null);
  if (!info) { button.hidden = true; return { get: () => undefined }; }
  const saved = JSON.parse(localStorage.getItem(LS) || "null");
  const form = dialog.querySelector("form");
  const f = (n) => form.elements[n];
  const byId = Object.fromEntries(info.providers.map((p) => [p.id, p]));
  f("provider").replaceChildren(...info.providers.map((p) => new Option(p.label, p.id)));

  const current = () => {
    const s = JSON.parse(localStorage.getItem(LS) || "null");
    return s && byId[s.provider] ? { ...s, apiKey: sessionStorage.getItem(SS) || "" } : null;
  };
  const label = () => {
    const c = current();
    button.textContent = c ? `${byId[c.provider].label.replace(/ \(.*\)/, "")} · ${c.model}` : `${byId[info.default.provider]?.label.replace(/ \(.*\)/, "") ?? "Model"} · ${info.default.model ?? ""}`;
  };
  const sync = () => {
    const p = byId[f("provider").value];
    f("model").placeholder = p.defaultModel || "model name, for example llama3.1";
    form.querySelector("[data-url]").hidden = !p.needsUrl;
    for (const n of form.querySelectorAll("[data-key]")) n.hidden = !(p.needsKey || p.needsUrl);
    f("apiKey").required = p.needsKey && !(p.id === info.default.provider && info.default.serverKey);
    f("baseUrl").required = p.needsUrl;
    f("model").required = !p.defaultModel;
  };

  button.addEventListener("click", () => {
    const c = current() ?? { provider: info.default.provider, model: "", baseUrl: "" };
    f("provider").value = c.provider; f("model").value = c.model ?? ""; f("baseUrl").value = c.baseUrl ?? ""; f("apiKey").value = c.apiKey ?? "";
    sync();
    dialog.showModal();
  });
  f("provider").addEventListener("change", sync);
  form.addEventListener("submit", (e) => {
    if (e.submitter?.value === "cancel") return;
    if (e.submitter?.value === "reset") { localStorage.removeItem(LS); sessionStorage.removeItem(SS); label(); onChange(); return; }
    const p = byId[f("provider").value];
    localStorage.setItem(LS, JSON.stringify({ provider: p.id, model: f("model").value.trim() || p.defaultModel, baseUrl: f("baseUrl").value.trim() }));
    if (f("apiKey").value) sessionStorage.setItem(SS, f("apiKey").value.trim()); else sessionStorage.removeItem(SS);
    label(); onChange();
  });
  if (saved && !byId[saved.provider]) localStorage.removeItem(LS);
  label();
  return { get: () => current() ?? undefined };
}
