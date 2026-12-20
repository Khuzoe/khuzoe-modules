import {khuzoeLog} from "./diagnostics.mjs";
import {combat as combatService} from "./runtime/combat-provider.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {executionId, trace} from "./automation-runtime.mjs";
import {automaticDamage, damageForTarget, whenDamageApplied} from "./damage-adjustment.mjs";
import {changeGinevraCharges, ginevraEffect as embrace} from "./ginevra-charges.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {rollTargetSavingThrow} from "./target-saves.mjs";

const MODULE = "khuzoe-automations";
const IDENTIFIER = "abbraccio-di-ginevra";
const ACTIVATE = "KhzGinActivate01";
const LIFE = "KhzGinLife000001";
const DEATH = "KhzGinDeath00001";
export const GINEVRA_ACTIVITIES = Object.freeze({activate: ACTIVATE, life: LIFE, death: DEATH});
const VERSION = "0.28.8";

export const GINEVRA_AUTOMATION = Object.freeze({
  source: MODULE, type: "feat", identifier: IDENTIFIER, rules: "2024", version: VERSION,
  uuid: "Compendium.khuzoe-automations.KhuzoeClassFeatures2014.Item.KhzGinevraEmbr01",
  notes: "Scurovisione e resistenza radiante permanenti. Manifestazione di 1 minuto con resistenza a tutti i danni, 2d4 radianti sugli attacchi in mischia, cariche dai danni effettivi e azioni Vita/Morte. Non modifica classi o slot."
});

