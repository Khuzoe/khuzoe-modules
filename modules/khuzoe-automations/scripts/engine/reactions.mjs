import {plans as reactionPlans} from "../blocks/reactions.mjs";
import {plans as combatPlans} from "../blocks/combat.mjs";
import {mainReaction,offering,offerOnce} from "../runtime/variants.mjs";
import {response} from "../blocks/response-events.mjs";
import {isSpellFollowUp} from "../activity-keys.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {castFracture,fracture} from "../mf-gear-resources.mjs";
import {combat as combatService,listen as onCombat,nativeCombat} from "../runtime/combat-provider.mjs";
import {toolkit} from "../runtime/provider.mjs";
import {reactionOwner as owner} from "../runtime/reaction-owner.mjs";
import {within} from "../mf-gear-passive.mjs";
import {decide} from "../runtime/decision.mjs";
import {spellPools} from "../resource-transactions.mjs";
import {abjurationCheck} from "./traits.mjs";
import {runOperation} from "./operations.mjs";
import {adjustAppliedDamage} from "../damage-adjustment.mjs";
import {createEffect} from "../expanded-spells-2014.mjs";
import {standardRule} from "./standard.mjs";

const scope="khuzoe-automations",list=x=>Array.from(x?.values?.()??[]);
const handled=new WeakSet(),attempts=new WeakSet(),paying=new WeakSet();
import {plans as damagePlans,elements as types} from "../blocks/damage.mjs";
const tokenDoc=t=>t?.document??t;
const warn=e=>{console.warn("Khuzoe | Reazione",e);khuzoeLog.warn("Khuzoe · Verifica la reazione e lo slot sulla scheda.");};
let automatic=false,allowed=()=>true;
function reactionReady(actor){
 if(!actor)return false;
 const hp=Number(actor.system?.attributes?.hp?.value??1);
 return response("ready",{hp:Number.isFinite(hp)?hp:0,statuses:list(actor.statuses),spent:!!combatService()?.hasUsedReaction?.(actor)});
}
const localActor=a=>a?.isOwner&&(!game.user.isGM||!a.hasPlayerOwner||game.user.character?.uuid===a.uuid)&&reactionReady(a);

function payment(source,requested,item,level,{rule,available=0,grant}){
 if(!source||!Number.isFinite(level)||!Number.isFinite(available))return false;
 return response("payment",{requested,actual:rule?.id??item?.system?.identifier??null,
   manual:!!item?.flags?.[scope]?.manualOnly,edition:Number(rule?.edition)||0,requiredEdition:source.edition,
   minimum:source.minimum,level,available,grant:!!grant,granted:source.grant,grantLevel:grant?.level??null});
}

// Use the same slot and free-grant policy for the remote preflight. The
// receiving owner alone validates local bindings, runs the prompt and pays.
function availableReactions(actor,id,token,remote=false){
 const source=response("source",{id});
 if(!source)return [];
 const entries=[];
 const free=source.grant&&fracture(actor,id);
 if(free&&payment(source,id,free.item,free.grant.level,free)){
   entries.push({actor,token,...free,level:free.grant.level,free:true,title:actor.name+" · Counterspell · Frattura Arcana (gratis)"});
 }
 const pools=spellPools(actor,source.minimum);
 if(!pools.length)return entries;
 for(const item of list(actor.itemTypes?.spell??actor.items)){
   if(item.type!=="spell"||item.system?.identifier!==id)continue;
   const rule=standardRule(item);
   if(!rule)continue;
   const activity=remote?null:mainReaction(item,id);
   if(!remote&&(!activity||!allowed(item,activity,rule)))continue;
   for(const p of pools){
     if(!payment(source,id,item,p.level,{rule,available:p.available}))continue;
     const slot=p.key==="pact"?"pact":"spell"+p.level;
     const title=actor.name+" · "+item.name+" · "+p.level+"°"+(slot==="pact"?" (patto)":"");
     if(!entries.some(e=>e.slot===slot))entries.push({actor,token,item,activity,level:p.level,slot,title,rule});
   }
 }
 return entries;
}

