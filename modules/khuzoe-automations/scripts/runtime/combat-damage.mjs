import {legacyElements} from "../engine/talent-model.mjs";
import {mechanics} from "./mechanics.mjs";
import {reserveAid} from "./variants.mjs";
import {displayRow} from "./chat-report.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {signal} from "./combat-provider.mjs";
import {scope,escape,doc,values,toolkit} from "./provider.mjs";
import {historyFacts,ownReceipt} from "../composer/runtime.mjs";
import {commit} from "./combat-bridge.mjs";
import {predict,uniqueActors,factor,uuid} from "./combat-core.mjs";
const receipts=new Map();
const state=a=>({value:a.system.attributes.hp.value,temp:Number(a.system.attributes.hp.temp??0),tempmax:Number(a.system.attributes.hp.tempmax??0)});
const updates=hp=>Object.fromEntries(Object.entries(hp).map(([k,n])=>["system.attributes.hp."+k,n]));
export const damageParts=w=>w.damageRolls.map(roll=>{
 const type=roll.options?.type||w.defaultDamageType||"none";
 const properties=new Set(roll.options?.properties??[]);
 if(w.item?.type==="spell"||w.activity?.midiProperties?.magicDamage||w.item?.system?.properties?.has?.("mgc"))properties.add("mgc");
 return {value:roll.total,type,properties};
});
export function modifyDamageBy({damageItem:d,value,type="none",multiplier=1}){
 const delta=Number(value)*(typeof multiplier==="number"?multiplier:1)*(type==="healing"?-1:1);
 if(!Number.isFinite(delta))throw Error("Modificatore non valido");
 d.damageDetail.push({value:delta,type,active:{},properties:new Set()});
 if(d.before)predict(d,d.before,d.totalDamage+delta,d.temporary,d.maximum);
}
// DAE prepares idr.value as a Set. A transferred v14 effect without
// Midi can instead supply a single string. This is a source trait, never
// a resistance on the target. Preserve the exact damage types only.
function sourceIgnores(item,parts){
 const raw=item?.actor?.system?.traits?.idr?.value;
 const ids=typeof raw==="string"?[raw.trim()]:raw instanceof Set||Array.isArray(raw)?raw:[];
 const types=new Set(ids);
 // Legacy copies of Elemental Adept wrote IDR on the whole actor. The
 // talent hook supplies the chosen element for spells only.
 if(types.size){
   const actor=item.actor;
   const inherent=actor._source?.system?.traits?.idr?.value;
   const keep=new Set(typeof inherent==="string"?[inherent]:values(inherent));
   for(const e of values(actor.effects))if(!e.disabled&&!e.isSuppressed)
     for(const c of values(e.system?.changes))if(c.key==="system.traits.idr.value")keep.add(c.value);
   for(const f of values(actor.itemTypes?.feat??actor.items))if(f.system?.identifier==="elemental-adept")
     for(const old of legacyElements(f))if(!keep.has(old))types.delete(old);
 }
 const resistance=new Set();
 for(const {type} of parts)if(types.has(type)&&Object.hasOwn(globalThis.CONFIG?.DND5E?.damageTypes??{},type))resistance.add(type);
 return resistance.size?{resistance}:{};
}
export async function damageTarget(w,t,parts){
 const a=t.actor,hp=a.system?.attributes?.hp;
 if(!hp||!parts.length)return;
 parts=await mechanics.reduce("damage.parts",parts,a,w.damageRolls);
 const item=w.damageSource===undefined?w.item:w.damageSource;
 const opts={multiplier:factor(w,t),ignore:sourceIgnores(item,parts)};
 // Let native talent and subclass hooks inspect the source only during
 // calculation. Never send a document with a damage receipt or undo plan.
 let result;
 try{
   if(item)opts.item=item;
   result=a.calculateDamage(parts.map(p=>({...p,properties:new Set(p.properties??[])})),opts);
 }finally{delete opts.item;ownReceipt(opts);}
 if(!result)return;
 const old=state(a);
 const entry=predict({actorId:a.id,actorUuid:a.uuid,tokenId:t.id,tokenUuid:uuid(t),targetUuid:uuid(t),
   before:{...old,effectiveMax:hp.effectiveMax??hp.max},damageSelector:"combinedDamage",rawDamageDetail:parts.map(p=>({...p})),
   damageDetail:Array.from(result),calcDamageOptions:opts,damageDetails:{combinedDamage:result},saved:w.saves.has(t),
   isHit:true,wasHit:true,temporary:result.temp,maximum:result.tempMax},hp,result.amount,result.temp,result.tempMax);
 if(await signal("preTargetDamageApplication",t,{workflow:w,damageItem:entry,damageDetail:entry.damageDetail})===false||w.aborted)return;
 const next={value:entry.newHP,temp:entry.newTempHP,tempmax:old.tempmax-result.tempMax};
 const patch=updates(next);
 if(Hooks.call("dnd5e.preApplyDamage",a,entry.totalDamage,patch,opts)===false)return;
 if(Hooks.call("modifyTokenAttribute",{attribute:"attributes.hp",value:entry.totalDamage,isDelta:false,isBar:true},patch)===false)return;
 if(Object.keys(next).some(k=>next[k]!==old[k])){
   const plain=!result.tempMax&&!result.temp&&entry.totalDamage>0;
   const facts=historyFacts(a,item,w.initialHeal?.activity??w.activity?.id??w.activity?._id,entry,w.initialHeal?.follow??!!w.workflowOptions?.khuzoeFollowUp,!w.initialHeal&&!!w.workflowOptions?.khuzoeInternalActivity);
   const after=await commit(a,patch,old,w.itemCardId,false,plain?entry.totalDamage:null,facts);
   if(after?.ticket)entry.historyTicket=after.ticket;
   if(!after||after==="gmBlocked")throw Error("Modifica PF non confermata");
   if(after.before){
     Object.assign(entry.before,after.before);
     entry.oldHP=after.before.value;entry.oldTempHP=after.before.temp;
   }
   entry.newHP=after.value;entry.newTempHP=after.temp;
   entry.hpDamage=entry.oldHP-after.value;entry.tempDamage=entry.oldTempHP-after.temp;
   entry.appliedDamage=entry.hpDamage+entry.tempDamage;
   Hooks.callAll("dnd5e.applyDamage",a,entry.totalDamage,opts);
 }
 entry.applied=true;
 w.damageList.push(entry);
 return entry;
}
export async function applyDamage(w,parts=damageParts(w)){
 if(w.activity?.type==="heal"&&reserveAid(w))return;
 const ts=uniqueActors(w.activity?.type==="attack"?w.hitTargets:w.targets);
 for(const t of ts){
   if(w.aborted)return;
   if(w.checkedSaves&&!w.saves.has(t)&&!w.failedSaves.has(t))continue;
   try{await damageTarget(w,t,parts);}
   catch(error){w.errors.push(error.message);khuzoeLog.warn("Khuzoe · "+t.name+" · "+error.message);}
   finally{
     // Direct damage has no RollComplete. Also release a reservation when
     // a pre-apply hook vetoed the hit or the HP commit failed.
     await mechanics.settle("damage.settle",w);
   }
 }
}
export async function summary(w){
 if(w.quiet)return;
 const rows=[],changes=new Map(),entries=[];
 // Match the first damage entry for each actor, including repeated targets.
 const damageByActor=new Map();
 for(const damage of w.damageList??[]){
   const id=damage.actorUuid;
   if(!damageByActor.has(id))damageByActor.set(id,damage);
 }
 for(const t of uniqueActors(w.targets)){
   const a=t.actor,e=damageByActor.get(a.uuid);
   const detail=[];
   if(w.attackRoll)detail.push(w.hitTargets.has(t)?w.isCritical?"Critico":"Colpito":"Mancato");
   if(w.saves.has(t)||w.failedSaves.has(t))detail.push(w.saves.has(t)?"TS riuscito":"TS fallito");
   if(e){
     if(a.isOwner){
       detail.push("PF "+e.oldHP+" → "+e.newHP);
       if(e.oldTempHP!==e.newTempHP)detail.push("temporanei "+e.oldTempHP+" → "+e.newTempHP);
     }else detail.push("Variazione PF "+(-e.appliedDamage));
     if(e.oldHP!==e.newHP||e.oldTempHP!==e.newTempHP||e.maximum)
       changes.set(entries.length,{a,ticket:e.historyTicket,view:{applied:true},old:{value:e.oldHP,temp:e.oldTempHP,tempmax:e.before.tempmax},
         current:{value:e.newHP,temp:e.newTempHP,tempmax:e.before.tempmax-e.maximum}});
   }
   if(detail.length)entries.push(displayRow(t,w,e));
   if(detail.length)rows.push("<p><b>"+escape(t.name??a.name)+"</b> · "+detail.join(" · ")+"</p>");
 }
 if(!rows.length)return;
 const html='<section class="khuzoe-combat"><strong>'+escape(w.item?.name??"Khuzoe")+"</strong>"+rows.join("")+"</section>";
 const ids=[...new Set([...values(game.users).filter(u=>u.isGM).map(u=>u.id),game.user.id])];

 const ref=foundry.utils.randomID();
 const receipt={changes,busy:false};
 if(changes.size)receipts.set(ref,receipt);
 if(receipts.size>100){
   const key=receipts.keys().next().value, expired=receipts.get(key);
   receipts.delete(key);
   if(expired.id)Hooks.callAll(scope+".receiptState",expired.id);
 }
 const message=await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:w.actor,token:doc(w.token)}),
   content:html,whisper:ids,flags:{[scope]:{receipt:ref,combatReport:{version:1,source:w.itemCardId??null,title:w.item?.name??"Khuzoe",entries}}}});
 if(!message){receipts.delete(ref);return;}
 receipt.id=message.id;
 w.receiptId=message.id;
}
function receiptOf(message){
 const r=receipts.get(message?.flags?.[scope]?.receipt);
 return message?.author?.id===game.user.id&&(!r?.id||r.id===message.id)?r:null;
}
async function changeReceipt(message, index, undo) {
 const receipt=receiptOf(message);
 if(!receipt||receipt.busy||!message.isContentVisible)return false;
 const selected=receipt.changes.get(index);
 const changes=index==null ? [...receipt.changes.values()].filter(e=>e.view.applied===undo)
   : selected?.view.applied===undo ? [selected] : [];
 if(!changes.length)return false;
 receipt.busy=true;
 const notify=()=>Hooks.callAll(scope+".receiptState",message.id);
 let count=0;
 try{
   notify();
   for(const entry of changes){
     try{
       const [value,expected]=undo?[entry.old,entry.current]:[entry.current,entry.old];
       const result=await commit(entry.a,updates(value),expected,message.id,undo,null,entry.ticket?{ticket:entry.ticket}:null);
       if(result&&result!=="gmBlocked"){
         entry.view.applied=!undo;
         count++;
       }
     }catch(e){khuzoeLog.warn("Khuzoe · "+e.message);}
   }
   return count===changes.length;
 }finally{receipt.busy=false;notify();}
}
export async function revert(m){
 return changeReceipt(m,null,true);
}
// A button can outlive the 100 live receipts. Keep the last applied
// state separately, without retaining actor references in historic cards.
function controlsFor(message,index,view) {
 return {
   get busy(){
     const receipt=receiptOf(message);
     return !receipt || receipt.busy || !message.isContentVisible || !receipt.changes.has(index);
   },
   get applied(){return view.applied;},
   undo:()=>changeReceipt(message,index,true),
   apply:()=>changeReceipt(message,index,false)
 };
}
function receiptPanel(message) {
 const receipt=receiptOf(message);
 if(!receipt||!message.isContentVisible)return ()=>undefined;
 return index=>{
   const entry=receipt.changes.get(index);
   if(entry)return controlsFor(message,index,entry.view);
 };
}
export function installReceipts(){
 // Synchronous, local to the rendering client. The old hook still serves older HUDs.
 Hooks.on(scope+".receiptPanel",(message,receive)=>receive(receiptPanel(message)));
 Hooks.on(scope+".receiptControls",(message,index,receive)=>receive(receiptPanel(message)(index)));
 Hooks.on("deleteChatMessage",m=>{if(receiptOf(m))receipts.delete(m.flags[scope].receipt);});
 Hooks.on("renderChatMessageHTML",(m,root)=>{
   const receipt=receiptOf(m);
   if(!receipt || !m.isContentVisible)return;
   const el=root.querySelector(".khuzoe-combat");
   if(!el||el.dataset?.khhudControls||el.querySelector("button"))return;
   if(![...receipt.changes.values()].some(e=>e.view.applied))return;
   const button=document.createElement("button");
   button.type="button";button.textContent="Ripristina PF";button.disabled=receipt.busy;
   button.onclick=async()=>{
     button.disabled=true;
     if(await revert(m))button.textContent="PF ripristinati";
     else button.disabled=false;
   };
   el.append(button);
 });
}
export async function applyEffects(w){
 if(reserveAid(w))return;
 const effects=values(w.activity?.applicableEffects);
 if(!effects.length||w.workflowOptions?.khuzoeInternalActivity)return;
 const tokens=w.activity.type==="attack"?w.hitTargets:w.activity.save?w.failedSaves:w.targets;
 const parent=toolkit().utils.effectUtils.getConcentrationEffect(w.actor,w.item);
 const targets=uniqueActors(tokens);
 const attack=w.activity.type==="attack";
 const complete=(w.targets?.size??w.targets?.length)>0&&(!attack||!!w.attackRoll&&w.hitTargets!=null&&!w.reactionUnconfirmed)&&
   (attack||!w.activity.save||w.savesResolved===true);
 const confirmed=new Set();
 if(complete)for(const e of effects){
   if(e.id&&!e.transfer&&!e.disabled&&!e.isSuppressed)confirmed.add(e.id);
 }
 for(const t of targets)for(const effect of effects){
   if(effect.transfer||effect.disabled||effect.isSuppressed)continue;
   const data=effect.toObject();delete data._id;
   data.origin=w.item.uuid;data.transfer=false;
   if(data.flags?.[scope]?.npcRule&&data.showIcon!==0)data.showIcon=2;
   const [created]=await toolkit().utils.effectUtils.createEffects(t.actor,[data]);
   if(!created||created.disabled||created.isSuppressed)confirmed.delete(effect.id);
   if(parent&&created)await toolkit().utils.documentUtils.makeDependent(parent,[created]);
 }
 // A confirmed miss or successful save also settles the effect. Unknown
 // results, partial saves and missing recipients leave the manual tray intact.
 return [...confirmed];
}
