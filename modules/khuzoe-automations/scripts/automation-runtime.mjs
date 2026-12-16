import {updateDocumentSafely} from "./cat-compat.mjs";

export function effectiveMaximum(hp) {
  return Math.max(0, Number(hp?.effectiveMax ?? (Number(hp?.max ?? 0) + Number(hp?.tempmax ?? 0))));
}

export function activeEffect(effect) {
  return Boolean(effect && !effect.disabled && !effect.isSuppressed && effect.active !== false && !effect.duration?.expired);
}

const executions = new WeakMap();
export function executionId(workflow) {
  if (!workflow) return null;
  const message = workflow.itemCardUuid || workflow.itemCardId;
  if (message) return message;
  let key = executions.get(workflow);
  if (!key) {
    const id = workflow.id;
    key = id && id !== workflow.activity?.uuid && id !== workflow.activity?.id
      ? id : globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    executions.set(workflow, key);
  }
  return key;
}

const scope = "khuzoe-automations";
let enabled = false;
let sequence = 0;
const history = new Map();

// Never store documents, UUIDs, names, errors or arbitrary workflow data in exported events.
export function trace(key, event, status, {before, after, cost, target, maximum} = {}) {
  if (!enabled || !globalThis.game?.user?.isGM) return;
  key ||= Symbol();
  if (!history.has(key)) {
    if (history.size >= 50) history.delete(history.keys().next().value);
    history.set(key, {run: ++sequence, events: []});
  }
  const {events} = history.get(key);
  const entry = {event, status};
  for (const [field, value] of Object.entries({before, after, cost, target, maximum})) {
    if (Number.isFinite(value)) entry[field] = value;
  }
  if (events.length >= 100) events.shift();
  events.push(entry);
}

export const diagnostics = Object.freeze({
  read: () => globalThis.game?.user?.isGM ? structuredClone([...history.values()]) : [],
  clear: () => history.clear(),
  export: () => {
    const json = JSON.stringify(diagnostics.read(), null, 2);
    const save = globalThis.foundry?.utils?.saveDataToFile ?? globalThis.saveDataToFile;
    save?.(json, "application/json", "khuzoe-diagnostica.json");
    return json;
  }
});

export function observeTrigger(macro, identifier, pass) {
  return function(...args) {
    if (!enabled || !globalThis.game?.user?.isGM) return macro.apply(this, args);
    const workflow = args[0]?.workflow;
    if (!workflow) return macro.apply(this, args);
    const key = executionId(workflow);
    const label = identifier + " · " + pass;
    const complete = value => {
      trace(key, label, workflow.aborted ? "annullato" : "eseguito");
      return value;
    };
    const failed = error => {
      trace(key, label, "errore");
      throw error;
    };
    // Several CAT callbacks are synchronous and use the exact return value.
    let result;
    try { result = macro.apply(this, args); }
    catch (error) { return failed(error); }
    return result?.then ? result.then(complete, failed) : complete(result);
  };
}

function registerHistoryMenu() {
  const Base = globalThis.foundry?.applications?.api?.ApplicationV2;
  if (!Base || !game.settings.registerMenu) return;
  class AutomationHistory extends Base {
    static DEFAULT_OPTIONS = {
      id: "khuzoe-automation-history", position: {width: 760, height: 525},
      window: {title: "Khuzoe · Cronologia delle automazioni", resizable: true}
    };
    async _renderHTML() {
      const root = document.createElement("section");
      root.style.overflow = "auto";
      const toolbar = document.createElement("div");
      toolbar.className = "flexrow";
      const action = (label, fn) => {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.addEventListener("click", fn);
        toolbar.append(button);
      };
      action("Aggiorna", () => this.render());
      action("Esporta JSON", () => diagnostics.export());
      action("Svuota", () => { diagnostics.clear(); this.render(); });
      root.append(toolbar);
      const runs = diagnostics.read();
      if (!runs.length) {
        const p = document.createElement("p");
        p.textContent = enabled ? "Nessuna esecuzione registrata in questo client." : "Attiva la diagnostica nelle impostazioni di Khuzoe e ripeti il lancio.";
        root.append(p);
      }
      for (const {run, events} of runs.reverse()) {
        const heading = document.createElement("h3");
        heading.textContent = "Esecuzione " + run;
        root.append(heading);
        const table = document.createElement("table");
        const row = (cells, tag) => {
          const tr = table.insertRow();
          for (const value of cells) {
            const cell = document.createElement(tag);
            cell.textContent = String(value ?? "—");
            tr.append(cell);
          }
        };
        row(["Evento", "Esito", "Bersaglio", "Prima", "Dopo", "Max", "Quantità"], "th");
        for (const e of events) row([e.event, e.status, e.target, e.before, e.after, e.maximum, e.cost], "td");
        root.append(table);
      }
      return root;
    }
    _replaceHTML(result, content) { content.replaceChildren(result); }
  }
  game.settings.registerMenu(scope, "automationHistory", {
    name: "Cronologia delle automazioni", label: "Apri cronologia", icon: "fa-solid fa-clock-rotate-left",
    hint: "Esecuzioni recenti del GM e saldi verificati. Esportazione JSON senza nomi o identificativi dei personaggi.",
    type: AutomationHistory, restricted: true
  });
}

export function registerDiagnostics() {
  registerHistoryMenu();
  const change = value => { enabled = Boolean(value); if (!enabled) diagnostics.clear(); };
  game.settings.register(scope, "diagnostics", {
    name: "Diagnostica locale delle automazioni", scope: "client", config: true, restricted: true, type: Boolean,
    hint: "Solo GM. Conserva in memoria fino a 50 esecuzioni locali. Disattiva per svuotare la cronologia.",
    default: false, onChange: change
  });
  change(game.settings.get(scope, "diagnostics"));
}

// Foundry hooks can veto a write without throwing. A returned UUID alone is not a receipt.
export async function writeBalances(document, changes, {key, event = "saldo", local = false, ...options} = {}) {
  const fields = Object.keys(changes);
  const read = (object, path) => path.split(".").reduce((o, field) => o?.[field], object);
  const before = fields.map(path => Number(read(document, path) ?? 0));
  if (!fields.length || fields.some(path => !Number.isFinite(changes[path]))) return false;
  const result = local ? await document.update(changes, options) : await updateDocumentSafely(document, changes, options);
  let ok = true;
  fields.forEach((path, i) => {
    const after = Number(read(result?.system ? result : document, path));
    const raw = path === "system.attributes.hp.value" ? read(document._source, path) : undefined;
    const confirmed = after === changes[path] && (raw == null || Number(raw) === changes[path]);
    if (!confirmed) ok = false;
    trace(key, event, confirmed ? "confermato" : "rifiutato", {before: before[i], after, cost: Math.abs(changes[path] - before[i])});
  });
  return ok;
}