export function reactionOptions(actor,id,token){
 if(!localActor(actor)||paying.has(actor)||offering(actor))return [];
 return availableReactions(actor,id,token);
}

async function offer(label,entries,workflow){
 const {offer:prompt}=await import("../mf-offer.mjs");
 return prompt(workflow,undefined,{heading:label,entries,accept:"Usa reazione"});
}

export async function payReaction(entry,target,chain=[]){
 const {actor,slot,item,activity,token}=entry;
 if(!localActor(actor)||paying.has(actor)||token.actor!==actor||!payable(entry))return;
 if(entry.free){
   paying.add(actor);
   try{return await castFracture(actor,"counterspell",[target],chain);}
   finally{paying.delete(actor);}
 }
 const before=actor.system.spells[slot]?.value;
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
async function counterCheck(e,level){
 return combatPlans.run("combat.counter",{slot:Number(e.level),level:Number(level)},{
   "check.roll":async({dc})=>{
     const ability=e.actor.system?.attributes?.spellcasting;
     if(!ability)throw Error("Caratteristica magica assente");
     const result=await e.actor.rollAbilityCheck(abjurationCheck(e.actor,ability,dc),{configure:false},{create:true});
     const n=Number((Array.isArray(result)?result[0]:result)?.total);
     return Number.isFinite(n)?n:null;
   }
 });
}
function canCounter(t,source){
 const scene=globalThis.canvas?.scene;
 if(!scene||source?.parent!==scene||scene.tokens.get(source.id)!==source||!t?.actor||scene.tokens.get(t.id)!==t||!source.actor)return false;
 return reactionPlans.runSync("reaction.candidate",{opposed:t.disposition*source.disposition<0},{
   "range.check":({feet})=>!!within(t,source,feet),
   "visibility.check":()=>combatService()?.canSee?.(t.object??t,source.object??source)!==false
 });
}
async function claim(selected,validate,reserve,pay){
 return reactionPlans.run("reaction.claim",{selected,remote:true},{
   "reaction.validate":()=>!!validate(),"reaction.claim":async()=>!!await reserve(),"reaction.pay":async()=>!!await pay()
 });
}
export async function receiveCounter(a,p,sender,choose=decide,pay=payReaction){
 const pass={pass:true},scene=globalThis.canvas?.scene;
 if(!automatic||!allowed()||p.signal?.aborted||!scene||scene.id!==p.sceneId||!sender?.active||
    !Array.isArray(p.chain)||p.chain.length>12||p.chain.some(v=>typeof v!=="string"||v.length>150)||
    !Number.isInteger(p.level))return pass;
 const source=scene.tokens.get(p.source),target=scene.tokens.get(p.token);
 const item=source?.actor?.items?.get(p.item);
 const valid=()=>automatic&&allowed()&&!p.signal?.aborted&&sender.active&&localActor(a)&&scene===canvas.scene&&
   scene.tokens.get(p.token)===target&&target?.actor===a&&scene.tokens.get(p.source)===source&&
   !!item&&source.actor.items.get(p.item)===item&&Number.isFinite(Number(item.system?.level))&&
   response("cast",{spell:item.type==="spell",base:Number(item.system.level),castLevel:p.level,alreadyReacted:p.chain.includes(a.uuid)})&&
   (sender.isGM||!target.hidden&&source.actor.testUserPermission(sender,"OWNER"))&&
   (game.user.isGM||!source.hidden)&&canCounter(target,source);
 if(!valid())return pass;
 const entries=reactionOptions(a,"counterspell",target);
 if(!entries.length)return pass;
 return await offerOnce([a],async()=>{
   const e=await choose({heading:"Interrompi "+item.name+"?",text:"Lancio di "+source.name,entries,accept:"Usa reazione",signal:p.signal});
   const result=await claim(entries.includes(e),()=>valid()&&payable(e),()=>p.claim(),()=>pay(e,source,p.chain));
   if(!result?.paid)return pass;
   return {countered:await counterCheck(e,p.level)};
 })??pass;
}
function payable(e){
 // A sheet edit can replace the activity or change a pact slot's level
 // without changing its key while the decision window is open.
 if(!e?.item||!reactionReady(e.actor))return false;
 const id=e.free?e.item.system?.identifier:e.rule?.id;
 return !!id&&availableReactions(e.actor,id,e.token).some(current=>
   current.item===e.item&&current.activity===e.activity&&current.slot===e.slot&&current.level===e.level&&!!current.free===!!e.free);
}
async function localCounter(w,entries){
 const {windowFor}=await import("../mf-offer.mjs");
 const heading="Interrompi "+w.item.name+"?";
 // An explicit decline gives other owners a chance. Advancing the roll
 // discards this whole interruption window, including subsequent owners.
 return windowFor(w,game.user.id,heading,async({signal})=>({
   selected:await decide({heading,entries,accept:"Usa reazione",signal})
 }));
}
export async function counterSpell(w,choose=offer,pay=payReaction,local=true){
 const source=tokenDoc(w?.token),level=Number(w?.castData?.castLevel??w?.item?.system?.level);
 if(!source?.actor||!w.item||!reactionPlans.runSync("reaction.spell",{
   aborted:!!w.aborted,done:!!w.done,duplicate:handled.has(w),spell:w.item.type==="spell",level:Number.isInteger(level)?level:null,
   follow:!!isSpellFollowUp(w.item,w.activity,w.workflowOptions),overtime:!!w.workflowOptions?.isOverTime,
   automatic:!!w.activity?.midiProperties?.automationOnly,saveOnly:!!w.activity?.flags?.[scope]?.saveOnly,payment:!!w.activity?.flags?.[scope]?.payment
 }))return;
 handled.add(w);
 const chain=Array.isArray(w.workflowOptions?.khuzoeChain)?w.workflowOptions.khuzoeChain:[];
 const seen=new Set([...chain,source.actor.uuid]),entries=[],remote=[];
 const native=choose===offer&&nativeCombat()&&source.parent===globalThis.canvas?.scene;
 for(const t of list(source.parent?.tokens)){
   if(!t.actor||t.hidden&&!game.user.isGM)continue;
   const duplicate=seen.has(t.actor.uuid);
   if(!response("counterWindow",{duplicate,delegated:!native,eligible:native&&!duplicate&&canCounter(t,source),available:true}))continue;
   seen.add(t.actor.uuid);
   const user=native&&owner(t.actor);
   if(native&&!user)continue;
   if(user&&user!==game.user.id){
     if(reactionReady(t.actor)&&availableReactions(t.actor,"counterspell",t,true).length)
        remote.push({t,user});
   }else if(local)entries.push(...reactionOptions(t.actor,"counterspell",t));
 }
 let selectedEntry,interrupted=false;
 await reactionPlans.run("reaction.interrupt",{local:!!entries.length,remote:!!remote.length,level},{
  "reaction.local":async()=>{
   let attempted=false;
   const e=await offerOnce(entries.map(v=>v.actor),async()=>{
     const decision=native?await localCounter(w,entries):{selected:await choose("Interrompi "+w.item.name+"?",entries,w)};
     if(!decision)return null;
     const selected=decision.selected;
     if(entries.includes(selected)&&response("counterWindow",{aborted:!!w.aborted,done:!!w.done,delegated:!native,
       eligible:native&&!w.aborted&&!w.done&&canCounter(selected.token,source),
       available:native&&!w.aborted&&!w.done&&automatic&&!!allowed()&&payable(selected)})){
       attempted=true;
       if(await pay(selected,source,chain))return selected;
     }
   });
   selectedEntry=e;
   return {closed:e===null||!!w.aborted||!!w.done,attempted,paid:!!e,slot:e?Number(e.level):null};
  },
  "program.run":({input})=>counterCheck(selectedEntry,input.level),
  "reaction.remote":async()=>{
   const {offerCounter}=await import("../mf-offer.mjs");
   for(const {t,user} of remote){
     if(w.aborted||w.done)return;
     const valid=()=>allowed()&&source.parent===globalThis.canvas?.scene&&source.parent.tokens.get(t.id)===t&&
       source.parent.tokens.get(source.id)===source&&canCounter(t,source)&&owner(t.actor)===user&&
       reactionReady(t.actor);
     if(!valid())continue;
     const response=await offerCounter(w,user,{actorUuid:t.actor.uuid,token:t.id,sceneId:source.parent.id,source:source.id,item:w.item.id,level,chain},valid);
     if(response?.pass===true)continue;
     return {countered:response?.countered===true};
   }
  },
  "workflow.stop":()=>{interrupted=true;}
 });
 if(!interrupted||w.aborted)return;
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
 const ignore=entry.calcDamageOptions?.ignore;
 if(ignore===true||ignore?.resistance===true)return result;
 const parts=entry.damageDetail.map(p=>({type:p.type??null,value:Number(p.value??0),
   resistant:!!active(p,"resistance"),immune:!!active(p,"immunity"),vulnerable:!!active(p,"vulnerability")}));
 if(!parts.every(p=>Number.isFinite(p.value)))return result;
 const reductions=damagePlans.runSync("damage.resist",{parts,
   ignore:types.filter(type=>ignore?.resistance?.has?.(type)||actor.system?.traits?.dr?.value?.has?.(type))});
 for(const type of types)if(reductions[type]>0)result.set(type,reductions[type]);
 return result;
}
const absorbEntries=(actor,target,elements)=>reactionOptions(actor,"absorb-elements",target).flatMap(e=>
 elements.map(element=>({...e,element,title:e.title+" · "+element})));
async function applyAbsorb(e,target,cast){
 return runOperation({item:e.item,targets:[target],instance:cast,rule:e.rule,element:e.element,level:e.level,
    cancelled:()=>!!cast.aborted},createEffect);
}
// Only the owner works with real activities and resources. No serialized
// activity, formula, damage amount or arbitrary target crosses the socket.
export async function receiveAbsorb(a,p,sender,choose=decide,pay=payReaction){
 const scene=globalThis.canvas?.scene;
 if(!scene||scene.id!==p.sceneId||!Array.isArray(p.elements)||!p.elements.length||p.elements.length>types.length||
    p.elements.some(t=>!types.includes(t))||new Set(p.elements).size!==p.elements.length)return null;
 const t=scene.tokens.get(p.token),source=scene.tokens.get(p.source);
 const valid=()=>automatic&&allowed()&&sender?.active&&!p.signal?.aborted&&localActor(a)&&scene===canvas.scene&&
   scene.tokens.get(p.token)===t&&t?.actor===a&&
   (sender.isGM||!t.hidden&&source&&source===scene.tokens.get(p.source)&&!source.hidden&&
     (!sender.viewedScene||sender.viewedScene===scene.id)&&source.actor?.testUserPermission?.(sender,"OWNER"));
 if(!valid())return null;
 const eligible=type=>response("element",{resistant:!!a.system?.traits?.dr?.value?.has?.(type),immune:!!a.system?.traits?.di?.value?.has?.(type)});
 const entries=absorbEntries(a,t,p.elements.filter(eligible));
 if(!entries.length)return null;
 return offerOnce([a],async()=>{
   const e=await choose({heading:"Assorbire il danno su "+a.name+"?",text:"Richiesta di "+sender.name,entries,accept:"Usa reazione",signal:p.signal});
   const ready=()=>valid()&&payable(e)&&eligible(e.element);
   let cast;
   const result=await claim(entries.includes(e),ready,()=>p.claim(),async()=>cast=await pay(e,t));
   if(!result?.paid)return null;
   if(!cast||cast.aborted)return null;
   try{await applyAbsorb(e,t,cast);}catch(error){warn(error);}
   return {element:e.element};
 });
}
async function requestAbsorb(w,d,actor,target,damage,user){
 const scene=target.parent,source=tokenDoc(w.token);
 if(!user||user===game.user.id||!scene||scene!==globalThis.canvas?.scene||target.hidden&&!game.user.isGM||
    !availableReactions(actor,"absorb-elements",target,true).length)return;
 const valid=()=>{
   if(!allowed()||scene!==globalThis.canvas?.scene||target.actor!==actor||scene.tokens.get(target.id)!==target||
      !reactionReady(actor)||owner(actor)!==user)return false;
   const current=reductions(d,actor);
   return current.size===damage.size&&Array.from(damage).every(([k,n])=>current.get(k)===n);
 };
 if(!valid())return;
 attempts.add(d);
 const {offerAbsorb}=await import("../mf-offer.mjs");
 const response=await offerAbsorb(w,user,{actorUuid:actor.uuid,sceneId:scene.id,token:target.id,
   source:source?.id,elements:Array.from(damage.keys())},valid);
 // The actor can already have acquired the new resistance when the socket
 // returns. The first hit was calculated before that effect was installed.
 const amount=damage.get(response?.element);
 if(amount&&!w.aborted&&!w.done)adjustAppliedDamage(d,-amount);
}
export async function absorb(token,{workflow:w,damageItem:d}={},choose=offer,pay=payReaction,local=true){
 const target=tokenDoc(token),actor=target?.actor;
 if(!actor||!w||!d||!reactionPlans.runSync("reaction.element",{aborted:!!w.aborted,done:!!w.done,duplicate:attempts.has(d),
   reaction:!!w.workflowOptions?.khuzoeReaction,transfer:!!w.workflowOptions?.khuzoeDamageTransfer,
   unreducible:!!w.workflowOptions?.khuzoeUnreducible,ready:!!reactionReady(actor)}))return;
 const damage=reductions(d,actor);
 if(!damage.size)return;
 const native=choose===offer&&nativeCombat();
 if(native){
   const user=owner(actor);
   if(!user)return;
   if(user&&user!==game.user.id)return requestAbsorb(w,d,actor,target,damage,user);
 }
 if(!local||!localActor(actor))return;
 const entries=absorbEntries(actor,target,Array.from(damage.keys()));
 if(!entries.length)return;
 attempts.add(d);
 const choice=await offerOnce([actor],async()=>{
   const e=await choose("Assorbire il danno su "+actor.name+"?",entries,w);
   if(entries.includes(e)&&!w.aborted&&!w.done&&(!native||automatic&&allowed()&&payable(e)&&
      target.actor===actor&&target.parent===globalThis.canvas?.scene&&target.parent?.tokens?.get(target.id)===target)&&
      reductions(d,actor).get(e.element)===damage.get(e.element))return {e,cast:await pay(e,target)};
 });
 if(!choice)return;
 const {e,cast}=choice;
 if(!cast||w.aborted)return;
 const amount=damage.get(e.element);
 if(amount)adjustAppliedDamage(d,-amount);
 return applyAbsorb(e,target,cast);
}
export function registerReactions(check){
 allowed=check;
 game.settings.register(scope,"offerReactions",{name:"Proponi Counterspell e Absorb Elements",scope:"client",config:true,
   hint:"Ricevi le proposte per i tuoi personaggi anche quando tira un altro utente con il motore Khuzoe. Se chi tira prosegue, la proposta si chiude senza spendere risorse.",type:Boolean,
   default:nativeCombat(),onChange:v=>automatic=v===true});
 automatic=game.settings.get(scope,"offerReactions")===true;
 onCombat("midi-qol.prePreambleComplete",w=>{
   if((automatic||nativeCombat())&&allowed())return counterSpell(w,offer,payReaction,automatic).catch(warn);
 });
 onCombat("midi-qol.preTargetDamageApplication",(token,info)=>{
   if((automatic||nativeCombat())&&allowed())return absorb(token,info,offer,payReaction,automatic).catch(warn);
 });
}
