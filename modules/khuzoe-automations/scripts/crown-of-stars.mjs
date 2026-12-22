import {plans as legacy} from "./blocks/legacy-spells.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {activityKey} from "./activity-keys.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {sceneUnitsPerFoot} from "./geometry.mjs";

const MODULE = "khuzoe-automations";
const IDENTIFIER = "crown-of-stars";
const FLAG = "crownOfStars";
const CAST = "crownOfStars";
const ATTACK = "crownOfStarsMote";
const INTERNAL = {khuzoeCrownOfStars: true};
const finished = new WeakSet();
const values = collection => Array.from(collection?.values?.() ?? collection ?? []);
const state = effect => effect?.flags?.[MODULE]?.[FLAG];
const time = () => Number(game.time.worldTime);
const crowns = actor => values(actor?.effects).filter(effect => state(effect));
const root = item => crowns(item?.actor).find(effect => state(effect).itemUuid === item.uuid);
const managed = item => item?.system?.identifier === IDENTIFIER && item?.flags?.cat?.automation?.source === MODULE;
const moteActivity = item => item?.system?.activities?.get?.(item.flags?.[MODULE]?.activityIdentifiers?.[ATTACK])
  ?? Object.values(item?.system?.activities ?? {}).find(activity => activity.midiProperties?.identifier === ATTACK);
const usesPath = item => `system.activities.${moteActivity(item)?.id ?? moteActivity(item)?._id}.uses`;
const active = effect => effect && !effect.disabled && !effect.isSuppressed && !effect.duration?.expired
  && state(effect).expiresAt > time();
import {plans as availability} from "./blocks/availability.mjs";
export const crownFacts = item => ({active:!!active(root(item)),motes:crownMotes(item)});
export const canUseCrownMote = item => availability.runSync("policy.activity",{action:"mote",...crownFacts(item)});
const lock = (actor, callback) => withDocumentLock(actor, FLAG, callback);
const warn = message => khuzoeLog.warn(`Crown of Stars: ${message}`);
const report = error => { console.error("Khuzoe Automations | Crown of Stars", error); khuzoeLog.error(`Crown of Stars: ${error.message}`); };
const update = (document, data) => document.update(data, INTERNAL);

export const CROWN_OF_STARS_AUTOMATION = {
  source: MODULE, rules: "2014", type: "spell", identifier: IDENTIFIER, version: "0.28.0",
  uuid: `Compendium.${MODULE}.KhuzoeSpells2014.Item.KhzCrownStars001`,
  notes: "7/9/11 stelle, attacco a distanza come azione bonus, consumo anche su un mancato e luce secondo le stelle rimaste."
};

export function crownMotes(item) {
  const uses = moteActivity(item)?.uses;
  const max = Number(uses?.max) || 0;
  return legacy.runSync("legacy.crown-of-stars.balance",{maximum:max,spent:Number(uses?.spent)||0});
}

export function crownLight(motes, units = 1) {
  // Upgrade preserves stronger light from another spell or the token itself.
  const {bright,dim} = legacy.runSync("legacy.crown-of-stars.light",{motes:Number(motes) || 0,units:Number(units)});
  return [
    {key:"token.light.bright", value:bright, type:"upgrade", priority:20},
    {key:"token.light.dim", value:dim, type:"upgrade", priority:20}
  ];
}

async function visibility(item, visible) {
  if (!item) return;
  const method = visible ? "unhideActivities" : "rehideActivities";
  await toolkit().utils.itemUtils[method](item, [ATTACK]);
}

async function clearCounter(item) {
  if (item && crownMotes(item)) await update(item, {[`${usesPath(item)}.spent`]: Number(moteActivity(item).uses.max)});
}

async function end(effect, item) {
  await effect.delete(INTERNAL);
  await clearCounter(item);
  await visibility(item, false);
}

async function sync(item, {endEmpty = false, scene} = {}) {
  const effect = root(item);
  if (!effect) return;
  const motes=crownMotes(item);
  const done=legacy.runSync("legacy.crown-of-stars.end",{
    expired:!!effect.duration?.expired,expires:state(effect).expiresAt??Number.MAX_SAFE_INTEGER,time:time(),rolled:endEmpty,motes
  });
  if(done)return end(effect,item);
  const units = scene ? sceneUnitsPerFoot(scene) : state(effect).units;
  const changes = crownLight(motes, units);
  const name = `${item.name} — ${motes} ${motes === 1 ? "stella" : "stelle"}`;
  const patch = {};
  if (name !== effect.name) patch.name = name;
  if (effect.system.changes.length !== changes.length || changes.some((change, i) =>
    Object.entries(change).some(([key, value]) => String(effect.system.changes[i]?.[key]) !== String(value))
  )) patch["system.changes"] = changes;
  if (units !== state(effect).units) patch[`flags.${MODULE}.${FLAG}.units`] = units;
  if (Object.keys(patch).length) await update(effect, patch);
  await visibility(item, Boolean(active(effect) && motes));
}

export async function prepareCrownOfStars({workflow, activity = workflow?.activity} = {}) {
  const original = activity?.item ?? workflow?.item;
  if (activityKey(original, activity) !== ATTACK) return;
  const item = await fromUuid(original.uuid) ?? original;
  const reason=legacy.runSync("legacy.crown-of-stars.use",{
    available:canUseCrownMote(item),targets:workflow?values(workflow.targets).length:null
  });
  if(reason){warn(reason);return true;}
}

