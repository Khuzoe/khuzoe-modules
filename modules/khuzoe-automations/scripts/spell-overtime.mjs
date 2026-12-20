import {toolkit} from "./runtime/provider.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";

import {plans,overtime} from "./blocks/ongoing.mjs";
const SPELLS = new Map(overtime.map(({id})=>[id.slice("overtime.".length),id]));
function overtimePlan(identifier,{saveDC,castLevel}){
  const level=Number(castLevel);
  return plans.runSync(SPELLS.get(identifier),{
    dc:Number.isFinite(saveDC)?saveDC:null,
    level:Number.isFinite(level)?level:0
  });
}

function values(collection) {
  if (!collection) return [];
  return Array.isArray(collection) ? collection : collection.contents ?? Array.from(collection.values?.() ?? Object.values(collection));
}

// DAE can evaluate formula references before itemRollFinished. Replace the
// resulting value, including an already unresolved zero, with the caster's DC.
export function spellOvertimeChanges(changes, identifier, {saveDC, castLevel} = {}) {
  if (!SPELLS.has(identifier)) return changes;
  return applyChanges(changes,overtimePlan(identifier,{saveDC,castLevel}));
}
function applyChanges(changes,plan) {
  return changes.map(change => {
    if (!String(change.key).startsWith("flags.midi-qol.OverTime")) return change;
    const fields = new Map(String(change.value).split(",").filter(part => part.includes("=")).map(part => {
      const index = part.indexOf("=");
      return [part.slice(0, index).trim(), part.slice(index + 1).trim()];
    }));
    if (fields.has("saveDC") && plan.dc!=null) fields.set("saveDC",String(plan.dc));
    if (plan.number!=null) fields.set("damageRoll",plan.number+"d"+plan.faces);
    if (plan.once) fields.set("removeCondition","true");
    fields.set("allowIncapacitated",String(plan.allowIncapacitated));
    fields.set("saveMagic",String(plan.magic));
    return {...change, value: [...fields].map(([key, value]) => `${key}=${value}`).join(",")};
  });
}

export async function normalizeSpellOvertime(workflow, item = workflow?.item, options = {}) {
  if (!workflow || workflow.aborted || !item) return;
  const identifier = item.flags?.cat?.identifier ?? item.system?.identifier;
  if (!SPELLS.has(identifier)) return;
  const dc = options.saveDC ?? workflow.castData?.saveDC
    ?? (workflow.activity ? toolkit()?.utils?.activityUtils?.getSaveDC?.(workflow.activity) : undefined)
    ?? item.actor?.system?.attributes?.spell?.dc;
  const state = {saveDC: dc == null ? undefined : Number(dc),
    castLevel: options.castLevel ?? workflow.castData?.castLevel ?? item.system?.level};
  const plan=overtimePlan(identifier,state);
  const actors = new Set(values(workflow.targets).map(target => target.actor ?? target.document?.actor).filter(Boolean));
  for (const actor of actors) {
    for (const effect of values(actor.effects)) {
      if (effect.origin !== item.uuid && !String(effect.origin ?? "").startsWith(`${item.uuid}.Activity.`)) continue;
      const current = values(effect.system?.changes);
      if (!current.some(change => String(change.key).startsWith("flags.midi-qol.OverTime"))) continue;
      const next = applyChanges(current,plan);
      const update = {};
      if (JSON.stringify(current) !== JSON.stringify(next)) update["system.changes"] = next;
      // Let the host remove a single pulse only after its damage resolves.
      if (plan.once) {
        if (effect.flags?.dae?.specialDuration?.length) update["flags.dae.specialDuration"] = [];
        if (effect.duration?.expiry !== "turnStart") update["duration.expiry"] = "turnStart";
      }
      if (Object.keys(update).length) await updateDocumentSafely(effect, update);
    }
  }
}
