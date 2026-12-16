import {khuzoeLog} from "../diagnostics.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {poolCandidates,completeCost,scope,prof,ownerClass,sorceryCost,values,turnKey} from "./class-model.mjs";
import {choose,tell} from "./spell-tools.mjs";

const isLive=(a,f)=>!!f&&a.items?.get?.(f.id)===f&&f.actor===a;
const paid=new WeakSet();
export const capacity=f=>Number(f?.system?.uses?.max)||0;
export const spent=f=>Number(f?.system?.uses?.spent??0);
export const left=f=>Number(f?.system?.uses?.value??(capacity(f)-spent(f)));
export const single=(a,key,item)=>{const pools=poolCandidates(a,key,item);return pools.length===1?pools[0]:null;};
export const asItem=i=>i.owner.items?.get?.(i.item.id)??i.item;
const warn=msg=>khuzoeLog.warn("Khuzoe · "+msg);
export async function pool(i,kind){
 const items=poolCandidates(i.owner,kind,asItem(i));
 if(items.length===1)return items[0];
 if(!items.length)return null;
 return (await choose(i,"Riserva da usare",items.map(item=>({label:item.name+" · "+left(item)+" · "+(ownerClass(item)??item.id),item}))))?.item;
}
// Called after the optional choice. Honor the cost of the original activity,
// even when Foundry was explicitly told to skip consumption for this use.
export async function pay(i,kind=i.spec.spend,amount=i.spec.amount??1){
 if(!kind||completeCost(i.instance.activity)||paid.has(i.instance)||i.free)return true;
 const f=await pool(i,kind);
 if(f===undefined)return false;
 if(!f||!capacity(f)){
   warn("Riserva non individuata. Verifica la spesa sulla scheda.");
   return true;
 }
 if(i.cancelled())return false;
 return withDocumentLock(i.owner,"resources",async()=>{
   if(i.cancelled()||!isLive(i.owner,f))return false;
   if(paid.has(i.instance))return true;
   if(!Number.isSafeInteger(amount)||amount<1)throw Error("Costo non valido");
   if(left(f)<amount){
     warn("Usi insufficienti. Il tiro prosegue senza saldo negativo.");
     return true;
   }
   const next=spent(f)+amount;
   await f.update({"system.uses.spent":next});
   if(spent(f)!==next)throw Error("Addebito da verificare");
   paid.add(i.instance);
   return true;
 });
}
export async function recover(actor,f,amount=Infinity,floor){
 if(!isLive(actor,f))return;
 return withDocumentLock(actor,"resources",async()=>{
   if(!isLive(actor,f)||!spent(f))return;
   const n=Math.min(spent(f),amount,floor==null?Infinity:floor-left(f));
   if(Number.isSafeInteger(n)&&n>0)await f.update({"system.uses.spent":spent(f)-n});
 });
}
const rows=actor=>Object.entries(actor.system?.spells??{}).flatMap(([key,data])=>{
 const rank=key==="pact"?Number(data.level):Number(/^spell([1-9])$/.exec(key)?.[1]);
 if(!(rank>0)||!(Number(data?.max)>0))return [];
 return [{key,rank,value:Number(data.value),max:Number(data.max),label:(key==="pact"?"Patto ":"Slot ")+rank+"° · "+data.value+"/"+data.max}];
});
// Both balances are re-read under the same actor lock. Embedded item changes
// are included in the same actor update, as in the transformation adapter.
export async function exchange(i,f,slot,delta,cost,extra={}){
 const a=i.owner;
 return withDocumentLock(a,"resources",async()=>{
   const fresh=rows(a).find(row=>row.key===slot.key);
   if(i.cancelled()||!fresh||fresh.value!==slot.value||fresh.rank!==slot.rank||
     !Number.isSafeInteger(delta)||!Number.isSafeInteger(cost)||!(fresh.value+delta>=0))return false;
   if(delta>0&&fresh.value+delta>fresh.max&&!extra.temporary)return false;
   const data={["system.spells."+slot.key+".value"]:fresh.value+delta};
   if(cost){
     if(!isLive(a,f)||left(f)<cost||spent(f)+cost<0)return false;
     data.items=[{_id:f.id,"system.uses.spent":spent(f)+cost}];
   }
   if(extra.limited){
     const owner=asItem(i);
     if(!isLive(a,owner)||owner.flags?.[scope]?.exchangeUsed)return false;
     (data.items??=[]).push({_id:owner.id,["flags."+scope+".exchangeUsed"]:true});
   }
   const expected=spent(f)+cost;
   await a.update(data);
   if(Number(a.system.spells[slot.key].value)!==fresh.value+delta||cost&&spent(a.items.get(f.id))!==expected)
     throw Error("Controlla lo slot e la riserva prima di ripetere la conversione.");
   return true;
 });
}
export async function convert(i){
 const a=i.owner,op=i.spec.op;
 if(completeCost(i.instance.activity)&&!["harness","pact"].includes(op)){
   await tell(i,"Costo nativo già impostato. Verifica la conversione sulla scheda.",true);return;
 }
 if(op==="pact"){
   const slot=rows(a).find(x=>x.key==="pact"&&x.value<x.max);
   if(!slot)return tell(i,"Non ci sono slot del patto da recuperare.",true);
   const n=Math.min(slot.max-slot.value,i.spec.id==="magical-cunning"?Math.ceil(slot.max/2):slot.max);
   const f=asItem(i);
   const cost=!completeCost(i.instance.activity)&&capacity(f)?1:0;
   if(!await exchange(i,f,slot,n,cost))await tell(i,"Recupero non applicato. Verifica riserva e slot.",true);
   return;
 }
 const kind=op==="resurgence"?"shape":op==="harness"?"channel":"sorcery";
 const f=await pool(i,kind),options=[];
 if(!f)return tell(i,"Aggiungi o scegli la riserva corrispondente. Nessuno slot modificato.",true);
 for(const slot of rows(a)){
    const {rank,value,max,key}=slot;
    if(op==="harness"){
      const cost=completeCost(i.instance.activity)?0:1;
      if(key!=="pact"&&value<max&&rank<=Math.ceil(prof(a)/2)&&left(f)>=cost)
        options.push({slot,cost,delta:1,label:slot.label+" · recupera"});
    }else if(op==="resurgence"){
      if(!left(f)&&value>0)options.push({slot,cost:-1,delta:-1,label:slot.label+" → Forma selvatica"});
      if(key==="spell1"&&value<max&&left(f)>0&&!asItem(i).flags?.[scope]?.exchangeUsed)
        options.push({slot,cost:1,delta:1,label:"Forma selvatica → slot di 1°",limited:true});
    }else{
      if(value>0&&spent(f)>=rank)options.push({slot,cost:-rank,delta:-1,label:slot.label+" → "+rank+" punti"});
      if(key!=="pact"&&rank<=5&&left(f)>=sorceryCost[rank])
        options.push({slot,cost:sorceryCost[rank],delta:1,temporary:true,label:sorceryCost[rank]+" punti → "+slot.label});
    }
 }
 if(!options.length)return tell(i,"Nessuno scambio disponibile con le riserve attuali.",true);
 const v=options.length===1&&op==="harness"?options[0]:await choose(i,"Conversione",options);
 if(!v)return;
 if(await exchange(i,f,v.slot,v.delta,v.cost,v))await tell(i,v.label);
 else await tell(i,"Risorse cambiate. Nessuna seconda spesa.",true);
}
export async function rechargeAtRest(actor,result,flags){
 if(!actor.isOwner||!result)return;
 const long=result.longRest===true||result.type==="long";
 const update=[];
 for(const item of values(actor.items)){
   const f=item.flags?.[scope];
   if(!f)continue;
   const entry={_id:item.id};
   if(long&&f.exchangeUsed)entry["flags."+scope+".exchangeUsed"]=false;
   if(long&&f.intervention>0)entry["flags."+scope+".intervention"]=Math.max(0,f.intervention-1);
   if(f.relentlessDC)entry["flags."+scope+".relentlessDC"]=10;
   if(f.classSpent&&(long||f.classSpent.recovery==="sr"))entry["flags."+scope+".-=classSpent"]=null;
   if(Object.keys(entry).length>1)update.push(entry);
 }
 if(update.length)await actor.updateEmbeddedDocuments("Item",update);
 if(!long){
   if(flags.has("sorcerous-restoration"))await recover(actor,single(actor,"sorcery"),4);
   if(flags.has("font-of-inspiration"))await recover(actor,single(actor,"bardic"));
   if(flags.has("advanced-artifice"))await recover(actor,single(actor,"flash"),1);
   const n=Number(actor.system.attributes?.exhaustion);
   if(flags.has("tireless")&&n>0)await actor.update({"system.attributes.exhaustion":n-1});
 }
}
