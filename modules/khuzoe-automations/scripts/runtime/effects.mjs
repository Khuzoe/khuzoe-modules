import {passiveChange} from "./compatibility.mjs";
import {prepareSkills,prepareTraits,preparedChange} from "./prepared-stats.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {customFlag,bindHold,holdTemplate} from "./combat-flags.mjs";
import {scope,values,primary,gm} from "./provider.mjs";
import {nativeCombat,combat} from "./combat-provider.mjs";
import {serialize} from "./combat-core.mjs";
import {passiveTriggers,readyPassive,policy,replaces,mappedChanges,rollEvents,hpEvents,turnDue} from "./effect-policy.mjs";

let enabled=false;
const bySource=new Map(),origins=new Map(),pending=new Map(),seen=new Set();
const counts={disabled:0,removed:0,replaced:0,errors:0};
export const nativeEffects=()=>enabled;
export const effectStatus=()=>enabled?{source:"khuzoe",...counts,indexed:origins.size,pending:pending.size}:{source:globalThis.game?.modules?.get?.("dae")?.active?"dae":"off"};
const responsible=()=>primary()||!gm();
const active=e=>!!e&&!e.disabled&&!e.isSuppressed&&!e.duration?.expired&&!e.transfer;
const present=e=>e?.parent?.effects?.get(e.id)===e;
const report=error=>{
 counts.errors++;
 console.error("Khuzoe | Effetti",error);
 khuzoeLog.warn("Khuzoe · Verifica gli effetti. "+error.message);
};
function sourceOf(e){
 const origin=e.origin;
 if(!origin)return e.parent?.uuid;
 const actor=origin.split(".Item.")[0];
 if(actor.startsWith("Actor.")||actor.includes(".Token.")&&actor.includes(".Actor."))return actor;
 try{return fromUuidSync(origin)?.actor?.uuid??e.parent?.uuid;}catch{return e.parent?.uuid;}
}
function detach(e){
 const old=origins.get(e.uuid);
 if(!old)return;
 const list=bySource.get(old);
 list?.delete(e.uuid);
 if(!list?.size)bySource.delete(old);
 origins.delete(e.uuid);
}
function index(e){
 if(e.parent?.documentName!=="Actor")return;
 detach(e);
 if(!active(e)||!policy(e)?.until.some(k=>k==="sourceStart"||k==="sourceEnd"))return;
 const key=sourceOf(e);
 if(!key)return;
 if(!bySource.has(key))bySource.set(key,new Map());
 bySource.get(key).set(e.uuid,e);
 origins.set(e.uuid,key);
}
function release(e,reason){
 if(!present(e))return Promise.resolve();
 if(pending.has(e.uuid))return pending.get(e.uuid);
 const task=serialize("expire:"+e.parent.uuid,async()=>{
   if(!present(e)||e.transfer||e.disabled&&reason!=="expired")return;
   if(e.isOwner)await e.delete({khuzoeExpiry:reason});
   else{
     const ok=await combat().socket().executeAsGM("removeEffects",{actorUuid:e.parent.uuid,effects:[e.id]});
     if(ok!=="gmBlocked"&&ok!==true)throw Error("Rimozione da verificare");
     if(ok==="gmBlocked")return;
   }
   counts.removed++;if(reason==="replace")counts.replaced++;
 }).catch(error=>{if(present(e))report(error);}).finally(()=>pending.delete(e.uuid));
 pending.set(e.uuid,task);
 return task;
}
// Build the index only when someone uses this actor. Equipped/attuned state
// is evaluated live at capture and again before committing the change.
const passiveIndex=new WeakMap();
function invalidate(doc){
 const item=doc?.documentName==="Item"?doc:doc?.parent;
 if(item?.documentName==="Item"&&item.parent)passiveIndex.delete(item.parent);
}
function forActor(a){
 let saved=passiveIndex.get(a);
 if(saved&&saved.items===a.items&&saved.size===a.items.size)return saved.byEvent;
 const byEvent=new Map();
 for(const item of a.items.values())for(const e of item.effects?.values?.()??[]){
   for(const event of passiveTriggers(e)){
     if(!byEvent.has(event))byEvent.set(event,[]);
     byEvent.get(event).push(e);
   }
 }
 passiveIndex.set(a,{items:a.items,size:a.items.size,byEvent});return byEvent;
}
function collectPassives(a,events,out){
 if(!a?.items?.size)return;
 const table=forActor(a);
 for(const event of events)for(const e of table.get(event)??[]){
   if(readyPassive(a,e,event))out.push({passive:e,actor:a,event,stamp:e._stats?.modifiedTime??null});
 }
}
function pause({passive:e,actor:a,event,stamp}){
 const valid=()=>readyPassive(a,e,event)&&(e._stats?.modifiedTime??null)===stamp;
 if(!valid()||pending.has(e.uuid))return;
 const local=e.isOwner;
 const task=serialize("passive:"+e.uuid,async()=>{
   if(!valid())return;
   if(local)await e.update({disabled:true},{khuzoePassive:event});
   else{
     const ok=await combat().socket().executeAsGM("disablePassive",{actorUuid:a.uuid,
       itemId:e.parent.id,effectId:e.id,event,stamp});
     if(ok==="gmBlocked")return;
     if(ok!==true)throw Error("Disattivazione da verificare");
   }
   counts.disabled++;
 }).catch(report).finally(()=>pending.delete(e.uuid));
 pending.set(e.uuid,task);
 // Do not block damage while the GM reviews a cross-owner attack.
 if(local)return task;
}
// Capture before a roll. The resulting reaction or buff is not part of this roll.
export function capture(a,...events){
 if(!enabled||!events.length||!a)return [];
 const list=values(a.effects).filter(e=>active(e)&&policy(e)?.until.some(k=>events.includes(k)));
 collectPassives(a,events,list);
 return list;
}
export async function consume(list,reason="roll"){
 if(!enabled||!list?.length)return;
 const jobs=[];
 for(const e of new Set(list)){
   if(e?.passive){const task=pause(e);if(task)jobs.push(task);}
   else if(present(e)&&active(e))jobs.push(release(e,reason));
 }
 await Promise.all(jobs);
}
export function captureRoll(a,kind){return enabled?capture(a,...rollEvents(kind)):[];}
export function captureAttack(w){
 if(!enabled)return;
 const targets=new Map();
 for(const t of w.targets)targets.set(t,{attack:capture(t.actor,"attacked"),hit:capture(t.actor,"struck")});
 return {attack:capture(w.actor,"attack"),hit:capture(w.actor,"hit"),targets};
}
export function afterAttack(w,previous){
 if(!previous)return;
 const list=[...previous.attack,...(w.hitTargets.size?previous.hit:[])];
 for(const t of w.targets){
   const before=previous.targets.get(t);
   if(!before)continue;
   list.push(...before.attack);
   if(w.hitTargets.has(t))list.push(...before.hit);
 }
 return consume(list,"attack");
}
export function afterRest(a,result={},config={}){
 if(!enabled||!a?.isOwner)return;
 const long=result.longRest??config.longRest??(config.type==="long"||config.type==="lr");
 return consume(capture(a,...(long?["longRest","shortRest"]:["shortRest"])),"rest");
}
export function forTurn(c,prior=c?.previous,current=c?.current){
 if(!enabled||!primary()||!c?.id||!c.started||!c.isActive||!current||
    !(current.round>(prior?.round??0)||current.round===prior?.round&&current.turn>prior.turn))return [];
 const batch=[];
 for(const [state,key,other] of [[prior,"end","sourceEnd"],[current,"start","sourceStart"]]){
   if(!state?.combatantId||!(state.round>0))continue;
   const combatant=c.combatants.get(state.combatantId);
   const actor=combatant?.actor??combatant?.token?.actor;
   if(!actor)continue;
   const stamp=[c.id,state.round,state.turn,state.combatantId,key].join("/");
   if(seen.has(stamp))continue;
   seen.add(stamp);if(seen.size>512)seen.delete(seen.values().next().value);
   for(const e of capture(actor,key))if(e.passive||turnDue(e,key,c,state))batch.push(e);
   for(const e of values(bySource.get(actor.uuid))){
     if(!present(e)){detach(e);continue;}
     if(active(e)&&policy(e)?.until.includes(other)&&turnDue(e,other,c,state))batch.push(e);
   }
 }
 return batch;
}
function prepare(e){
 if(e.parent?.documentName!=="Actor"||e.transfer)return;
 const data=e._source,p=policy(data);
 const patch={};
 if(p&&!data.flags?.[scope]?.lifetime&&!data.flags?.dae)patch["flags."+scope+".lifetime"]=p;
 let changes=p?mappedChanges(data.system?.changes,e.parent.system?.attributes?.movement):null;
 if(data.origin&&data.system?.changes?.some(c=>c.value===holdTemplate)){
   try{
     const src=fromUuidSync(data.origin);
     changes=(changes??data.system.changes).map(c=>bindHold(c,src)??c);
   }catch{/* Unresolved source: preserve the effect as authored. */}
 }
 if(changes)patch["system.changes"]=changes;
 if(Object.keys(patch).length)e.updateSource(patch);
}
function created(e){
 if(e.parent?.documentName!=="Actor")return;
 index(e);
 if(!responsible()||!e.isOwner||!active(e)||!policy(e))return;
 for(const other of values(e.parent.effects)){
   if(other.id===e.id)break;
   if(replaces(e,other))void release(other,"replace");
 }
}
function changed(e){
 if(e.parent?.documentName!=="Actor")return;
 index(e);
 if(e.duration?.expired&&responsible()&&e.isOwner&&policy(e)?.remove)void release(e,"expired");
}
function rebuild(a){if(a?.effects)for(const e of a.effects)index(e);}
function forget(a){if(a?.effects)for(const e of a.effects)detach(e);}
export function installEffects(){
 if(enabled||!nativeCombat()||game.modules.get("dae")?.active)return;
 enabled=true;
 if(globalThis.libWrapper?.register&&globalThis.CONFIG?.ActiveEffect?.documentClass?.applyChange){
   try{
     libWrapper.register(scope,"CONFIG.ActiveEffect.documentClass.applyChange",function(wrapped,model,c,...rest){
       if(model?.documentName==="Actor"){
         c=c?.type==="custom"?preparedChange(model,c):c?.effect?.transfer?passiveChange(c):c;
       }
       return wrapped(model,c,...rest);
     },"WRAPPER");
   }catch(error){console.warn("Khuzoe | Modificatori dei passivi importati",error);}
 }
 if(globalThis.libWrapper?.register){
   for(const [present,method,handler]of [
     [globalThis.CONFIG?.Actor?.documentClass?.prototype?.prepareData,"CONFIG.Actor.documentClass.prototype.prepareData",prepareTraits],
     [globalThis.dnd5e?.dataModels?.actor?.CreatureTemplate?.prototype?.prepareSkills,"dnd5e.dataModels.actor.CreatureTemplate.prototype.prepareSkills",prepareSkills]
   ]){
     if(typeof present!=="function")continue;
     try{libWrapper.register(scope,method,handler,"WRAPPER");}
     catch(error){console.warn("Khuzoe | Preparazione scheda",method,error);}
   }
 }
 for(const action of ["create","update","delete"]){
   Hooks.on(action+"Item",invalidate);
   Hooks.on(action+"ActiveEffect",invalidate);
 }
 Hooks.on("applyActiveEffect",customFlag);
 Hooks.on("preCreateActiveEffect",prepare);
 Hooks.on("createActiveEffect",created);
 Hooks.on("updateActiveEffect",changed);
 Hooks.on("deleteActiveEffect",detach);
 Hooks.on("deleteActor",forget);
 Hooks.on("deleteToken",t=>{if(!t.actorLink)forget(t.actor);});
 Hooks.on("createToken",t=>{if(!t.actorLink)rebuild(t.actor);});
 Hooks.on("canvasReady",canvas=>{for(const t of values(canvas.scene?.tokens))if(!t.actorLink)rebuild(t.actor);});
 Hooks.once("ready",()=>{
   for(const a of game.actors)rebuild(a);
   for(const t of values(globalThis.canvas?.scene?.tokens))if(!t.actorLink)rebuild(t.actor);
 });
 Hooks.on("preUpdateActor",(a,d,options)=>{
   if(!options||!a.isOwner)return;
   const list=capture(a,...hpEvents(a.system?.attributes?.hp,d.system?.attributes?.hp));
   if(list.length)options.khuzoeHpExpiry=list.map(e=>e.passive?
     {itemId:e.passive.parent.id,effectId:e.passive.id,event:e.event,stamp:e.stamp}:e.id);
 });
 Hooks.on("updateActor",(a,d,options,user)=>{
   if(d?.items)passiveIndex.delete(a);
   if(user!==game.user.id||!Array.isArray(options?.khuzoeHpExpiry))return;
   const list=[];
   for(const entry of options.khuzoeHpExpiry){
     if(typeof entry==="string"){
       const e=a.effects.get(entry);
       if(e&&policy(e)?.until.some(k=>k==="damage"||k==="zero"))list.push(e);
     }else if(entry&&["damage","zero"].includes(entry.event)){
       const e=a.items?.get(entry.itemId)?.effects?.get(entry.effectId);
       if(e)list.push({passive:e,actor:a,event:entry.event,stamp:entry.stamp});
     }
   }
   void consume(list,"hp");
 });
 Hooks.on("dnd5e.restCompleted",afterRest);
 Hooks.on("deleteCombat",c=>{
   if(!primary())return;
   for(const t of values(c.combatants))void consume(capture(t.actor,"combatEnd"),"combatEnd");
 });
 // Source-relative expiry is ordered after periodics. The core normally
 // looks at the target, which can act before the caster in this round.
 Hooks.once("setup",()=>{
   if(!CONFIG.ActiveEffect.documentClass.prototype.isExpiryEvent)return;
   libWrapper.register(scope,"CONFIG.ActiveEffect.documentClass.prototype.isExpiryEvent",function(wrapped,event,context){
     if(this.parent?.documentName==="Actor"&&["turnStart","turnEnd","updateWorldTime"].includes(event)){
       const c=context?.combat??game.combat;
       if(c?.started&&policy(this)?.until.some(k=>k==="sourceStart"||k==="sourceEnd")&&
          values(c.combatants).some(t=>t.actor?.uuid===sourceOf(this)))return false;
     }
     return wrapped(event,context);
   },"MIXED");
 });
}
