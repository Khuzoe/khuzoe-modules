import {plans as events} from "./blocks/spells.mjs";
import {plans as legacy} from "./blocks/legacy-spells.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {combat as combatService} from "./runtime/combat-provider.mjs";
import {nativeActive,toolkit} from "./runtime/provider.mjs";
import {canMoveDirectly,forceMovement} from "./runtime/forced-motion.mjs";
import {eachPersonal} from "./engine/selection.mjs";
import {spellTurn,onSpellHit,onLinkedLoss} from "./engine/spell-turns.mjs";
import {plans as ongoing,finish} from "./blocks/ongoing.mjs";
import {resumeEffects,repeatSave,onHasteEnded,effectChanges} from "./engine/effect-adapter.mjs";
import {advise} from "./engine/targets.mjs";
import {activeEffect, effectiveMaximum, executionId, trace, writeBalances} from "./automation-runtime.mjs";
import {adjustAppliedDamage, appliedDamageAmount, automaticDamage, damageTarget, whenDamageApplied} from "./damage-adjustment.mjs";
import {runSyntheticActivityData, runSyntheticActivity} from "./activity-compat.mjs";
import {combatTurnKey, isCombatExecutor} from "./combat-events.mjs";
import {distanceInScene, nearbyTokens, sceneCreatureChoices, slideTokenFeet, teleportTokenFeet} from "./movement-compat.mjs";
import {
  EXPANDED_SPELL_CATALOG,
  EXPANDED_SPELL_VERSION
} from "./expanded-spell-catalog.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {FOLLOW_UP_ACTIVITIES} from "./pack-normalization.mjs";
import {weaponCantripAttack} from "./weapon-cantrips.mjs";
import {tokenSizeForCategory, circularAuraTokenDistance} from "./geometry.mjs";
import {isAuraCreature} from "./aura-targeting.mjs";
import {grantTemporaryHP, removeOwnedTemporaryHP} from "./temporary-hp.mjs";
import {createSpellArea} from "./persistent-spell-areas.mjs";
import {reserveResources, refundResources} from "./resource-transactions.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {healActor} from "./healing.mjs";
import {normalizeSpellOvertime} from "./spell-overtime.mjs";

const MODULE_ID = "khuzoe-automations";
const RULES = "2014";
const PACK = "Compendium.khuzoe-automations.KhuzoeSpells2014.Item";
const EFFECT_HANDLER = "khuzoe-expanded-spell-effect";
const EFFECT_FLAG = "expandedSpell";

export const EXPANDED_SPELL_AUTOMATIONS = Object.freeze(EXPANDED_SPELL_CATALOG.map(entry => Object.freeze({
  source: MODULE_ID,
  rules: RULES,
  identifier: entry.identifier,
  version: EXPANDED_SPELL_VERSION,
  uuid: `${PACK}.${entry.id}`,
  type: "spell",
  notes: `Automazione Khuzoe 2014 per ${entry.name}; attività, effetti, scaling e regole speciali sono predisposti per Foundry v14.`
})));

function values(collection) {
  if (!collection) return [];
  if (Array.isArray(collection?.contents)) return Array.from(collection.contents);
  if (Array.isArray(collection)) return collection;
  if (collection instanceof Map) return Array.from(collection.values());
  if (typeof collection.values === "function") return Array.from(collection.values());
  if (typeof collection === "object" && !collection[Symbol.iterator]) return Object.values(collection);
  return Array.from(collection);
}

function tokenDocument(token) {
  return token?.document ?? token;
}

function targetDocuments(workflow, key = "targets") {
  return values(workflow?.[key]).map(tokenDocument).filter(token => token?.actor);
}

function actorToken(actor) {
  return toolkit().utils.actorUtils.getFirstToken(actor);
}

function itemDocument({workflow, document, item} = {}) {
  if (document?.documentName === "Item") return document;
  return item ?? workflow?.item;
}

function spellIdentifier(context = {}) {
  return itemDocument(context)?.system?.identifier ?? context.workflow?.item?.system?.identifier;
}

function activityMap(item) {
  return item?.flags?.[MODULE_ID]?.activityIdentifiers ?? {};
}

function activityByKey(item, key) {
  const id = activityMap(item)[key];
  if (id) return item?.system?.activities?.get?.(id) ?? values(item?.system?.activities).find(activity => activity.id === id || activity._id === id);
  return values(item?.system?.activities).find(activity =>
    activity?.midiProperties?.identifier === key
    || activity?.identifier === key
    || activity?.name?.slugify?.() === String(key).slugify?.()
  );
}

function activityKey(workflow, item) {
  const id = workflow?.activity?.id ?? workflow?.activity?._id;
  return Object.entries(activityMap(item)).find(([, activityId]) => activityId === id)?.[0] ?? "";
}

function castLevel(workflow) {
  const value = Number(
    workflow?.castData?.castLevel
    ?? workflow?.workflowOptions?.castData?.castLevel
    ?? workflow?.activity?.flags?.cat?.castData?.castLevel
    ?? workflow?.item?.system?.level
    ?? 1
  );
  return Number.isFinite(value) ? Math.max(0, value) : 1;
}

function actorLevel(actor, spell) {
  const native = actor?.system?.cantripLevel?.(spell);
  if (Number.isFinite(native) && native >= 0) return native;
  const direct = Number(actor?.system?.details?.level ?? actor?.system?.details?.cr ?? 0);
  if (Number.isFinite(direct) && direct > 0) return direct;
  const classes = values(actor?.classes).reduce((total, item) => total + Number(item?.system?.levels ?? 0), 0);
  return Number.isFinite(classes) ? classes : 0;
}

function effectDuration(item, seconds) {
  if (!seconds) {
    const value = Number(item?.system?.duration?.value ?? 0);
    const factor = {round: 6, turn: 6, minute: 60, hour: 3600, day: 86400}[item?.system?.duration?.units];
    seconds = Number.isFinite(value) && factor ? value * factor : 60;
  }
  return {value: seconds, units: "seconds", expiry: "turnStart", expired: false};
}

function effectReference() {
  return {source: MODULE_ID, rules: RULES, identifier: EFFECT_HANDLER};
}

function macroFlags(groups = ["roll", "combat", "effect", "save", "check"]) {
  const reference = effectReference();
  return Object.fromEntries(groups.map(group => [group, [reference]]));
}

function effectState(effect) {
  return effect?.flags?.[MODULE_ID]?.[EFFECT_FLAG] ?? {};
}

function effectByState(actor, identifier, predicate = () => true) {
  return values(actor?.effects).find(effect => {
    const state = effectState(effect);
    return state.identifier === identifier && predicate(state, effect);
  });
}

function changes(...entries) {
  return entries.flat().filter(Boolean).map(entry => ({priority: 20, type: "add", ...entry}));
}

async function removeEffect(effect) {
  if (!effect) return;
  try {
    await toolkit().utils.documentUtils.deleteDocument(effect);
  } catch (error) {
    // Effetti dipendenti e movimento possono arrivare nello stesso tick. Se
    // un altro evento ha già concluso la cancellazione, lo stato è corretto.
    if (!/ActiveEffect .* does not exist/i.test(String(error?.message ?? error))) throw error;
  }
}

export async function createEffect(actor, item, {
  name = item?.name,
  img = item?.img,
  identifier,
  state = {},
  effectChanges = [],
  statuses = [],
  seconds,
  concentrationItem,
  showIcon = 1,
  specialDuration = [],
  unhideActivities = [],
  activity,
  macroGroups,
  replace = true
} = {}) {
  if (!actor || !item) return [];
  const stateIdentifier = identifier ?? item.system?.identifier;
  if (replace) {
    const existing = effectByState(actor, stateIdentifier, current => current.kind === state.kind || (state.classKind==="inspiration"&&current.classKind==="inspiration"));
    if (existing) await removeEffect(existing);
  }
  const data = {
    name,
    img,
    origin: item.uuid,
    type: "base",
    system: {changes: effectChanges},
    duration: state.library&&seconds===0?{value:null,units:"seconds",expiry:"turnStart",expired:false}:effectDuration(item, seconds),
    transfer: false,
    statuses,
    showIcon,
    flags: {
      [MODULE_ID]: {[EFFECT_FLAG]: {identifier: stateIdentifier, ...state}},
      // CAT keys an aura's dependents by source identifier. Different
      // spells can share a callback without competing for the same key.
      cat: {identifier: state.kind === "aura" ? "khuzoe-aura-" + stateIdentifier : EFFECT_HANDLER, macros: macroFlags(macroGroups),
        activityUuid: activity?.uuid ?? values(item.system?.activities).find(a => !a.midiProperties?.automationOnly && !a.flags?.cat?.hidden)?.uuid},
      dae: {transfer: false, stackable: replace ? "noneNameOnly" : "multi", expiryMode: "delete", specialDuration},
      "midi-qol": {forceCEOff: true}
    }
  };
  if(state.classKind==="inspiration"&&[6,8,10,12].includes(state.die)){
    const ref={source:MODULE_ID,rules:"2014",identifier:"bardic-inspiration-inspired"};
    data.flags.cat.identifier=ref.identifier;
    data.flags.cat.macros=Object.fromEntries(["roll","save","skill","check"].map(k=>[k,[ref]]));
    data.flags[MODULE_ID].bardicInspiration={formula:"1d"+state.die,sourceActorUuid:item.actor?.uuid};
  }
  const created = await toolkit().utils.effectUtils.createEffects(actor, [data], {
    rules: RULES,
    unhideActivities: unhideActivities.map(id => {
      const candidate = values(item.system?.activities).find(a => (a.id ?? a._id) === id);
      return candidate?.identifier ?? candidate?.midiProperties?.identifier ?? id;
    })
  });
  if (created?.length && concentrationItem) {
    const concentration = toolkit().utils.effectUtils.getConcentrationEffect(actor === concentrationItem.actor ? actor : concentrationItem.actor, concentrationItem);
    if (concentration) await toolkit().utils.documentUtils.makeDependent(concentration, created);
  }
  return created ?? [];
}

async function createTargetEffects(workflow, item, options) {
  const created = [];
  for (const token of targetDocuments(workflow, options.failedOnly ? "failedSaves" : "targets")) {
    created.push(...await createEffect(token.actor, item, {...options, concentrationItem: item}));
  }
  return created;
}

async function chooseButtons(title, prompt, options, dialogOptions = {}) {
  return toolkit().utils.dialogUtils.buttonDialog(
    title,
    prompt,
    options.map(option => [option.label, option.value, option.options]),
    dialogOptions
  );
}

export async function chooseDamageType(item, types) {
  const options = types.map(type => ({
    value: type,
    label: CONFIG.DND5E.damageTypes?.[type]?.label ?? type
  }));
  return chooseButtons(item.name, "Scegli il tipo di danno.", options);
}

async function chooseSkill(item, actor, predicate) {
  const skills = Object.entries(CONFIG.DND5E.skills ?? {})
    .filter(([key]) => predicate(Number(actor?.system?.skills?.[key]?.value ?? 0)))
    .map(([value, data]) => ({label: data.label ?? value.toUpperCase(), value}));
  if (!skills.length) return null;
  return chooseButtons(item.name, "Scegli l'abilità.", skills);
}

function firstHit(workflow) {
  return targetDocuments(workflow, "hitTargets")[0] ?? targetDocuments(workflow, "hitTargetsEC")[0];
}

