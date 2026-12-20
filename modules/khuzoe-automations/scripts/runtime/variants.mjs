// Shared by the read-only planner and native combat. No Foundry globals.
import {engineEdition} from "../editions.mjs";
const ns="khuzoe-automations";
export const entries=x=>typeof x?.values==="function"?[...x.values()]:Object.values(x??{});
export const activeData=x=>x&&typeof x==="object"?entries(x).some(activeData):!!x;
export const hasMacro=x=>{
 const f=x?.flags??{};
 return !!(f.itemacro?.macro?.command||f.itemacro?.macro?.data?.command||
   f.dae?.macro?.command||f.dae?.macro?.data?.command||f["midi-qol"]?.onUseMacroName||
   f.cat?.automation?.source||activeData(f.cat?.macros)||f["chris-premades"]?.info?.identifier);
};
const custom=x=>hasMacro(x)||x?.flags?.[ns]?.manualOnly||x?.midiProperties?.automationOnly;
const editions=new Set(["2014","2024"]);
// v14 adds turnStart to timed ActiveEffect markers during field cleaning.
// Accept this default only on an empty marker of exactly eight hours.
const durationOK=(d={},marker=false)=>!d||(!d.value&&!d.expiry&&!d.expired&&!d.seconds&&!d.rounds&&!d.turns)||
 (!d.expired&&(!d.expiry||marker&&d.expiry==="turnStart")&&((Number(d.value)===8&&["hour","hours"].includes(d.units))||
 (Number(d.value)===28800&&d.units==="seconds")||(!d.value&&d.seconds===28800)));
export const defaultMidi=f=>Object.entries(f??{}).every(([k,s])=>!activeData(s)||
 (s==="default"&&["removeAttackDamageButtons","rollAttackPerTarget","autoTarget","confirmTargets"].includes(k)));
const simpleFlags=f=>!Object.entries(f??{}).some(([k,v])=>{
 if(["dnd5e","core"].includes(k))return !!(v?.riders?.activity?.length||v?.riders?.effect?.length||v?.dependentOn||v?.dependents?.length);
 if(k==="dae")return !defaultDae(v);
 if(k==="midi-qol")return !defaultMidi(v);
 return activeData(v);
});
export function defaultDae(f){
 return !!f&&typeof f==="object"&&!Array.isArray(f)&&Object.entries(f).every(([k,v])=>{
  if(k==="showIcon")return typeof v==="boolean";
  if(k==="stackable")return ["multi","noneName","noneNameOnly"].includes(v);
  if(k==="expiryMode")return v==="default";
  if(k==="macroRepeat")return v==="none";
  if(k==="specialDuration")return Array.isArray(v)&&!v.length;
  return ["disableIncapacitated","enableCondition","disableCondition","durationExpression","selfTarget","selfTargetAlways","dontApply"].includes(k)&&[false,"",null].includes(v);
 });
}
const healFive=h=>{
 if(!h||h.number||h.denomination||h.types&&entries(h.types).some(t=>t!=="healing"))return false;
 const base=h.custom?.enabled?h.custom.formula:h.bonus||h.formula;
 if(!/^\s*5(?:\[healing\])?\s*$/.test(String(base)))return false;
 const scaling=h.scaling;
 if(!scaling)return true;
 const scale=String(scaling.formula??"").replace(/\s+/g,"");
 return !scaling.number&&(!scale||scale==="5"||scaling.mode==="whole"&&scale==="(@item.level-2)*5");
};
const shell=e=>!!e&&!e.disabled&&!e.transfer&&!e.isSuppressed&&durationOK(e.duration,true)&&
 !entries(e.system?.changes??e.changes).length&&!entries(e.statuses).length&&!e.system?.enchant&&!e.system?.formula&&
 (!e.type||e.type==="base")&&simpleFlags(e.flags);
