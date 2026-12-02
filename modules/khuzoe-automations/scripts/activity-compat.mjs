import {combatCallback} from "./combat-events.mjs";
/** Khuzoe's boundary with CAT. Never changes the source Item or CAT's public API. */
const clone = value => globalThis.foundry?.utils?.deepClone?.(value) ?? structuredClone(value);

/** Only the transient copies used for this Midi roll may ignore targeting limits. */
export function prepareManualActivity(activity, usage) {
  const workflow = usage?.workflow;
  const item = activity?.item;
  const options = workflow?.workflowOptions;
  if (!workflow || !item || options?.isOverTime || (options?.khuzoeInternalActivity && !options.khuzoeManualTarget)) return;
  const flags = item.flags?.["khuzoe-automations"];
  if (item.flags?.cat?.automation?.source !== "khuzoe-automations" && !flags?.weaponCantrip
    && !flags?.grantedBy && !options?.khuzoeManualTarget && item.system?.identifier !== "khuzoe-shadow-blade-weapon") return;
  if (item.actor?.items?.get?.(item.id) === item) return;
  workflow.workflowOptions ??= {};
  workflow.workflowOptions.allowIncapacitated = true;
  usage.midiOptions ??= {};
  usage.midiOptions.workflowOptions ??= {};
  usage.midiOptions.workflowOptions.allowIncapacitated = true;
  if (activity.range && !activity.target?.template?.type && activity.target?.affects?.type !== "self") {
    Object.assign(activity.range, {value: null, reach: null, long: null, units: "any"});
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
  const create = globalThis.cat?.utils?.itemUtils?.syntheticItem;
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
  return globalThis.cat.utils.workflowUtils.syntheticActivityDataRoll(
    clone(data), runnableItem(item), targets, internalOptions(options)
  );
}

/** Midi 14's remote activity call carries only a UUID. Send a transient Item
 * snapshot when the owner must receive modified activity data (e.g. saved dice). */
export async function runSnapshotActivityData(data, item, targets = [], {userId, workflowOptions = {}} = {}) {
  userId ??= globalThis.cat.utils.queryUtils.firstOwner(item.actor, true) ?? game.user.id;
  if (userId === game.user.id) return runSyntheticActivityData(data, item, targets, {userId, options: {workflowOptions}});
  const itemData = runnableItemData(item);
  const activityData = clone(data);
  activityData.flags ??= {};
  activityData.flags.cat = {...activityData.flags.cat, hidden: false};
  activityData.midiProperties = {...activityData.midiProperties, automationOnly: false};
  itemData.system.activities[activityData._id] = activityData;
  // completeItemUse reconstructs this temporary Item on the receiving client;
  // activityId selects only the snapshot, without casting the parent spell again.
  const result = await globalThis.MidiQOL.socket().executeAsUser("completeItemUse", userId, {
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
  return globalThis.cat.utils.workflowUtils.syntheticActivityRoll(runnable, targets, internalOptions(options));
}

export function runCompleteActivity(activity, targets = [], options = {}) {
  const item = runnableItem(activity?.item);
  const runnable = item?.system?.activities?.get?.(activity.id ?? activity._id) ?? activity;
  return globalThis.cat.utils.workflowUtils.completeActivityUse(runnable, targets, internalOptions(options));
}

/** CAT stops a normal modifier chain on any truthy return value. */
export function continueModifiers(callback) {
  return async function khuzoeModifier(...args) { await callback(...args); };
}

export function khuzoeRegistrationApi(api) {
  if (!api) return api;
  const modifierPass = /(?:AttackRollConfig|AttackRollBonuses|AttackRollComplete|DamageRoll|DamageRollBonuses|DamageFlatReductions|DamageBonuses|DamageComplete|RollFinished|OnHit)$/;
  return new Proxy(api, {get(target, property) {
    if (property === "registerFnMacro") return definition => target.registerFnMacro({
      ...definition,
      ...(definition.roll ? {roll: definition.roll.map(trigger => modifierPass.test(trigger.pass)
        ? {...trigger, macro: continueModifiers(trigger.macro)} : trigger)} : {}),
      ...(definition.combat ? {combat: definition.combat.map((trigger, index) => ({
        ...trigger, macro: combatCallback(trigger.macro, definition, trigger, index)
      }))} : {})
    });
    const value = target[property];
    return typeof value === "function" ? value.bind(target) : value;
  }});
}