function hasHit(workflow) {
  return Boolean(firstHit(workflow));
}

function isWeaponAttack(workflow, {melee, ranged} = {}) {
  const actionType = workflow?.activity?.getActionType?.(workflow.attackMode) ?? workflow?.activity?.actionType ?? workflow?.activity?.attack?.type?.value;
  if (melee) return actionType === "mwak";
  if (ranged) return actionType === "rwak";
  return ["mwak", "rwak"].includes(actionType) || toolkit().utils.workflowUtils.isAttackType?.(workflow, "weaponAttack");
}

function isMeleeAttack(workflow) {
  const actionType = workflow?.activity?.getActionType?.(workflow.attackMode) ?? workflow?.activity?.actionType ?? workflow?.activity?.attack?.type?.value;
  return ["mwak", "msak"].includes(actionType)
    || toolkit().utils.workflowUtils.isAttackType?.(workflow, "meleeAttack");
}

function workflowAttackAbility(workflow) {
  return [
    workflow?.attackRoll?.options?.ability,
    workflow?.rollOptions?.ability,
    workflow?.activity?.attack?.ability,
    workflow?.activity?.ability
  ].map(value => String(value ?? "").trim()).find(Boolean) ?? "";
}

function sameTokenReference(reference, token) {
  token = tokenDocument(token);
  if (!reference || !token) return false;
  if (typeof reference === "string") return reference === token.uuid || reference === token.id;
  reference = tokenDocument(reference);
  if (!reference) return false;
  if (reference.uuid && token.uuid) return reference.uuid === token.uuid;
  return Boolean(reference.id && token.id && reference.id === token.id && reference.parent?.id === token.parent?.id);
}

function totalDamage(workflow) {
  const direct = Number(workflow?.damageTotal ?? workflow?.damageRoll?.total);
  if (Number.isFinite(direct)) return Math.max(0, direct);
  return values(workflow?.damageRolls).reduce((sum, roll) => sum + Math.max(0, Number(roll?.total ?? 0)), 0);
}

async function bonusDamage(workflow, formula, damageType) {
  return toolkit().utils.workflowUtils.bonusDamage(workflow, formula, {damageType});
}

async function syntheticActivity(activity, targets, options = {}) {
  if (!activity) return null;
  return runSyntheticActivity(activity, targets, {
    ...options,
    options: {
      ...(options.options ?? {}),
      workflowOptions: {targetConfirmation: "none", ...(options.options?.workflowOptions ?? {})}
    }
  });
}

async function applyCondition(actor, condition) {
  return toolkit().utils.actorUtils.applyConditions(actor, [condition]);
}

async function teleport(workflow) {
  const token = tokenDocument(workflow.token ?? actorToken(workflow.actor));
  if (!token) return;
  const planned = workflow.khuzoeStepDestinations;
  if (!planned) return teleportTokenFeet(token, {range: 0});
  const destination = planned.get(token);
  if (!destination || token.parent !== globalThis.canvas?.scene || token.parent.tokens.get(token.id) !== token) return;
  planned.delete(token);
  return teleportTokenFeet(token, {destination});
}

async function teleportFromSource(target, source, item) {
  target = tokenDocument(target);
  source = tokenDocument(source);
  if (!target || !source) return;
  const destination = await toolkit().utils.crosshairUtils.aimCrosshair({token: source});
  if (!destination || destination.cancelled) return;
  if (nativeActive() && !canMoveDirectly(target)) {
    const center = target.getCenterPoint?.() ?? target.object?.center;
    if (!center) return;
    return forceMovement(target, {sourceToken: source, item, offset: [destination.x - center.x, destination.y - center.y, 0]});
  }
  return teleportTokenFeet(target, {destination});
}

async function slide(target, source, distance, item, toward = false) {
  target = tokenDocument(target);
  source = tokenDocument(source);
  if (!target || !source) return;
  let ray;
  if (toward && !nativeActive() && globalThis.Ray) {
    const from = target.object?.center ?? target.center ?? {x: target.x, y: target.y};
    const to = source.object?.center ?? source.center ?? {x: source.x, y: source.y};
    ray = new Ray(from, to);
  }
  return slideTokenFeet(target, {sourceToken: source, item, distance, ...(toward ? {ray} : {})});
}

export async function createExpandedAuraTarget({document, token}) {
  const sourceState = effectState(document);
  const target = tokenDocument(token);
  if (!document || !target?.actor || !sourceState.aura) return;
  const existing = values(target.actor.effects).find(e => e.flags?.cat?.auraEffect && e.origin === document.uuid);
  if (existing) return {existingEffect:existing};
  if(!auraIds.has(sourceState.aura))return;
  const plan=ongoing.runSync("trigger."+sourceState.aura,{remaining:Number(document.duration?.remaining??60)});
  const effectChanges=adaptedChanges(plan.changes,target);

  const effectData = {
    name: String(document.name ?? sourceState.aura).replace(/ · Sorgente$/, ""),
    img: document.img,
    type: "base",
    system: {changes: effectChanges},
    duration: {value: plan.seconds, units: "seconds", expiry: "turnStart", expired: false},
    showIcon: plan.icon,
    flags: {
      [MODULE_ID]: {[EFFECT_FLAG]: {identifier: sourceState.aura, kind: "aura-target", source: document.uuid}},
      dae: {stackable: "noneNameOnly", expiryMode: "delete", specialDuration: []}
    }
  };
  // CAT gestisce creazione, deduplicazione e rimozione quando il bersaglio
  // entra/esce dal raggio. Restituire effectData è fondamentale: creando qui
  // l'effetto a mano non riceverebbe il marcatore auraEffect e resterebbe
  // sull'attore dopo l'uscita dall'aura.
  return {effectData};
}

export function createSpiritShroudSlow({document, token}) {
  const state = effectState(document);
  const target = tokenDocument(token);
  if (!document || !target?.actor) return;
  if (state.identifier !== "spirit-shroud" || state.kind !== "self-buff") return;
  const {penalty,seconds}=events.runSync("spell.proc.spirit-shroud.slow");
  return {
    effectData: {
      name: `${document.name}: rallentato`,
      img: document.img,
      type: "base",
      system: {changes: changes({key: "system.attributes.movement.all", value: String(penalty)})},
      duration: {value: seconds, units: "seconds", expiry: "turnStart", expired: false},
      showIcon: 0,
      flags: {
        [MODULE_ID]: {[EFFECT_FLAG]: {identifier: "spirit-shroud-slow", kind: "aura-target", source: document.uuid}},
        dae: {stackable: "noneNameOnly", expiryMode: "delete", specialDuration: []}
      }
    }
  };
}

export function replaceWorkflowActivity(workflow, mutate) {
  if (!workflow?.activity || !workflow?.item) return false;
  const activityData = workflow.activity.toObject?.() ?? structuredClone(workflow.activity);
  mutate(activityData);
  const itemData = workflow.item.toObject?.() ?? structuredClone(workflow.item);
  itemData.system.activities[workflow.activity.id] = activityData;
  const synthetic = toolkit().utils.itemUtils.syntheticItem?.(itemData, workflow.actor);
  if (!synthetic) return false;
  workflow.item = synthetic;
  workflow.activity = synthetic.system.activities.get(workflow.activity.id);
  return true;
}

export async function updateWorkflowTargets(workflow, targets) {
  const current = targetDocuments(workflow);
  const next = targets.map(tokenDocument).filter(token => token?.actor);
  if (current.length === next.length && current.every(token => next.some(candidate => sameTokenReference(token, candidate)))) return;
  await toolkit().utils.workflowUtils.updateTargets(workflow, next);
}

function creatureType(actor) {
  return String(toolkit().utils.actorUtils.typeOrRace(actor) ?? actor?.system?.details?.type?.value ?? "").toLowerCase();
}

export async function removeConcentrationIfNoFailedSave(workflow, item) {
  if (targetDocuments(workflow, "failedSaves").length) return false;
  const concentration = toolkit().utils.effectUtils.getConcentrationEffect(workflow.actor, item);
  if (concentration) await removeEffect(concentration);
  return true;
}

const consents = new WeakMap();

export function clearSpellConsent(workflow) {
  const consent = consents.get(workflow);
  if (!consent) return;
  if (workflow.queueTargetSaveRoll === consent.wrapper) {
    if (consent.own) workflow.queueTargetSaveRoll = consent.original;
    else delete workflow.queueTargetSaveRoll;
  }
  consents.delete(workflow);
}

export function acceptsSpell(workflow, token) {
  const consent = consents.get(workflow);
  const target = tokenDocument(token);
  return Boolean(consent && target && (consent.target === target || (target.uuid && consent.target.uuid === target.uuid)));
}

async function prepareVoluntaryConstitutionFailure(workflow, item, identifier) {
  clearSpellConsent(workflow);
  const target = targetDocuments(workflow)[0];
  if (!target?.actor) return;
  const owner = combatService()?.playerForActor?.(target.actor);
  const choice = await chooseButtons(
    item.name,
    `<strong>${target.name ?? target.actor.name}</strong>: vuoi accettare volontariamente l'incantesimo o tentare il tiro salvezza su Costituzione?`,
    [
      {label: "Accetta (nessun TS)", value: "accept"},
      {label: "Resisti (tira il TS)", value: "resist"}
    ],
    {userId: owner?.id ?? globalThis.game?.user?.id}
  );
  if (choice !== "accept" || workflow.aborted) return;
  const original = workflow.queueTargetSaveRoll;
  const consent = {target, original, own: Object.hasOwn(workflow, "queueTargetSaveRoll")};
  consents.set(workflow, consent);
  // Midi 14 uses a BasicRoll(-1) for an accepted spell. Override only this
  // instance and this target. No global flag can leak into an unrelated save.
  if (typeof original !== "function" || !globalThis.CONFIG?.Dice?.BasicRoll) return;
  consent.wrapper = function(options) {
    if (this !== workflow || !acceptsSpell(workflow, options.target) || options.displayOptions?.simulate
      || options.rollInfo?.type !== "save" || !options.rollInfo.abilities?.includes("con")) return original.call(this, options);
    options.saveDetails?.modifierTracker?.addAttribution?.("FAIL", identifier, item.name);
    clearSpellConsent(workflow);
    return {promise: new CONFIG.Dice.BasicRoll("-1").evaluate()};
  };
  workflow.queueTargetSaveRoll = consent.wrapper;
}

async function forceNextSaveFailure(target, item, identifier, ability) {
  if (!target?.actor) return;
  await createEffect(target.actor, item, {
    name: `${item.name} — Fallimento automatico`,
    identifier: `${identifier}-automatic-failure`,
    state: {kind: "automatic-failure"},
    effectChanges: changes({
      key: `flags.midi-qol.fail.ability.save.${ability}`,
      value: "1",
      type: "override"
    }),
    seconds: 6,
    showIcon: 0,
    specialDuration: ["isSave"],
    macroGroups: []
  });
}

