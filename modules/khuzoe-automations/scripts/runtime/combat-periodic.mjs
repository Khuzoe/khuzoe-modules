import {khuzoeLog} from "../diagnostics.mjs";
// Read the subset of recurring changes used by Khuzoe items and runes.
// No macros, condition evaluation, arbitrary data references or unrestricted rolls.
import {forTurn,consume} from "./effects.mjs";
import {primary,values,doc} from "./provider.mjs";
import {combat,nativeCombat} from "./combat-provider.mjs";
import {requestRoll,ask} from "./combat-bridge.mjs";
import {serialize} from "./combat-core.mjs";
import {areaTurn} from "../composer/areas.mjs";
import {saveResolved} from "../composer/failures.mjs";
import {turnRules} from "../composer/runtime.mjs";
const seen=new Set(),pending=new Map();
export function parsePeriodic(change,phase){
 if(!/^flags\.(?:midi-qol|khuzoe-automations)\.OverTime(?:\.|$)/.test(change.key))return;
 const f=Object.fromEntries(String(change.value).split(",").map(x=>x.split("=").map(v=>v.trim())).filter(p=>p.length===2));
 if(f.turn!==phase||(!f.saveAbility&&!f.damageRoll))return;
 return f;
}
async function resolveTick(effect,t,f){
 const actor=t.actor;
 const active=()=>actor.effects.has(effect.id)&&!effect.disabled&&!effect.isSuppressed&&!effect.duration?.expired;
 if(!active())return;
 const item=effect.origin?await fromUuid(effect.origin).catch(()=>null):null;
 const source=item?.documentName==="Item"?item:item?.item;
 let success=false;
 if(f.saveAbility){
   const dc=Number(f.saveDC);
   if(!Number.isFinite(dc)||dc<=0)throw Error("CD da verificare");
   if(f.actionSave&&!(await ask("Khuzoe · "+effect.name,actor.name+" spende l’azione per tentare la prova?")))return;
   if(!active())return;
   const roll=await requestRoll(actor,f.rollType==="check"?"check":"save",f.saveAbility,{dc});
   if(!Number.isFinite(roll?.total))throw Error("Tiro da verificare");
   success=saveResolved(roll,dc);
 }
 if(f.damageRoll&&(!success||["halfdamage","fulldamage"].includes(f.saveDamage))){
   const formula=f.damageRoll.replace(/\s+/g,"");
   if(!/^(?:\d{1,4}|(?:[1-9]\d?|100)d(?:4|6|8|10|12|20)(?:[+-]\d{1,3})?)$/i.test(formula)||
      !Object.hasOwn(CONFIG.DND5E.damageTypes,f.damageType))throw Error("Danno periodico da verificare");
   if(!active())return;
   const roll=await new Roll(formula).evaluate();
   await roll.toMessage({speaker:ChatMessage.getSpeaker({actor,token:doc(t)}),flavor:foundry.utils.escapeHTML(effect.name)});
   if(!active())return;
   const value=success&&f.saveDamage==="halfdamage"?Math.floor(roll.total/2):roll.total;
   const parts=[{value,type:f.damageType,properties:new Set(source?.type==="spell"?["mgc"]:[])}];
   const applied=await combat().applyTokenDamage(parts,value,new Set([t.object??t]),source);
   if(!applied.length)throw Error("PF da verificare");
 }
 const single=f.removeCondition==="true"||["vitriolic-sphere","melfs-acid-arrow"].includes(source?.flags?.cat?.identifier??source?.system?.identifier);
 if(active()&&(single||success&&f.saveCount==="1-"))await effect.delete();
}
export async function periodic(c,prior=c?.previous,current=c?.current){
 if(!nativeCombat()||!primary()||!c?.id||!c.started||!c.isActive||!current||
    !(current.round>(prior?.round??0)||current.round===prior?.round&&current.turn>prior.turn))return;
 const due=forTurn(c,prior,current);
 const tasks=[];
 for(const [state,phase] of [[prior,"end"],[current,"start"]]){
   if(!state?.combatantId||!(state.round>0))continue;
   const t=c.combatants.get(state.combatantId)?.token;
   if(!t?.actor)continue;
   const turnKey=[c.id,state.round,state.turn,state.combatantId,phase,t.actor.uuid,"composition"].join("/");
   if(pending.has(turnKey))tasks.push(pending.get(turnKey));
   else if(!seen.has(turnKey)){
     seen.add(turnKey);
     if(seen.size>1024)seen.delete(seen.values().next().value);
     const base=turnRules(t.object??t,phase,undefined,c,state);
     const turn=phase==="start"?(base?base.then(()=>areaTurn(t,c,state)):areaTurn(t,c,state)):base;
     if(turn){
       const task=turn.catch(error=>khuzoeLog.warn("Regole del turno · "+error.message)).finally(()=>pending.delete(turnKey));
       pending.set(turnKey,task);tasks.push(task);
     }
   }
   for(const e of values(t.actor.effects)){
     if(e.disabled||e.isSuppressed)continue;
     values(e.system?.changes).forEach((change,i)=>{
       const f=parsePeriodic(change,phase);
       if(!f)return;
       const key=[c.id,state.round,state.turn,phase,e.uuid,i].join("/");
       if(pending.has(key)){tasks.push(pending.get(key));return;}
       if(seen.has(key))return;
       seen.add(key);
       if(seen.size>1024)seen.delete(seen.values().next().value);
       const task=serialize("periodic:"+t.actor.uuid,()=>resolveTick(e,t,f)).catch(err=>{
         console.warn("Khuzoe | Effetto di turno",e.name,err);
         khuzoeLog.warn("Khuzoe · "+e.name+" · "+err.message);
       }).finally(()=>pending.delete(key));
       pending.set(key,task);tasks.push(task);
     });
   }
 }
 await Promise.all(tasks);
 await consume(due,"turn");
}
export function installPeriodic(){
 Hooks.on("combatTurnChange",(c,previous,current)=>void periodic(c,previous,current));
 Hooks.on("updateCombat",(c,changes,options)=>{
   if(options?.turnEvents!==false&&("turn" in changes||"round" in changes))void periodic(c);
 });
}
