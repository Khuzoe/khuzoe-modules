// UI and document bindings for the activation graph. Context and document
// handles are private to this use, even across nested menu programs.
import {plans} from "../blocks/recipes.mjs";
import {choose,discard,advance,state,throwDice,tell} from "./spell-tools.mjs";
import {tagged} from "./subclass-effects.mjs";
import {distribute,adjustments} from "./subclass-resolution.mjs";
import {prepareActivity,slots,saved,remember,inputNumber} from "./subclass-options.mjs";
import {exchange,confirmCharge} from "./class-resources.mjs";

export function preparationPorts(i){
 let effects;
 return {
   "context.set":({prepared,...fields})=>{
     Object.assign(i,fields);
     if(prepared)i.prepared={...i.prepared,...prepared};
   },
   "flow.commit":()=>{
     if(i.cancelled()||!i.targets.length||i.instance.commitFeature?.()===false)return false;
     confirmCharge(i);
     i.committed=i.targets.length;
     return true;
   },
   "choice.index":async({label,labels,indices})=>{
     const options=(indices??labels.map((_,n)=>n)).map(index=>({index,label:labels[index]}));
     return (await choose(i,label,options))?.index;
   },
   "choice.confirm":async({label,text})=>!!await choose(i,label,[text]),
   "choice.read":({key})=>saved(i)[key]??[],
   "choice.append":({key,value})=>remember(i,key,[...(saved(i)[key]??[]),value]),
   "slot.select":async()=>{
     const available=slots(i.owner);
     if(!available.length)return {empty:true};
     i.slot=await choose(i,"Spendi uno slot",available);
     return i.slot?{rank:i.slot.rank}:null;
   },
   "slot.exchange":({delta})=>exchange(i,null,i.slot,delta,0),
   "activity.select":async filter=>{
     const a=await prepareActivity(i,filter);
     if(!a)return null;
     i.activities.push(a);
     return a.current().base;
   },
   "distribution.choose":async({total,mode,program})=>i.split=await distribute(i,total,mode,program),
   "distribution.confirm":async({label,amount,total})=>!!await choose(i,label,[amount+" / "+total]),
   "effect.count":({tag})=>{
     effects=i.targets.map(t=>tagged(t.actor,tag)).filter(Boolean);
     return effects.length;
   },
   "effect.each":async({program})=>{
     for(const effect of effects){
       if(i.cancelled())break;
       const pool=state(effect).dice,target=i.targets.find(t=>t.actor===effect.parent);
       await plans.run(program,{pool,label:effect.parent.name+" · dadi disponibili "+pool},{
         ...adjustments({...i,targets:[target]}),
         "number.request":({label,minimum,start})=>inputNumber(i,label,minimum,start),
         "effect.discard":()=>discard(effect),
         "effect.set":data=>advance(effect,structuredClone(data)),
         "dice.roll":({count,sides})=>throwDice(i,count+"d"+sides),
         "message.send":({text})=>tell(i,text,true)
       });
     }
   }
 };
}