export async function prepareExpandedSpell(context = {}) {
  const {workflow} = context;
  const item = itemDocument(context);
  const identifier = spellIdentifier(context);
  if (!workflow || !item) return;

  const followUp = activityKey(workflow, item);
  if (FOLLOW_UP_ACTIVITIES.has(followUp) && !workflow.workflowOptions?.khuzoeInternalActivity) {
    const source = effectByState(workflow.actor, identifier);
    if (!source || source.disabled || source.isSuppressed || source.duration?.expired) {
      khuzoeLog.warn(`${item.name}: l'incantesimo non è attivo.`);
      workflow.aborted = true;
      return true;
    }
    if (followUp === "flameBladeScimitar") replaceWorkflowActivity(workflow, activity => {
      const {count,sides}=events.runSync("spell.proc.flame-blade",{level:Number(effectState(source).castLevel??2)});
      for (const part of activity.damage?.parts ?? []) {
        part.number = count; part.denomination = sides;
        part.custom = {enabled: false, formula: ""}; part.scaling = {mode: "", number: null};
      }
    });
  }

  if(identifier==="wither-and-bloom"){
    const candidates=targetDocuments(workflow);
    await events.run("spell.proc.wither-and-bloom",{internal:!!workflow.workflowOptions?.khuzoeInternalActivity},{
      "target.choose":async ({prompt,skipDeadAndUnconscious})=>{
        const selected=await toolkit().utils.dialogUtils.selectTargetDialog(item.name,prompt,candidates,{type:"one",skipDeadAndUnconscious});
        const target=tokenDocument(selected?.result);
        workflow.khuzoeBloomTarget=target?.uuid;
        return target?.uuid??null;
      },
      "target.exclude":({uuid})=>updateWorkflowTargets(workflow,candidates.filter(t=>t.uuid!==uuid))
    });
  }
  if (identifier === "melfs-acid-arrow") {
    workflow.workflowOptions ??= {};
    workflow.workflowOptions.autoRollDamage = "always";
  }

  if (identifier === "enlarge-reduce") {
    await prepareVoluntaryConstitutionFailure(workflow, item, identifier);
  }

  if (identifier === "vortex-warp") {
    const targets = targetDocuments(workflow);
    advise(workflow, targets.length, 1);
    if (targets.length) await prepareVoluntaryConstitutionFailure(workflow, item, identifier);
  }

  if (["charm-person", "hold-person"].includes(identifier)) {
    const {maximum} = legacy.runSync("legacy.charm-person", {level:castLevel(workflow), base:Number(item.system?.level ?? 1)});
    const targets = targetDocuments(workflow);
    advise(workflow, targets.length, maximum);
  }

  if (identifier === "mass-cure-wounds") {
    const targets = targetDocuments(workflow);
    advise(workflow, targets.length, 6);
  }

  if (identifier === "blight") {
    for (const target of targetDocuments(workflow)) {
      const modifiers = legacy.runSync("legacy.blight.target", {kind:creatureType(target.actor) ?? ""});
      if (modifiers.disadvantage) {
        await createEffect(target.actor, item, {
          identifier: "blight-plant-save", state: {kind: "single-save"},
          effectChanges: changes({key: "flags.midi-qol.disadvantage.ability.save.con", value: "1", type: "override"}),
          seconds: modifiers.seconds, specialDuration: ["isSave"], showIcon: 0
        });
      }
    }
  }

  if (identifier === "charm-person" && globalThis.game?.combat?.started) {
    for (const target of targetDocuments(workflow)) {
      const combatant = values(game.combat.combatants).some(entry => entry.tokenId === target.id);
      const enemy = combatant && Boolean(toolkit().utils.tokenUtils.isEnemy(tokenDocument(workflow.token), target));
      const modifiers = legacy.runSync("legacy.charm-person", {level:castLevel(workflow), base:Number(item.system?.level ?? 1), combatant, enemy});
      if (!modifiers.advantage) continue;
      await createEffect(target.actor, item, {
        identifier: "charm-person-save-advantage",
        state: {kind: "single-save"},
        effectChanges: changes({key: "flags.midi-qol.advantage.ability.save.all", value: "1", type: "override"}),
        seconds: modifiers.seconds,
        specialDuration: ["isSave"],
        showIcon: 0,
        concentrationItem: undefined
      });
    }
  }

  if (identifier === "toll-the-dead") {
    const wounded = targetDocuments(workflow).map(({actor})=>events.runSync("spell.proc.toll-the-dead",{
      hp:Number(actor.system?.attributes?.hp?.value??0),maximum:effectiveMaximum(actor.system?.attributes?.hp)
    })).find(Boolean);
    if (wounded) replaceWorkflowActivity(workflow, activity => {
      const part = activity.damage?.parts?.[0];
      if (part) {
        part.custom = {enabled: false, formula: ""};
        part.denomination = wounded;
      }
    });
  }

  if (identifier === "chromatic-orb") {
    const choice = await legacy.run("legacy.chromatic-orb", {}, {
      "choice.pick":({options}) => chooseDamageType(item, options)
    });
    if (!choice) { workflow.aborted = true; return true; }
    const {type} = choice;
    workflow.khuzoeChromaticType = type;
    replaceWorkflowActivity(workflow, activity => {
      for (const part of activity.damage?.parts ?? []) part.types = [type];
    });
    workflow.workflowOptions ??= {};
    workflow.workflowOptions.autoRollDamage = choice.autoRollDamage;
  }
}

async function halveWeaponDamage(workflow){
  const source=values(workflow.damageRolls?.length?workflow.damageRolls:[workflow.damageRoll]);
  const rolls=[];
  for(const roll of source){
    const value=events.runSync("spell.proc.ray-of-enfeeblement",{
      weapon:workflow.item?.type==="weapon",ability:workflowAttackAbility(workflow),total:Number(roll.total)
    });
    if(value==null)return;
    rolls.push(await new CONFIG.Dice.DamageRoll(String(value),workflow.item.getRollData(),roll.options).evaluate());
  }
  if(rolls.length&&workflow.setDamageRolls)await workflow.setDamageRolls(rolls);
}

export async function modifyExpandedSpellDamage(context = {}) {
  const {workflow} = context;
  const item = itemDocument(context);
  const identifier = spellIdentifier(context);
  if (!workflow || !item) return;

  if (identifier === "chromatic-orb") {
    const type = workflow.khuzoeChromaticType;
    if (!type) return;
    const rolls = values(workflow.damageRolls?.length ? workflow.damageRolls : [workflow.damageRoll]);
    for (const roll of rolls) {
      roll.options ??= {};
      roll.options.type = type;
      for (const term of values(roll.terms)) {
        term.options ??= {};
        if (!term.options.flavor || term.options.flavor === "none") term.options.flavor = type;
      }
    }
    workflow.defaultDamageType = type;
    if (workflow.setDamageRolls) await workflow.setDamageRolls(rolls);
  }

  if (identifier === "blight") {
    const targets = targetDocuments(workflow);
    if (!targets.length) return;
    const types = targets.map(token => String(toolkit().utils.actorUtils.typeOrRace(token.actor) ?? "").toLowerCase());
    const modifiers = types.map(kind => legacy.runSync("legacy.blight.target", {kind}));
    const allImmune = modifiers.every(entry => entry.immune);
    const allPlants = modifiers.every(entry => entry.maximize);
    if (!allImmune && !allPlants) return;
    const original = values(workflow.damageRolls?.length ? workflow.damageRolls : [workflow.damageRoll]);
    const rolls = [];
    for (const roll of original) {
      if (allImmune) {
        rolls.push(await new CONFIG.Dice.DamageRoll("0", workflow.item.getRollData(), {type: workflow.defaultDamageType}).evaluate());
      } else if (roll.reroll) {
        rolls.push(await roll.reroll({maximize: true}));
      }
    }
    if (rolls.length && workflow.setDamageRolls) await workflow.setDamageRolls(rolls);
  }

  if (identifier === "ray-of-enfeeblement") {
    const active = effectByState(workflow.actor, identifier);
    if(active)await halveWeaponDamage(workflow);
  }
}

export async function addExpandedSpellDamage(context = {}) {
  const {workflow} = context;
  const item = itemDocument(context);
  const identifier = spellIdentifier(context);
  if (!workflow || !item) return;
  if (identifier === "destructive-wave") {
    await events.run("spell.proc.destructive-wave",{},{
      "choice.pick":({options})=>chooseDamageType(item,options),
      "damage.addDice":({count,sides,type})=>bonusDamage(workflow,count+"d"+sides,type)
    });
  }
}

export async function adjustExpandedSpellTargetDamage({workflow, ditem} = {}) {
  if (!workflow || !ditem || spellIdentifier({workflow}) !== "lightning-lure") return;
  const target = targetDocuments(workflow)[0];
  const source = tokenDocument(workflow.token ?? actorToken(workflow.actor));
  if (!target || !source) return;
  const failed = targetDocuments(workflow, "failedSaves").some(token => sameTokenReference(token, target));
  await legacy.run("legacy.lightning-lure", {failed}, {
    "target.distance":({wallsBlock}) => {
      const distance = toolkit().utils.tokenUtils.getDistance(source, target, {wallsBlock});
      return Number.isFinite(distance) ? distance : Number.MAX_SAFE_INTEGER;
    },
    "movement.slide":({feet,toward}) => slide(target,source,feet,workflow.item,toward),
    "damage.negate":() => toolkit().utils.workflowUtils.negateDamageItemDamage(ditem)
  });
}

async function resizeActor(target,item,identifier,{order,steps,choice,seconds,changes:mods}) {
  return withDocumentLock(target.actor, identifier, async () => {
    const previousEffects = values(target.actor.effects).filter(effect => {
      const state = effectState(effect);
      return state.identifier === identifier && state.kind === "size";
    });
    const previous = previousEffects.length ? effectState(previousEffects[0]) : null;
    const savedTokens = new Map((previous?.tokenSnapshots ?? []).map(snapshot => [snapshot.uuid, snapshot]));
    // Resolve a refresh against the size without the old spell, not its already
    // enlarged/reduced value. Foundry prepares the Actor when the effect is removed.
    for (const effect of previousEffects) await removeEffect(effect);
    const oldSize = String(target.actor.system?.traits?.size ?? "med");
    const index = Math.max(0, order.indexOf(oldSize));
    const newSize = order[Math.max(0, Math.min(order.length - 1, index + steps))];
    // Include the explicitly targeted synthetic token even without a canvas;
    // other unlinked copies of the base Actor must remain independent.
    const tokens = new Map([target, ...values(target.actor.getActiveTokens?.(true, true))]
      .map(tokenDocument).filter(token => token?.uuid).map(token => [token.uuid, token]));
    const tokenSnapshots = Array.from(tokens.values(), token => {
      const saved = previous?.oldSize === oldSize ? savedTokens.get(token.uuid) : null;
      const original = saved ?? (previous ? tokenSizeForCategory(oldSize) : token);
      return {uuid: token.uuid, width: original.width, height: original.height};
    });
    const created = await createEffect(target.actor, item, {
      identifier,state:{kind:"size",choice,oldSize,newSize,tokenSnapshots},
      effectChanges:changes(
        {key:"system.traits.size",value:newSize,type:"override",priority:40},
        adaptedChanges(mods,target)
      ),
      concentrationItem:item,seconds,replace:false
    });
    if(!created.length)return;
    for(const token of tokens.values())await updateDocumentSafely(token,tokenSizeForCategory(newSize));
  });
}

