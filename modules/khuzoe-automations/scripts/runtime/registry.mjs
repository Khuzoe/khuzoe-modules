import {khuzoeLog} from "../diagnostics.mjs";
import {indexedEdition} from "../editions.mjs";
import {values,scope,sourceFlags,effects,doc,choiceCancelled} from "./provider.mjs";
const key=(ed,id)=>ed+":"+id;
const refKey=(ed,id,group,pass)=>key(ed,id)+":"+group+"."+pass;
const usable=d=>!!d&&!d.disabled&&!d.isSuppressed&&!d.duration?.expired&&d.active!==false&&!d.flags?.[scope]?.manualOnly;
const groups=new Set(["roll","aura","combat","move","effect","region","skill","check","save","tool"]);
export function createRegistry(){
 const bindings=new Map(),catalog=new Map(),phases=new Set(),stats=new Map(),native2024=new Set();
 let serial=0,revision=0;
 const index=new WeakMap(),once=new WeakMap();
 function registerFnMacro(def){
   if(def.source!==scope||!def.identifier||!def.rules)throw Error("Origine incompleta");
   if(String(def.rules)==="2024")native2024.add(def.identifier);
   for(const g of groups)for(const e of def[g]??[]){
     if(typeof e.macro!=="function"||!e.pass)throw Error("Evento non valido "+def.identifier);
     const k=refKey(def.rules,def.identifier,g,e.pass);
     let row=bindings.get(k);
     if(!row)bindings.set(k,row={source:scope,identifier:def.identifier,rules:def.rules,macros:[]});
     if(!row.macros.some(old=>old.macro===e.macro))row.macros.push({...e,order:serial++});
     phases.add(g+"."+e.pass);
   }
   revision++;return def;
 }
 function registerAutomation(def){
   if(def.source!==scope||!def.identifier||!def.uuid?.startsWith("Compendium."+scope+"."))throw Error("Automazione senza compendio Khuzoe");
   const k=key(def.rules,def.identifier)+":"+def.type;
   if(catalog.has(k)&&catalog.get(k).uuid!==def.uuid)throw Error("Doppia origine "+k);
   if(String(def.rules)==="2024")native2024.add(def.identifier);
   catalog.set(k,def);return true;
 }
 function getFnMacros(source,ed,id,g,pass){
   if(source!==scope)return;
   // Select an edition for the entire automation. Never fill a missing
   // phase of a native 2024 implementation with callbacks from 2014.
   const legacy=String(ed)==="2024"&&!native2024.has(id)&&
     indexedEdition("spell",id)!=="2024"&&indexedEdition("feat",id)!=="2024";
   return bindings.get(refKey(legacy?"2014":ed,id,g,pass));
 }
 function lookup(ed,id,type){
   const definition=catalog.get(key(ed,id)+":"+type);
   if(definition||String(ed)!=="2024"||indexedEdition(type,id)==="2024")return definition;
   return catalog.get(key("2014",id)+":"+type);
 }
 function resolve(d,g,pass,base,into){
   const flags=sourceFlags(d);
   if(!flags||!usable(d)&&pass!=="deleted")return;
   const refs=flags.macros?.[g]??[];
   const seen=new Set();
   for(const ref of refs){
     const row=getFnMacros(ref.source,ref.rules,ref.identifier,g,pass);
     if(!row||seen.has(row))continue;
     seen.add(row);
     for(const m of row.macros)into.push({...base,document:d,identifier:ref.identifier,macroClass:row,macro:m.macro,definition:m,
       priority:m.priority??50,order:m.order,pass,group:g,name:d.name});
   }
 }
 // Index documents by event family. Mutable flags are checked anew at dispatch.
 function docs(a,g){
   if(!a)return [];
   let hit=index.get(a);
   if(!hit||hit.revision!==revision){
     hit={revision,by:new Map()};index.set(a,hit);
     for(const d of new Set([...values(a.items),...effects(a)])){
       for(const family of Object.keys(sourceFlags(d)?.macros??{})){
         const list=hit.by.get(family)??[];list.push(d);hit.by.set(family,list);
       }
     }
   }
   return hit.by.get(g)??[];
 }
 const forget=a=>{if(a)index.delete(a);};
 function collect(g,pass,ctx,out=[]){
   if(!phases.has(g+"."+pass))return out;
   const self=ctx.actor??ctx.workflow?.actor;
   const token=doc(ctx.token??ctx.workflow?.token),target=doc(ctx.targetToken);
   const item=ctx.item??ctx.workflow?.item,activity=ctx.activity??ctx.workflow?.activity;
   const base={...ctx,actor:self,token,item,activity,targetToken:target,targetActor:target?.actor,sourceActor:self,sourceToken:token};
   if(pass.startsWith("item")){
     resolve(item,g,pass,base,out);
     if(activity&&sourceFlags(activity)?.macros?.[g])resolve(activity,g,pass,base,out);
   }else if(ctx.only)resolve(ctx.only,g,pass,base,out);
   else if(pass.startsWith("scene")||pass.startsWith("nearby")||g==="aura"){
     const seen=new Set();
     for(const t of values((ctx.scene??token?.parent??globalThis.canvas?.scene)?.tokens)){
       if(!t.actor||seen.has(t.actor))continue;
       seen.add(t.actor);
       for(const d of docs(t.actor,g))resolve(d,g,pass,{...base,targetActor:t.actor,targetToken:t},out);
     }
   }else{
     const a=pass.startsWith("target")?target?.actor:self;
     for(const d of docs(a,g))resolve(d,g,pass,base,out);
   }
   return out;
 }
 const sort=rows=>rows.sort((a,b)=>a.priority-b.priority||a.order-b.order);
 function run(rows,identity,phase){
   if(!rows.length)return;
   if(!identity)return dispatch(rows);
   let map=once.get(identity);if(!map)once.set(identity,map=new Map());
   if(!map.has(phase))map.set(phase,Promise.resolve().then(()=>dispatch(rows)));
   return map.get(phase);
 }
 async function dispatch(rows){
   const result=[];
   for(const e of sort(rows)){
     if(e.workflow?.aborted||choiceCancelled(e.workflow))break;
     const k=e.group+"."+e.pass,record=stats.get(k)??{calls:0,errors:0};
     stats.set(k,record);record.calls++;
     try{result.push(await e.macro(e));}
     catch(err){record.errors++;console.error("Khuzoe | "+k,e.identifier,err);
       khuzoeLog.warn("Khuzoe · Verifica "+e.name+". Puoi continuare.");}
   }
   return result;
 }
 return {api:{registerSourceName(id){return id===scope;},registerAutomation,registerFnMacro},getFnMacros,collect,sort,run,docs,forget,
   lookup,
   status:()=>({source:"khuzoe",automations:catalog.size,bindings:serial,phases:[...phases].sort(),events:structuredClone(Object.fromEntries(stats))})};
}
