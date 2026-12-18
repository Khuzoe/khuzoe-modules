import {mainReaction,reactionReady,offering,offerOnce} from "../runtime/variants.mjs";
import {isSpellFollowUp} from "../activity-keys.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {decide} from "../runtime/decision.mjs";
import {combat as combatService,listen as onCombat} from "../runtime/combat-provider.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {spellPools} from "../resource-transactions.mjs";
import {abjurationCheck} from "./traits.mjs";
import {runOperation} from "./operations.mjs";
import {adjustAppliedDamage,appliedDamageAmount} from "../damage-adjustment.mjs";
import {createEffect} from "../expanded-spells-2014.mjs";
import {standardRule} from "./standard.mjs";

const scope="khuzoe-automations",list=x=>Array.from(x?.values?.()??[]);
const handled=new WeakSet(),attempts=new WeakSet(),paying=new WeakSet();
const types=["acid","cold","fire","lightning","thunder"];
const tokenDoc=t=>t?.document??t;
const warn=e=>{console.warn("Khuzoe | Reazione",e);khuzoeLog.warn("Khuzoe · Verifica la reazione e lo slot sulla scheda.");};
let automatic=false,allowed=()=>true;
const localActor=a=>a?.isOwner&&(!game.user.isGM||!a.hasPlayerOwner||game.user.character?.uuid===a.uuid)&&reactionReady(a);

export function reactionOptions(actor,id,token){
 if(!localActor(actor)||paying.has(actor)||offering(actor)||combatService()?.hasUsedReaction?.(actor))return [];
 const entries=[];
 for(const item of list(actor.itemTypes?.spell??actor.items)){
   const rule=standardRule(item);
   if(rule?.id!==id||Number(rule.edition)!==2014||item.flags?.[scope]?.manualOnly)continue;
   const activity=mainReaction(item,id);
   if(!activity||!allowed(item,activity,rule))continue;
   for(const p of spellPools(actor,id==="counterspell"?3:1)){
     const slot=p.key==="pact"?"pact":"spell"+p.level;
     const title=actor.name+" · "+item.name+" · "+p.level+"°"+(slot==="pact"?" (patto)":"");
     entries.push({actor,token,item,activity,level:p.level,slot,title,rule});
   }
 }
 return entries;
}

function offer(label,entries){
 return decide({heading:label,entries,accept:"Usa lo slot scelto"});
}

export async function payReaction(entry,target,chain=[]){
 const {actor,slot,item,activity,token}=entry;
 if(!localActor(actor)||paying.has(actor)||token.actor!==actor||actor.items.get(item.id)!==item||
   mainReaction(item,entry.rule?.id)!==activity||!allowed(item,activity,entry.rule)||combatService()?.hasUsedReaction?.(actor))return;
 const before=actor.system.spells[slot]?.value;
 if(!(before>0))return;
 paying.add(actor);
 try{
   const workflow=await toolkit().utils.workflowUtils.completeActivityUse(activity,[target],{
     userId:game.user.id,fast:true,config:{spell:{slot}},dialog:{configure:false},options:{configureDialog:false,
      workflowOptions:{targetConfirmation:"none",isReaction:true,khuzoeReaction:true,khuzoeChain:[...chain,actor.uuid]}}});
   if(!workflow||workflow.aborted||workflow.workflowOptions?.khuzoeCountered)return;
   if(actor.system.spells[slot]?.value!==before-1)throw Error("Spesa dello slot non confermata");
   return workflow;
 }finally{paying.delete(actor);}
}
export async function counterSpell(w,choose=offer,pay=payReaction){
 const source=tokenDoc(w?.token),level=Number(w?.castData?.castLevel??w?.item?.system?.level);
 if(!source?.actor||w?.aborted||handled.has(w)||w.item?.type!=="spell"||!Number.isInteger(level)||level<0||level>9||
   isSpellFollowUp(w.item,w.activity,w.workflowOptions)||w.workflowOptions?.isOverTime||w.activity?.midiProperties?.automationOnly||
   w.activity?.flags?.[scope]?.saveOnly||w.activity?.flags?.[scope]?.payment)return;
 handled.add(w);
 const chain=Array.isArray(w.workflowOptions?.khuzoeChain)?w.workflowOptions.khuzoeChain:[];
 const seen=new Set([...chain,source.actor.uuid]),entries=[];
 for(const t of list(source.parent?.tokens)){
   if(!t.actor||seen.has(t.actor.uuid)||t.hidden&&!game.user.isGM)continue;
   seen.add(t.actor.uuid);entries.push(...reactionOptions(t.actor,"counterspell",t));
 }
 if(!entries.length)return;
 const e=await offerOnce(entries.map(v=>v.actor),async()=>{
   const selected=await choose("Interrompi "+w.item.name+"?",entries);
   if(entries.includes(selected)&&!w.aborted&&await pay(selected,source,chain))return selected;
 });
 if(!e||w.aborted)return;
 let success=e.level>=level;
 if(!success){
   const ability=e.actor.system?.attributes?.spellcasting;
   if(!ability)throw Error("Caratteristica magica assente");
   const result=await e.actor.rollAbilityCheck(abjurationCheck(e.actor,ability,10+level),{configure:false},{create:true});
   const roll=Array.isArray(result)?result[0]:result;
   success=Number(roll?.total)>=10+level;
 }
 if(!success||w.aborted)return;
 // A deliberately successful reaction consumes both slots. Do not invoke
 // Midi's cancel/undo path, which could refund the original spell.
 w.workflowOptions??={};
 w.workflowOptions.khuzoeCountered=true;
 w.aborted=true;
 khuzoeLog.info("Counterspell · Incantesimo interrotto.");
 return false;
}