async function createWeapon(actor,item,{name,id,base,weaponType,properties,range,long,damageType,count,sides}) {
    const formula=count+"d"+sides;
    const data = {
      name,
      type: "weapon",
      img: item.img,
      system: {
        identifier:id,
        type:{value:weaponType,baseItem:base},
        equipped: true,
        proficient: 1,
        properties:[...properties],
        range:{value:range,long,units:"ft"},
        damage: {base: {number: null, denomination: 0, bonus: "", types:[damageType], custom: {enabled: true, formula}}},
        activities: {
          KhzShadowAtk0001: {
            _id: "KhzShadowAtk0001",
            type: "attack",
            name,
            img: item.img,
            activation: {type: "action", value: null, override: false, condition: ""},
            consumption: {targets: [], scaling: {allowed: false, max: ""}, spellSlot: false},
            description: {chatFlavor: ""},
            duration: {units: "inst", concentration: false, override: false},
            effects: [],
            range: {override: false},
            target: {prompt: true, template: {contiguous: false, units: "ft", type: ""}, affects: {choice: false, count: "1", type: "creature", special: ""}, override: false},
            uses: {spent: 0, recovery: [], max: ""},
            attack: {ability: "", bonus: "", critical: {threshold: null}, flat: false, type: {value: "melee", classification: "weapon"}},
            damage: {critical: {bonus: ""}, includeBase: true, parts: []},
            sort: 0,
            midiProperties: {confirmTargets: "default", autoTargetType: "any", autoTargetAction: "default", magicEffect: true, magicDamage: true}
          }
        }
      },
      flags: {[MODULE_ID]: {temporarySpellItem: true}}
    };
    const [weapon]=await toolkit().utils.documentUtils.createEmbeddedDocuments(actor,"Item",[data])??[];
    if(!weapon?.uuid)throw Error(item.name+": arma temporanea non creata.");
    return weapon;
}

async function enchantWeapon(item,weapon,identifier,{type:damageType,seconds,property,bonus,sides,concentration}) {
    const effectData = {
      name: `${item.name} — ${weapon.name}`,
      img: item.img,
      origin: item.uuid,
      duration: effectDuration(item,seconds),
      type: "enchantment",
      system: {changes: changes(
        {key: "name", value: `${weapon.name} (${CONFIG.DND5E.damageTypes?.[damageType]?.label ?? damageType})`, type: "override"},
        {key: "system.properties", value:property},
        {key: "system.magicalBonus", value: String(bonus), type: "upgrade"},
        {key: "system.damage.base.bonus", value: `${bonus}d${sides}[${damageType}]`}
      )},
      flags: {
        [MODULE_ID]: {[EFFECT_FLAG]: {identifier, kind: "enchantment", damageType, bonus}},
        dae: {stackable: "noneNameOnly", expiryMode: "delete", specialDuration: []}
      }
    };
    const enchanted = await toolkit().utils.itemUtils.enchantItem(weapon, effectData);
    const focus=concentration&&toolkit().utils.effectUtils.getConcentrationEffect(item.actor,item);
    if(focus&&enchanted?.length)await toolkit().utils.documentUtils.makeDependent(focus,enchanted);
}

async function selfDamage(self,item,{count,sides,type,unreducible}) {
  if(!self)return null;
  const sacrifice = {
    _id: "KhzLifeSacrifice", name: item.name, type: "damage",
    activation: {type: "special", value: null, override: true},
    consumption: {targets: [], spellSlot: false, scaling: {allowed: false}},
    duration: {units: "inst", concentration: false, override: true},
    range: {units: "any", override: true},
    target: {override: true, prompt: false, affects: {count: "1", type: "creature"}, template: {units: "ft"}},
    damage: {critical: {allow: false}, parts: [{number:count,denomination:sides,
      bonus: "", types:[type], custom: {enabled: false, formula: ""}, scaling: {mode: ""}}]},
    midiProperties: {automationOnly: true, magicDamage: true, ignoreTraits: ["idi", "idr", "idv", "ida", "idm"]}
  };
  const damageWorkflow = await runSyntheticActivityData(sacrifice, item, [self], {
    fast: true, options: {workflowOptions: {khuzoeUnreducible:unreducible}}
  });
  return !damageWorkflow||damageWorkflow.aborted?null:totalDamage(damageWorkflow);
}
async function grantHealing(item,target,amount){
  const data = {
    _id: "KhzLifeTransHeal",
    type: "heal",
    name: `${item.name}: Healing`,
    activation: {type: "special", value: null, override: true, condition: ""},
    consumption: {targets: [], scaling: {allowed: false, max: ""}, spellSlot: false},
    description: {chatFlavor: ""},
    duration: {units: "inst", concentration: false, override: true},
    range: {override: true, value: null, units: "spec"},
    target: {prompt: false, template: {contiguous: false, units: "ft", type: ""}, affects: {choice: false, count: "1", type: "creature", special: ""}, override: true},
    uses: {spent: 0, recovery: [], max: ""},
    healing: {number: null, denomination: 0, bonus: "", types: ["healing"], custom: {enabled: true, formula: String(amount)}, scaling: {number: null, mode: "", formula: ""}},
    midiProperties: {automationOnly: true, magicEffect: true, magicDamage: false, confirmTargets: "never"}
  };
  await runSyntheticActivityData(data, item, [target], {
    fast: true, options: {workflowOptions: {targetConfirmation: "none"}}
  });
}





// Source and dependent effects are committed as one operation. On a
// redirected mark the old target stays linked until the new write succeeds.
function linkPorts(workflow,item,identifier,targets){
  const prior=new Map(),linked=[];
  let source,previousTarget,redirect,multiple,recipients;
  return {
    "effect.find":({kind})=>{
      source=effectByState(workflow.actor,identifier,s=>s.kind===kind);
      return source?{ability:effectState(source).ability??null}:null;
    },
    "choice.ability":({prompt})=>chooseButtons(item.name,prompt,
      Object.entries(CONFIG.DND5E.abilities??{}).map(([value,data])=>({label:data.label,value}))),
    "link.scan":async ({kind})=>{
      for(const token of targets())for(const effect of values(token.actor.effects)){
        const state=effectState(effect);
        if(state.identifier!==identifier)continue;
        const root=state.kind===kind&&state.sourceEffectUuid?await fromUuid(state.sourceEffectUuid):effect;
        if(root)prior.set(root.uuid,root);
      }
    },
    "link.source":async ({kind,state,target,reuse,seconds,groups,unhide,concentration})=>{
      multiple=target==="all";
      redirect=!!reuse;
      recipients=multiple?targets():targets().slice(0,1);
      if(redirect){
        const id=effectState(source).targetUuid;
        const token=id?await globalThis.fromUuid?.(id):null;
        previousTarget=effectByState(token?.actor,identifier,s=>s.sourceUuid===source.uuid);
      }else{
        const activity=activityByKey(item,unhide);
        const binding=multiple?{targetUuids:recipients.map(t=>t.uuid)}:{targetUuid:recipients[0].uuid};
        [source]=await createEffect(workflow.actor,item,{
          identifier,state:{kind,...state,...binding},seconds,replace:!multiple,
          unhideActivities:activity?[activity.id]:[],concentrationItem:concentration?item:undefined,
          macroGroups:groups?[...groups]:undefined
        });
      }
      if(!source?.uuid||!activeEffect(source))return null;
      return {remaining:Number(source.duration?.remaining??seconds)};
    },
    "link.detach":async ()=>{for(const root of prior.values())await removeEffect(root);},
    "link.attach":async ({kind,seconds,changes:mods,groups,replace})=>{
      const caster=tokenDocument(workflow.token??actorToken(workflow.actor));
      for(const t of recipients){
        let created;
        try{
          const parent=multiple?{sourceTokenUuid:caster?.uuid,sourceEffectUuid:source.uuid}:{sourceUuid:source.uuid};
          created=await createEffect(t.actor,item,{
            identifier,state:{kind,...parent},seconds,replace,macroGroups:[...groups],effectChanges:adaptedChanges(mods,t)
          });
          if(!created?.length)continue;
          await toolkit().utils.documentUtils.makeDependent(source,created);
          if(redirect){
            await updateDocumentSafely(source,{[`flags.${MODULE_ID}.${EFFECT_FLAG}.targetUuid`]:t.uuid});
            if(effectState(source).targetUuid!==t.uuid){await removeEffect(created[0]);continue;}
          }
          linked.push(t.uuid);
        }catch(error){
          if(created?.length)await removeEffect(created[0]);
          if(!multiple){
            if(!redirect)await removeEffect(source);
            throw error;
          }
          console.error("Khuzoe | "+item.name,error);
        }
      }
      if(!multiple&&!redirect&&!linked.length)await removeEffect(source);
      return linked.length;
    },
    "link.commit":async ()=>{
      if(previousTarget)await removeEffect(previousTarget);
      if(!multiple)return;
      if(!linked.length)await removeEffect(source);
      else if(linked.length!==recipients.length)await updateDocumentSafely(source,{[`flags.${MODULE_ID}.${EFFECT_FLAG}.targetUuids`]:linked});
    }
  };
}

async function visitActors(workflow,item,identifier,targets,{program,type}) {
  for(const token of targets){
    if(workflow.aborted)break;
    let weapon;
    await ongoing.run(program,{
      actor:workflow.actor?.uuid??null,level:castLevel(workflow),type:type??null,
      kind:identifier==="chill-touch"?String(toolkit().utils.actorUtils.typeOrRace(token.actor)??"").toLowerCase():null
    },{
      "choice.skill":({eligible})=>chooseSkill(item,token.actor,eligible==="untrained"?v=>v<1:v=>v===1),
      "item.choose":async ({type,prompt})=>{
        const weapons=values(token.actor.items).filter(v=>v.type===type);
        if(!weapons.length)return false;
        weapon=weapons.length===1?weapons[0]:await toolkit().utils.dialogUtils.selectDocumentDialog(item.name,prompt,weapons);
        return Boolean(weapon);
      },
      "item.enchant":spec=>enchantWeapon(item,weapon,identifier,spec),
      "effect.apply":({state,seconds,changes,expiry,concentration})=>createEffect(token.actor,item,{
        identifier,state:{...state},seconds,effectChanges:adaptedChanges(changes,token),
        concentrationItem:concentration?item:undefined,specialDuration:expiry?[...expiry]:[]
      })
    });
  }
}
async function eachApplied(workflow,item,{program}){
  for(const entry of values(workflow.damageList)){
    if(Number(entry?.newHP??1)>0)continue;
    const target=damageTarget(workflow,entry);
    if(!target?.actor)continue;
    await whenDamageApplied(workflow,target,item.name,async ()=>{
      await ongoing.run(program,{
        type:target.actor.type??null,before:Number(entry.oldHP??0),after:Number(entry.newHP??1),
        current:target.actor.system?.attributes?.hp?.value??null,hit:entry.isHit!==false&&entry.wasHit!==false
      },{"condition.apply":({status})=>applyCondition(target.actor,status)});
    },entry);
  }
}

