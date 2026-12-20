import {khuzoeLog} from "./diagnostics.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {runSyntheticActivityData} from "./activity-compat.mjs";
import {commitResources, drainVerdictSlots, refundResources, reserveResources, spellPools} from "./resource-transactions.mjs";
import {rollTargetSavingThrow} from "./target-saves.mjs";

import {plans} from "./blocks/legacy-party.mjs";
export const VERDICT_ID = "boon-del-verdetto-radiante";
export const VERDICT_VERSION = "0.28.24";
export const VERDICT_ACTIVITIES = Object.freeze({use: "KhzVerdictUse001", pact: "KhzVerdictPact01", damage: "KhzVerdictDmg001"});
const pendingSmites = new WeakMap();
const manualSmites = new WeakSet();
const adjustedRolls = new WeakSet();

function activeBoon(actor) {
  return Array.from(actor?.items?.values?.() ?? actor?.items ?? []).find(item =>
    item.type === "feat" && item.system?.identifier === VERDICT_ID && item.flags?.cat?.automation?.source === "khuzoe-automations"
    && !item.disabled && !item.isSuppressed);
}

export function prepareVerdictCritical(config) {
  const activity = config?.subject;
  if (!activeBoon(activity?.actor ?? activity?.item?.actor)) return;
  for (const roll of config.rolls ?? []) {
    const options = roll.options ??= {};
    if (adjustedRolls.has(options)) continue;
    adjustedRolls.add(options);
    const threshold = Number(options.criticalSuccess ?? activity.criticalThreshold ?? 20);
    options.criticalSuccess=plans.runSync("campaign.critical",{threshold:Number.isFinite(threshold)?threshold:20});
  }
}

async function payForSmite(workflow, actor, target, selection, boon, dealDamage) {
  const pool = spellPools(actor).find(option => option.key === String(selection));
  const receipt = pool && await reserveResources(actor, {
    workflow, slot: pool.key, verdictTargetUuid: boon && pool.level >= 4 ? target.actor.uuid : undefined
  });
  if (!receipt) {
    khuzoeLog.warn("Divine Smite · Lo slot scelto è esaurito.");
    return null;
  }
  try {
    const type = toolkit().utils.actorUtils.typeOrRace(target.actor);
    const applied=await plans.run("campaign.smite",{level:pool.level,type:type??null,empowered:!!boon},{
      "damage.addDice":({count,sides})=>dealDamage(count+"d"+sides)
    });
    if (applied) return {actor, target, level: pool.level, receipt, boon};
  } catch (error) {
    await refundResources(receipt);
    throw error;
  }
  await refundResources(receipt);
  return null;
}

async function cutTheWeave({actor, target, level, receipt, boon}) {
  if (level < 4) return;
  let roll,lost;
  await plans.run("campaign.weave",{level,proficiency:Number(actor.system.attributes.prof),charisma:Number(actor.system.abilities.cha.mod)},{
    "save.roll":async({ability,dc,magic})=>(await rollTargetSavingThrow(target,ability,dc,{isMagicSave:magic,saveItemUuid:boon.uuid}))?.success??null,
    "dice.roll":async({count,sides})=>{
      roll=await new Roll(count+"d"+sides).evaluate();
      return roll.total;
    },
    "slot.drain":async({count})=>{
      lost=await drainVerdictSlots(target.actor,count,receipt);
      if(!lost)throw new Error("Taglio nella trama · Impossibile aggiornare gli slot del bersaglio.");
      return true;
    },
    "slot.report":async()=>{
      const details=lost.map(pool=>pool.count+" di "+pool.level+"°"+(pool.pact?" del Patto":""));
      const flavor=details.length?"Taglio nella trama · Slot persi: "+details.join(", "):"Taglio nella trama · Nessuno slot disponibile";
      await roll.toMessage({speaker:ChatMessage.getSpeaker({actor:target.actor,token:target}),flavor});
    }
  });
}

export async function addDivineSmiteDamage(workflow, actor, target, selection) {
  const boon = activeBoon(actor);
  const paid = await payForSmite(workflow, actor, target, selection, boon, async formula => {
    await toolkit().utils.workflowUtils.bonusDamage(workflow, formula, {damageType: "radiant"});
    return true;
  });
  if (!paid) return;
  if (workflow.aborted) await refundResources(paid.receipt);
  else pendingSmites.set(workflow, paid);
}

export async function finishVerdictSmite({workflow}) {
  const paid = pendingSmites.get(workflow);
  if (!paid) return;
  pendingSmites.delete(workflow);
  if (workflow.aborted) await refundResources(paid.receipt);
  else await completeSmite(paid);
}

async function completeSmite(paid) {
  try { if (paid.boon) await cutTheWeave(paid); }
  finally { await commitResources(paid.receipt); }
}

export async function abortVerdictSmite(workflow) {
  const paid = pendingSmites.get(workflow);
  if (!paid) return;
  pendingSmites.delete(workflow);
  await refundResources(paid.receipt);
}

async function chooseManualSmite(pools) {
  const options = pools.map(pool => `<option value="${pool.key}">${pool.level}° livello${pool.key === "pact" ? " · Patto" : ""} (${pool.available})</option>`).join("");
  return foundry.applications.api.DialogV2.wait({
    window: {title: "Divine Smite"},
    content: `<label class="form-group"><span>Slot da spendere</span><select name="slot">${options}</select></label>
      <label class="form-group"><span>Il colpo era critico</span><input type="checkbox" name="critical"></label>`,
    buttons: [
      {action: "smite", label: "Usa Divine Smite", default: true, callback: (_event, button) => ({
        slot: button.form.elements.slot.value, critical: button.form.elements.critical.checked
      })},
      {action: "cancel", label: "Annulla", callback: () => false}
    ],
    rejectClose: false
  });
}

export async function useManualVerdictSmite({workflow, document: item}) {
  const id = workflow?.activity?.id;
  if (!item?.actor || ![VERDICT_ACTIVITIES.use, VERDICT_ACTIVITIES.pact].includes(id)
    || workflow.aborted || manualSmites.has(workflow)) return;
  manualSmites.add(workflow);
  const targets = Array.from(workflow.targets ?? [], token => token.document ?? token);
  if (targets.length !== 1 || !targets[0].actor) return khuzoeLog.warn("Divine Smite · Seleziona un bersaglio.");
  const pools = spellPools(item.actor).filter(pool => id !== VERDICT_ACTIVITIES.pact || pool.key === "pact");
  if (!pools.length) return khuzoeLog.warn("Divine Smite · Nessuno slot disponibile.");
  const choice = await chooseManualSmite(pools);
  if (!choice || !pools.some(pool => pool.key === choice.slot)) return;
  const [target] = targets;
  const activity = item.system.activities.get(VERDICT_ACTIVITIES.damage);
  const paid = await payForSmite(workflow, item.actor, target, choice.slot, item, async formula => {
    const data = activity.toObject();
    data.damage.parts[0].custom.formula = choice.critical ? toolkit().utils.rollUtils.getCriticalFormula(formula, activity) : formula;
    const result = await runSyntheticActivityData(data, item, [target], {
      userId: game.user.id, options: {workflowOptions: {khuzoeManualTarget: true}}
    });
    return Boolean(result && !result.aborted && (result.damageRoll || result.damageRolls?.length));
  });
  if (paid) await completeSmite(paid);
}
