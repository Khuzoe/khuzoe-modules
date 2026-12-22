import {khuzoeLog} from "./diagnostics.mjs";
import {plans} from "./blocks/equipment.mjs";
import {missingNeedle,supplyNeedle} from "./runtime/session-items.mjs";
import {toolkit} from "./runtime/provider.mjs";
const values = collection => Array.from(collection?.contents ?? ((collection instanceof Map || collection instanceof Set) ? collection.values() : Array.isArray(collection) ? collection : Object.values(collection ?? {})));

/** Add cantrip dice to the weapon attack itself so criticals and reactions see one hit. */
export async function weaponCantripAttack(workflow, spell, {dice = 0, damageType} = {}) {
  const actor = spell.actor ?? workflow.actor;
  const targets = values(workflow.targets);
  const plan=plans.runSync("attack.cantrip",{targets:targets.length,dice:Number(dice)||0,damageType:damageType??null});
  if (!plan) return null;
  const weapons = values(actor.items).filter(item => {
    if(item.type!=="weapon") return false;
    const modes=values(item.system.activities).filter(a=>a.type==="attack").map(a=>a.attack?.type?.value??null);
    const profile=plans.runSync("equipment.profile",{type:item.type,identifier:item.system.identifier??null});
    return plans.runSync("attack.weapon",{type:item.type,modes,replacement:!!profile&&missingNeedle(item.toObject())});
  });
  if (!weapons.length) {
    khuzoeLog.warn(`${spell.name}: serve un’arma con un’attività di attacco in mischia.`);
    return null;
  }
  const weapon = weapons.length === 1 ? weapons[0] : await toolkit().utils.dialogUtils.selectDocumentDialog(
    spell.name, "Scegli l'arma per l'attacco.", weapons,
    {userId: toolkit().utils.queryUtils?.firstOwner?.(actor, true) ?? game.user.id}
  );
  if (!weapon) return null;
  const data = supplyNeedle(weapon.toObject());
  if (data.flags?.dnd5e?.riders) data.flags.dnd5e.riders.activity = [];
  delete data._id;
  data.flags ??= {};
  data.flags["khuzoe-automations"] = {...data.flags["khuzoe-automations"], weaponCantrip: spell.system.identifier};
  const attacks = values(data.system.activities).filter(activity => plans.runSync("attack.melee",{
    activity:activity.type??null,mode:activity.attack?.type?.value??null,
    prepared:weapon.system.activities?.get?.(activity._id)?.attack?.type?.value??null
  }));
  if (!attacks.length) return null;
  data.system.activities = Object.fromEntries(attacks.map(activity => [activity._id, activity]));
  for (const attack of attacks) {
    attack.damage ??= {includeBase:true,parts:[]};
    attack.consumption = {targets: [], spellSlot: plan.consume.slot, scaling: {allowed: false}};
    if (plan.extra) {
      attack.damage.parts ??= [];
      attack.damage.parts.push({number: plan.extra.count, denomination: plan.extra.sides, bonus: "", types: [plan.extra.type],
        custom: {enabled: false, formula: ""}, scaling: {mode: "", number: null, formula: ""}});
    }
  }
  return toolkit().utils.workflowUtils.syntheticItemDataRoll(data, actor, targets, {
    consumeUsage: plan.consume.usage, consumeResources: plan.consume.resources, spellSlot: plan.consume.slot,
    config: {consume: {action: plan.consume.action}},
    options: {workflowOptions: {targetConfirmation: "none", autoRollAttack: true, autoRollDamage: plan.damage, khuzoeWeaponCantrip: true}}
  });
}
