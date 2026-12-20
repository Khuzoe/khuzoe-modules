// The rule compiler has no dependency on Foundry. Only named operations
// supplied by the host can run. Rules contain data, never JavaScript expressions.
import {compile} from "../blocks/core.mjs";
import {catalogAction,catalogPhase} from "../blocks/catalog.mjs";
export const CANCEL = Symbol("cancel");
export const REJECTED = Symbol("rejected");
export const EVENTS = Object.freeze(["beforeUse", "prepare", "damageBonus", "finish"]);

function freezeData(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value)) return value;
  if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) throw Error("Dati della regola non validi");
  for (const child of Object.values(value)) freezeData(child);
  return Object.freeze(value);
}

function fields(data, allowed, label) {
  if (!data || Array.isArray(data) || typeof data !== "object") throw Error(label + " · oggetto richiesto");
  for (const key of Object.keys(data)) if (!allowed.includes(key)) throw Error(label + " · campo sconosciuto " + key);
}

function lookup(table, name, label) {
  if (typeof name !== "string" || !Object.hasOwn(table, name)) throw Error(label + " · riferimento sconosciuto " + name);
  return table[name];
}

function compileStep(step, services, label) {
  fields(step, ["action", "targets", "when", "params", "limit", "suggested", "cost", "isolate"], label);
  const action = lookup(services.actions, step.action, label);
  const select = lookup(services.targets, step.targets ?? "cast", label);
  const condition = step.when === undefined ? null : lookup(services.conditions, step.when, label);
  const cost = step.cost === undefined ? null : lookup(services.costs, step.cost, label);
  if (step.suggested !== undefined && (!Number.isSafeInteger(step.suggested) || step.suggested < 1 || step.limit)) throw Error(label + " · suggerimento non valido");
  if (step.limit !== undefined && (!Number.isSafeInteger(step.limit) || step.limit < 1)) throw Error(label + " · limite non valido");
  if (step.isolate !== undefined && typeof step.isolate !== "boolean") throw Error(label + " · isolamento non valido");
  if (action.targets && !action.targets.includes(step.targets ?? "cast")) throw Error(label + " · bersaglio incompatibile");
  if (step.isolate && (cost || action.payable)) throw Error(label + " · costo concorrente non ammesso");
  const params = step.params ?? {};
  fields(params, action.fields ?? [], label);
  action.validate?.(params);
  if (cost && !action.payable) throw Error(label + " · costo incompatibile");
  if (!cost && action.payable) throw Error(label + " · manca il costo");
  const op=catalogAction(step).op;
  return async (context,plans,{program,isolate,suggested,limit}) => {
    const targets = select(context);
    if (suggested) services.advise?.(context.workflow, targets.length, suggested);
    const count = Math.min(targets.length, limit ?? Infinity);
    const apply = async (target, i) => {
      if (context.stopped()) return;
      const current = {...context, target, index: i + 1};
      try {
        return await plans.run(program,{},{
          "condition.test":()=>!!condition(current),
          [op]:async({params})=>{
            const run=()=>action.run(current,params);
            const result=cost?await cost(current,run):await run();
            if(result===REJECTED){context.partial();services.failure(current);}
            return result===CANCEL?"cancel":null;
          }
        });
      } catch (error) {
        if (!isolate) throw error;
        context.partial();
        services.failure(current, error);
      }
    };
    if (isolate) {
      // Only independent targets run in parallel. Each target has its own lock
      // and compensation; a failure cannot roll back a successful sibling.
      const selected = count === targets.length ? targets : targets.slice(0, count);
      if (services.independent) await services.independent(selected, apply);
      else await Promise.all(selected.map(apply));
      return;
    }
    for (let i = 0; i < count; i++) {
      if (await apply(targets[i], i) === "cancel") return "cancel";
    }
  };
}

export function compileCatalog(definitions, services) {
  const rules = new Map();
  for (const input of definitions) {
    const rule = freezeData(structuredClone(input));
    const {identifier, rules: edition, type, events} = rule;
    fields(rule, ["identifier", "rules", "type", "events", "allowInternal"], identifier);
    if (typeof identifier !== "string" || !/^[a-z0-9-]+$/.test(identifier) || !["2014", "2024"].includes(edition)
      || !["spell", "feat", "weapon"].includes(type)
      || (rule.allowInternal !== undefined && typeof rule.allowInternal !== "boolean")) throw Error("Regola non valida · " + identifier);
    // CAT keys item macros by edition and identifier. Reject ambiguous pairs.
    const key = edition + ":" + identifier;
    if (rules.has(key)) throw Error("Regola duplicata · " + key);
    fields(events, EVENTS, key);
    if (!Object.keys(events).length) throw Error("Nessun evento · " + key);
    const plans = new Map();
    for (const [event, steps] of Object.entries(events)) {
      if (!Array.isArray(steps) || !steps.length) throw Error(key + " · evento vuoto " + event);
      const adapters=steps.map(step=>compileStep(step,services,key+"/"+event));
      const [entry,...children]=catalogPhase(rule,event);
      const runner=compile([entry,...children]);
      const byId=new Map(children.map(({id},i)=>[id,adapters[i]]));
      plans.set(event,async context=>runner.run(entry.id,{},{
        "target.each":args=>context.stopped()?"cancel":byId.get(args.program)(context,runner,args)
      }));
    }
    const execute = async (event, context) => {
      if (context.stopped()) return;
      const result=await plans.get(event)?.({...context,rule,event});
      if(result==="cancel")return CANCEL;
    };
    rules.set(key, Object.freeze({rule, execute}));
  }
  return Object.freeze({
    find: (edition, identifier) => rules.get(edition + ":" + identifier),
    list: () => [...rules.values()].map(({rule}) => rule)
  });
}
