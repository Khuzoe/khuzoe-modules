import {combat as combatService} from "./combat-provider.mjs";
import {fixedSpellSlot} from "../activity-keys.mjs";
// The only workflow provider used by the local dispatcher. Keep translated fields
// here so another roll provider can replace the adapter without rewriting rules.
import {doc,values,copy} from "./provider.mjs";
import {getSaveDC,syntheticItem} from "./documents.mjs";
export function castOptions(targets,{config={},options={},dialog={},message={},userId,atLevel,consumeUsage=true,consumeResources=true,spellSlot=true,fast=false,autoDamage}={},item){
 const workflowOptions={targetConfirmation:"none",...(fast?{autoRollAttack:true,autoRollDamage:"always",autoFastDamage:true}:{}),
   ...(autoDamage?{autoRollDamage:autoDamage}:{}),...config.midiOptions?.workflowOptions,...options.workflowOptions};
 const midiOptions={...config.midiOptions,...options,workflowOptions,targetUuids:values(targets).map(t=>doc(t)?.uuid).filter(Boolean),
   asUser:userId??game.user.id,workflowData:true,...(fast?{configureDialog:false,fastForward:true,fastForwardAttack:true,fastForwardDamage:true}:{})};
 const consume=config.consume===false?false:{resources:consumeResources,spellSlot,...config.consume};
 const usage={...config,consumeUsage,consume,midiOptions};
 if(atLevel>0&&!usage.spell?.slot){
   if(spellSlot)usage.spell={...usage.spell,slot:"spell"+atLevel};
   else if(workflowOptions.khuzoeInternalActivity){
     const slot=fixedSpellSlot(item?.actor,atLevel);
     usage.spell={...usage.spell,slot};
     // Innate casters may have no corresponding slot entry at all.
     if(item?.type==="spell"&&!item.actor?.system?.spells?.[slot]?.level){
       usage.scaling??=Math.max(0,atLevel-item.system.level);
       dialog={configure:false,...dialog};
     }
   }
 }
 return {usage,dialog:{...(fast?{configure:false}:{}),...dialog},message};
}
async function completeActivityUse(activity,targets=[],opts={}){
 const {usage,dialog,message}=castOptions(targets,opts,activity.item);
 return combatService().completeActivityUse(activity,usage,dialog,message);
}
function getDamageModifiedActivityData(activity,value,{types=[],specificIndex=0}={}){
 const d=copy(activity.toObject?.()??activity);
 d.damage??={};d.damage.parts??=[];
 const part=d.damage.parts[specificIndex]??{};
 d.damage.parts[specificIndex]=typeof value==="object"?copy(value):{...part,number:null,denomination:null,bonus:"",
   custom:{enabled:true,formula:String(value)},scaling:{mode:"",number:null,formula:""},types:types.length?types:part.types??[]};
 return d;
}
function temporaryActivity(data,item){
 const raw=copy(item.toObject()),a=copy(data.toObject?.()??data);
 a._id??=foundry.utils.randomID();
 a.midiProperties={...a.midiProperties,automationOnly:false};
 a.flags??={};a.flags.cat={...a.flags.cat,hidden:false};
 raw.system.activities[a._id]=a;
 const next=syntheticItem(raw,item.actor);
 const act=next.system.activities.get(a._id);
 if(!act)throw Error("Attività temporanea non valida");
 return act;
}
async function syntheticActivityDataRoll(data,item,targets=[],opts={}){
 const activity=temporaryActivity(data,item);
 if(opts.userId&&opts.userId!==game.user.id){
   const {usage,dialog,message}=castOptions(targets,opts,item);
   usage.midiOptions.activityId=activity.id;
   return combatService().socket().executeAsUser("completeItemUse",opts.userId,{itemData:activity.item.toObject(),actorUuid:item.actor.uuid,config:usage,dialog,message});
 }
 return completeActivityUse(activity,targets,opts);
}
function syntheticItemDataRoll(data,actor,targets,opts){
 const item=syntheticItem(data,actor),act=values(item.system.activities).find(x=>x.type==="attack")??values(item.system.activities)[0];
 return syntheticActivityDataRoll(act,item,targets,opts);
}
async function addToRoll(roll,formula,{rollData={}}={}){
 const extra=await new Roll(String(formula),rollData).evaluate();
 const operator=new foundry.dice.terms.OperatorTerm({operator:"+"});
 if(!operator._evaluated)await operator.evaluate();
 const next=Roll.fromTerms([...roll.terms,operator,...extra.terms],roll.options);
 if(!next._evaluated)await next.evaluate();
 return roll.constructor.fromRoll?.(next)??next;
}
export const rollUtils={addToRoll,getCriticalFormula:formula=>String(formula).replace(/\b(\d*)d(\d+)/gi,(_,n,d)=>2*Number(n||1)+"d"+d)};
export const activityUtils={getDamageModifiedActivityData,getSaveDC};
export const workflowUtils={
 completeActivityUse,syntheticActivityDataRoll,syntheticItemDataRoll,
 syntheticActivityRoll:(act,targets,opts)=>syntheticActivityDataRoll(act,act.item,targets,opts),
 isAttackType(w,type){
   const a=w?.activity,k=a?.actionType??w?.item?.system?.actionType??"";
   const attack=a?.type==="attack"||/^[mr][sw]ak$/.test(k);
   if(!attack)return false;
   const ranged=a?.attack?.type?.value==="ranged"||k.startsWith("r");
   const weapon=a?.attack?.type?.classification==="weapon"||w?.item?.type==="weapon"||k.endsWith("wak");
   return !!({attack,weaponAttack:weapon,spellAttack:!weapon,rangedAttack:ranged,meleeAttack:!ranged,
     rangedWeaponAttack:ranged&&weapon,meleeWeaponAttack:!ranged&&weapon}[type]);
 },
 async bonusDamage(w,formula,{damageType=w.defaultDamageType,ignoreCrit=false}={}){
   const damage=new CONFIG.Dice.DamageRoll(String(formula),w.item?.getRollData?.()??{},{type:damageType,isCritical:!!w.isCritical&&!ignoreCrit});
   await damage.evaluate();
   const list=[...values(w.damageRolls),damage];
   if(w.setDamageRolls)await w.setDamageRolls(list);else w.damageRolls=list;
   return damage;
 },
 async bonusAttack(w,formula){
   const roll=await addToRoll(w.attackRoll,formula,{rollData:w.item?.getRollData?.()});
   if(w.setAttackRoll)await w.setAttackRoll(roll);else w.attackRoll=roll;
   return roll;
 },
 setActivity(w,data){w.activity=temporaryActivity(data,w.item);return w.activity;},
 async updateTargets(w,targets){
   const list=values(targets).map(doc).filter(t=>t?.actor);
   const next=new Set(list.map(t=>t.object??t));
   w.targets=next;
   if(globalThis.canvas?.tokens?.setTargets)canvas.tokens.setTargets(list.map(t=>t.id));
   return next;
 },
 modifyDamageAppliedFlat(d,value,{type="none",multiplier=1}={}){
   if(combatService().modifyDamageBy&&Array.isArray(d.damageDetail))return combatService().modifyDamageBy({damageItem:d,value,type,multiplier});
   const total=Math.max(0,(d.hpDamage??0)+(d.tempDamage??0)+value*(Number(multiplier)||1));
   d.tempDamage=Math.min(total,d.oldTempHP??0);d.hpDamage=Math.min(d.oldHP,total-d.tempDamage);
   d.newHP=d.oldHP-d.hpDamage;d.newTempHP=(d.oldTempHP??0)-d.tempDamage;
 },
 negateDamageItemDamage(d){
   for(const p of d.damageDetail??[])if(!["healing","temphp"].includes(p.type))p.value=0;
   d.hpDamage=d.tempDamage=0;d.newHP=d.oldHP;d.newTempHP=d.oldTempHP;
 }
};
