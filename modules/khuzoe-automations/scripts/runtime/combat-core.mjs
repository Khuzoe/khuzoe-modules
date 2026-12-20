import {mechanics} from "./mechanics.mjs";
import {potent} from "./combat-flags.mjs";
import {appliedRules} from "../editions.mjs";
// No Foundry globals in this file. One independent state machine per use.
export const list=x=>Array.from(x?.values?.()??[]);
export const uuid=t=>t?.document?.uuid??t?.uuid;
export const uniqueActors=ts=>[...new Map(list(ts).filter(t=>t?.actor).map(t=>[t.actor.uuid,t])).values()];
export function hasDamage(a){
 // This 2014 entry stores a zero-value placeholder. Its completion hook
 // rolls the sacrifice and the actual healing, including on manual cards.
 if(a?.type==="heal"&&a.healing?.custom?.enabled&&a.healing.custom.formula==="0"
   &&a.item?.type==="spell"&&a.item.system?.identifier==="life-transference"
   &&appliedRules(a.item)==="2014"&&a.item.flags?.cat?.automation?.source==="khuzoe-automations"
   &&a.item.flags.cat.macros?.roll?.some(m=>m.source==="khuzoe-automations"&&m.rules==="2014"&&m.identifier==="life-transference"))return false;
 return !!(a?.hasDamage||a?.hasHealing||a?.healing?.formula||a?.type==="heal"||
   a?.damage?.parts?.length||a?.damage?.includeBase&&a.item?.system?.damage?.base?.formula);
}
export function checkHits(w){
 const hits=new Set();
 for(const t of w.targets){
   const ac=Number(t.actor?.system?.attributes?.ac?.value)+mechanics.bonus(t);
   if(!w.isFumble&&(w.isCritical||w.attackTotal>=ac))hits.add(t);
 }
 w.hitTargets=hits;
 return hits;
}
export function factor(w,t){
 const mode=w.saveActivity?.damage?.onSave??w.activity?.damage?.onSave;
 if(w.superSavers?.has(t)&&mode==="half")return w.saves.has(t)?0:0.5;
 if(!w.saves?.has(t))return 1;
 if(mode==="none"&&potent(w))return 0.5;
 return mode==="half" ? 0.5:mode==="full"?1:0;
}
export function predict(entry,hp,amount,temp=0,maximum=0){
 const oldHP=Number(hp.value),oldTempHP=Number(hp.temp??0);
 const max=Number(hp.effectiveMax??hp.max??0)-maximum;
 const delta=Math.trunc(amount);
 const absorbed=Math.min(Math.max(0,delta),oldTempHP);
 const newTempHP=Math.max(oldTempHP-absorbed,Math.trunc(temp));
 const newHP=Math.max(0,Math.min(max,oldHP-delta+absorbed));
 if(![newHP,newTempHP,max].every(Number.isFinite))throw Error("Valori dei PF non validi");
 return Object.assign(entry,{oldHP,newHP,oldTempHP,newTempHP,hpDamage:oldHP-newHP,
   tempDamage:oldTempHP-newTempHP,totalDamage:delta,appliedDamage:oldHP-newHP+oldTempHP-newTempHP});
}
export function critical(roll){
 const die=roll?.dice?.find(d=>d.faces===20);
 return {isCritical:!!(roll.isCritical??(die?.total===20)),isFumble:!!(roll.isFumble??(die?.total===1))};
}
export function actionQueue(notify,seconds=35){
 const waiting=new WeakMap(),busy=new WeakMap();
 function drop(w,reason){
   const p=waiting.get(w);
   if(!p)return;
   waiting.delete(w);clearTimeout(p.timer);p.resolve([]);
   if(reason)notify(reason);
 }
 function run(w,roll){
   if(busy.has(w)||waiting.has(w)||w.aborted||w.done)return Promise.resolve([]);
   if(w.phase==="checking"||w.phase==="attacking"){
     const targets=list(w.targets).map(uuid);
     notify("Danni richiesti. Attendo l’esito dell’attacco.");
     return new Promise((resolve,reject)=>{
       const timer=setTimeout(()=>drop(w,"Attesa scaduta. Riprova dalla scheda."),seconds*1000*Math.max(1,targets.length));
       waiting.set(w,{targets,roll,timer,resolve,reject});
     });
   }
   const task=Promise.resolve().then(roll).finally(()=>busy.delete(w));
   busy.set(w,task);return task;
 }
 function release(w){
   const p=waiting.get(w);
   if(!p)return;
   if(w.aborted||w.done||w.phase!=="damage"||w.targets.size!==p.targets.length||list(w.targets).some(t=>!p.targets.includes(uuid(t))))
     return drop(w,"Azione cambiata. Richiesta rimossa.");
   if(w.targets.size&&!w.hitTargets.size)return drop(w,"Colpo annullato. Puoi comunque tirare manualmente.");
   clearTimeout(p.timer);waiting.delete(w);
   const task=run(w,p.roll);task.then(p.resolve,p.reject);
   return task;
 }
 return {run,release,drop,pending:w=>waiting.has(w),busy:w=>busy.has(w)};
}
// Only the short compare-and-commit is serialized per recipient. Never hold a
// lock while asking another user for a reaction.
const writing=new Map();
export async function serialize(key,fn){
 const prior=writing.get(key);
 const task=Promise.resolve(prior).catch(()=>{}).then(fn);
 writing.set(key,task);
 try{return await task;}finally{if(writing.get(key)===task)writing.delete(key);}
}