function attackPorts(workflow,item,targets){
  let primary,attack,secondary,candidates,receipt;
  return {
    "reaction.ready":()=>!toolkit().utils.actorUtils.hasUsedReaction(targets()[0].actor),
    "attack.choose":async ({mode,prompt})=>{
      primary=targets()[0];
      const attacks=values(primary.actor.items).flatMap(weapon=>
        (weapon.type==="weapon"?values(weapon.system.activities):[]).filter(a=>a.type==="attack"&&a.attack?.type?.value===mode));
      candidates=sceneCreatureChoices(primary).filter(t=>!sameTokenReference(t,primary));
      if(!attacks.length||!candidates.length)return false;
      attack=attacks.length===1?attacks[0]:await toolkit().utils.dialogUtils.buttonDialog(
        item.name,prompt,attacks.map(a=>[a.name,a]));
      return Boolean(attack);
    },
    "attack.weapon":async ({dice,type})=>{
      const result=await weaponCantripAttack(workflow,item,{dice,damageType:type});
      primary=firstHit(result);
      return Boolean(primary);
    },
    "target.choose":async ({prompt,excludePrimary})=>{
      candidates??=sceneCreatureChoices(primary).filter(t=>!excludePrimary||!sameTokenReference(t,primary));
      if(!candidates.length)return false;
      const selection=await toolkit().utils.dialogUtils.selectTargetDialog(item.name,
        prompt??`Scegli il bersaglio di ${attack.name}.`,candidates,
        attack?{type:"one"}:{type:"one",skipDeadAndUnconscious:false,coverToken:primary,displayDistance:false});
      const picked=selection&&Object.hasOwn(selection,"result")?selection.result:selection?.[0]??selection;
      secondary=tokenDocument(picked);
      return Boolean(secondary?.actor&&candidates.some(v=>sameTokenReference(secondary,v)));
    },
    "reaction.reserve":async ()=>{
      receipt=await reserveResources(primary.actor,{reaction:true});
      return !!receipt;
    },
    "attack.use":async ()=>{
      try{
        const result=await runSyntheticActivity(attack,[secondary],{options:{workflowOptions:{khuzoeManualTarget:true}}});
        return Boolean(result&&!result.aborted);
      }catch(error){await refundResources(receipt);throw error;}
    },
    "resource.refund":()=>refundResources(receipt),
    "activity.roll":async ({key,count,sides,type,bonus})=>{
      const activity=activityByKey(item,key);
      if(!activity)return;
      const formula=[count?count+"d"+sides:"",String(bonus)].filter(Boolean).join(" + ");
      const data=toolkit().utils.activityUtils.getDamageModifiedActivityData(activity,formula,{types:[type]});
      await runSyntheticActivityData(data,item,[secondary],{
        options:{workflowOptions:{targetConfirmation:"none",khuzoeManualTarget:true}}
      });
    }
  };
}

async function spendHitDice(workflow,item,target,selected,{maximum,bonus}){
  return withDocumentLock(target.actor, "hit-dice", async () => {
    const plans = selected.map(selection => ({item: selection.document, amount: Number(selection.amount)}));
    if (plans.some(plan => !plan.item || !Number.isInteger(plan.amount) || plan.amount < 0)
      || plans.reduce((sum, plan) => sum + plan.amount, 0) > maximum) return;
    if (plans.some(plan => plan.amount > Number(plan.item.system.hd.max ?? plan.item.system.levels ?? 0) - Number(plan.item.system.hd.spent ?? 0))) return;
    if (new Set(plans.map(plan => plan.item.uuid ?? plan.item)).size !== plans.length) return;
    const charged = [];
    const key = executionId(workflow);
    const rollback = async () => {
      for (const plan of charged.splice(0)) {
        if (!await writeBalances(plan.item, {"system.hd.spent": Math.max(0, Number(plan.item.system.hd.spent) - plan.amount)},
          {key, event: "rimborso DV"})) khuzoeLog.warn("Wither and Bloom · Verifica il rimborso dei Dadi Vita.");
      }
    };
    try {
      for (const plan of plans.filter(plan => plan.amount > 0)) {
        if (!await writeBalances(plan.item, {"system.hd.spent": Number(plan.item.system.hd.spent ?? 0) + plan.amount},
          {key, event: "Wither and Bloom"})) return rollback();
        charged.push(plan);
      }
      if (!charged.length) return;
      const formula = charged.map(plan => `${plan.amount}${plan.item.system.hd.denomination}`).join(" + ")
        + ` + ${bonus}`;
      await healActor(target.actor, formula, {sourceItem: item, token: target});
    } catch (error) {
      await rollback();
      throw error;
    }
  });
}


function projectilePorts(workflow,item,targets){
  const shields=new Map();
  let selected=[];
  const shoot=async (target,{key,count,attack})=>{
    const activity=activityByKey(item,key);
    if(!activity)return false;
    for(let n=0;n<count;n++){
      if(workflow.aborted)return false;
      const workflowOptions={khuzoeManualTarget:true};
      if(attack)Object.assign(workflowOptions,{khuzoeProjectile:true,autoRollDamage:"onHit"});
      const result=await syntheticActivity(activity,[target],{options:{workflowOptions}});
      if(!result||result.aborted)return false;
    }
    return true;
  };
  return {
    "target.allocate":async ({key,limit,label})=>{
      const list=targets();
      if(!activityByKey(item,key)||!list.length)return [];
      const selection=await toolkit().utils.dialogUtils.selectTargetDialog(item.name,
        `Distribuisci ${limit} ${label}.`,list,{type:"selectAmount",maxAmount:limit,skipDeadAndUnconscious:false});
      const rows=selection?.result??selection;
      if(!rows?.length)return [];
      const allocations=[];
      let left=limit;
      for(const row of rows){
        if(left<=0)break;
        const t=tokenDocument(row.document??row.target??row);
        const index=list.findIndex(v=>v===t||sameTokenReference(t,v));
        const count=Math.min(left,Math.trunc(Number(row.value??1)));
        if(index<0||!(count>0))continue;
        allocations.push({index,count});left-=count;
      }
      return allocations;
    },
    "target.each":async ({program,allocations})=>{
      for(const {index,count} of allocations){
        if(workflow.aborted)return false;
        const target=targets()[index];
        const proceed=await ongoing.run(program,{count},{
          "reaction.block":async ()=>{
            if(!combatService()?.missileResponse)return false;
            const key=target.actor.uuid??target.actor;
            if(!shields.has(key)){
              const blocked=await combatService().missileResponse(target);
              shields.set(key,blocked!==false);
              if(blocked)khuzoeLog.info("Shield protegge "+target.name+" dai dardi di Magic Missile.");
            }
            return shields.get(key);
          },
          "activity.roll":args=>shoot(target,args)
        });
        if(!proceed)return false;
      }
    },
    "target.choose":async ({key,limit,excludePrimary})=>{
      const primary=targets()[0];
      if(!primary||!activityByKey(item,key))return 0;
      const nearby=sceneCreatureChoices(primary).filter(t=>!excludePrimary||!sameTokenReference(t,primary));
      if(!nearby.length)return 0;
      const selection=await toolkit().utils.dialogUtils.selectTargetDialog(
        item.name,`Scegli fino a ${limit} bersagli secondari.`,nearby,
        {type:"multiple",maxAmount:limit,skipDeadAndUnconscious:false}
      );
      const rows=selection?.result??selection;
      if(!rows?.length)return 0;
      selected=rows.map(tokenDocument).filter(t=>nearby.some(v=>sameTokenReference(t,v))).slice(0,limit);
      return selected.length;
    },
    "activity.roll":({key,type,amount})=>{
      const activity=activityByKey(item,key);
      if(!activity||!selected.length||workflow.aborted)return;
      const data=toolkit().utils.activityUtils.getDamageModifiedActivityData(activity,String(amount),{types:[type]});
      return runSyntheticActivityData(data,item,selected,{
        options:{workflowOptions:{targetConfirmation:"none",khuzoeManualTarget:true}}
      });
    }
  };
}

async function applySimpleProne(workflow) {
  for (const target of targetDocuments(workflow, "failedSaves")) await applyCondition(target.actor, "prone");
}

function adaptedChanges(mods,t){
  return changes(mods.flatMap(([op,a,b])=>{
    if(op==="abilityPenalty")return [{key:"flags.midi-qol.disadvantage.ability.check."+a,value:"1",type:"override"}];
    if(op==="skillMin")return [{key:"system.skills."+a+".value",value:String(b),type:"upgrade"}];
    if(op==="movementMin")return [{key:"system.attributes.movement."+a,value:String(b),type:"upgrade"}];
    if(op==="movementScale")return [{key:"system.attributes.movement."+a,value:"*"+b,type:"custom"}];
    if(op==="movement")return [{key:"system.attributes.movement."+a,value:String(b)}];
    if(op==="visibility")return [{key:"ATL.alpha",value:String(a),type:"override"}];
    if(op==="dim"||op==="bright")return [{key:"ATL.light."+op,value:String(distanceInScene(a,t)),type:"upgrade"}];
    if(op==="senseMin")return [{key:"system.attributes.senses.ranges."+a,value:String(b),type:"upgrade"}];
    if(op==="bonus")return [{key:"system.bonuses."+a,value:String(b)}];
    if(op==="conditionResist")return [{key:"flags.cat.CR."+a,value:"1",type:"override"}];
    return effectChanges([[op,a,b]],t);
  }));
}
const allocationIds=new Set(ongoing.forEvent("spell.allocation").map(id=>id.slice("trigger.".length)));
const weaponIds=new Set(ongoing.forEvent("weapon.damage").map(id=>id.slice("trigger.".length)));
const auraIds=new Set(ongoing.forEvent("aura.enter").map(id=>id.slice("trigger.".length)));

