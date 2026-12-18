import {listen as onCombat} from "../runtime/combat-provider.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {engineEdition,appliedRules} from "../editions.mjs";
import {feats as subclassFeatures} from "./subclass-model.mjs";
import {whenDamageApplied} from "../damage-adjustment.mjs";
import {restoreActor} from "./restoration.mjs";

const scope="khuzoe-automations",list=c=>Array.from(c?.values?.()??[]);
const normalized=s=>String(s??"").toLowerCase().replace(/[^a-z0-9]/g,"");
const tokenId=t=>(t?.document??t)?.uuid;
const keyActor=w=>w?.actor??w?.item?.actor;
let allowed=()=>false;
const changed=new WeakSet(),executed=new WeakMap(),uses=new WeakMap(),claimed=new WeakMap();
const state=e=>e?.flags?.[scope]?.expandedSpell;
const live=e=>!e.disabled&&!e.isSuppressed&&!e.duration?.expired;
const report=error=>console.warn("Khuzoe | Capacità di sottoclasse",error);
export const features=["sculpt-spells","improved-abjuration","empowered-evocation","potent-spellcasting",
 "disciple-of-life","supreme-healing","blessed-healer","circle-of-mortality","dark-ones-blessing"];
const ids=new Map(features.map(id=>[normalized(id),id]));
export function featureSet(actor){
 const active=new Set();
 if(!actor||!allowed())return active;
 for(const f of list(actor.itemTypes?.feat??actor.items)){
  if(f.type!=="feat"||engineEdition(f)!=="2014"||f.flags?.[scope]?.manualOnly)continue;
  const id=ids.get(normalized(f.system.identifier));
  if(!id||!allowed(f,id))continue;
  active.add(id);
 }
 return active;
}
export function abjurationCheck(actor,ability,target){
 const bonus=Number(actor.system?.attributes?.prof);
 // D&D5e merges the first roll's parts with the actor's ability modifier.
 const config={ability,target};
 if(featureSet(actor).has("improved-abjuration")&&bonus>0)config.rolls=[{parts:[String(bonus)]}];
 return config;
}
const spellLevel=(item,w)=>Number(w?.castData?.castLevel??item.flags?.dnd5e?.spellLevel??item.system.level??0);
const onSpell=(item)=>item?.type==="spell"&&(engineEdition(item)==="2014"||appliedRules(item)==="2014")&&!item.flags?.[scope]?.manualOnly;
export function healingRules(item,level,targets){
 if(!onSpell(item)||!(level>0))return {};
 const known=featureSet(item.actor);
 const patients=list(targets).map(t=>t.actor).filter(a=>a?.system?.attributes?.hp);
 return {bonus:known.has("disciple-of-life")?2+level:0,
  max:known.has("supreme-healing")||known.has("circle-of-mortality")&&patients.length>0&&patients.every(a=>a.system.attributes.hp.value===0),
  zero:known.has("circle-of-mortality"),blessed:known.has("blessed-healer")};
}
function once(workflow,key,callback){
 if(!workflow||workflow.aborted)return;
 let seen=executed.get(workflow);
 if(!seen)executed.set(workflow,seen=new Set());
 if(seen.has(key))return;
 seen.add(key);
 return callback();
}
export function healCaster(workflow,actor,level){
 return once(workflow,"blessed",()=>restoreActor(actor,{type:"healing",value:2+level},workflow));
}
function damageBonus(item,known){
 const cls=item.system.classIdentifier||item.system.sourceItem;
 const best=key=>Number(item.actor.system?.abilities?.[key]?.mod??0);
 if(item.system.school==="evo"&&known.has("empowered-evocation")&&cls==="wizard")return best("int");
 if(Number(item.system.level)===0&&known.has("potent-spellcasting")&&cls==="cleric")return best("wis");
 return 0;
}
function addElement(config,w){
 const actor=keyActor(w);
 if(!w||!actor||!w.hitTargets?.size||w.activity?.type!=="attack"||w.activity.attack?.type?.value!=="melee"||
    w.workflowOptions?.khuzoeInternalActivity||uses.has(w))return;
 const combat=game.combat;
 const effect=list(actor.effects).find(e=>state(e)?.kind==="element-hit"&&live(e));
 if(!effect||claimed.has(effect))return;
 const {element,level,createdTurn}=state(effect);
 if(!["acid","cold","fire","lightning","thunder"].includes(element)||!Number.isInteger(level)||level<1||level>9)return;
 if(combat?.started&&(combat.combatant?.actor?.uuid!==actor.uuid||createdTurn===[combat.id,combat.round,combat.turn].join(".")))return;
 config.rolls.push({parts:[level+"d6"],data:{},options:{type:element,types:[element],properties:["mgc"]}});
 claimed.set(effect,w);uses.set(w,effect);
}
export function applyBonuses(config){
 const action=config?.subject,w=config?.workflow??action?.workflow;
 if(!allowed()||!config?.rolls?.length||changed.has(config)||w?.aborted)return;
 changed.add(config);
 addElement(config,w);
 const item=action?.item;
 if(!onSpell(item)||!item.actor||w?.workflowOptions?.khuzoeInternalActivity||action.midiProperties?.automationOnly)return;
 const healing=config.rolls.filter(r=>r.options?.type==="healing"&&Array.isArray(r.parts));
 if(healing.length){
  const rules=healingRules(item,spellLevel(item,w),w?.targets);
  if(rules.bonus)healing[0].parts.push(String(rules.bonus));
  if(rules.max)for(const roll of healing)roll.parts=roll.parts.map(s=>String(s).replace(/\b(\d+)d(4|6|8|10|12|20)\b(?![a-z])/gi,(_,n,d)=>String(n*d)));
  return;
 }
 const part=config.rolls.find(r=>r.options?.type&&!["temphp","healing","none","midi-none"].includes(r.options.type)&&Array.isArray(r.parts));
 if(!part)return;
 const n=damageBonus(item,featureSet(item.actor));
 if(n&&Number.isSafeInteger(n))part.parts.push(String(n));
}
export function sculpt(w){
 const modern=w?.item?.type==="spell"&&!w.item.flags?.[scope]?.manualOnly&&subclassFeatures(w.actor).has(914);
 if((!modern&&!onSpell(w?.item))||w.aborted||w.item.system.school!=="evo"||!w.activity?.target?.template?.type||
  w.actor?.flags?.["midi-qol"]?.sculptSpells||!w.preSelectedTargets?.size||(!modern&&!featureSet(w.actor).has("sculpt-spells")))return;
 const selected=new Set(list(w.preSelectedTargets).map(tokenId).filter(Boolean));
 const exempt=list(w.targets).filter(t=>t.actor!==w.actor&&selected.has(tokenId(t)));
 if(!exempt.length)return;
 w.saves=new Set([...list(w.saves),...exempt]);
 w.failedSaves=new Set(list(w.failedSaves).filter(t=>!selected.has(tokenId(t))||t.actor===w.actor));
 w.superSavers=new Set([...list(w.superSavers),...exempt]);
}
export async function confirmedTraits(token,{workflow:w,damageItem:d}={}){
 const actor=keyActor(w),target=(token?.document??token)?.actor;
 if(!actor||!target||actor.uuid===target.uuid||w.aborted||!d||!allowed())return;
 if(d.hpDamage<0&&onSpell(w.item)&&d.damageDetail?.some(p=>p.type==="healing")){
  const level=spellLevel(w.item,w);
  if(level>0&&featureSet(actor).has("blessed-healer"))return whenDamageApplied(w,token,"Blessed Healer",
    ()=>healCaster(w,actor,level),d);
 }
 if(!(d.oldHP>0&&d.newHP===0&&d.hpDamage>0)||!featureSet(actor).has("dark-ones-blessing"))return;
 if(!w.token||!toolkit().utils.tokenUtils.isEnemy(w.token.document??w.token,token.document??token))return;
 const level=Number(actor.classes?.warlock?.system?.levels);
 if(!(level>0))return;
 const amount=Math.max(1,level+Number(actor.system.abilities.cha.mod));
 return whenDamageApplied(w,token,"Dark One’s Blessing",()=>once(w,"dark/"+target.uuid,
  ()=>restoreActor(actor,{type:"temphp",value:amount},w)),d);
}
export async function releaseElement(workflow,finish){
 const e=uses.get(workflow);
 if(!e)return;
 uses.delete(workflow);
 try{
  if(finish&&!workflow.aborted&&workflow.damageRolls?.some(r=>r.options?.type===state(e).element)&&live(e))
   await toolkit().utils.documentUtils.deleteDocument(e);
 }finally{claimed.delete(e);}
}
export function registerTraits(check,careful){
 allowed=check;
 const hooks=globalThis.Hooks;
 if(!hooks?.on)return;
 const hook=(event,callback)=>onCombat(event,(...args)=>{
  try{const task=callback(...args);if(task?.catch)return task.catch(report);}catch(error){report(error);}
 });
 hook("dnd5e.preRollDamageV2",applyBonuses);
 hook("midi-qol.postCheckSaves",sculpt);
 if(careful)hook("midi-qol.postCheckSaves",careful);
 hook("midi-qol.preTargetDamageApplication",confirmedTraits);
 hook("midi-qol.RollComplete",w=>releaseElement(w,true));
 hook("midi-qol.preAbort",w=>releaseElement(w,false));
}
