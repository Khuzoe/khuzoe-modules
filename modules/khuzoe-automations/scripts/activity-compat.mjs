import {combat as combatService} from "./runtime/combat-provider.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {overrideSelf} from "./engine/selection.mjs";
import {advise} from "./engine/targets.mjs";
import {observeTrigger} from "./automation-runtime.mjs";
import {combatCallback} from "./combat-events.mjs";
/** Khuzoe's boundary with CAT. Never changes the source Item or CAT's public API. */
const clone = value => globalThis.foundry?.utils?.deepClone?.(value) ?? structuredClone(value);

// Midi's item-priority fallback can't see effects created by a completion
// handler. Only suppress that fallback on this action, never on a stored item.
export function preferOwnEffect(w,eligible){
  if(!w||w.aborted||w.forceApplyEffects||w.workflowOptions?.khuzoeInternalActivity)return;
  const a=w.activity,src=a?.item,f=src?.flags,scope="khuzoe-automations";
  if(!src||!a.midiProperties||f?.[scope]?.manualOnly||a.midiProperties.automationOnly)return;
  if(!globalThis.game?.modules?.get?.("dfreds-convenient-effects")?.active||
     combatService()?.configSettings?.()?.autoCEEffects!=="itempri")return;
  if(![undefined,"default"].includes(a.midiProperties.autoCEEffects)||a.effects?.size||a.effects?.length)return;
  const managed=f?.cat?.automation?.source===scope&&f.cat.macros?.roll?.some(m=>m.source===scope);
  if(!managed&&!f?.[scope]?.recipe&&!eligible(src,a))return;
  const copy=src.clone({system:{activities:{[a.id]:{midiProperties:{autoCEEffects:"none"}}}}},{keepId:true});
  const use=copy.system.activities.get(a.id);
  if(!use||use===a||use.midiProperties===a.midiProperties||use.midiProperties?.autoCEEffects!=="none")return;
  w.activity=use;
}

/** Only the transient copies used for this Midi roll may ignore targeting limits. */
export function prepareManualActivity(activity, usage, extension=false) {
  const workflow = usage?.workflow;
  const item = activity?.item;
  const options = workflow?.workflowOptions;
  if (!workflow || !item || options?.isOverTime || (options?.khuzoeInternalActivity && !options.khuzoeManualTarget)) return;
  const flags = item.flags?.["khuzoe-automations"];
  const spell=item.type==="spell"&&!activity.midiProperties?.automationOnly;
  if (!extension && !spell && item.flags?.cat?.automation?.source !== "khuzoe-automations" && !flags?.weaponCantrip
    && !flags?.grantedBy && !options?.khuzoeManualTarget && item.system?.identifier !== "khuzoe-shadow-blade-weapon") return;
  if (item.actor?.items?.get?.(item.id) === item) return;
  workflow.workflowOptions ??= {};
  workflow.workflowOptions.allowIncapacitated = true;
  usage.midiOptions ??= {};
  usage.midiOptions.workflowOptions ??= {};
  usage.midiOptions.workflowOptions.allowIncapacitated = true;
  const affects = activity.target?.affects;
  const stored = item.actor?.items?.get?.(item.id)?.system?.activities?.get?.(activity.id);
  // Some imports describe Detect Magic's sense with a radius. The
  // selected creatures receive the sense, the caster keeps concentration.
  // Keep the original radius for an ordinary cast with no other recipient.
  const template=activity.target?.template;
  if(spell&&item.system?.identifier==="detect-magic"&&item.flags?.cat?.automation?.source==="khuzoe-automations"
    &&activity.range?.units==="self"&&template?.type==="radius"&&template!==stored?.target?.template
    &&(!affects?.type||affects.type==="self")&&!flags?.manualOnly
    &&overrideSelf(workflow,usage,{item,target:{affects},midiProperties:activity.midiProperties},stored)){
    template.type="";
    template.size="";
    activity.target.override=true;
    if(usage.create!==false)usage.create={...usage.create,measuredTemplate:false};
  }
  // A virtual emanation selects all nearby allies during card creation.
  // Keep the explicit selection, including distant tokens. A real template
  // or an empty selection retains Midi's area targeting.
  const explicit=workflow.targets?.size||usage.midiOptions?.targetsToUse?.size||usage.midiOptions?.targetUuids?.length||globalThis.game?.user?.targets?.size;
  if(spell&&explicit&&activity.target?.template?.type==="emanationNoTemplate"&&
      activity.target.template!==stored?.target?.template){
    activity.target.template.type="";
    activity.target.template.size="";
    activity.target.override=true;
  }
  if (activity.target?.template?.type) {
    // Keep the template and its radius. Only the distance to the chosen
    // point is unrestricted. A self-origin template is still an emanation.
    if(spell&&activity.range&&activity.range!==stored?.range&&activity.range.units!=="self")
      Object.assign(activity.range,{value:null,reach:null,long:null,units:"any"});
    return;
  }
  if (affects?.type==="self" || (spell && activity.range?.units==="self"&&!affects?.type)) {
    if(!overrideSelf(workflow,usage,activity,stored))return;
    affects.type="creature";
    affects.count="";
    workflow.workflowOptions.targetConfirmation="none";
    usage.midiOptions.workflowOptions.targetConfirmation="none";
  }
  if (activity.range && activity.range !== stored?.range) {
    Object.assign(activity.range, {value:null, reach:null, long:null, units:"any"});
  }
  // Midi 14 checks the count independently during targeting, scaling and
  // postChatCardChecks. Do not change global settings, templates or slot use.
  const count = Math.max(workflow.targets?.size ?? 0, usage.midiOptions.targetsToUse?.size ?? 0, globalThis.game?.user?.targets?.size ?? 0);
  if (affects?.count && affects !== stored?.target?.affects) {
    advise(workflow, count, Number(affects.count));
    affects.count = "";
  }
  if (count > 0) {
    usage.midiOptions.proceedChecks = {...usage.midiOptions.proceedChecks, checkTargets:false};
    if (count > 1) {
      workflow.workflowOptions.targetConfirmation = "none";
      usage.midiOptions.workflowOptions.targetConfirmation = "none";
    }
  }
}

