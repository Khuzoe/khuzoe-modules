// Compile CAT subscriptions once. The declaration is shared with CAT so a new
// pass cannot silently go missing from a separate list of engine bindings.
import {checks,plans as traits} from "../blocks/traits.mjs";
import {appliedRules} from "../editions.mjs";
const scope = "khuzoe-automations";
const groups = ["roll", "save", "check", "skill", "tool", "effect", "combat", "region", "move", "aura"];
const once = new Set(["itemPreItemRoll", "itemPreambleComplete", "itemRollFinished"]);
const plans = new Map(), subscriptions = new Map(), sessions = new WeakMap();
const identity = d => d.rules + ":" + d.identifier;
export const keyOf = d => identity(d) + ":" + d.type;
const totals = () => ({executions:0, legacy:0, duplicates:0, partial:0, errors:0});
let isEnabled = () => false;
export function setSelector(selector) { isEnabled = selector; }

const delegated = new Map();
function delegate(mode, event, identifiers) {
  for (const id of identifiers) delegated.set(id, {mode, event});
}
delegate("passive", "feature", ["masters-flourish", "great-stature", "master-of-runes", "runic-juggernaut", "salvaculo-ragionato"]);
delegate("passive", "rangeAndBonus", ["aura-of-protection", "aura-of-courage"]);
delegate("passive", "armorModel", ["powered-steps", "dampening-field"]);
delegate("native", "activeEffect", ["bless", "shield", "shield-of-faith", "protection-from-evil-and-good", "reliable-talent", "evasion"]);
delegate("native", "activity", ["cunning-action"]);
delegate("summon", "intercept", ["create-eldritch-cannon", "mano-tonante", "nythera-torna", "summon-fey", "conjure-fey", "conjure-woodland-beings"]);

export function recordDefinition(data, pilot) {
  if (data.source !== scope) return;
  const {identifier, rules, type, uuid, notes} = data;
  const spec = delegated.get(identifier);
  const mode = pilot ? "steps" : spec?.mode ?? "events";
  const plan = {identifier, rules, type, uuid, notes, mode, stats:totals(), events:{}};
  if (spec) plan.events[spec.event] = [{action:spec.event}];
  plans.set(keyOf(data), plan);
}

// Passive sources use the same operations in and outside CAT, including on
// clients where catReady has not yet fired. Preserve native synchronous returns.
export function intrinsic(identifier, fallback, operation, rules = "2014", type = "feat") {
  const plan = plans.get(keyOf({identifier, rules, type}));
  if (!plan) return fallback();
  if (!isEnabled(plan)) {
    plan.stats.legacy++;
    return fallback();
  }
  return invoke(plan.stats, operation);
}

function invoke(stats, operation) {
  stats.executions++;
  try {
    const result = operation();
    if (typeof result?.then === "function") return Promise.resolve(result).catch(error => {
      stats.errors++;
      throw error;
    });
    return result;
  } catch (error) {
    stats.errors++;
    throw error;
  }
}

// Context can refer to the attacking item for reactions. Prefer CAT's own
// source document. Armor weapons and feat versions have independent settings.
function resolvePlan(key, context) {
  const source = context?.document;
  const type = (source?.documentName === "Item" ? source : context?.item ?? context?.workflow?.item)?.type;
  return plans.get(key + ":" + type) ?? plans.get(key + ":feat") ?? plans.get(key + ":spell") ?? plans.get(key + ":weapon");
}

function makeHandler(key, step, trigger, common) {
  const legacy = trigger.macro;
  const operation = trigger.engine?.run ?? legacy;
  if (typeof operation !== "function" || typeof legacy !== "function" || !step.pass) throw Error("Azione CAT non valida · " + key);
  return function dispatch(...args) {
    const context = args[0], workflow = context?.workflow;
    const plan = resolvePlan(key, context);
    const stats = plan?.stats ?? common;
    let cast;
    // A reaction, damage per target and turn hooks may validly repeat. Only
    // item phases are once per workflow, card, activity and indexed handler.
    if (step.item && workflow && typeof workflow === "object") {
      let history = sessions.get(workflow);
      if (!history) sessions.set(workflow, history = new Map());
      const id = (plan ? keyOf(plan) : key) + "/" + (workflow.activity?.id ?? "");
      const card = workflow.itemCardUuid || (workflow.itemCardId && "ChatMessage." + workflow.itemCardId);
      cast = history.get(id);
      if (!cast || (card && cast.card && cast.card !== card)) {
        cast = {enabled: isEnabled(plan ?? step), results: new Map()};
        history.set(id, cast);
      }
      if (card) cast.card = card;
    }
    if (!(cast?.enabled ?? isEnabled(plan ?? step))) {
      stats.legacy++;
      return legacy.apply(this, args);
    }
    const execute = () => invoke(stats, () => operation.apply(this, args));
    if (!cast || !step.once) return execute();
    if (cast.results.has(step.id)) {
      stats.duplicates++;
      if (cast.failed?.has(step.id)) throw cast.failed.get(step.id);
      return cast.results.get(step.id);
    }
    // Reserve before executing. Preserve synchronous cancellation values.
    // A cancelled pre-roll can be retried after the player fixes the input.
    cast.results.set(step.id, undefined);
    const complete = value => {
      if (workflow.aborted && step.pass === "itemPreItemRoll") cast.results.delete(step.id);
      else cast.results.set(step.id, value);
      return value;
    };
    let result;
    try { result = execute(); }
    catch (error) {
      // Preserve the synchronous failure, including when CAT repeats it.
      cast.failed ??= new Map();
      cast.failed.set(step.id, error);
      throw error;
    }
    if (typeof result?.then !== "function") return complete(result);
    const task = Promise.resolve(result).then(complete);
    cast.results.set(step.id, task);
    return task;
  };
}