// The same data drives all recipients. The adapter retains the native
// targeting, GM ownership checks and the spell's concentration dependency.
async function finishProgram(workflow,item,identifier,key){
  let group=[],controller,temporary,selectedDice;
  const id="expanded."+identifier;
  if(identifier==="fire-shield"&&!key){
    const name=String(workflow.activity?.name??"");
    key=/\bwarm\b/i.test(name)?"fireShieldWarm":/\bchill\b/i.test(name)?"fireShieldChill":key;
  }
  const source=()=>tokenDocument(workflow.token??actorToken(workflow.actor));
  const ports={
    "target.resolve":async ({group:selection})=>{
      if(selection==="patient"){
        const token=workflow.khuzoeBloomTarget?await fromUuid(workflow.khuzoeBloomTarget):null;
        group=token?.actor?[token]:[];
        return group.length;
      }
      group=selection==="self"?[{actor:workflow.actor??item.actor,token:tokenDocument(workflow.token)}]:selection==="firstHit"?[firstHit(workflow)].filter(Boolean):
        targetDocuments(workflow,selection);
      return group.length;
    },
    "choice.pick":({prompt,options,labels})=>labels==="damageTypes"?chooseDamageType(item,options):chooseButtons(item.name,prompt,options.map((value,j)=>({value,label:labels[j]}))),
    "choice.confirm":({prompt})=>toolkit().utils.dialogUtils.confirm(item.name,prompt),
    "movement.teleport":async ({subject})=>{
      if(subject==="caster")return teleport(workflow);
      for(const token of group)await teleportFromSource(token,source(),item);
    },
    "movement.slide":async ({feet,toward})=>{
      for(const token of group)await slide(token,source(),feet,item,toward);
    },
    "target.distance":({walls})=>{
      const distance=Number(toolkit().utils.tokenUtils.getDistance(source(),group[0],{wallsBlock:walls}));
      return Number.isFinite(distance)?distance:0;
    },
    "damage.measure":()=>totalDamage(workflow),
    "damage.apply":({type,amount,formula})=>rollDamageAgainst(item,group[0],formula??String(amount),type),
    "damage.self":args=>selfDamage(source(),item,args),
    "damage.each":args=>eachApplied(workflow,item,args),
    "healing.grant":({amount})=>grantHealing(item,group[0],amount),
    "hitDice.choose":async ({maximum})=>{
      selectedDice=await toolkit().utils.dialogUtils.selectHitDie?.(group[0].actor,item.name,
        "Spendi fino a "+maximum+" Dadi Vita.",{max:maximum});
      return Boolean(selectedDice?.length);
    },
    "hitDice.spend":spec=>spendHitDice(workflow,item,group[0],selectedDice,spec),
    "actor.resize":args=>resizeActor(group[0],item,identifier,args),
    "target.each":args=>visitActors(workflow,item,identifier,group,args),
    "item.create":async spec=>{
      temporary=await createWeapon(workflow.actor,item,spec);
      return temporary.uuid;
    },
    "activity.exists":({key})=>!!activityByKey(item,key),
    "reaction.spend":()=>{for(const t of group)combatService()?.setReactionUsed?.(t.actor);},
    "condition.apply":async ({status})=>{for(const t of group)await applyCondition(t.actor,status);},
    "area.create":args=>createSpellArea(workflow,item,{rule:identifier,...args,...(controller?{controller}:{})}),
    "effect.remove":async ({kind,all})=>{
      const match=s=>!kind||s.kind===kind;
      if(!all)return removeEffect(effectByState(workflow.actor,identifier,match));
      for(const effect of values(workflow.actor?.effects)){
        const state=effectState(effect);
        if(state.identifier===identifier&&match(state))await removeEffect(effect);
      }
    },
    "hp.temporary":async ({amount})=>{
      const actor=workflow.actor;
      if(Number(actor.system?.attributes?.hp?.temp??0)<amount)await updateDocumentSafely(actor,{"system.attributes.hp.temp":amount});
    },
    "concentration.end":()=>removeConcentrationIfNoFailedSave(workflow,item),
    "effect.apply":async ({seconds,changes:mods,state,concentration,unhide=[],groups,suffix,key,dice,damageActivity,repeat})=>{
      const unhideActivities=unhide.map(v=>activityByKey(item,v)?.id).filter(Boolean);
      const activity=key?activityByKey(item,key):null;
      for(const t of group){
        const data={...state};
        if(key)data.activityId=activity?.id??activity?._id;
        if(dice)data.formula=dice.count+"d"+dice.sides;
        if(damageActivity)data.damageActivityId=activityByKey(item,damageActivity)?.id;
        const entries=adaptedChanges(mods,t.token??t);
        if(repeat)entries.push({key:"flags.midi-qol.OverTime",type:"custom",priority:20,
          value:"turn="+repeat.turn+",allowIncapacitated=true,rollType=save,saveAbility="+repeat.ability+
            ",saveDC="+repeat.dc+",saveCount=1-,saveMagic="+repeat.magic+",label="+repeat.label});
        const effects=await createEffect(t.actor,item,{
          identifier,state:data,
          seconds,unhideActivities,macroGroups:groups?[...groups]:undefined,
          ...(suffix?{name:item.name+suffix}:{}),effectChanges:entries,
          concentrationItem:concentration?item:undefined
        });
        controller=effects?.[0];
        if(temporary&&!controller)throw Error(item.name+": effetto di controllo non creato.");
      }
    }
  };
  const ranged=allocationIds.has(identifier);
  if(ranged||identifier==="chain-lightning")Object.assign(ports,projectilePorts(workflow,item,()=>group));
  const weapon=weaponIds.has(identifier);
  const contract=ongoing.describe(id).ports;
  if(contract.includes("link.source"))Object.assign(ports,linkPorts(workflow,item,identifier,()=>group));
  if(contract.includes("attack.choose")||contract.includes("attack.weapon"))Object.assign(ports,attackPorts(workflow,item,()=>group));
  try{
    return await ongoing.run(id,{
    spellModifier:Number(workflow.actor?.system?.attributes?.spell?.mod??0)||0,
    modifier:Number(workflow.activity?.abilityMod??workflow.actor?.system?.attributes?.spell?.mod??0)||0,
    activity:key??null,utility:workflow.activity?.type==="utility",hit:hasHit(workflow),level:castLevel(workflow),
    rank:ranged||contract.includes("attack.weapon")?actorLevel(workflow.actor,item):0,
    minutes:weapon?Number(item.system?.duration?.value??1):0,
    dc:weapon?Number(workflow?.castData?.saveDC??workflow?.workflowOptions?.castData?.saveDC
      ??item.actor?.system?.attributes?.spell?.dc??workflow?.actor?.system?.attributes?.spell?.dc??10)
      :Number(workflow.castData?.saveDC??workflow.actor?.system?.attributes?.spell?.dc??10)
    },ports);
  }finally{
    if(temporary&&!controller)await toolkit().utils.documentUtils.deleteDocument(temporary);
  }
}

// Resolve all supplemental spell programs once at registration.
const operations=new Set(finish.map(({id})=>id.slice("expanded.".length)));

function spellProgram(identifier) {
  // Midi may update the set of saves after the initial finish.
  return {name:operations.has(identifier)?"expanded."+identifier:"normalizeSpellOvertime",
    repeat:["hold-person","hypnotic-pattern","tashas-caustic-brew"].includes(identifier),
    run:finishExpandedSpell};
}

export async function finishExpandedSpell(context = {}) {
  const {workflow} = context;
  if (consents.has(workflow)) {
    // Older Midi versions may lack the queue method. Respect the choice at resolution.
    const accepted = values(workflow.targets).find(token => acceptsSpell(workflow, token));
    if (accepted && !workflow.aborted) {
      workflow.saves?.delete?.(accepted);
      (workflow.failedSaves ??= new Set()).add(accepted);
    }
    clearSpellConsent(workflow);
  }
  const item = itemDocument(context);
  const identifier = spellIdentifier(context);
  if (!workflow || workflow.aborted || !item || !identifier) return;
  const key = activityKey(workflow, item);

  // Le attività tecniche richiamano gli stessi hook dell'incantesimo che le
  // contiene. Non devono riattivare buff, Smite o proiettili quando vengono
  // lanciate internamente da una macro Khuzoe.
  if (workflow.workflowOptions?.khuzoeInternalActivity || (workflow.activity?.midiProperties?.automationOnly && !FOLLOW_UP_ACTIVITIES.has(key))) return;
  await normalizeSpellOvertime(workflow, item);
  if (key === "investitureOfStoneEarthquake") return applySimpleProne(workflow);
  if (["investitureOfFlameFire", "investitureOfIceCone", "flameBladeEvoke", "flameBladeScimitar"].includes(key)) return;

  if(operations.has(identifier))return eachPersonal(workflow,view=>finishProgram(view,item,identifier,key));
}

async function originItem(effect) {
  const origin = effect?.origin;
  if (!origin) return null;
  const document = await globalThis.fromUuid?.(origin);
  if (document?.documentName === "Item") return document;
  return document?.parent?.documentName === "Item" ? document.parent : null;
}

async function rollDamageAgainst(item, target, formula, damageType, activity) {
  if (!item || !target) return null;
  let data;
  if (activity) {
    data = toolkit().utils.activityUtils.getDamageModifiedActivityData(activity, formula, {types: [damageType]});
  } else {
    data = {
      _id: "KhzExpandedDmg1",
      type: "damage",
      name: item.name,
      activation: {type: "special", value: null, override: true, condition: ""},
      consumption: {targets: [], scaling: {allowed: false, max: ""}, spellSlot: false},
      description: {chatFlavor: ""},
      duration: {units: "inst", concentration: false, override: true},
      range: {override: true, units: "spec"},
      target: {prompt: false, template: {contiguous: false, units: "ft", type: ""}, affects: {choice: false, count: "1", type: "creature", special: ""}, override: true},
      uses: {spent: 0, recovery: [], max: ""},
      damage: {critical: {allow: false}, parts: [{custom: {enabled: true, formula}, number: null, denomination: 0, bonus: "", types: [damageType], scaling: {mode: "", number: null, formula: ""}}]},
      midiProperties: {automationOnly: true, magicEffect: true, magicDamage: true, confirmTargets: "never"}
    };
  }
  return runSyntheticActivityData(data, item, [tokenDocument(target)], {
    options: {workflowOptions: {targetConfirmation: "none", khuzoeExpandedDamage: true}}
  });
}

async function resolveWeaponTrigger(effect,state,workflow) {
  const identifier=state.identifier;
  if(!weaponIds.has(identifier)||!isWeaponAttack(workflow))return;
  let primary,group,item,activity,result;
  const dc=Number(state.saveDC??effect.parent?.system?.attributes?.spell?.dc??10);
  return ongoing.run("trigger."+identifier,{
    weapon:true,ranged:!!isWeaponAttack(workflow,{ranged:true}),melee:!!isWeaponAttack(workflow,{melee:true}),
    hit:hasHit(workflow),level:Number(state.castLevel??1),dc,remaining:Number(effect.duration?.remaining??60)
  },{
    "damage.addDice":({count,sides,type})=>bonusDamage(workflow,count+"d"+sides,type),
    "source.resolve":async ()=>{
      item=await originItem(effect);
      primary=firstHit(workflow)??targetDocuments(workflow)[0];
      group=primary?[primary]:[];
      activity=state.activityId
        ?item?.system?.activities?.get?.(state.activityId)??values(item?.system?.activities).find(a=>a.id===state.activityId)
        :null;
      return Boolean(activity&&primary);
    },
    "damage.measure":()=>totalDamage(workflow),
    "damage.apply":({type,amount})=>rollDamageAgainst(item,primary,String(amount),type),
    "target.nearby":({feet,includeCenter})=>{
      group=nearbyTokens(primary,feet,{disposition:"all",includeToken:false});
      if(includeCenter)group=[primary,...group];
    },
    "activity.roll":async ({level})=>{
      if(!group.length)return null;
      result=await syntheticActivity(activity,group,{...(level==null?{}:{atLevel:level}),configureDialog:false});
      return {complete:Boolean(result&&!result.aborted),failed:targetDocuments(result,"failedSaves").length>0};
    },
    "effect.normalize":({level,dc})=>normalizeSpellOvertime({...result,targets:[primary]},item,{saveDC:dc,castLevel:level}),
    "condition.apply":({status})=>applyCondition(primary.actor,status),
    "movement.slide":({feet,toward})=>slide(primary,tokenDocument(workflow.token),feet,item,toward),
    "reaction.spend":()=>combatService()?.setReactionUsed?.(primary.actor),
    "effect.apply":({changes:mods,repeat,state,seconds,concentration})=>{
      if(!primary||!item)return;
      const entries=adaptedChanges(mods,primary);
      if(repeat)entries.push({
        key:"flags.midi-qol.OverTime",type:"custom",priority:20,
        value:`turn=${repeat.turn},allowIncapacitated=true,damageRoll=${repeat.damageRoll},damageType=${repeat.damageType},rollType=save,saveAbility=${repeat.ability},saveDC=${repeat.dc},saveCount=1-,saveMagic=${repeat.magic},label=${repeat.label}`
      });
      return createEffect(primary.actor,item,{
        identifier,state:{...state},seconds,effectChanges:entries,concentrationItem:concentration?item:undefined
      });
    },
    "effect.remove":()=>removeEffect(effect)
  });
}