// D&D5e stores a successful save as a fractional part, then truncates each
// resisted part before vulnerability and finally truncates the damage total.
const active=(part,key)=>part.active?.[key]||part.active?.all?.[key]||part.active?.type?.[key];
export function reductions(entry,actor){
 const result=new Map();
 if(!Array.isArray(entry?.damageDetail))return result;
 const before=appliedDamageAmount(entry),ignore=entry.calcDamageOptions?.ignore;
 if(!before||ignore===true||ignore?.resistance===true)return result;
 for(const type of types){
   const parts=entry.damageDetail.filter(p=>p.type===type);
   if(!parts.length||ignore?.resistance?.has?.(type)||parts.some(p=>active(p,"resistance")||active(p,"immunity"))||
      actor.system?.traits?.dr?.value?.has?.(type))continue;
   let reduction=0;
   for(const p of parts){
     const amount=Number(p.value);
     if(!(amount>0))continue;
     const factor=active(p,"vulnerability")?2:1;
     reduction+=amount-Math.trunc(amount/(2*factor))*factor;
   }
   if(!(reduction>0&&Number.isFinite(reduction)))continue;
   const after=appliedDamageAmount({damageDetail:[...entry.damageDetail,{type:"none",value:-reduction}]});
   if(before>after)result.set(type,before-after);
 }
 return result;
}
export async function absorb(token,{workflow:w,damageItem:d}={},choose=offer,pay=payReaction){
 const target=tokenDoc(token),actor=target?.actor;
 if(!actor||!w||w.aborted||!d||attempts.has(d)||w.workflowOptions?.khuzoeReaction||!localActor(actor))return;
 const damage=reductions(d,actor);
 if(!damage.size)return;
 const options=reactionOptions(actor,"absorb-elements",target);
 if(!options.length)return;
 attempts.add(d);
 const entries=options.flatMap(e=>Array.from(damage.keys(),element=>({...e,element,title:e.title+" · "+element})));
 const choice=await offerOnce([actor],async()=>{
   const e=await choose("Assorbire il danno su "+actor.name+"?",entries);
   if(entries.includes(e)&&!w.aborted)return {e,cast:await pay(e,target)};
 });
 if(!choice)return;
 const {e,cast}=choice;
 if(!cast||w.aborted)return;
 const amount=reductions(d,actor).get(e.element);
 if(amount)adjustAppliedDamage(d,-amount);
 return runOperation({item:e.item,targets:[target],instance:cast,rule:e.rule,element:e.element,level:e.level,
    cancelled:()=>!!cast.aborted},createEffect);
}
export function registerReactions(check){
 allowed=check;
 game.settings.register(scope,"offerReactions",{name:"Proponi Counterspell e Absorb Elements",scope:"client",config:true,
   hint:"Scelta facoltativa di 30 secondi per le reazioni locali con slot, anche nel vecchio formato. Puoi sempre agire a mano.",type:Boolean,
   default:false,onChange:v=>automatic=v===true});
 automatic=game.settings.get(scope,"offerReactions")===true;
 onCombat("midi-qol.prePreambleComplete",w=>{
   if(automatic&&allowed())return counterSpell(w).catch(warn);
 });
 onCombat("midi-qol.preTargetDamageApplication",(token,info)=>{
   if(automatic&&allowed())return absorb(token,info).catch(warn);
 });
}