export async function castCrownOfStars({workflow} = {}) {
  if (!workflow || workflow.aborted || activityKey(workflow.item, workflow.activity) !== CAST || finished.has(workflow)) return;
  finished.add(workflow);
  const item = await fromUuid(workflow.item.uuid) ?? workflow.item;
  await lock(item.actor, async () => {
    const castLevel = Number(workflow.castData?.castLevel ?? workflow.workflowOptions?.castData?.castLevel
      ?? workflow.activity.flags?.cat?.castData?.castLevel ?? item.system.level);
    const {motes:max,seconds} = legacy.runSync("legacy.crown-of-stars", {level:Number.isFinite(castLevel) ? castLevel : 7});
    const scene = (workflow.token?.document ?? workflow.token)?.parent ?? globalThis.canvas?.scene;
    const units = sceneUnitsPerFoot(scene);
    const existing = root(item);
    // A second copy of this spell must not produce a second crown on the caster.
    for (const other of crowns(item.actor)) if (other !== existing) {
      await end(other, await fromUuid(state(other).itemUuid));
    }
    const data = {
      name: `${item.name} — ${max} stelle`, img: item.img, type: "base", origin: workflow.activity.uuid,
      transfer: false, disabled: false, showIcon: 1,
      start: {time: time(), combat: null, combatant: null, initiative: null, round: null, turn: null},
      duration: {value: seconds, units: "seconds", expiry: "turnStart", expired: false},
      system: {changes: crownLight(max, units)},
      flags: {
        [MODULE]: {[FLAG]: {itemUuid: item.uuid, expiresAt: time() + seconds, units}},
        cat: {identifier: IDENTIFIER, noAnimation: true},
        dae: {stackable: "multi", expiryMode: "delete", specialDuration: []}
      }
    };
    // Reuse the effect so a delayed deletion handler cannot hide the new crown.
    if (existing) await update(existing, data);
    else await item.actor.createEmbeddedDocuments("ActiveEffect", [data], INTERNAL);
    const path = usesPath(item);
    await update(item, {[`${path}.max`]: String(max), [`${path}.spent`]: 0, [`${path}.recovery`]: []});
    await visibility(item, true);
  });
}

export async function finishCrownMote({workflow} = {}) {
  if (!workflow || activityKey(workflow.item, workflow.activity) !== ATTACK) return;
  // Native activity consumption spends exactly one use, independently of hits.
  // Delay final deletion until a roll exists: Midi can refund a rejected use
  // after its chat card was created, including the final available star.
  const rolled = Boolean(workflow.attackRoll || workflow.attackRolls?.length);
  const item = await fromUuid(workflow.item.uuid) ?? workflow.item;
  await lock(item.actor, () => sync(item, {endEmpty: rolled}));
}

export async function crownItemUpdated(item, changes, options, userId) {
  if (userId !== game.user.id || options?.khuzoeCrownOfStars || !managed(item) || !item.actor) return;
  const path = usesPath(item);
  if (!foundry.utils.hasProperty(changes, path)
    && !Object.keys(changes).some(key => key.startsWith(`${path}.`))) return;
  // Resource updates and native refunds both refresh the name and light.
  await lock(item.actor, () => sync(item));
}

export async function crownEffectDeleted(effect, options, userId) {
  if (!state(effect) || options?.khuzoeCrownOfStars || userId !== game.user.id) return;
  await lock(effect.parent, async () => {
    const item = await fromUuid(state(effect).itemUuid);
    if (!item || root(item)) return;
    await clearCounter(item);
    await visibility(item, false);
  });
}

export async function crownEffectUpdated(effect, changes, options, userId) {
  if (!state(effect) || options?.khuzoeCrownOfStars || userId !== game.user.id) return;
  await lock(effect.parent, async () => {
    const item = await fromUuid(state(effect).itemUuid);
    if (item) await sync(item);
  });
}

export async function reconcileCrowns(scene) {
  if (!game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
  const actors = new Set([...values(game.actors), ...values(scene?.tokens).map(token => token.actor)].filter(Boolean));
  for (const actor of actors) for (const effect of crowns(actor)) {
    await lock(actor, async () => {
      const item = await fromUuid(state(effect).itemUuid);
      if (!item) { await effect.delete(INTERNAL); return; }
      const onScene = values(scene?.tokens).some(token => token.actor === actor);
      await sync(item, {scene: onScene ? scene : undefined});
    });
  }
}

export function registerCrownOfStars(api) {
  return {automations: [api.registerAutomation(CROWN_OF_STARS_AUTOMATION)], macros: [api.registerFnMacro({
    source: MODULE, rules: "2014", identifier: IDENTIFIER,
    roll: [
      {pass: "itemPreTargeting", macro: prepareCrownOfStars, priority: 10},
      {pass: "itemPreItemRoll", macro: prepareCrownOfStars, priority: 10},
      {pass: "itemAttackRollComplete", macro: finishCrownMote, priority: 100},
      {pass: "itemRollFinished", macro: castCrownOfStars, priority: 100},
      {pass: "itemRollFinished", macro: finishCrownMote, priority: 101}
    ]
  })]};
}

Hooks.on("updateItem", (...args) => { void crownItemUpdated(...args).catch(report); });
Hooks.on("deleteActiveEffect", (...args) => { void crownEffectDeleted(...args).catch(report); });
Hooks.on("updateActiveEffect", (...args) => { void crownEffectUpdated(...args).catch(report); });
Hooks.on("deleteItem", (item, options, userId) => {
  if (!managed(item) || !item.actor || userId !== game.user.id) return;
  void lock(item.actor, async () => { const effect = root(item); if (effect) await effect.delete(INTERNAL); }).catch(report);
});
Hooks.once("ready", () => { void reconcileCrowns(globalThis.canvas?.scene).catch(report); });
Hooks.on("canvasReady", canvas => { void reconcileCrowns(canvas.scene).catch(report); });
Hooks.on("updateWorldTime", () => { void reconcileCrowns(globalThis.canvas?.scene).catch(report); });