export function compileEventPlan(definition) {
  if (definition.source !== scope) return definition;
  const key = identity(definition);
  const compiled = {...definition};
  const common = totals(), events = {};
  for (const group of groups) {
    if (!definition[group]) continue;
    compiled[group] = definition[group].map((trigger, index) => {
      const {engine, ...cat} = trigger;
      const event = group + "." + trigger.pass;
      const step = Object.freeze({
        id:event + "." + index, identifier:definition.identifier, rules:definition.rules,
        pass:trigger.pass, priority:trigger.priority, item:group === "roll" && trigger.pass.startsWith("item"),
        once:group === "roll" && once.has(trigger.pass) && !engine?.repeat,
        action:engine?.name || trigger.macro.name || definition.identifier + "." + trigger.pass
      });
      (events[event] ??= []).push(step);
      return {...cat, macro:makeHandler(key, step, trigger, common)};
    });
  }
  subscriptions.set(key, {events, common});
  return compiled;
}

export function programRules() {
  return Array.from(plans.values(), plan => {
    const {stats, ...data} = plan;
    return {...data, events:subscriptions.get(identity(plan))?.events ?? data.events};
  });
}
export function programStatus() {
  return programRules().filter(row => row.mode !== "steps").map(row => ({
    ...row, events:Object.keys(row.events), enabled:isEnabled(row), registered:!!Object.keys(row.events).length,
    ...plans.get(keyOf(row)).stats
  }));
}
export function auxiliaryStatus() {
  return [...subscriptions].filter(([key]) => !resolvePlan(key)).map(([key,{events, common}]) => ({
    key, events:Object.keys(events), ...common
  }));
}

// Context is supplied by the owning class at the point where it needs the
// answer. Never install a second copy of an armor bonus or an aura.
const passives = new Map([
  ...checks.map(id => [id, ({items})=>{
    const candidates=rows(items);
    const key=item=>item.system?.identifier??item.flags?.cat?.identifier??null;
    const features=candidates.map(key);
    if(traits.runSync("trait."+id,{features}))return candidates[features.indexOf(id)];
  }]),
  ...["aura-of-protection","aura-of-courage","powered-steps","dampening-field"].map(id=>[id,
    input=>traits.runSync("trait."+id,{range:input.range??null,charisma:Number(input.charisma??0),
      model:input.model??null,otherSteps:!!input.otherSteps})])
]);
export function passive(id, input, fallback) {
  const operation = passives.get(id);
  if (!operation) return fallback();
  return intrinsic(id, fallback, () => operation(input), id === "salvaculo-ragionato" ? "2024" : "2014");
}
export function previewPassive(id, input) {
  if (!passives.has(id)) throw Error("Capacità passiva sconosciuta");
  return passives.get(id)(input);
}

const requiredKeys = {
  bless:["abilities.save","mwak.attack","msak.attack","rsak.attack","rwak.attack"].map(k => "system.bonuses." + k),
  evasion:["flags.midi-qol.superSaver.dex"], "reliable-talent":["flags.dnd5e.reliableTalent"],
  "protection-from-evil-and-good":["flags.midi-qol.grants.disadvantage.attack.all"],
  shield:["system.attributes.ac.bonus"], "shield-of-faith":["system.attributes.ac.bonus"]
};
const rows = value => Array.from(value?.values?.() ?? Object.values(value ?? {}));
export function inspectNative(item) {
  const id = item?.system?.identifier;
  if (id === "cunning-action") {
    return rows(item.system.activities).filter(a => a.activation?.type === "bonus").length >= 3 ? [] : ["bonus"];
  }
  const changes = rows(item?.effects).filter(e => !e.disabled).flatMap(e => rows(e.system?.changes));
  return (requiredKeys[id] ?? []).filter(k => !changes.some(c => c.key === k));
}

// D&D5e and DAE remain the sole writers. Detect stale copies when imported
// or used without applying duplicate modifiers or interrupting preUseActivity.
export function checkNative(item) {
  const id = item?.system?.identifier;
  if (item?.flags?.cat?.automation?.source !== scope || delegated.get(id)?.mode !== "native") return;
  intrinsic(id, () => {}, () => {
    const missing = inspectNative(item);
    if (missing.length) {
      const plan = plans.get(keyOf({identifier:id, rules:"2014", type:item.type}));
      if (plan) plan.stats.partial++;
      console.warn("Khuzoe | Configurazione nativa incompleta", item.uuid, missing);
    }
  }, appliedRules(item) || "2014", item.type);
}
