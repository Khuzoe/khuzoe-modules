import {withoutProfile,canonical,fields,keyForItem,portableStamp,projected,validate} from "./migration.mjs";
import {portable} from "./migration-portable.mjs";
import {findItem,planItem,references,requireGM,stamp,json} from "./migration-world.mjs";
import {values,scope} from "./provider.mjs";
const field="migrationArchive";
let working=false;
const check=(ok,message)=>{if(!ok)throw Error(message);};
function privateLog(doc){
 const ownership=doc?.ownership??{};
 return ownership.default===0&&Object.entries(ownership).every(([id,n])=>n===0||game.users?.get?.(id)?.isGM===true)&&!doc.pack;
}
function read(doc){
 if(!doc||!privateLog(doc))return;
 try{
   const a=JSON.parse(doc.flags?.[scope]?.[field]);
   if(a?.schema===1&&a.world===game.world.id&&Array.isArray(a.entries))return a;
 }catch{}
}
export function history(){
 requireGM();
 const batches=[];
 for(const doc of values(game.journal)){
   if(!doc.flags?.[scope]?.[field])continue;
   const data=read(doc);
   if(!data){batches.push({id:doc.id,invalid:true,entries:[]});continue;}
   batches.push({id:doc.id,at:data.at,entries:data.entries.map(({uuid,status,label,actor,reason})=>({uuid,status,label,actor,reason}))});
 }
 return batches.sort((a,b)=>b.at-a.at);
}
async function archive(plans){
 requireGM(true);
 const at=Date.now();
 const data=json({schema:1,world:game.world.id,at,entries:plans.map(p=>({uuid:p.uuid,key:p.key,label:p.item,actor:p.actor,
   before:p.before,beforeHash:p.beforeHash,afterHash:p.afterHash,status:"prepared"}))});
 const raw=JSON.stringify(data);
 const doc=await JournalEntry.create({name:"Khuzoe · Migrazione · "+new Date(at).toLocaleString("it-IT"),
   ownership:{default:0},flags:{[scope]:{[field]:raw}}},{renderSheet:false});
 const stored=read(game.journal.get(doc?.id));
 check(stored&&canonical(stored)===canonical(data),"Archivio GM non verificato. Nessuna modifica applicata al gruppo.");
 return {doc,data};
}
function intact(doc,data){
 requireGM(true);
 check(game.journal.get(doc.id)===doc&&canonical(read(doc))===canonical(data),"Il registro GM è cambiato. Riapri la cronologia.");
}
async function commit(doc,data,next){
 intact(doc,data);
 await doc.update({["flags."+scope+"."+field]:JSON.stringify(next)});
 intact(doc,next);
}
// Send only changed automation fields. Deletion keys remove old nested flags
// without writing unrelated data, even when both activities use the same ID.
export function patch(before,after){
 const delta=(old,next)=>{
   const out={};
   for(const k of Object.keys(old))if(!Object.hasOwn(next,k))out["-="+k]=null;
   for(const [k,v]of Object.entries(next)){
     const prev=old[k];
     if(canonical(prev)===canonical(v))continue;
     const plain=x=>x&&typeof x==="object"&&!Array.isArray(x);
     out[k]=plain(prev)&&plain(v)?delta(prev,v):structuredClone(v);
   }
   return out;
 };
 const out=delta({system:{activities:before.activities},flags:before.flags},{system:{activities:after.activities},flags:after.flags});
 if(canonical(before.effects)!==canonical(after.effects))out.effects=structuredClone(after.effects);
 return out;
}
function current(uuid){
 const item=findItem(uuid);
 check(item&&item.uuid===uuid&&!item.pack&&!item.parent?.isToken&&!item.parent?.pack,"Voce assente o spostata");
 return item;
}
const conflict="Scheda cambiata dopo l’analisi. Nessuna sovrascrittura.";
async function write(doc,data,e,target,expected,wanted,authorize){
 const item=current(e.uuid),src=item.toObject();
 check(await stamp(src)===expected,conflict);
 const full=projected(src,validate(target));
 if(src.flags?.[scope]?.compatibility||target.flags?.[scope]?.compatibility){
   check(canonical(withoutProfile(full))===canonical(withoutProfile(src)),"Variazione inattesa dei dati originali");
 }
 check(await stamp(full)===wanted,"Impronta della destinazione non valida");
 const prepare=()=>{
   const p=patch(fields(src),target);
   if(p.effects&&globalThis.foundry){
     const Replace=foundry.data?.operators?.ForcedReplacement;
     check(Replace,"Sostituzione degli effetti non disponibile in questa versione");
     p.effects=Replace.create(p.effects);
   }
   return p;
 };
 // Foundry merges embedded arrays by default. Check the same operation on a
 // detached copy before touching the document, including an empty effect list.
 if(item.clone){
   const trial=item.clone({},{keepId:true});
   trial.updateSource(prepare(),{diff:false});
   check(await stamp(trial.toObject())===wanted,"Simulazione diversa dal risultato previsto. Voce invariata.");
 }
 const changes=prepare();
 intact(doc,data);
 check(current(e.uuid)===item&&canonical(item.toObject())===canonical(src),conflict);
 check(!references()(item),"Collegamento attivo o variante sul token. Verifica prima di intervenire.");
 if(authorize)check(authorize(item),"La voce non è più autorizzata per questa scheda.");
 // No asynchronous gap between the last check and the update.
 await item.update(changes,{diff:false,khuzoeMigration:true});
 const actual=current(e.uuid).toObject();
 const got=await stamp(actual);
 if(got===wanted)return;
 if(got===expected)throw Error("Aggiornamento rifiutato");
 throw Error("Esito diverso dal previsto. Controlla la scheda e conserva il registro GM.");
}
async function exclusive(fn){
 requireGM(true);
 check(!working,"Operazione già in corso");
 working=true;
 try{return await fn();}finally{working=false;}
}
const message=err=>String(err?.message||"Operazione interrotta").slice(0,200);
export function migrate(rows,resolve,tick,authorize){
 return exclusive(async()=>{
   const result=[],selected=new Map(rows.map(r=>[r.uuid,r]));
   const cache=new Map(),linked=references();
   let group=[],bytes=0;
   async function flush(){
     if(!group.length)return;
     const {doc,data}=await archive(group);
     const next=structuredClone(data);
     for(const [i,p]of group.entries()){
       const entry=next.entries[i];
       try{
         await write(doc,data,entry,p.after,p.beforeHash,p.afterHash,authorize);
         entry.status="done";
       }catch(err){
         entry.status="check";entry.reason=message(err);
         try{if(await stamp(current(p.uuid).toObject())===p.beforeHash)entry.status="skipped";}catch{}
       }
       result.push({uuid:p.uuid,status:entry.status,reason:entry.reason,batch:doc.id,label:p.item});
       tick?.(result.length,selected.size);
     }
     await commit(doc,data,next);group=[];bytes=0;
   }
   for(const row of selected.values()){
     let plan,size;
     try{
       check(row.state==="ready"&&row.beforeHash&&row.afterHash,"Voce non convertibile");
       const it=current(row.uuid);
       if(authorize)check(authorize(it),"La voce non è autorizzata per questa scheda.");
       plan=await planItem(it,resolve,cache,linked);
       check(plan.state==="ready"&&row.beforeHash===plan.beforeHash&&row.afterHash===plan.afterHash,conflict);
       check(plan.after.flags?.[scope]?.compatibility,"Profilo assente");
       plan.key=keyForItem(it.toObject());
       size=JSON.stringify(plan.before).length;
       check(size<=160000,"Voce troppo estesa per il registro. Verifica manuale.");
     }catch(err){
       result.push({uuid:row.uuid,status:"skipped",reason:message(err),label:row.item});
       tick?.(result.length,selected.size);continue;
     }
     if(group.length>=16||bytes+size>160000)await flush();
     bytes+=size;group.push(plan);
   }
   await flush();
   return result;
 });
}
export function undo(batch,ids,tick){
 return exclusive(async()=>{
   const doc=game.journal.get(batch),data=read(doc);
   check(data,"Registro GM non disponibile per questo mondo");
   const next=structuredClone(data),result=[],chosen=new Set(ids);
   for(const e of next.entries){
     if(!chosen.has(e.uuid)||!["prepared","done","check"].includes(e.status))continue;
     try{
       const item=current(e.uuid),src=item.toObject(),hash=await stamp(src);
       check(keyForItem(src)===e.key,conflict);
       if(hash!==e.beforeHash){
         check(hash===e.afterHash,"Voce modificata dopo la migrazione. Ripristino saltato.");
         const original=projected(src,e.before);
         check(portable[e.key]?.includes(await portableStamp(original)),"Modello originale non verificato");
         await write(doc,data,e,e.before,e.afterHash,e.beforeHash);
       }
       e.status="restored";delete e.reason;
     }catch(err){e.reason=message(err);}
     result.push({uuid:e.uuid,label:e.label,status:e.status,reason:e.reason});
     tick?.(result.length,chosen.size);
   }
   await commit(doc,data,next);
   return result;
 });
}