export function runnableItemData(item) {
  const data = clone(item.toObject ? item.toObject() : item);
  data.flags ??= {};
  data.flags.dnd5e ??= {};
  data.flags.dnd5e.riders = {...data.flags.dnd5e.riders, activity: []};
  return data;
}

function runnableItem(item) {
  if (!item) return item;
  const create = toolkit()?.utils?.itemUtils?.syntheticItem;
  if (create && item.toObject) return create(runnableItemData(item), item.actor);
  if (item.clone) return item.clone({"flags.dnd5e.riders.activity": []}, {keepId: true});
  // Plain documents are used by the isolated test adapters.
  return item;
}

function internalOptions(options = {}) {
  return {
    consumeUsage: false, consumeResources: false, spellSlot: false,
    ...options,
    config: {...options.config, consume: {action: false, ...options.config?.consume}},
    options: {...options.options, workflowOptions: {
      ...options.options?.workflowOptions, khuzoeInternalActivity: true
    }}
  };
}

export function runSyntheticActivityData(data, item, targets = [], options = {}) {
  return toolkit().utils.workflowUtils.syntheticActivityDataRoll(
    clone(data), runnableItem(item), targets, internalOptions(options)
  );
}

/** Midi 14's remote activity call carries only a UUID. Send a transient Item
 * snapshot when the owner must receive modified activity data (e.g. saved dice). */
export async function runSnapshotActivityData(data, item, targets = [], {userId, workflowOptions = {}} = {}) {
  userId ??= toolkit().utils.queryUtils.firstOwner(item.actor, true) ?? game.user.id;
  if (userId === game.user.id) return runSyntheticActivityData(data, item, targets, {userId, options: {workflowOptions}});
  const itemData = runnableItemData(item);
  const activityData = clone(data);
  activityData.flags ??= {};
  activityData.flags.cat = {...activityData.flags.cat, hidden: false};
  activityData.midiProperties = {...activityData.midiProperties, automationOnly: false};
  itemData.system.activities[activityData._id] = activityData;
  // completeItemUse reconstructs this temporary Item on the receiving client;
  // activityId selects only the snapshot, without casting the parent spell again.
  const result = await combatService().socket().executeAsUser("completeItemUse", userId, {
    itemData, actorUuid: item.actor.uuid,
    config: {
      consumeUsage: false, consume: {resources: false, spellSlot: false, action: false},
      midiOptions: {
        asUser: userId, activityId: activityData._id, workflowData: true,
        targetUuids: targets.map(target => (target.document ?? target).uuid), configureDialog: false,
        workflowOptions: {autoFastDamage: true, autoRollDamage: "always", autoRollAttack: true,
          targetConfirmation: "none", ...workflowOptions, khuzoeInternalActivity: true, khuzoeActivitySnapshot: true}
      }
    },
    dialog: {configure: false}, message: {}
  });
  // getSafeMacroData omits `aborted` but retains workflowOptions.
  if (result?.workflowOptions?.khuzoeActivitySnapshotAborted) return {...result, aborted: true};
  return result;
}

export function markSnapshotActivityAborted(workflow) {
  if (workflow?.workflowOptions?.khuzoeActivitySnapshot) workflow.workflowOptions.khuzoeActivitySnapshotAborted = true;
}

export function runSyntheticActivity(activity, targets = [], options = {}) {
  const item = runnableItem(activity?.item);
  const runnable = item?.system?.activities?.get?.(activity.id ?? activity._id) ?? activity;
  return toolkit().utils.workflowUtils.syntheticActivityRoll(runnable, targets, internalOptions(options));
}

export function runCompleteActivity(activity, targets = [], options = {}) {
  const item = runnableItem(activity?.item);
  const runnable = item?.system?.activities?.get?.(activity.id ?? activity._id) ?? activity;
  return toolkit().utils.workflowUtils.completeActivityUse(runnable, targets, internalOptions(options));
}

/** CAT stops a normal modifier chain on any truthy return value. */
export function continueModifiers(callback) {
  return async function khuzoeModifier(...args) { await callback(...args); };
}

export function khuzoeRegistrationApi(api, route = definition => definition) {
  if (!api) return api;
  const modifierPass = /(?:AttackRollConfig|AttackRollBonuses|AttackRollComplete|DamageRoll|DamageRollBonuses|DamageFlatReductions|DamageBonuses|DamageComplete|RollFinished|OnHit)$/;
  return new Proxy(api, {get(target, property) {
    if (property === "registerAutomation" && route.automation) return data => {
      const result = target.registerAutomation(data);
      if (result !== false) route.automation(data);
      return result;
    };
    if (property === "registerFnMacro") return original => {
      const definition = route(original);
      return target.registerFnMacro({
        ...definition,
        ...(definition.roll ? {roll: definition.roll.map(trigger => {
          const macro = modifierPass.test(trigger.pass) ? continueModifiers(trigger.macro) : trigger.macro;
          return {...trigger, macro: observeTrigger(macro, definition.identifier, trigger.pass)};
        })} : {}),
        ...(definition.combat ? {combat: definition.combat.map((trigger, index) => ({
          ...trigger, macro: combatCallback(trigger.macro, definition, trigger, index)
        }))} : {})
      });
    };
    const value = target[property];
    return typeof value === "function" ? value.bind(target) : value;
  }});
}
