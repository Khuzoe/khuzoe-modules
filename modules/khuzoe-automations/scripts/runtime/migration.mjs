// The same pure planner runs in the GM client and in the isolated rehearsal.
// A matching name is never enough. Only reviewed mechanical signatures may change.
import {standardRule} from "../engine/standard.mjs";
import {portable,loadedModels} from "./migration-portable.mjs";
import {keyForItem,reviewed} from "./migration-signatures.mjs";
export {keyForItem};
const ns="khuzoe-automations";
const legacy=["midi-qol","midiProperties","chris-premades","dae","itemacro"];
const keys=[...legacy,"cat",ns];
const copy=x=>structuredClone(x);
const acts=i=>Object.values(i?.system?.activities??{});
export const canonical=x=>JSON.stringify(x,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)
 ?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
export async function digest(value){
 const bytes=new TextEncoder().encode(canonical(value));
 const hash=await globalThis.crypto.subtle.digest("SHA-256",bytes);
 return Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,"0")).join("");
}
const getFlags=i=>Object.fromEntries(keys.filter(k=>Object.hasOwn(i.flags??{},k)).map(k=>[k,i.flags[k]]));
export const fields=i=>({activities:copy(i.system?.activities??{}),effects:copy(i.effects??[]),flags:copy(getFlags(i))});
export function projected(i,data){
 const out=copy(i);
 out.system.activities=copy(data.activities);
 out.effects=copy(data.effects);
 out.flags??={};
 for(const k of keys)delete out.flags[k];
 Object.assign(out.flags,copy(data.flags));
 return out;
}
// Exact fingerprint of executable data and of the fields being substituted.
// Do not carry actor names, player names, descriptions or resources in a rule.
export const fingerprint=i=>digest({key:keyForItem(i),level:i.system?.level,school:i.system?.school,
 activities:i.system?.activities,effects:(i.effects??[]).map(({_stats,origin,sort,...rest})=>rest),flags:getFlags(i)});
const record=(state,reason)=>({state,reason});
const manual=reason=>record("review",reason);
export function legacyKeys(i){
 const f=i.flags??{},out=[];
 if(f.dae?.macro?.command||f.dae?.macro?.data?.command)out.push("DAE");
 if([i,...acts(i),...(i.effects??[])].some(x=>x.flags?.itemacro?.macro?.command||x.flags?.itemacro?.macro?.data?.command))out.push("ItemMacro");
 if(f["midi-qol"]?.onUseMacroName||acts(i).some(a=>a.flags?.["midi-qol"]?.onUseMacroName))out.push("Midi");
 if(f["chris-premades"]?.info?.identifier)out.push("Premades");
 for(const e of i.effects??[])for(const c of e.system?.changes??e.changes??[]){
   if(/^(?:macro\.|ATL\.|flags\.(?:midi-qol|dae)\.)/.test(c.key))out.push(c.key);
 }
 return [...new Set(out)];
}
export function linked(item,actor){
 const id=item._id,uuid="Actor."+actor._id+".Item."+id;
 return (actor.effects??[]).some(e=>e.origin===uuid||e.origin?.startsWith(uuid+"."));
}
export function validate(data){
 const ids=new Set();
 for(const e of data.effects){
   if(!/^[A-Za-z0-9]{16}$/.test(e._id)||ids.has(e._id))throw Error("Identificativo effetto non valido");
   ids.add(e._id);
 }
 for(const [id,a]of Object.entries(data.activities)){
   if(id!==a._id||!/^[A-Za-z0-9]{16}$/.test(id))throw Error("Identificativo attività non valido");
   for(const e of a.effects??[])if(e._id&&!ids.has(e._id))throw Error("Riferimento effetto assente");
 }
 return data;
}
// The runtime projection is transient and always derived from a verified
// source. Never save a replacement activity, effect or legacy namespace.
async function adapter(item,source,{inUse=false}={}){
 const id=item.system?.identifier,key=keyForItem(item),f=item.flags??{},a=f.cat?.automation;
 if(a?.source===ns)return record("existing","Già collegata a Khuzoe");
 const refs=legacyKeys(item);
 if(f[ns]?.migratedBy)return record("existing","Convertita con Khuzoe");
 if(a||f.cat?.macros||f[ns]?.manualOnly)return manual("Gestione personalizzata");
 const rule=standardRule(item);
 const sig=reviewed[key];
 if(!sig){
   if(refs.length)return manual(refs.join(" · "));
   if(source)return manual("Versione da confrontare con il compendio");
   if(rule)return record("recognized","Regola presente nel motore. Compatibilità da verificare in gioco");
   return record("untouched","Nessuna conversione proposta");
 }
 if(item.type!=="spell"||!["2014","2024"].includes(String(item.system.source?.rules)))return manual("Tipo o edizione da controllare");
 if(inUse)return manual("Effetto in corso collegato alla capacità");
 if(acts(item).some(a=>a.uses?.spent||a.uses?.max||a.consumption?.targets?.length)||item.system.uses?.max||item.system.uses?.spent)
    return manual("Consumo o utilizzi personalizzati");
 if(!globalThis.crypto?.subtle)return manual("Controllo SHA-256 non disponibile su questa connessione");
 const stamp=await fingerprint(item);
 const verified=portable[key]?.includes(await portableStamp(item));
 if(!verified){
   if(sig.inputs.includes(stamp))return manual("Bersagli, durata o altri dati diversi dalla versione verificata");
   if(!refs.length&&!source&&rule&&!item.effects?.length&&!f.dae?.macro)return record("recognized","Regola presente nel motore");
   return manual("Attività, effetti o macro diversi dai modelli verificati");
 }
 let next;
 if(sig.model){
   // Only the explicitly reviewed profile may pair a 2024 import with a
   // different edition. Both the input and the model must still match.
   const sourceKey=sig.modelRules?[sig.modelRules,item.type,id].join(":"):key;
   if(!source||keyForItem(source)!==sourceKey||source.flags?.cat?.automation?.source!==ns||
      source.system?.level!==item.system?.level||![sig.model,loadedModels[key]].includes(await fingerprint(source)))return manual("Sorgente diversa dal modello verificato");
   next=fields(source);
   if(sig.modelRules)(next.flags[ns]??={}).editionFallback=sig.modelRules;
   // Warding Bond contains a Foundry deletion directive in the reviewed pack.
   // The projection is the final document, not the update command.
   const midi=next.flags["midi-qol"];
   if(midi?.["-=onUseMacroName"]===null){
     delete midi["-=onUseMacroName"];
     delete midi.onUseMacroName;
   }
   // Keep the original flavor and icons on one-to-one activities.
   for(const a of Object.values(next.activities)){
     const old=item.system.activities?.[a._id];
     if(old&&old.type===a.type){
       if(old.img)a.img=old.img;
       if(old.description?.chatFlavor)a.description=copy(old.description);
       if(old.name)a.name=old.name;
     }
   }
 }else{
   if(rule?.id!==id||Number(rule.edition)!==Number(item.system.source.rules)||acts(item).length!==1)return manual("Estensione assente o ambigua");
   next=fields(item);
   next.effects=[];for(const act of Object.values(next.activities))act.effects=[];
   for(const k of legacy)delete next.flags[k];
 }
 // "next" exists only in memory on a synthetic item.
 const outgoing=validate(next);
 const reason=sig.modelRules?"Importata 2024 · automazione Khuzoe 2014":sig.model?"Compendio Khuzoe":"Regola del motore";
 return {state:"ready",reason,before:fields(item),after:outgoing};
}

