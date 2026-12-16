import {khuzoeLog} from "../diagnostics.mjs";
import {combat as combatService} from "../runtime/combat-provider.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {abjurationCheck} from "./traits.mjs";
import {perRecipient} from "./dispatch.mjs";
import {updateDocumentSafely} from "../cat-compat.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {restoreGroup} from "./restoration.mjs";
import {independent} from "./targets.mjs";
import {attachedEffect} from "./effect-adapter.mjs";

const dataKey="khuzoe-automations";
const list=arr=>Array.from(arr?.values?.()??[]);
const current=(actor,e)=>list(actor.effects).includes(e)&&!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&!e.transfer;
const statuses=e=>list(e.statuses);
const remove=effect=>toolkit().utils.documentUtils.deleteDocument(effect);
const serial=async(arr,callback)=>{for(const t of arr)await callback(t);};
const label=s=>globalThis.foundry?.utils?.escapeHTML?.(String(s??""))??String(s??"");
async function choose(item,prompt,entries) {
 const result=await toolkit().utils.dialogUtils.buttonDialog(item.name,prompt,entries.map(([key,text])=>[label(text),key]),
   {displayAsRows:true,userId:game.user.id});
 return entries.some(row=>row[0]===result)?result:null;
}

export async function cleanse(input,token,allowed,all=false) {
 const actor=token.actor;
 const allowedIds=new Set(allowed);
 // A derived DAE status disappears with its parent. Deleting the mirror as
 // well can issue a second delete while the GM is still processing the first.
 const found=list(actor.effects).filter(e=>current(actor,e)&&!e.flags?.dae?.autoCreated&&statuses(e).some(s=>allowedIds.has(s)));
 if(!found.length)return;
 const ids=[...new Set(found.flatMap(statuses).filter(s=>allowedIds.has(s)))];
 const choice=all?null:ids.length===1?ids[0]:await choose(input.item,"Condizione da rimuovere · "+label(actor.name),ids.map(id=>[id,id]));
 if(!choice&&!all)return;
 await withDocumentLock(actor,"cleanse",async()=>{
   for(const e of found){
     if(input.cancelled())return;
     if(!current(actor,e))continue;
     const cleared=s=>all?allowedIds.has(s):s===choice;
     if(!statuses(e).some(cleared))continue;
     const rest=statuses(e).filter(s=>!cleared(s));
     if(rest.length){
       // A combined effect can also carry a permanent modifier. Preserve
       // the other statuses and their duration instead of deleting it.
       await updateDocumentSafely(e,{statuses:rest});
     }else if(!e.system?.changes?.length||e.flags?.[dataKey]?.expandedSpell?.engine32){
       await remove(e);
     }else{
       khuzoeLog.info("Khuzoe · Verifica l’effetto composto "+label(e.name)+".");
     }
   }
 });
}
async function dispel(input,token) {
 const actor=token.actor,groups=new Map();
 for(const effect of list(actor.effects)){
   if(!current(actor,effect)||!effect.origin||effect.origin===input.item.uuid||effect.flags?.cat?.auraEffect)continue;
   const source=await globalThis.fromUuid(effect.origin);
   const item=source?.documentName==="Item"?source:source?.item??source?.parent;
   if(item?.documentName!=="Item"||item.type!=="spell"||!item.uuid)continue;
   const level=Number(effect.flags?.[dataKey]?.expandedSpell?.level??effect.flags?.[dataKey]?.expandedSpell?.castLevel??
     effect.flags?.dnd5e?.castLevel??effect.flags?.[dataKey]?.aid?.castLevel??item.system?.level);
   if(!Number.isInteger(level)||level<0||level>9)continue;
   const key=item.uuid+"#"+level;
   if(!groups.has(key))groups.set(key,{level,effects:[]});
   groups.get(key).effects.push(effect);
 }
 for(const {level,effects} of groups.values()){
   if(input.cancelled())return;
   if(level>input.level){
     const ability=input.item.actor.system?.attributes?.spellcasting;
     if(!ability)throw Error("Caratteristica magica assente");
     const rolls=await input.item.actor.rollAbilityCheck(abjurationCheck(input.item.actor,ability),{target:10+level},{create:true});
     const roll=Array.isArray(rolls)?rolls[0]:rolls;
     if(!(roll?.total>=10+level))continue;
   }
   for(const e of effects)if(!input.cancelled()&&current(actor,e))await remove(e);
 }
}
function classLevel(item,identifier) {
 const actor=item.actor;
 const cls=actor.classes?.[identifier]??list(actor.items).find(it=>it.type==="class"&&it.system?.identifier===identifier);
 const fallback=identifier==="fighter"&&list(actor.items).find(t=>t.type==="class"&&["warrior","warrior-sidekick"].includes(t.system.identifier));
 const n=Number((cls||fallback)?.system?.levels);
 if(!(Number.isInteger(n)&&n>=1))throw Error("Livello di classe assente");
 return n;
}
export async function runOperation(input,create) {
 const {item,rule,instance}=input;
 const perform=(task,queue=independent)=>perRecipient(input,task,queue);
 const heal=(formula,temp=false)=>restoreGroup(input,formula,temp?"temphp":"healing");
 const effect=(token,options)=>attachedEffect(token,input,{...rule,...options},null,create);
 switch(rule.operation){
  case "lesser":return perform(t=>cleanse(input,t,["blinded","deafened","paralyzed","poisoned"]),serial);
  case "poison":return perform(async t=>{
   await cleanse(input,t,["poisoned"],true);
   await effect(t,{seconds:3600,changes:[["trait","dr","poison"]]});
  });
  case "powerHeal":return perform(async t=>{
   const hp=t.actor.system?.attributes?.hp;
   if(!hp||instance.damageRolls?.length)return;
   await restoreGroup({...input,targets:[t]},String(hp.effectiveMax??hp.max),"healing");
   await cleanse(input,t,["charmed","frightened","paralyzed","stunned"],true);
  },serial);
  case "dispel":return perform(t=>dispel(input,t),serial);
  case "secondWind":return heal("1d10+"+classLevel(item,"fighter"));
  case "wholeness":return heal(String(3*classLevel(item,"monk")));
  case "samurai":{
    const n=classLevel(item,"fighter");
    const result=await heal(String(n>=15?15:n>=10?10:5),true);
    const added=await perform(t=>effect(t,{seconds:6,changes:[["weaponAdvantage"]],expiry:["turnEnd"]}));
    return {...added,errors:[...(result?.errors??[]),...added.errors]};
  }
  case "mantle":{
    const n=classLevel(item,"bard");
    return heal(String(n>=14?14:n>=10?11:n>=5?8:5),true);
  }
  case "surge":return perform(async t=>{
    if(combatService()?.hasUsedAction?.(t.actor))await combatService().removeActionUsed(t.actor);
    await effect(t,{seconds:6,expiry:["turnEnd"],changes:[]});
  });
  case "element":{
   const types=["acid","cold","fire","lightning","thunder"];
   const picked=types.includes(input.element)?input.element:await choose(item,"Tipo di energia da assorbire",types.map(t=>[t,t]));
   if(!picked||input.cancelled())return;
   return perform(async t=>{
     await effect(t,{id:"absorb-elements-hit",seconds:12,changes:[],elementHit:picked,expiry:["turnEnd"]});
     await effect(t,{seconds:6,changes:[["trait","dr",picked]],expiry:["turnStartSource"]});
   });
  }
  case "focus":{
   const choices=["str","dex","con","int","wis","cha"];
   const attr=await choose(item,"Caratteristica da potenziare",choices.map(v=>[v,v.toUpperCase()]));
   if(!attr||input.cancelled())return;
   const result=await perform(t=>effect(t,{seconds:3600,changes:[["checkAdvantage",attr]],concentration:true}));
   if(attr==="con"&&rule.edition===2014){
    const applied=await heal("2d6",true);
    result.errors.push(...(applied?.errors??[]));
   }
   return result;
  }
  case "burst":{
    const die=classLevel(item,"monk")>=17?10:classLevel(item,"monk")>=11?8:classLevel(item,"monk")>=5?6:4;
    return heal("1d"+die+"+"+Number(item.actor.system.attributes.prof));
  }
  default:throw Error("Operazione non riconosciuta");
 }
}