export async function expandedEffectDamageBonuses({document, workflow} = {}) {
  const state = effectState(document);
  if (!document || !workflow || !state.identifier) return;
  if (state.kind === "weapon-trigger") return resolveWeaponTrigger(document, state, workflow);
  if(state.kind==="mark-source"||state.identifier==="spirit-shroud"&&state.kind==="self-buff"){
    const hit=firstHit(workflow);
    if(!hit)return;
    const mark=state.kind==="mark-source",source=mark?null:tokenDocument(workflow.token??actorToken(workflow.actor));
    const key=mark?(state.identifier==="hunters-mark"?"hunters-mark":"hex"):"spirit-shroud";
    return events.run("spell.proc."+key,{
      hit:hasHit(workflow),attack:!!toolkit().utils.workflowUtils.isAttackType(workflow,"attack"),
      weapon:!!isWeaponAttack(workflow),marked:mark&&!!sameTokenReference(state.targetUuid,hit),
      formula:state.formula??null,storedType:state.damageType??null,type:workflow.defaultDamageType??null,
      creatures:!mark&&!!isAuraCreature(source)&&!!isAuraCreature(hit)
    },{
      "token.within":({feet})=>circularAuraTokenDistance(source,hit)<=feet+1e-6,
      "damage.bonus":({formula,type})=>bonusDamage(workflow,formula,type),
      "effect.apply":async({identifier,kind,immunity,seconds,expiry,replace})=>createEffect(hit.actor,await originItem(document),{
        identifier,state:{kind,sourceActorUuid:workflow.actor?.uuid},
        effectChanges:changes({key:"system.traits.di.value",value:immunity}),
        seconds,specialDuration:[...expiry],replace
      })
    });
  }
}

export async function expandedEffectOnHit({document, workflow} = {}) {
  const state = effectState(document);
  if (!document || !workflow || !state.identifier || workflow.workflowOptions?.khuzoeExpandedDamage) return;
  if(state.retaliate)return onSpellHit(document,workflow);
  if (!["fire-shield", "shadow-of-moil"].includes(state.identifier)) return;
  const attacker=tokenDocument(workflow.token),owner=actorToken(document.parent);
  if(!attacker||!owner)return;
  let result;
  await events.run("spell.proc."+state.identifier,{
    melee:!!isMeleeAttack(workflow),attack:!!toolkit().utils.workflowUtils.isAttackType?.(workflow,"attack"),
    formula:state.formula??null,storedType:state.damageType??null
  },{
    "token.within":({feet,wallsBlock})=>toolkit().utils.tokenUtils.getDistance(owner,attacker,{wallsBlock})<=feet,
    "damage.apply":async({formula,type})=>{
      const item=await originItem(document);
      const activity=state.damageActivityId?item?.system?.activities?.get?.(state.damageActivityId):null;
      result=await rollDamageAgainst(item,attacker,formula,type,activity);
    }
  });
  return result;
}

export async function expandedEffectDamageItem({document, workflow, ditem} = {}) {
  const state = effectState(document);
  if (!document || !workflow || !ditem || !state.identifier) return;
  if (state.identifier === "beacon-of-hope" && state.kind === "beacon") {
    const healing = workflow.defaultDamageType === "healing"
      || values(workflow.damageRolls).some(roll => roll.options?.type === "healing");
    await events.run("spell.proc.beacon-of-hope",{healing,rolled:Number(ditem.hpDamage??0)},{
      "dice.maximum":async({type})=>{
        let total=0;
        for(const roll of values(workflow.damageRolls?.length?workflow.damageRolls:[workflow.damageRoll])){
          if(roll?.options?.type&&roll.options.type!==type)continue;
          total+=Number((await roll.reroll({maximize:true})).total??0);
        }
        return total;
      },
      "healing.increase":({amount})=>adjustAppliedDamage(ditem,-amount,{type:"healing"})
    });
  }
}

export function expandedEffectFlatReduction({document, workflow, ditem} = {}) {
  const state = effectState(document);
  if (!document || !workflow || !ditem || state.identifier !== "blade-ward") return;
  const weapon = Boolean(isWeaponAttack(workflow));
  const details = Array.isArray(ditem.damageDetail) ? ditem.damageDetail : [];
  const reduction = details.reduce((total, detail) => {
    const type = String(detail?.type ?? detail?.damageType ?? "").toLowerCase();
    const amount = Math.max(0, Number(detail?.value ?? detail?.damage ?? 0));
    const resisted = detail.active?.resistance || detail.active?.type?.resistance || detail.active?.all?.resistance;
    return total + legacy.runSync("legacy.blade-ward",{weapon,type,resisted:Boolean(resisted),amount:Number.isFinite(amount) ? amount : 0});
  }, 0);
  if (reduction > 0) adjustAppliedDamage(ditem, -reduction);
}

const damageChecks=new WeakMap();
export async function expandedEffectDamageComplete({document, workflow, ditem} = {}) {
  const state = effectState(document);
  if(state.other&&workflow&&!workflow.aborted&&ditem){
      const target=damageTarget(workflow,ditem);
      if(target?.actor===document.parent&&appliedDamageAmount(ditem)>0)
        return whenDamageApplied(workflow,target,"Legame "+document.uuid,()=>onLinkedLoss(document,appliedDamageAmount(ditem)),ditem);
    }
    if(document&&workflow&&!workflow.aborted&&ditem&&state.engine32&&state.damageSave){
    const target=damageTarget(workflow,ditem);
    if(!target?.actor||target.actor!==document.parent||!(appliedDamageAmount(ditem)>0))return;
    return whenDamageApplied(workflow,target,"TS "+document.uuid,async()=>{
      if(workflow.aborted||!Array.from(document.parent.effects.values()).includes(document))return;
      let seen=damageChecks.get(ditem);
      if(!seen)damageChecks.set(ditem,seen=new WeakSet());
      if(seen.has(document))return;
      seen.add(document);
      await repeatSave({document,token:target,actor:document.parent},true);
    },ditem);
  }
  if (!document || !workflow || !ditem || state.identifier !== "warding-bond" || state.kind !== "bond-target") return;
  const visited = workflow.workflowOptions?.khuzoeWardingVisited ?? [];
  const amount = appliedDamageAmount(ditem);
  if (!amount) return;
  const sourceToken = await globalThis.fromUuid?.(state.sourceTokenUuid);
  const item = await originItem(document);
  const activity = activityByKey(item, "wardingBondDamage");
  if (!sourceToken || !item || visited.includes(sourceToken.actor?.uuid)) return;
  const data = activity
    ? toolkit().utils.activityUtils.getDamageModifiedActivityData(activity, String(amount), {types: [workflow.defaultDamageType ?? "force"]})
    : null;
  if (!data) return;
  const typed=values(ditem.damageDetail).filter(part=>events.runSync("spell.proc.warding-bond.part",{
    type:part.type??null,value:Number(part.value)||0
  }));
  const total = typed.reduce((sum, part) => sum + Number(part.value), 0);
  if (total > 0 && data.damage) {
    let assigned = 0;
    data.damage.parts = typed.map((part, index) => {
      const value=events.runSync("spell.proc.warding-bond.share",{last:index===typed.length-1,amount,assigned,total,value:Number(part.value)});
      assigned += value;
      return {number: null, denomination: 0, bonus: "", types: [part.type], custom: {enabled: true, formula: String(value)}, scaling: {mode: "", number: null}};
    });
  }
  const transfer = {data, item, sourceToken, visited: [...visited, document.parent?.uuid, sourceToken.actor?.uuid].filter(Boolean)};
  if (!automaticDamage(workflow, document.parent)) {
    const target = damageTarget(workflow, ditem);
    return whenDamageApplied(workflow, target, "Warding Bond", async () => {
      (workflow.khuzoeWardingTransfers ??= []).push(transfer);
      await resolveWardingBondTransfers(workflow);
    }, ditem);
  }
  (workflow.khuzoeWardingTransfers ??= []).push(transfer);
}

export async function resolveWardingBondTransfers(workflow) {
  const queue = workflow?.khuzoeWardingTransfers;
  if (!queue?.length) return;
  workflow.khuzoeWardingTransfers = [];
  if (workflow.aborted) return;
  const outcomes = workflow.khuzoeWardingResults ??= [];
  for (const entry of queue) {
    let status;
    try {
      const result = await runSyntheticActivityData(entry.data, entry.item, [entry.sourceToken], {
        options: {workflowOptions: {targetConfirmation: "none", khuzoeWardingBond: true, khuzoeWardingVisited: entry.visited}}
      });
      status = result && !result.aborted ? "eseguito" : "annullato";
    } catch (error) {
      status = "errore";
      console.error("Khuzoe | Warding Bond", error);
    }
    outcomes.push({tokenUuid: entry.sourceToken.uuid, status});
    trace(executionId(workflow), "Warding Bond", status, {target: outcomes.length});
    if (status !== "eseguito") khuzoeLog.warn(`Warding Bond · Verifica il trasferimento ${outcomes.length}.`);
  }
}

export async function expandedEffectDamageRoll({document, workflow} = {}) {
  const state = effectState(document);
  if (!document || !workflow) return;
  if (state.identifier === "tashas-otherworldly-guise" && state.kind === "self-buff" && isWeaponAttack(workflow)) {
    const rolls = values(workflow.damageRolls?.length ? workflow.damageRolls : [workflow.damageRoll]);
    for (const roll of rolls) {
      roll.options ??= {};
      const properties = roll.options.properties;
      if (properties instanceof Set) properties.add("mgc");
      else roll.options.properties = [...new Set([...(Array.isArray(properties) ? properties : []), "mgc"])];
    }
    if (rolls.length && workflow.setDamageRolls) await workflow.setDamageRolls(rolls);
    return;
  }
  if (state.identifier === "lightning-arrow" && state.kind === "weapon-trigger" && isWeaponAttack(workflow, {ranged: true})) {
    return ongoing.run("recurring.lightning-arrow",{
      level:Number(state.castLevel??3),critical:!!workflow.isCritical,ranged:true
    },{
      "damage.replace":async ({count,sides,type})=>{
        const roll=await new CONFIG.Dice.DamageRoll(count+"d"+sides,workflow.item.getRollData(),{type}).evaluate();
        if(workflow.setDamageRolls)await workflow.setDamageRolls([roll]);
      }
    });
  }
  if(state.identifier==="ray-of-enfeeblement"&&state.kind==="enfeebled")return halveWeaponDamage(workflow);
}

export function expandedEffectAttackContext({document, workflow} = {}) {
  const state = effectState(document);
  if (!document || !workflow) return;
  if (state.identifier === "lightning-arrow" && state.kind === "weapon-trigger" && isWeaponAttack(workflow, {ranged: true})) {
    workflow.workflowOptions ??= {};
    workflow.workflowOptions.autoRollDamage = "always";
  }
  if (state.identifier === "tashas-otherworldly-guise" && state.kind === "self-buff" && isWeaponAttack(workflow)) {
    const ability = String(workflow.actor?.system?.attributes?.spellcasting ?? "");
    const currentAbility = workflow.activity?.ability ?? workflowAttackAbility(workflow);
    const abilities = workflow.actor?.system?.abilities ?? {};
    const plan=events.runSync("spell.proc.tashas-otherworldly-guise",{
      weapon:true,ability,caster:abilities[ability]?.mod??null,current:abilities[currentAbility]?.mod??null
    });
    if(plan?.ability) replaceWorkflowActivity(workflow, activity => {
      if (activity.attack) activity.attack.ability = ability;
    });
  }
  if (state.identifier !== "chill-touch" || state.kind !== "chill-touch" || !state.undead) return;
  const targetsCaster = targetDocuments(workflow).some(target => sameTokenReference(state.casterUuid, target.actor?.uuid) || state.casterUuid === target.actor?.uuid);
  const plan=events.runSync("spell.proc.chill-touch",{undead:!!state.undead,targetsCaster});
  if(plan)workflow.disadvantage=plan.disadvantage;
}