export function withoutProfile(item){
 const out=copy(item),profile=out.flags?.[ns]?.compatibility;
 if(profile){
   delete out.flags[ns].compatibility;
   if(!profile.hadNamespace&&!Object.keys(out.flags[ns]).length)delete out.flags[ns];
 }
 return out;
}
export async function inspect(item,source,options={}){
 const marker=item.flags?.[ns]?.compatibility;
 if(marker){
   if(!globalThis.crypto?.subtle||marker.schema!==1||marker.key!==keyForItem(item))return manual("Profilo da verificare");
   const clean=withoutProfile(item);
   if(!portable[marker.key]?.includes(marker.stamp)||await portableStamp(clean)!==marker.stamp)return manual("Configurazione cambiata. Il profilo resta sospeso.");
   const projected=await adapter(clean,source,options);
   return projected.state==="ready"?record("existing","Profilo Khuzoe verificato · originali conservati"):manual(projected.reason);
 }
 const plan=await adapter(item,source,options);
 if(plan.state!=="ready")return plan;
 const after=fields(item);
 const modelRules=reviewed[keyForItem(item)]?.modelRules;
 after.flags[ns]={...after.flags[ns],compatibility:{schema:1,key:keyForItem(item),
   ...(modelRules?{modelRules}:{}),
   hadNamespace:Object.hasOwn(item.flags??{},ns),stamp:await portableStamp(item)}};
 return {state:"ready",reason:plan.reason,before:plan.before,after};
}
export async function transient(item,source,activityId){
 const marker=item.flags?.[ns]?.compatibility;
 if(!globalThis.crypto?.subtle||marker?.schema!==1||marker.key!==keyForItem(item)||
   !portable[marker.key]?.includes(marker.stamp)||!Object.hasOwn(item.system.activities??{},activityId))return;
 const clean=withoutProfile(item);
 if(await portableStamp(clean)!==marker.stamp)return;
 const resolved=await adapter(clean,source);
 if(resolved.state!=="ready")return;
 const old=Object.keys(resolved.before.activities),next=Object.keys(resolved.after.activities);
 const index=old.indexOf(activityId);
 // The sole original button calls the entry point, not a save-only helper.
 const id=old.length===1?next[0]:next.includes(activityId)?activityId:next[index];
 if(!id||old.length>1&&(old.length!==next.length||resolved.before.activities[activityId].type!==resolved.after.activities[id].type))return;
 return {data:projected(clean,resolved.after),id};
}

// Preserve formulas, targeting, activation, uses, flags and every executable
// string. Only the local embedded IDs and their typed references can vary.
export async function portableStamp(item){
 const {activities,effects,flags}=fields(item);
 validate({activities,effects});
 const {description,source,preparation,prepared,identified,unidentified,activities:ignored,...mechanics}=item.system;
 const ids=effects.map(e=>e._id);
 const parts=Object.values(activities).map(({_id,...a})=>{
   for(const link of a.effects??[])if(link._id)link._id=ids.indexOf(link._id);
   return a;
 });
 return digest({key:keyForItem(item),mechanics,activities:parts,flags,
   effects:effects.map(({_id,_stats,origin,sort,...e})=>e)});
}
