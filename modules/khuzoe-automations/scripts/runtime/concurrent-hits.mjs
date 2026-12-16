// Only rebase a second, verified ordinary hit behind another recent hit.
// Edits, healing, hook overrides, temp HP grants and undo remain compare-and-set.
const previous=new WeakMap();
const fields=["value","temp","tempmax"],hpKey=k=>"system.attributes.hp."+k;
export const snapshot=hp=>({value:hp.value,temp:Number(hp.temp??0),tempmax:Number(hp.tempmax??0)});
const same=(a,b)=>fields.every(k=>a?.[k]===b?.[k]);
function take(hp,n){
 const used=Math.min(hp.temp,n);
 return {value:Math.max(0,hp.value-n+used),temp:hp.temp-used,tempmax:hp.tempmax};
}
export function prepareHit(actor,updates,expected,origin,amount,now=Date.now()){
 const hp=actor.system.attributes.hp,before=snapshot(hp),max=hp.effectiveMax??hp.max;
 const last=previous.get(actor);
 const recent=last&&last.max===max&&now-last.at<=4000&&now>=last.at&&same(last.after,before);
 const pure=typeof origin==="string"&&origin.length>0&&Number.isSafeInteger(amount)&&amount>0&&amount<1000000&&
   fields.every(k=>Number.isSafeInteger(expected?.[k]))&&expected.temp>=0&&expected.value>=0&&
   Object.keys(updates).length===3&&fields.every(k=>updates[hpKey(k)]===take(expected,amount)[k]);
 const stale=!same(before,expected);
 if(stale&&(!pure||!recent||last.chain.some(x=>x.origin===origin)||!last.chain.some(x=>same(x.before,expected))))
   throw Error("PF cambiati durante la risoluzione. Verifica "+actor.name);
 const after=pure?take(before,amount):null;
 const patch=stale?Object.fromEntries(fields.map(k=>[hpKey(k),after[k]])):updates;
 return {before,patch,record(){
   if(!pure||!same(snapshot(actor.system.attributes.hp),after)){previous.delete(actor);return}
   const chain=recent?last.chain.filter(x=>now-x.at<=4000).slice(-11):[];
   chain.push({origin,before,at:now});previous.set(actor,{at:now,max,after,chain});
 }};
}
