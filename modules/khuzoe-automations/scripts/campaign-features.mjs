import {featureValue as policy} from "./blocks/feature-events.mjs";
import {listen as onCombat,nativeCombat} from "./runtime/combat-provider.mjs";
import {toolkit, owner as playerOwner} from "./runtime/provider.mjs";
import {passive} from "./engine/programs.mjs";
import {executionId} from "./automation-runtime.mjs";
import {RELEASE_VERSION} from "./release.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {reserveResources, refundResources, recoverResourceUse} from "./resource-transactions.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {healActor} from "./healing.mjs";
import {VERDICT_ID, VERDICT_VERSION, finishVerdictSmite, useManualVerdictSmite} from "./radiant-verdict.mjs";
import {useDivineSmite} from "./paladin.mjs";

import {plans} from "./blocks/legacy-party.mjs";
const reasoning=policy("reasoning");
const reasoningDie=reasoning.count+"d"+reasoning.sides+"[Ragionamento Preciso]";
const MODULE = "khuzoe-automations";
const STATE = "khuzoeCampaignRoll";
const GUARD = "khuzoe-guarded-stance";
const PREMONITION = "khuzoe-repeated-premonition";
const CLASS_PACK = "Compendium.khuzoe-automations.KhuzoeClassFeatures2014.Item";
const NPC_PACK = "Compendium.khuzoe-automations.KhuzoeNpcFeatures2014.Item";
export const CAMPAIGN_IDS = Object.freeze({
  defense: "difesa-impenetrabile", premonition: "premonizione-ripetuta",
  reasoning: "ragionamento-preciso", lucky: "salvaculo-ragionato",
  regeneration: "regeneration", verdict: VERDICT_ID
});
const definitions = [
  ["verdict", "KhzRadVerdict001", "Boon del Verdetto Radiante", "2014", "Riduce di uno la soglia di critico. Potenzia Divine Smite e, dagli slot di 4° livello, risolve il TS di Costituzione e la perdita di slot."],
  ["defense", "KhzCampDefense01", "Difesa Impenetrabile", "2024", "Attivazione manuale o proposta automatica a inizio turno prima del primo attacco: tutti i propri attacchi hanno svantaggio non annullabile; tutti gli attacchi contro di sé hanno svantaggio fino all'inizio del turno seguente."],
  ["premonition", "KhzCampPremon001", "Premonizione Ripetuta", "2024", "+1 CA dopo ogni attacco ostile che colpisce, fino al modificatore di Saggezza; termina all'inizio del turno successivo."],
  ["reasoning", "KhzCampReason01x", "Ragionamento Preciso", "2024", "Propone 1d6 prima dei tiri per colpire, prove e TS; usi pari a Intelligenza (minimo 1), recupero al riposo lungo e di un uso con 20 naturale su attacchi o TS."],
  ["lucky", "KhzCampLucky001x", "Salvaculo Ragionato", "2024", "Con Ragionamento Preciso offre anche vantaggio ai TS. Estende Evasion ai TS di Intelligenza per dimezzare i danni solo se Evasion è posseduta."],
  ["regeneration", "KhzGuardRegen001", "Regeneration", "2014", "Rigenera 10 PF all'inizio del turno se il guardiano ha almeno 1 PF, rispettando il massimo e i modificatori alle cure."]
];
export const CAMPAIGN_AUTOMATIONS = definitions.map(([key, id, name, rules, notes]) => Object.freeze({
  source: MODULE, type: "feat", identifier: CAMPAIGN_IDS[key], key, name, rules,
  version: ({defense: "0.28.4", verdict: VERDICT_VERSION})[key] ?? RELEASE_VERSION,
  uuid: `${key === "regeneration" ? NPC_PACK : CLASS_PACK}.${id}`, notes
}));
const values = collection => Array.from(collection?.contents ?? collection?.values?.() ?? (Array.isArray(collection) ? collection : Object.values(collection ?? {})));
const doc = token => token?.document ?? token;
const owner = item => item?.actor ?? (item?.parent?.documentName === "Actor" ? item.parent : null);
const active = item => item && !item.disabled && !item.isSuppressed && item.system?.equipped !== false;
const slug = name => String(name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const hasAutomation = item => active(item) && item.flags?.cat?.automation?.source === MODULE;
function feature(actor, id) {
  const match = item => item.type === "feat" && item.system?.identifier === id && hasAutomation(item);
  const lookup = () => values(actor?.items).find(match);
  if (id !== CAMPAIGN_IDS.lucky) return lookup();
  return passive(id, {items:values(actor?.items).filter(match)}, lookup);
}
const effect = (actor, id) => values(actor?.effects).find(entry => active(entry) && !entry.duration?.expired && entry.flags?.cat?.identifier === id);
const rollState = object => object[STATE] ??= {};
const userId = actor => toolkit().utils.queryUtils?.firstOwner?.(actor, true) ?? game.user.id;

/** Aliases are deliberately name-specific: never claim a generic new-item or Reckless Attack. */
export function getCampaignAutomation(item) {
  if (item?.type !== "feat") return null;
  let identifier = item.system?.identifier;
  const name = slug(item.name);
  if (identifier === VERDICT_ID || name === VERDICT_ID) return CAMPAIGN_AUTOMATIONS.find(data => data.key === "verdict");
  if (name === CAMPAIGN_IDS.defense && ["reckless-attack", CAMPAIGN_IDS.defense, ""].includes(identifier ?? "")) identifier = CAMPAIGN_IDS.defense;
  if (name === CAMPAIGN_IDS.reasoning && ["new-item", CAMPAIGN_IDS.reasoning, ""].includes(identifier ?? "")) identifier = CAMPAIGN_IDS.reasoning;
  const result = CAMPAIGN_AUTOMATIONS.find(data => data.identifier === identifier && data.rules === item.system?.source?.rules);
  // Other monsters' Regeneration may have different amounts or suppression rules.
  if (result?.key === "regeneration") {
    const text = String(item.system?.description?.value ?? "").replace(/<[^>]*>/g, " ");
    const isGuardian = /regains\s+10\s+hit points.*start of (?:its|each of its) turn.*(?:at least 1|at least one) hit point/is.test(text)
      && !/acid|fire|radiant|except|unless/i.test(text);
    if (!isGuardian && !hasAutomation(item)) return null;
  }
  return result ?? null;
}

export function prepareCampaignItemUpdate(item, changes) {
  if (changes.flags?.cat?.automation?.source !== MODULE) return;
  const automation = getCampaignAutomation({...item, type: item.type, name: item.name, system: changes.system ?? item.system});
  if (!automation) return;
  changes.flags[MODULE] = {...(item.flags?.[MODULE] ?? {}), ...(changes.flags[MODULE] ?? {}), campaignFeature: automation.key};
  if (automation.key === "verdict" && item.img) changes.img = item.img;
  if (automation.key === "reasoning") {
    changes.system.uses = {max:reasoning.max,spent:Number(item.system?.uses?.spent??0),recovery:structuredClone(reasoning.recovery)};
  }
}

/** Normalize an audited alias only during the user's explicit Apply action. */
export async function applyCampaignAlias(item, automation, apply) {
  const oldIdentifier = item.system?.identifier;
  const normalizeRules = automation?.key === "verdict" && item.system?.source?.rules !== automation.rules;
  if (!automation?.key || (oldIdentifier === automation.identifier && !normalizeRules)) return apply();
  const original = {"system.identifier": oldIdentifier ?? ""};
  const normalized = {"system.identifier": automation.identifier};
  if (normalizeRules) {
    original["system.source.rules"] = item.system?.source?.rules ?? "";
    normalized["system.source.rules"] = automation.rules;
  }
  await updateDocumentSafely(item, normalized);
  try {
    const result = await apply();
    if (item.flags?.cat?.automation?.source !== MODULE || item.flags.cat.automation.version !== automation.version) throw new Error("Aggiornamento dalla sorgente Khuzoe non applicato.");
    return result;
  } catch (error) {
    await updateDocumentSafely(item, original);
    throw error;
  }
}

function combatFor(actor) {
  return [game.combat, ...values(game.combats)].find(combat => combat?.started && combat.getCombatantsByActor?.(actor)?.length);
}
function turnKey(actor) {
  const combat = combatFor(actor);
  return combat ? `${combat.id}:${combat.round}:${combat.turn}` : null;
}
function ownTurn(actor) {
  const combat = combatFor(actor);
  return Boolean(combat && combat.combatant?.actor?.uuid === actor.uuid);
}
function durationToNextTurn(actor) {
  const combat = combatFor(actor), combatant = combat?.getCombatantsByActor(actor)?.[0];
  return {
    duration: {...policy("expiry",{combat:!!combatant}),expired:false},
    ...(combatant ? {start: {combat: combat.id, combatant: combatant.id, round: combat.round, turn: combat.turn, initiative: combatant.initiative}} : {})
  };
}
function effectData(item, identifier, changes = []) {
  return {name: item.name, img: item.img, type: "base", origin: item.uuid, transfer: false,
    system: {changes}, ...durationToNextTurn(owner(item)), showIcon: 1,
    flags: {cat: {identifier}, dae: {specialDuration: [], expiryMode: "delete"}, [MODULE]: {campaignFeature: identifier}}};
}

export async function activateGuard({document: item, workflow}) {
  item ??= workflow?.item;
  const actor = owner(item);
  if (!actor || effect(actor, GUARD)) return;
  await withDocumentLock(actor, GUARD, async () => {
    if (!effect(actor, GUARD)) await toolkit().utils.effectUtils.createEffects(actor, [effectData(item, GUARD)], {rules: item.system.source.rules});
  });
}

export async function guardTurnStart({document: item, combatant} = {}) {
  const actor = owner(item);
  if(!actor||(combatant?.actor?.uuid&&combatant.actor.uuid!==actor.uuid))return;
  await plans.run("campaign.guard",{
    ownTurn:ownTurn(actor),active:!!effect(actor,GUARD),attacked:actor.flags?.[MODULE]?.firstAttackTurn===turnKey(actor)
  },{
    "choice.offer":()=>toolkit().utils.dialogUtils.confirmUseItem(item,{userId:userId(actor)}),
    "effect.start":()=>activateGuard({document:item})
  });
}

export async function guardAttackConfig({workflow, document: item}) {
  const actor=owner(item);
  if(!workflow?.activity?.attack||!actor||!effect(actor,GUARD))return;
  plans.runSync("campaign.guard-attack",{active:true,attack:true,self:true,applied:false},{
    "roll.disadvantage":({forced,cancelAdvantage})=>{
      rollState(workflow).forcedDisadvantage=forced;
      if(cancelAdvantage)workflow.advantage=false;
      workflow.disadvantage=true;
    }
  });
}

export function guardedTarget({workflow, document: item, sourceToken}) {
  const actor=owner(item);
  if(!actor||!effect(actor,GUARD)||!workflow?.activity?.attack)return;
  const defender=sourceToken??values(workflow.targets).find(token=>token.actor?.uuid===actor.uuid);
  if(doc(defender)?.actor?.uuid!==actor.uuid)return;
  const state=rollState(workflow);
  state.guarded??=new Set();
  plans.runSync("campaign.guard-attack",{active:true,attack:true,self:false,applied:state.guarded.has(actor.uuid)},{
    "roll.disadvantage":()=>{
      state.guarded.add(actor.uuid);
      const disadvantage=workflow.attackRollModifierTracker?.disadvantage;
      if(disadvantage?.add)disadvantage.add(GUARD,item.name);
      else workflow.disadvantage=true;
    }
  });
}

export async function recordFirstAttack({workflow, document: item}) {
  const actor = owner(item);
  if (!actor) return;
  const stamp = turnKey(actor);
  if (policy("first",{attack:!!workflow?.attackRoll,ownTurn:ownTurn(actor),recorded:actor.flags?.[MODULE]?.firstAttackTurn===stamp})) await updateDocumentSafely(actor, {[`flags.${MODULE}.firstAttackTurn`]: stamp});
}

export function enforceGuardRoll(rolls, config) {
  const workflow = config?.workflow;
  if (!workflow?.[STATE]?.forcedDisadvantage || !workflow.activity?.attack || !effect(workflow.actor, GUARD)) return;
  for (const roll of rolls ?? []) {
    if (roll._evaluated) continue;
    roll.options.advantage = false;
    roll.options.disadvantage = true;
    roll.options.advantageMode = CONFIG.Dice.D20Roll.ADV_MODE.DISADVANTAGE;
    roll.configureModifiers();
  }
}

export async function repeatedPremonition({workflow, document: item, sourceToken}) {
  const actor = owner(item);
  const target = sourceToken ?? values(workflow?.hitTargets).find(token => token.actor?.uuid === actor?.uuid);
  if (!actor || !workflow?.attackRoll || !target || !values(workflow.hitTargets).some(token => doc(token)?.uuid === doc(target)?.uuid)) return;
  const hostile=Number(doc(workflow.token)?.disposition)*Number(doc(target)?.disposition)<0;
  const wisdom=Number(actor.system?.abilities?.wis?.mod??0);
  if(!Number.isFinite(wisdom))return;
  const key=executionId(workflow)+":"+(workflow.attackRollCount??1);
  await withDocumentLock(actor,PREMONITION,async()=>{
    const previous=effect(actor,PREMONITION);
    const hits=previous?.flags?.[MODULE]?.hits??[];
    await plans.run("campaign.premonition",{
      hostile,hit:true,duplicate:hits.includes(key),wisdom,previous:Number(previous?.flags?.[MODULE]?.stacks??0)
    },{
      "effect.upsert":async({bonus})=>{
        const changes=[{key:"system.attributes.ac.bonus",type:"add",value:String(bonus),priority:20}];
        if(previous){
          await updateDocumentSafely(previous,{"system.changes":changes,["flags."+MODULE+".stacks"]:bonus,["flags."+MODULE+".hits"]:[...hits,key].slice(-100)});
        }else{
          const data=effectData(item,PREMONITION,changes);
          data.flags[MODULE].stacks=bonus;data.flags[MODULE].hits=[key];
          await toolkit().utils.effectUtils.createEffects(actor,[data],{rules:item.system.source.rules});
        }
      }
    });
  });
}

export function naturalTwenty(roll) {
  const d20 = roll?.dice?.find(die => die.faces === 20);
  return policy("natural",{active:values(d20?.results).filter(r=>r.active!==false&&!r.discarded).map(r=>r.result??null)});
}

async function chooseReasoning(item, state, {save = false} = {}) {
  if (state.reasoning && !state.reasoning.refunded) return state.reasoning;
  const actor = owner(item);
  const choiceState=state.reasoning={itemUuid:item.uuid,actorUuid:actor.uuid,save,id:globalThis.crypto.randomUUID()};
  const result=await plans.run("campaign.reasoning",{
    intelligence:Number(actor?.system?.abilities?.int?.mod??1),spent:Number(item.system?.uses?.spent??0),
    save,lucky:save&&!!feature(actor,CAMPAIGN_IDS.lucky)
  },{
    "choice.offer":({count,sides,advantage})=>{
      const dice=count+"d"+sides;
      const choices=[["Aggiungi "+dice,"bonus"]];
      if(advantage)choices.push([dice+" e vantaggio","advantage"]);
      choices.push(["Non usare",false]);
      return toolkit().utils.dialogUtils.buttonDialog(item.name,"<p>Usare Ragionamento Preciso per questo tiro? La scelta avviene prima di tirare il d20.</p>",choices,{displayAsRows:true,userId:userId(actor)});
    },
    "resource.reserve":async()=>{
      choiceState.receipt=await reserveResources(actor,{item});
      return !!choiceState.receipt;
    }
  });
  if(result){
    choiceState.advantage=result.advantage;
    choiceState.formula=result.count+"d"+result.sides+"[Ragionamento Preciso]";
  }
  return choiceState;
}

export async function reasoningSituational({document: item, config, options, saveId}) {
  if (!config || !options || !owner(item)) return;
  if (config[STATE]?.reasoning?.closed) delete config[STATE];
  const choice = await chooseReasoning(item, rollState(config), {save: Boolean(saveId)});
  if (choice.advantage) options.advantage = true;
}
export function prepareReasoningRoll(config) {
  const choice = config?.[STATE]?.reasoning, roll = config?.rolls?.[0];
  if (!choice?.receipt || choice.refunded || !roll) return;
  roll.options ??= {};
  if (roll.options.khuzoeReasoningId === choice.id) return;
  (roll.parts??=[]).push(choice.formula??reasoningDie);
  roll.options.khuzoeReasoningId = choice.id;
}
function markReasoningApplied(config, roll) {
  const choice = config?.[STATE]?.reasoning;
  if (choice?.id && roll?.options?.khuzoeReasoningId === choice.id) choice.applied = true;
}
async function recoverTwenty(item, roll, state) {
  await plans.run("campaign.reasoning-recover",{naturalTwenty:naturalTwenty(roll),recovered:!!state.recovered},{
    "resource.restore":()=>{
      state.recovered=true;
      return recoverResourceUse(owner(item),item,state.id??=globalThis.crypto.randomUUID());
    }
  });
}
export async function reasoningPost({document: item, config, roll, saveId}) {
  const state = config?.[STATE]?.reasoning;
  if (!state) return;
  markReasoningApplied(config, roll);
  if (state.receipt && !state.applied) await cancelReasoning(config);
  if (saveId) await recoverTwenty(item, roll, state);
  state.closed = true;
}
export async function reasoningAttackConfig({document: item, workflow}) {
  if (workflow?.activity?.attack) await chooseReasoning(item, rollState(workflow));
}
export async function reasoningAttackBonus({workflow}) {
  const choice = workflow?.[STATE]?.reasoning;
  if (!choice?.receipt || choice.applied || choice.refunded || !workflow.attackRoll) return;
  await toolkit().utils.workflowUtils.bonusAttack(workflow,choice.formula??reasoningDie);
  choice.applied = true;
}
export async function reasoningAttackPost({document: item, workflow}) {
  if (!workflow?.attackRoll) return;
  const state = rollState(workflow).reasoning ??= {id: globalThis.crypto.randomUUID()};
  await recoverTwenty(item, workflow.attackRoll, state);
}
export async function cancelReasoning(container) {
  const state = container?.[STATE]?.reasoning;
  if (state?.receipt && !state.applied && !state.refunded) {
    await refundResources(state.receipt); state.refunded = true;
  }
}
export async function reasoningRollWrapper(wrapped, config = {}, ...args) {
  let result;
  try { result = await wrapped(config, ...args); return result; }
  finally {
    markReasoningApplied(config, result?.[0]);
    if (!result?.length) await cancelReasoning(config);
  }
}

import {classEvasion} from "./engine/class-events.mjs";
export function intelligenceEvasion(workflow, token, abilities) {
  const actor = token?.actor;
  return policy("evasion",{abilities:values(abilities),lucky:!!feature(actor,CAMPAIGN_IDS.lucky),
    evasion:values(actor?.items).some(item=>active(item)&&item.type==="feat"&&(item.system?.identifier==="evasion"||["evasion","elusione","eludere"].includes(slug(item.name)))),
    onSave:workflow.saveActivity?.damage?.onSave??workflow.activity?.damage?.onSave??null});
}

export async function guardianRegeneration({document: item, combatant, token}) {
  const actor = owner(item);
  if (!actor || (combatant?.actor?.uuid && combatant.actor.uuid !== actor.uuid)) return;
  await withDocumentLock(actor, "guardian-regeneration", async () => {
    const hp=actor.system?.attributes?.hp;
    if(!Number.isFinite(Number(hp?.value))||!Number.isFinite(Number(hp.max)))return;
    const userId=nativeCombat()&&playerOwner(actor,false);
    await plans.run("campaign.regeneration",{
      hp:Number(hp.value),max:Number(hp.max),tempmax:Number(hp.tempmax??0),online:!!userId
    },{
      "choice.offer":({amount})=>toolkit().utils.dialogUtils.confirm(item.name,actor.name+" · Recuperare "+amount+" PF?",{userId}),
      "flow.current":()=>{
        const current=actor.system.attributes.hp;
        return policy("healing",{hp:Number(current.value)||0,max:Number(current.max)||0,tempmax:Number(current.tempmax)||0});
      },
      "hp.heal":({amount,fast})=>healActor(actor,amount,{sourceItem:item,token:combatant?.token??token,fast})
    });
  });
}

export async function cancelCampaignAttack(workflow) {
  await cancelReasoning(workflow);
}
let hooksInstalled = false;
export function registerCampaignHooks() {
  if (hooksInstalled || !globalThis.libWrapper) return;
  hooksInstalled = true;
  for (const method of ["rollAbilityCheck", "rollSkill", "rollSavingThrow", "rollToolCheck"]) {
    libWrapper.register(MODULE, `CONFIG.Actor.documentClass.prototype.${method}`, reasoningRollWrapper, "WRAPPER");
  }
  if(!nativeCombat())libWrapper.register(MODULE, "CONFIG.DND5E.activityTypes.attack.documentClass.prototype.rollAttack", async function(wrapped, config = {}, ...args) {
    let result;
    try { result = await wrapped(config, ...args); return result; }
    finally { if (!result?.length) await cancelCampaignAttack(config.workflow); }
  }, "WRAPPER");
  if(!nativeCombat())libWrapper.register(MODULE, "MidiQOL.Workflow.prototype.checkSuperSaver", async function(wrapped, token, abilities) {
    return await wrapped(token, abilities) || intelligenceEvasion(this, token, abilities) || classEvasion(this, token, abilities);
  }, "WRAPPER");
  Hooks.on("dnd5e.postAttackRollConfiguration", enforceGuardRoll);
  for (const type of ["AbilityCheck", "Skill", "SavingThrow", "ToolCheck"]) Hooks.on(`dnd5e.preRoll${type}`, prepareReasoningRoll);
  onCombat("midi-qol.preAbort", cancelCampaignAttack);
}

export function registerCampaignFeatures(api) {
  const macro = (identifier, events, rules = "2024") => api.registerFnMacro({source: MODULE, rules, identifier, ...events});
  const pass = (pass, macro, priority = 100) => ({pass, macro, priority});
  const reasoningD20 = [pass("actorSituational", reasoningSituational), pass("actorPost", reasoningPost)];
  const macros = [
    macro(VERDICT_ID, {roll: [pass("actorDamageRollBonuses", useDivineSmite, 60), pass("actorRollFinished", finishVerdictSmite), pass("itemRollFinished", useManualVerdictSmite)]}, "2014"),
    macro(CAMPAIGN_IDS.defense, {roll: [pass("itemRollFinished", activateGuard), pass("actorAttackRollConfig", guardAttackConfig, 200), pass("targetAttackRollConfig", guardedTarget, 240), pass("actorAttackRollBonuses", recordFirstAttack, 1)], combat: [pass("actorTurnStart", guardTurnStart)]}),
    macro(CAMPAIGN_IDS.premonition, {roll: [pass("targetAttackRollComplete", repeatedPremonition, 500)]}),
    macro(CAMPAIGN_IDS.reasoning, {roll: [pass("actorAttackRollConfig", reasoningAttackConfig), pass("actorAttackRollBonuses", reasoningAttackBonus), pass("actorAttackRollComplete", reasoningAttackPost)], save: reasoningD20, check: reasoningD20, skill: reasoningD20, tool: reasoningD20}),
    macro(CAMPAIGN_IDS.regeneration, {combat: [pass("actorTurnStart", guardianRegeneration)]}, "2014")
  ];
  return {macros, automations: CAMPAIGN_AUTOMATIONS.map(({key, name, ...data}) => api.registerAutomation(data))};
}