const customCost=a=>entries(a?.consumption?.targets).length||a?.uses?.max||a?.uses?.spent;
// Only a single, unambiguous roll or empty marker. Never infer ownership
// from a translated title or replace a homebrew formula.
export function aidVariant(item,a){
 const s=item?.system;
 if(item?.type!=="spell"||s?.identifier!=="aid"||!editions.has(String(s.source?.rules))||
   Number(item.actor?.items?.get?.(item.id)?.system?.level??s.level)!==2||!a||!["utility","heal"].includes(a.type)||custom(item)||custom(a)||
   !durationOK(s.duration)||!durationOK(a.duration)||customCost(a)||s.uses?.max||s.uses?.spent||
   a.roll?.formula||a.save||a.attack||a.damage?.includeBase||entries(a.damage?.parts).length||
   s.properties?.has?.("concentration")||s.properties?.includes?.("concentration"))return;
 const acts=entries(s.activities);
 if(acts.length!==1||acts[0]!==a&&!(a.id&&a.id===acts[0].id||a._id&&a._id===acts[0]._id))return;
 if(a.type==="heal"?!healFive(a.healing):a.hasHealing||a.healing?.formula||a.healing?.custom?.enabled||a.healing?.number)return;
 const effects=entries(item.effects),links=entries(a.effects);
 if(effects.length||links.length){
   if(effects.length!==1||links.length>1||!shell(effects[0]))return;
   const id=effects[0].id??effects[0]._id;
   if(links.some(l=>!id||(l._id??l.id)!==id||l.onSave||l.level?.min>2||l.level?.max||l.flags&&activeData(l.flags)))return;
 }
 return a.type+(effects.length?"-marker":"");
}
// Automatic prompts use the same incapacitation checks as defensive feats.
// Manual uses remain under the control of the table.
const incapacitating=new Set(["dead","incapacitated","paralyzed","petrified","stunned","unconscious"]);
export function reactionReady(actor){
 return !!actor&&Number(actor.system?.attributes?.hp?.value??1)>0&&
   !entries(actor.statuses).some(status=>incapacitating.has(status));
}
export function reactionKind(item,a){
 const act=a?.activation?.type??item?.system?.activation?.type??"";
 const id=item?.type==="spell"?item.system?.identifier:"";
 if(id==="shield"&&["","action","reaction","reactionmanual","reactionhit","reactionattacked"].includes(act))return "hit";
 if(id==="counterspell"&&["","action","reaction","reactionmanual","reactionspell"].includes(act))return "counter";
 if(id==="absorb-elements"&&["","action","reaction","reactionmanual","reactiondamage"].includes(act))return "absorb";
 if(["reactionhit","reactionattacked"].includes(act))return "hit";
 return act.startsWith("reaction")?"manual":"";
}
// The 2014 utility shipped on some sheets exposes the ability check as a
// manual chat button. Khuzoe resolves the level check in counterCheck.
export function compatibleReactionRoll(item,a) {
 const roll=a?.roll;
 if(!roll?.formula)return true;
 const s=item?.system;
 return item?.type==="spell"&&s?.identifier==="counterspell"&&String(s.source?.rules)==="2014"&&
   Number(s.level)===3&&a.type==="utility"&&roll.prompt===false&&!custom(item)&&!custom(a)&&
   !customCost(a)&&!entries(a.effects).length&&!entries(item.effects).length&&
   /^1d20\s*\+\s*@mod$/i.test(String(roll.formula).trim());
}
export const reactionCandidate=(item,a,id)=>{
 if(item?.type!=="spell"||item.system?.identifier!==id||engineEdition(item)!=="2014"||
   custom(item)||custom(a)||a.flags?.cat?.hidden||a.flags?.[ns]?.payment||a.flags?.[ns]?.saveOnly||
   a.type!=="utility"||!compatibleReactionRoll(item,a)||a.damage?.includeBase||entries(a.damage?.parts).length||
   a.healing?.formula||a.healing?.custom?.enabled||a.healing?.number||customCost(a)||
   a.canUse===false||a.requiresSpellSlot===false||!a.consumption?.spellSlot||item.system.uses?.max||item.system.uses?.spent)return false;
 return reactionKind(item,a)===(id==="counterspell"?"counter":"absorb");
};
export const mergePreference=i=>i?.flags?.[ns]?.wildShape?.mergeWear??i?.flags?.["chris-premades"]?.wildShape?.mergeWear;
export function mergeGear(host,data){
 // Only the new form is a draft. The original actor retains items, charges,
 // attunement, transferred effects and references with their original IDs.
 if(!Array.isArray(data?.items))return;
 const ids=new Set(entries(host?.items).filter(i=>["weapon","equipment"].includes(i.type)&&mergePreference(i)==="merge")
  .map(i=>i.id??i._id).filter(Boolean));
 if(!ids.size)return;
 data.items=data.items.filter(i=>!ids.has(i._id)||!["weapon","equipment"].includes(i.type)||mergePreference(i)!=="merge");
}
// Resolve a native use through exactly one HP writer even when the data has
// both a healing activity and a display-only Active Effect.
let selected;
const claims=new WeakMap();
export const setAidEligibility=check=>{selected=check};
export const aidClaim=w=>claims.get(w);
export function reserveAid(w){
 if(claims.has(w))return true;
 if(w?.item?.system?.identifier!=="aid"||!w.item.actor||!w.targets?.size||w.aborted||
   w.workflowOptions?.khuzoeReaction||w.workflowOptions?.khuzoeInternalActivity||w.workflowOptions?.isOverTime||
   w.actor&&w.actor.uuid!==w.item.actor.uuid||w.damageList?.length||!aidVariant(w.item,w.activity))return false;
 const rule=selected?.(w.item,w.activity);
 if(!rule?.aid)return false;
 claims.set(w,rule);return true;
}

// One outstanding offer per actor, including the time spent confirming
// payment. Different actors and manual card actions are independent.
const open=new WeakSet();
export const offering=a=>open.has(a);
export async function offerOnce(actors,fn){
 const list=[...new Set(actors)];
 if(!list.length||list.some(offering))return;
 list.forEach(a=>open.add(a));
 try{return await fn();}finally{list.forEach(a=>open.delete(a));}
}
export function mainReaction(item,id){
 const all=entries(item.system.activities).filter(a=>!a.flags?.[ns]?.saveOnly&&!a.flags?.[ns]?.payment&&!a.flags?.cat?.hidden&&!a.midiProperties?.automationOnly);
 // Never infer which follow-up pays when several activities look alike.
 const choices=all.length>1?all.filter(a=>a.activation?.type?.startsWith("reaction")):all;
 if(choices.length===1&&reactionCandidate(item,choices[0],id))return choices[0];
}