const values = collection => Array.from(collection?.contents ?? collection?.values?.() ?? (Array.isArray(collection) ? collection : Object.values(collection ?? {})));
const tokenDocument = token => token?.document ?? token;
const slug = name => String(name ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

export function getGinevraAutomation(item) {
  if (item?.type !== "feat" || item.system?.source?.rules !== "2024") return null;
  const identifier = item.system?.identifier;
  if (identifier === IDENTIFIER) return GINEVRA_AUTOMATION;
  return slug(item.name) === IDENTIFIER && ["", "new-item", null, undefined].includes(identifier)
    ? GINEVRA_AUTOMATION : null;
}

export function prepareGinevraItemUpdate(item, changes) {
  if (changes.flags?.cat?.automation?.source !== MODULE || !getGinevraAutomation(item)) return;
  changes.system ??= {};
  changes.system.uses = {
    max: "max(0, @abilities.wis.mod)",
    spent: Number(item.system?.uses?.spent ?? 0),
    recovery: [{period: "lr", type: "recoverAll"}]
  };
}

export async function applyGinevraAlias(item, automation, apply) {
  const oldIdentifier = item.system?.identifier;
  if (automation?.identifier !== IDENTIFIER || oldIdentifier === IDENTIFIER) return apply();
  await updateDocumentSafely(item, {"system.identifier": IDENTIFIER});
  try {
    const result = await apply();
    if (item.flags?.cat?.automation?.source !== MODULE || item.flags.cat.automation.version !== VERSION) {
      throw new Error("Abbraccio di Ginevra non applicato.");
    }
    return result;
  } catch (error) {
    await updateDocumentSafely(item, {"system.identifier": oldIdentifier});
    throw error;
  }
}

async function activateEmbrace({document: item, workflow} = {}) {
  if (workflow?.activity?.id !== ACTIVATE || !item?.actor) return;
  await changeGinevraCharges(item.actor, "activate", {itemUuid: item.uuid});
}

function attackActionType(workflow) {
  return workflow?.activity?.getActionType?.(workflow.attackMode)
    ?? workflow?.activity?.actionType ?? workflow?.item?.system?.actionType;
}

import {plans} from "./blocks/legacy-party.mjs";
export async function embraceMeleeDamage({document: item, workflow} = {}) {
  if (!item?.actor || !embrace(item.actor,item) || !workflow?.activity?.attack) return;
  await plans.run("campaign.embrace-hit",{
    type:attackActionType(workflow)??null,hit:!!values(workflow.hitTargets).length,attack:true
  },{
    "damage.addDice":({count,sides,type})=>toolkit().utils.workflowUtils.bonusDamage(workflow,count+"d"+sides,{damageType:type})
  });
}

export function inflictedDamage(workflow, actor) {
  if (!workflow || workflow.aborted || workflow.actor?.uuid !== actor?.uuid
    || workflow.workflowOptions?.khuzoeGinevraSpending
    || workflow.item?.system?.identifier === "khuzoe-ginevra-death") return 0;
  const source = tokenDocument(workflow.token);
  if (!source) return 0;
  let total = 0;
  const seen = new Set();
  for (const target of values(workflow.targets).map(tokenDocument)) {
    if (!target?.actor || target.actor.uuid === actor.uuid || seen.has(target.uuid)) continue;
    seen.add(target.uuid);
    if (toolkit().utils.tokenUtils?.isEnemy
      ? !toolkit().utils.tokenUtils.isEnemy(source, target)
      : Number(source.disposition) === Number(target.disposition)) continue;
    for (const entry of damageForTarget(workflow, target)) {
      total += Math.max(0, Number(entry.hpDamage ?? 0) + Number(entry.tempDamage ?? 0));
    }
  }
  return total;
}

export async function collectEmbraceCharges({document: item, workflow} = {}) {
  const actor = item?.actor;
  if (!actor || !embrace(actor, item)) return;
  if (!workflow || workflow.aborted || workflow.workflowOptions?.khuzoeGinevraSpending
    || workflow.actor?.uuid !== actor.uuid || workflow.item?.system?.identifier === "khuzoe-ginevra-death") return;
  const id = executionId(workflow);
  const effect = embrace(actor, item);
  const collect = (amount,phase=id)=>plans.run("campaign.embrace-collect",{
    amount:Number.isFinite(amount)?amount:0,ready:embrace(actor,item)?.id===effect?.id
  },{
    "resource.add":async({amount})=>{
      const before=Number(effect?.flags?.[MODULE]?.charges??0);
      const result=await changeGinevraCharges(actor,"collect",{itemUuid:item.uuid,effectId:effect?.id,amount,workflowId:phase});
      trace(id,"Ginevra",result?"accredito":"ignorato",{before,after:result?.value,cost:amount});
    }
  });
  for (const target of values(workflow.targets).map(tokenDocument)) {
    if (automaticDamage(workflow, target?.actor)) continue;
    await whenDamageApplied(workflow, target, "Ginevra", applied =>
      collect(inflictedDamage({...applied, token: workflow.token, actor}, actor), applied.phaseId));
  }
  await collect(inflictedDamage(workflow, actor));
}

function chosenTarget(workflow) {
  const targets = values(workflow?.targets).map(tokenDocument).filter(token => token?.actor);
  return targets.length === 1 ? targets[0] : null;
}

export function validateEmbraceAction({document: item, workflow} = {}) {
  if (!item?.actor || ![LIFE, DEATH].includes(workflow?.activity?.id)) return;
  const charges = Number(embrace(item.actor, item)?.flags?.[MODULE]?.charges ?? 0);
  if (charges > 0 && chosenTarget(workflow)) return;
  khuzoeLog.warn(charges > 0
    ? `${item.name}: seleziona una sola creatura.`
    : `${item.name}: non ci sono cariche da spendere.`);
  return true;
}

async function resolveEmbraceAmount(item, target, amount, {healing = false} = {}) {
  if (amount <= 0) return true;
  const DamageRoll = globalThis.CONFIG?.Dice?.DamageRoll;
  const DamageOnlyWorkflow = combatService()?.DamageOnlyWorkflow;
  const source = toolkit().utils.actorUtils.getFirstToken(item.actor);
  const sourceToken = source?.object ?? source;
  const targetToken = target.object ?? target;
  if (!DamageRoll || !DamageOnlyWorkflow || !sourceToken || !targetToken?.actor) {
    throw new Error(`${healing ? "Angelo della Vita" : "Angelo della Morte"}: serve un token nella scena e il flusso di Midi-QOL disponibile.`);
  }
  const name = healing ? "Angelo della Vita: guarigione" : "Angelo della Morte: danni radianti";
  const type = healing ? "healing" : "radiant";
  const roll = await new DamageRoll(String(amount), item.actor.getRollData?.() ?? {}, {type}).evaluate();
  // Both actions have a fixed amount. Midi's resolved-roll path also supports
  // positive healing values: its target calculation inverts healing and caps it
  // at missing HP. It avoids another temporary activity use or owner dispatch.
  const result = new DamageOnlyWorkflow(item.actor, sourceToken, amount, type, [targetToken], roll, {
    flavor: name, itemCardUuid: "new", isCritical: false,
    itemData: {name, type: "feat", img: item.img, effects: [],
      system: {identifier: healing ? "khuzoe-ginevra-life" : "khuzoe-ginevra-death", source: {rules: "2024"}},
      flags: {"midi-qol": {syntheticItem: true}, dnd5e: {riders: {activity: []}}}}
  });
  result.workflowOptions.khuzoeGinevraSpending = true;
  result.activity.midiProperties.magicEffect = true;
  result.activity.midiProperties.magicDamage = !healing;
  await result.ready;
  return Boolean(result && !result.aborted && (result.damageRoll || values(result.damageRolls).length)
    && values(result.damageList).some(entry => entry.targetUuid === target.uuid
      || entry.tokenUuid === target.uuid || entry.actorUuid === target.actor?.uuid));
}

export async function spendEmbraceCharges({document: item, workflow} = {}) {
  const mode = workflow?.activity?.id;
  if (!item?.actor || ![LIFE, DEATH].includes(mode)) return;
  const actor = item.actor;
  const target = chosenTarget(workflow);
  if (!target) return khuzoeLog.warn(`${item.name}: seleziona una sola creatura.`);
  const reservation = await changeGinevraCharges(actor, "reserve", {itemUuid: item.uuid, effectId: embrace(actor, item)?.id});
  if (!reservation) return khuzoeLog.warn(`${item.name}: non ci sono cariche da spendere.`);
  const {charges, effectId} = reservation;
  let completed = false;
  try {
    const dc=mode===LIFE?0:Number(actor.system?.attributes?.spell?.dc)
      ||Number(actor.system?.abilities?.wis?.dc)
      ||8+Number(actor.system?.abilities?.wis?.mod??0)+Number(actor.system?.attributes?.prof??0);
    completed=await plans.run("campaign.embrace-spend",{amount:charges,healing:mode===LIFE,dc},{
      "save.roll":async({ability,dc})=>(await rollTargetSavingThrow(target,ability,dc))?.success??null,
      "hp.apply":({type,amount})=>resolveEmbraceAmount(item,target,amount,{healing:type==="healing"})
    });
  } finally {
    if (!completed) {
      const restored = await changeGinevraCharges(actor, "refund", {itemUuid: item.uuid, effectId, amount: charges});
      if (restored) khuzoeLog.warn(`${mode === LIFE ? "Angelo della Vita" : "Angelo della Morte"}: operazione non completata, cariche ripristinate.`);
    }
  }
}

export function registerGinevra(api) {
  const pass = (pass, macro, priority = 100) => ({pass, macro, priority});
  return {
    automations: [api.registerAutomation(GINEVRA_AUTOMATION)],
    macros: [api.registerFnMacro({source: MODULE, rules: "2024", identifier: IDENTIFIER,
      roll: [pass("itemPreItemRoll", validateEmbraceAction, 10),
        pass("itemRollFinished", activateEmbrace), pass("itemRollFinished", spendEmbraceCharges, 110),
        pass("actorDamageRollBonuses", embraceMeleeDamage, 70), pass("actorRollFinished", collectEmbraceCharges, 160)]})]
  };
}
