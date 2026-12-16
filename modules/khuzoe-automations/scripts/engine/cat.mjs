import {CANCEL} from "./core.mjs";
import {executionId, trace} from "../automation-runtime.mjs";

const passes = Object.freeze({
  itemPreItemRoll: "beforeUse",
  itemPreambleComplete: "prepare",
  itemDamageRollBonuses: "damageBonus",
  itemRollFinished: "finish"
});

// A CAT macro is registered exactly once. Keep the route stable even if the GM
// changes settings between the dialog and resolution of the same cast.
export function createCatAdapter(catalog, enabled) {
  const local = new WeakMap();
  const messages = new WeakMap();
  const counters = new Map();

  function session(workflow, item, rule) {
    const message = workflow.itemCardUuid || (workflow.itemCardId ? "ChatMessage." + workflow.itemCardId : null);
    const owner = workflow.actor ?? item.actor ?? item;
    const key = rule.rules + ":" + rule.identifier;
    const byWorkflow = local.get(workflow) ?? new Map();
    local.set(workflow, byWorkflow);
    let current = byWorkflow.get(key);
    if (message && typeof owner === "object") {
      // The card may only appear after the first callback. Adopt it without
      // forgetting a preceding choice or running the old payment path again.
      const history = messages.get(owner) ?? new Map();
      messages.set(owner, history);
      const identity = message + ":" + key;
      if (current?.message && current.message !== message) current = null;
      current = history.get(identity) ?? current;
      if (!current) current = {engine: enabled(rule), events: new Map()};
      current.message = message;
      if (!history.has(identity) && history.size >= 128) history.delete(history.keys().next().value);
      history.set(identity, current);
    }
    current ??= {engine: enabled(rule), events: new Map()};
    byWorkflow.set(key, current);
    return current;
  }

  function bind(compiled, trigger, stats) {
    const {rule} = compiled;
    const event = passes[trigger.pass];
    return async function dispatch(context = {}) {
      const {workflow, document} = context;
      const item = document?.documentName === "Item" ? document : context.item ?? workflow?.item;
      if (!workflow || !item) return;
      // Only a compatible item can opt into this definition. Dynamic item
      // snapshots can omit type, while CAT still supplies the correct macro.
      if (item.type && item.type !== rule.type) return trigger.macro.call(this, context);
      const cast = session(workflow, item, rule);
      if (!cast.engine) {
        stats.legacy++;
        return trigger.macro.call(this, context);
      }
      if (!rule.events[event] || workflow.aborted || workflow.activity?.midiProperties?.automationOnly
        || (!rule.allowInternal && workflow.workflowOptions?.khuzoeInternalActivity)) return;
      if (cast.events.has(event)) {
        stats.duplicates++;
        return cast.events.get(event);
      }
      if (cast.cancelled) return;
      const key = executionId(workflow);
      const stopped = () => Boolean(workflow.aborted || cast.cancelled);
      // Install the promise before executing a handler, including synchronous
      // re-entry. Never fall through to legacy on partial writes or exceptions.
      const task = Promise.resolve().then(async () => {
        stats.executions++;
        const label = "Motore · " + rule.identifier + " · " + event;
        try {
          let partial = false;
          const outcome = await compiled.execute(event, {workflow, item, stopped, key, partial: () => { partial = true; }});
          if (partial) stats.partial++;
          if (outcome === CANCEL) cast.cancelled = true;
          trace(key, label, stopped() ? "annullato" : partial ? "incompleto" : "eseguito");
          if (outcome === CANCEL) return true;
        } catch (error) {
          stats.errors++;
          cast.cancelled = true;
          trace(key, label, "errore");
          throw error;
        }
      });
      cast.events.set(event, task);
      return task;
    };
  }

  function route(definition) {
    if (definition.source !== "khuzoe-automations") return definition;
    const compiled = catalog.find(definition.rules, definition.identifier);
    if (!compiled) return definition;
    const {rule} = compiled;
    const triggers = definition.roll ?? [];
    const provided = triggers.map(t => passes[t.pass]);
    if (provided.some(event => !event) || new Set(provided).size !== triggers.length
      || Object.keys(rule.events).some(event => !provided.includes(event))) {
      throw Error("Registrazione CAT incompatibile · " + rule.identifier);
    }
    const stats = {executions: 0, legacy: 0, duplicates: 0, partial: 0, errors: 0};
    counters.set(rule, stats);
    return {...definition, roll: triggers.map(({engine, ...trigger}) => ({...trigger, macro: bind(compiled, trigger, stats)}))};
  }
  return {
    route,
    status: () => catalog.list().map(rule => ({
      identifier: rule.identifier, rules: rule.rules, type: rule.type, events: Object.keys(rule.events),
      enabled: enabled(rule), registered: counters.has(rule), ...counters.get(rule)
    }))
  };
}
