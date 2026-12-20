import {plans as policies,start} from "../blocks/activation.mjs";
import {standardPlan,standardId} from "../blocks/standard.mjs";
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
     const mode=start("condition",{remaining:rest.length,hasChanges:!!e.system?.changes?.length,managed:!!e.flags?.[dataKey]?.expandedSpell?.engine32});
     if(mode==="update"){
       // A combined effect can also carry a permanent modifier. Preserve
       // the other statuses and their duration instead of deleting it.
       await updateDocumentSafely(e,{statuses:rest});
     }else if(mode==="delete"){
       await remove(e);
     }else{
       khuzoeLog.info("Khuzoe · Verifica l’effetto composto "+label(e.name)+".");
     }
   }
 });
}
async function dispel(input,token,options) {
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
   await policies.run("policy.dispel",{level:options.level,targetLevel:level,baseDC:options.baseDC},{
     "check.roll":async({dc})=>{
       const ability=input.item.actor.system?.attributes?.spellcasting;
       if(!ability)throw Error("Caratteristica magica assente");
       const rolls=await input.item.actor.rollAbilityCheck(abjurationCheck(input.item.actor,ability,dc),{},{create:true});
       const value=(Array.isArray(rolls)?rolls[0]:rolls)?.total;
       return Number.isFinite(value)?value:null;
     },
     "effect.removeGroup":async()=>{
       for(const effect of effects)if(!input.cancelled()&&current(actor,effect))await remove(effect);
     }
   });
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
const labels={str:"Forza",dex:"Destrezza",con:"Costituzione",int:"Intelligenza",wis:"Saggezza",cha:"Carisma",blinded:"Accecato",deafened:"Assordato",acid:"Acido",cold:"Freddo",lightning:"Fulmine",thunder:"Tuono",fire:"Fuoco"};
export function diceExpression({number,faces,bonus,minimum}){
  if(!Number.isSafeInteger(number)||number<0||!Number.isSafeInteger(bonus))throw Error("Livello o modificatore non disponibile");
  if(!number)return String(bonus);
  if(!Number.isSafeInteger(faces)||faces<1)throw Error("Dado non valido");
  return number+"d"+faces+(minimum?"min"+minimum:"")+(bonus===0?"":(bonus>0?"+":"")+bonus);
}

// Foundry owns permission checks, writes, dialogs and scheduling. Each invocation
// has private ports so overlapping casts cannot exchange a target or a result.
export async function runOperation(input,create,rollDirect,values={}){
 const {item,rule}=input, plan=standardPlan(rule), id=standardId(rule);
 const perTarget=plan.describe(id).on==="target.finish";
 const prepared={level:input.level??0,element:input.element??null,proficiency:item.actor?.system?.attributes?.prof??null,...values};
 let outcome;
 function merge(result){
   if(!result)return;
   outcome={...result,errors:[...(outcome?.errors??[]),...(result.errors??[])]};
 }
 async function run(token){
   const hp=token?.actor.system?.attributes?.hp;
   const facts={...prepared,maximum:input.instance?.damageRolls?.length?null:hp?.effectiveMax??hp?.max??null};
   const roll=async args=>{
     if(input.cancelled())return;
     if(rollDirect){merge(await rollDirect(input,args));return;}
     const res=await restoreGroup(token?{...input,targets:[token]}:input,diceExpression(args),args.type);
     if(!token)merge(res);
   };
   await plan.run(id,facts,{
     "class.level":({key})=>classLevel(item,key),
     "choice.pick":async({options,prompt,preferred})=>{
       if(options.includes(preferred))return preferred;
       const picked=await choose(item,prompt,options.map(k=>[k,labels[k]??k]));
       return input.cancelled()?null:picked;
     },
     "condition.clear":({statuses,all})=>cleanse(input,token,statuses,all),
     "effect.apply":async({recipients:_,...spec})=>{
       if(input.cancelled())return;
       const applied=t=>attachedEffect(t,input,{id:rule.id,edition:rule.edition,...spec},null,create);
       if(token)await applied(token);
       else merge(await perRecipient(input,applied,independent));
     },
     "effect.dispel":args=>dispel(input,token,args),
     "turn.restore":async({resource})=>{
       if(resource!=="action")throw Error("Risorsa non prevista");
       const service=combatService();
       if(service?.hasUsedAction?.(token.actor))await service.removeActionUsed(token.actor);
     },
     "roll.health":roll,"roll.saveDamage":roll
   });
 }
 if(perTarget){
   const interactive=plan.describe(id).ports.some(key=>["condition.clear","effect.dispel"].includes(key));
   return perRecipient(input,run,interactive?serial:independent);
 }
 await run();
 return outcome;
}