export async function expandedEffectTurnStart({document, actor, token}={}) {
  if(effectState(document).tick)return spellTurn(document,"start",token);
  const state=effectState(document);
  actor??=document?.parent;
  if(!actor||state.identifier!=="heroism"||state.kind!=="heroism")return;
  await ongoing.run("recurring.heroism",{
    amount:Number(state.amount??0),temporary:Number(actor.system?.attributes?.hp?.temp??0)
  },{
    "hp.temporary":({amount})=>grantTemporaryHP(actor,amount,document)
  });
}

export async function expandedSceneTurnStart({document,token}={}) {
  const state=effectState(document),target=tokenDocument(token);
  if(state.identifier!=="spirit-shroud"||state.kind!=="self-buff"||!isAuraCreature(target))return;
  const item=await originItem(document),source=tokenDocument(actorToken(document.parent));
  if(!item||!isAuraCreature(source)||source.uuid===target.uuid||!sameScene(source,target))return;
  let effects;
  await ongoing.run("recurring.spirit-shroud",{},{
    "token.within":({feet})=>circularAuraTokenDistance(source,target)<=feet+1e-6,
    "target.visible":()=>!combatService()?.canSee||Boolean(combatService().canSee(source.object??source,target.object??target)),
    "choice.confirm":({feet,penalty})=>toolkit().utils.dialogUtils.confirm(item.name,
      `${target.name} inizia il turno entro ${feet} piedi: ridurre la sua velocità di ${penalty} piedi?`,
      {userId:toolkit().utils.queryUtils.firstOwner(item.actor,true)}),
    "effect.apply":async ({identifier,state,seconds,expiry,changes})=>{
      effects=await createEffect(target.actor,item,{identifier,state:{...state},seconds,specialDuration:[...expiry],
        effectChanges:adaptedChanges(changes,target),macroGroups:[]});
    },
    "effect.link":async ()=>{
      if(!effects?.length)return;
      try{await toolkit().utils.documentUtils.makeDependent(document,effects);}
      catch(error){for(const e of effects)await removeEffect(e);throw error;}
    }
  });
}

async function flameHeat(effect,target,phase="move",context={}) {
  const state=effectState(effect);
  if(state.identifier!=="investiture-of-flame"||state.kind!=="self-buff"||effect.disabled||effect.isSuppressed)return;
  const source=tokenDocument(actorToken(effect.parent));
  target=tokenDocument(target);
  if(!source||!target?.actor||source.uuid===target.uuid||!sameScene(source,target))return;
  const distance=toolkit().utils.tokenUtils.getDistance(source,target);
  return withDocumentLock(effect,`heat:${target.uuid}`,async ()=>{
    const turn=String(combatTurnKey(context)??game.time.worldTime);
    const stamp=turn+":"+phase,key=target.uuid+":"+phase;
    return ongoing.run("recurring.investiture-of-flame",{},{
      "token.within":({feet})=>distance<=feet,
      "event.seen":()=>effectState(effect).heatStamps?.[key]===stamp,
      "damage.apply":async ({formula,type})=>{
        const item=await originItem(effect);
        if(!item)return false;
        const result=await rollDamageAgainst(item,target,formula,type);
        return Boolean(result&&!result.aborted);
      },
      "event.commit":async ()=>{
        // Keep separate receipts for movement and turn end. A cancelled
        // damage roll must never consume the receipt.
        const current=effectState(effect).heatStamps??{};
        const retained=Object.entries(current).filter(([,v])=>v.slice(0,v.lastIndexOf(":"))===turn);
        await updateDocumentSafely(effect,{[`flags.${MODULE_ID}.${EFFECT_FLAG}.heatStamps`]:{
          ...Object.fromEntries(retained),[key]:stamp
        }});
      }
    });
  });
}

export async function expandedFlameMotion(token) {
  if (!isCombatExecutor() || !token?.parent) return;
  const seen = new Set();
  for (const candidate of values(token.parent.tokens)) {
    if (!candidate.actor || seen.has(candidate.actor.uuid)) continue;
    seen.add(candidate.actor.uuid);
    for (const effect of values(candidate.actor.effects)) await flameHeat(effect, token);
  }
}

function sameScene(first, second) {
  first = tokenDocument(first);
  second = tokenDocument(second);
  return Boolean(first?.parent?.id && first.parent.id === second?.parent?.id);
}

async function removeWardingTargetFromSource(sourceEffect, targetUuid) {
  if (!sourceEffect) return false;
  const remaining = (effectState(sourceEffect).targetUuids ?? []).filter(uuid => uuid !== targetUuid);
  if(await events.run("spell.proc.warding-bond.remaining",{remaining:remaining.length},{"effect.remove":()=>removeEffect(sourceEffect)}))return true;
  await updateDocumentSafely(sourceEffect, {
    [`flags.${MODULE_ID}.${EFFECT_FLAG}.targetUuids`]: remaining
  });
  return false;
}

export async function expandedEffectMoved({document, token} = {}) {
  const state = effectState(document);
  if (!document || state.identifier !== "warding-bond") return;
  const movedToken = tokenDocument(token) ?? actorToken(document.parent);
  if (!movedToken) return;

  if (state.kind === "bond-target") {
    const sourceToken = await globalThis.fromUuid?.(state.sourceTokenUuid);
    if (sourceToken && sameScene(sourceToken, movedToken)) return;
    const sourceEffect = state.sourceEffectUuid ? await globalThis.fromUuid?.(state.sourceEffectUuid) : null;
    const removedWithSource = await removeWardingTargetFromSource(sourceEffect, movedToken.uuid);
    if (removedWithSource) return;
    if (document.parent) await removeEffect(document);
    return;
  }

  if (state.kind !== "bond-source") return;
  const remaining = [];
  const removedTargets = [];
  for (const uuid of state.targetUuids ?? []) {
    const target = await globalThis.fromUuid?.(uuid);
    if (target && sameScene(movedToken, target)) {
      remaining.push(uuid);
      continue;
    }
    const targetEffect = target?.actor
      ? effectByState(target.actor, "warding-bond", current => current.kind === "bond-target" && current.sourceEffectUuid === document.uuid)
      : null;
    if (targetEffect) removedTargets.push(targetEffect);
  }
  if (!remaining.length) return removeEffect(document);
  for (const targetEffect of removedTargets) await removeEffect(targetEffect);
  if (remaining.length !== (state.targetUuids ?? []).length) {
    await updateDocumentSafely(document, {
      [`flags.${MODULE_ID}.${EFFECT_FLAG}.targetUuids`]: remaining
    });
  }
}

export async function expandedEffectDeleted({document, actor} = {}) {
  const state = effectState(document);
  actor ??= document?.parent;
  if (!document || !actor) return;
  if(state.library&&state.suspended)await resumeEffects(actor,state);
  if (state.engine32 && state.after) await onHasteEnded(document, actor, state);
  if (state.identifier === "heroism" && state.kind === "heroism") {
    await removeOwnedTemporaryHP(actor, document);
  }
  if (state.kind === "generated-item" && state.itemUuid) {
    const generated = await globalThis.fromUuid?.(state.itemUuid);
    if (generated) await toolkit().utils.documentUtils.deleteDocument(generated);
  }
  if (state.kind === "size") {
    const replacement = values(actor.effects).some(effect => effect !== document
      && (!effect.uuid || effect.uuid !== document.uuid) && !effect.disabled && !effect.isSuppressed
      && !effect.duration?.expired && effectState(effect).identifier === state.identifier
      && effectState(effect).kind === "size");
    for (const snapshot of state.tokenSnapshots ?? []) {
      const token = await globalThis.fromUuid?.(snapshot.uuid);
      if (!token) continue;
      const category = actor.system?.traits?.size;
      if (category && (category !== state.oldSize || replacement)) {
        await updateDocumentSafely(token, tokenSizeForCategory(category));
        continue;
      }
      await updateDocumentSafely(token, {
        width: snapshot.width,
        height: snapshot.height
      });
    }
  }
  if (state.kind === "voluntary-fail" && state.identifier?.endsWith?.("-consent")) return;
}

export function registerExpandedSpells2014(api) {
  const handlers = {
    itemPreambleComplete: [prepareExpandedSpell, 20],
    itemDamage: [adjustExpandedSpellTargetDamage, 20],
    itemDamageRoll: [modifyExpandedSpellDamage, 40],
    itemDamageRollBonuses: [addExpandedSpellDamage, 50],
    itemRollFinished: [finishExpandedSpell, 80]
  };
  const macros = EXPANDED_SPELL_CATALOG.map(spell => api.registerFnMacro({
    source: MODULE_ID, rules: RULES, identifier: spell.identifier,
    roll: spell.passes.map(pass => {
      const [macro, priority] = handlers[pass];
      return {pass, macro, priority, ...(pass === "itemRollFinished" ? {engine:spellProgram(spell.identifier)} : {})};
    })
  }));
  macros.push(api.registerFnMacro({
    source: MODULE_ID,
    rules: RULES,
    identifier: EFFECT_HANDLER,
    roll: [
      {pass: "actorDamageRoll", macro: expandedEffectDamageRoll, priority: 40},
      {pass: "actorAttackRollConfig", macro: expandedEffectAttackContext, priority: 40},
      {pass: "actorDamageRollBonuses", macro: expandedEffectDamageBonuses, priority: 50},
      {pass: "targetOnHit", macro: expandedEffectOnHit, priority: 200},
      {pass: "targetDamageFlatReductions", macro: expandedEffectFlatReduction, priority: 210},
      {pass: "targetDamageBonuses", macro: expandedEffectDamageItem, priority: 220},
      {pass: "targetDamageComplete", macro: expandedEffectDamageComplete, priority: 240}
    ],
    combat: [
      {pass: "actorTurnStart", macro: expandedEffectTurnStart, priority: 50},
      {pass: "actorTurnEnd", macro: async c=>{await spellTurn(c.document,"end",c.token);return repeatSave(c);}, priority: 50},
      {pass: "sceneTurnStart", macro: expandedSceneTurnStart, priority: 50, canOverlap: true},
      {pass: "sceneTurnEnd", macro: context => flameHeat(context.document, context.token, "end", context), priority: 50, canOverlap: true}
    ],
    effect: [
      {pass: "deleted", macro: expandedEffectDeleted, priority: 80}
    ],
    move: [
      {pass: "actorMoved", macro: expandedEffectMoved, priority: 50}
    ],
    aura: [
      {pass: "update", macro: createExpandedAuraTarget, priority: 50, distance: 30, dispositions: ["ally"]}
    ]
  }));
  return {
    macros,
    automations: EXPANDED_SPELL_AUTOMATIONS.map(data => api.registerAutomation(data))
  };
}
