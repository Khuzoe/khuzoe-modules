import {plans} from "../blocks/traits.mjs";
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
import {features} from "../blocks/profiles.mjs";
export {features};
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
 const bonus=plans.runSync("trait.improved-abjuration",{features:[...featureSet(actor)],proficiency:Number(actor.system?.attributes?.prof)||0});
 // D&D5e merges the first roll's parts with the actor's ability modifier.
 const config={ability,target};
 if(bonus>0)config.rolls=[{parts:[String(bonus)]}];
 return config;
}
const spellLevel=(item,w)=>Number(w?.castData?.castLevel??item.flags?.dnd5e?.spellLevel??item.system?.level??0);
const onSpell=(item)=>item?.type==="spell"&&(engineEdition(item)==="2014"||appliedRules(item)==="2014")&&!item.flags?.[scope]?.manualOnly;
export function healingRules(item,level,targets){
 const known=featureSet(item?.actor);
 const patients=list(targets).map(t=>t.actor).filter(a=>a?.system?.attributes?.hp);
 return plans.runSync("trait.healing",{features:[...known],magic:!!onSpell(item),level:Number(level)||0,allAtZero:patients.length>0&&patients.every(a=>a.system.attributes.hp.value===0)});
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
 return once(workflow,"blessed",()=>restoreActor(actor,plans.runSync("trait.blessed-healer",{level}),workflow));
}
function damageBonus(item,known){
 const cls=item.system.classIdentifier||item.system.sourceItem;
 const best=key=>Number(item.actor.system?.abilities?.[key]?.mod??0);
 return plans.runSync("trait.damage",{features:[...known],level:Number(item.system.level)||0,school:item.system.school??null,
  class:typeof cls==="string"?cls:null,int:best("int"),wis:best("wis")});
}
function addElement(config,w){
 const actor=keyActor(w);
 if(!w||!actor||uses.has(w))return;
 const combat=game.combat;
 const effect=list(actor.effects).find(e=>state(e)?.kind==="element-hit"&&live(e));
 if(!effect||claimed.has(effect))return;
 const {element,level,createdTurn}=state(effect);
 const dice=plans.runSync("trait.element-hit",{hit:!!w.hitTargets?.size,activity:w.activity?.type??null,
   mode:w.activity?.attack?.type?.value??null,internal:!!w.workflowOptions?.khuzoeInternalActivity,element:element??null,
   level:Number.isInteger(level)?level:null,combat:!!combat?.started,ownTurn:combat?.combatant?.actor?.uuid===actor.uuid,
   sameTurn:!!combat&&createdTurn===[combat.id,combat.round,combat.turn].join(".")});
 if(!dice)return;
 config.rolls.push({parts:[dice.count+"d"+dice.sides],data:{},options:{type:dice.type,types:[dice.type],properties:[...dice.properties]}});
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
 if(w?.item?.type!=="spell"||w.item.flags?.[scope]?.manualOnly||w.aborted||!w.preSelectedTargets?.size)return;
 if(!plans.runSync("trait.sculpt-spells",{
   subclassFeatures:[...subclassFeatures(w.actor).keys()],features:onSpell(w.item)?[...featureSet(w.actor)]:[],school:w.item.system.school??null,template:!!w.activity?.target?.template?.type,
   native:!!w.actor?.flags?.["midi-qol"]?.sculptSpells,selected:!!w.preSelectedTargets?.size}))return;
 const selected=new Set(list(w.preSelectedTargets).map(tokenId).filter(Boolean));
 const exempt=list(w.targets).filter(t=>plans.runSync("trait.sculpt-target",{
   source:t.actor===w.actor,selected:selected.has(tokenId(t)),affected:true
 }));
 if(!exempt.length)return;
 const ids=new Set(exempt.map(tokenId));
 w.saves=new Set([...list(w.saves),...exempt]);
 w.failedSaves=new Set(list(w.failedSaves).filter(t=>!ids.has(tokenId(t))));
 w.superSavers=new Set([...list(w.superSavers),...exempt]);
}
export async function confirmedTraits(token,{workflow:w,damageItem:d}={}){
 const actor=keyActor(w),target=(token?.document??token)?.actor;
 if(!actor||!target||!d||!allowed()||w.aborted||actor.uuid===target.uuid)return;
 const features=[...featureSet(actor)];
 if(!features.length)return;
 const level=Number(actor.classes?.warlock?.system?.levels)||0,magic=!!onSpell(w.item);
 const cast=magic?spellLevel(w.item,w)||0:0;
 const action=plans.runSync("trait.confirm",{sameActor:actor.uuid===target.uuid,aborted:!!w.aborted,features,
   loss:Number(d.hpDamage)||0,old:Number(d.oldHP)||0,after:d.newHP??null,magic,
   healing:!!d.damageDetail?.some(p=>p.type==="healing"),level:cast,warlock:level,
   enemy:!!(w.token&&d.oldHP>0&&d.newHP===0&&d.hpDamage>0&&features.includes("dark-ones-blessing")&&toolkit().utils.tokenUtils.isEnemy(w.token.document??w.token,token.document??token))});
 if(!action)return;
 if(action==="blessed")return whenDamageApplied(w,token,"Blessed Healer",()=>healCaster(w,actor,cast),d);
 const health=plans.runSync("trait.dark-ones-blessing",{level,charisma:Number(actor.system.abilities.cha.mod)});
 return whenDamageApplied(w,token,"Dark One’s Blessing",()=>once(w,"dark/"+target.uuid,
  ()=>restoreActor(actor,health,w)),d);
}
export async function releaseElement(workflow,finish){
 const e=uses.get(workflow);
 if(!e)return;
 uses.delete(workflow);
 try{
  if(plans.runSync("trait.element-end",{completed:!!finish,aborted:!!workflow.aborted,rolled:!!workflow.damageRolls?.some(r=>r.options?.type===state(e)?.element),live:!!live(e)}))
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
