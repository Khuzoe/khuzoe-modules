import {configuration,shapeOf,categories} from "./compatibility.mjs";
import {withoutProfile,canonical,digest,fields,inspect,keyForItem,legacyKeys,projected,validate} from "./migration.mjs";
import {reviewed} from "./migration-signatures.mjs";
import {scope,values,primary} from "./provider.mjs";

export const pending=new Set();
export const decisionKey=()=>scope+".migration."+game.world.id+"."+game.user.id;
export function keptDecisions(){
 try{return new Map(JSON.parse(localStorage.getItem(decisionKey())??"[]"));}catch{return new Map();}
}
export function requireGM(write=false){
 if(!game.user?.isGM)throw Error("Analisi riservata al GM");
 if(write&&!primary())throw Error("Può applicare le modifiche solo il GM principale connesso.");
 if(write&&!globalThis.crypto?.subtle)throw Error("Apri il mondo su localhost o HTTPS per verificare le impronte.");
}
export const review=reason=>({state:"review",reason});
export const json=x=>JSON.parse(JSON.stringify(x));
export function stable(data){
 const d=json(data);
 delete d._stats;
 for(const e of d.effects??[])delete e._stats;
 return d;
}
export const stamp=data=>digest(stable(data));
const known=i=>["character","npc"].includes(i.type);
export function findItem(uuid){
 const p=uuid.split(".");
 if(p.length===2&&p[0]==="Item")return game.items?.get(p[1]);
 if(p.length===4&&p[0]==="Actor"&&p[2]==="Item"){
   const actor=game.actors.get(p[1]);
   if(actor&&known(actor))return actor.items.get(p[3]);
 }
}
const legacyModule=/^(?:midi-qol|dae|times-up|itemacro|cat|chris-premades|dfreds-convenient-effects)$/i;
const foreignCommand=/\b(?:MidiQOL|DAE|itemacro|game\.modules\.get\(["'](?:cat|dae|midi-qol)["']\)|cat\.(?:automations|utils|macros|effects))/i;
const hasData=x=>Array.isArray(x)?x.some(hasData):x&&typeof x==="object"?Object.values(x).some(hasData):Boolean(x);
function traces(x){
 const tags=new Set();
 for(const [k,v]of Object.entries(x?.flags??{}))if(legacyModule.test(k)&&hasData(v)){
   if(k==="midi-qol"&&Object.entries(v).every(([key,x])=>!hasData(x)||(["rollAttackPerTarget","removeAttackDamageButtons"].includes(key)&&x==="default")))continue;
   tags.add(k);
 }
 for(const c of x?.system?.changes??x?.changes??[])if(/^(?:macro\.|ATL\.|flags\.(?:midi-qol|dae|cat|itemacro)\.)/i.test(c.key))tags.add(c.key);
 if(foreignCommand.test(x?.command??""))tags.add("Macro");
 return [...tags];
}
export function legacy(data){
 return [...new Set([...legacyKeys(data),...traces(data),...Object.values(data.system?.activities??{}).flatMap(traces),...(data.effects??[]).flatMap(traces)])];
}
// Read token deltas directly. Instantiating every synthetic actor would prepare
// every scene, and applying changes there would overwrite token-specific data.
export function references(extra){
 const used=new Set(), altered=new Set(),external=[];
 function origin(e){
   const u=e?.origin;
   if(typeof u!=="string")return;
   const match=u.match(/^(Actor\.[^.]+\.Item\.[^.]+|Item\.[^.]+)(?:\.|$)/);
   if(match)used.add(match[1]);
   else if(u.includes(".Item."))altered.add(u.split(".Item.")[1].split(".")[0]);
 }
 for(const a of values(game.actors)){
   for(const e of values(a.effects)){
     origin(e);
     if(!e.flags?.[scope]&&e.flags?.cat?.automation?.source!==scope)extra?.(e,"effect",a.name);
   }
   for(const it of values(a.items)){
     for(const e of values(it.effects))if(e.origin!==it.uuid)origin(e);
     for(const activity of values(it.system?.activities)){
       for(const entry of values(activity.consumption?.targets)){
         if(typeof entry.target!=="string"||!entry.target)continue;
         if(entry.target.includes("Item."))external.push(entry.target);
         else if(entry.target!==it.id&&["itemUses","activityUses","material"].includes(entry.type))used.add("Actor."+a.id+".Item."+entry.target.split(".")[0]);
       }
     }
   }
   for(const f of values(a.system?.favorites))if(typeof f?.id==="string"&&f.id.includes("Activity."))external.push("Actor."+a.id+f.id);
 }
 for(const s of values(game.scenes))for(const t of values(s.tokens)){
   if(t.actorLink)continue;
   const d=t.delta?._source??t._source?.delta??{};
   for(const e of values(d.effects)){origin(e);extra?.(e,"token",s.name,t);}
   for(const it of values(d.items)){
     if(it._id&&t.actorId)used.add("Actor."+t.actorId+".Item."+it._id);
     for(const e of values(it.effects))origin(e);
     extra?.(it,"token",s.name,t);
   }
 }
 for(const macro of values(game.macros)){
   if(macro.command?.includes("Item.")||macro.command?.includes("Activity."))external.push(macro.command);
   extra?.(macro,"macro","Macro del mondo");
 }
 for(const it of values(game.items))for(const e of values(it.effects))origin(e);
 return item=>used.has(item.uuid)||altered.has(item.id)||external.some(s=>s.includes(item.uuid+".")||s.includes(".Item."+item.id+"."));
}
// Flag changed activity IDs explicitly before any conversion.
export function preview(plan){
 const info=f=>Object.keys(f.activities).length+" attività, "+f.effects.length+" effetti";
 return info(plan.before)+" invariati · si aggiunge solo il profilo Khuzoe. Flag originali conservati.";
}
export async function planItem(item,resolve,cache=new Map(),inUse=references()){
 const d=item.toObject(),key=keyForItem(d);
 const old=legacy(d);
 const id=d.system?.identifier;
 const info=configuration(d,old);
 const meta={...info,actor:item.parent?.name??"Oggetti del mondo",item:d.name,id:id??"",edition:d.system?.source?.rules??"",type:d.type,
   uuid:item.uuid,kind:item.parent?.type??"world",legacy:old};
 const answer=result=>({...meta,...result});
 if(item.pack||item.parent?.isToken||item.parent?.pack||item.parent&&!known(item.parent))return answer(review("Documento fuori dall’ambito di conversione"));
 if(d.flags?.[scope]?.manualOnly)return answer(review("Automazione gestita a mano"));
 if(d.flags?.cat?.automation?.source===scope||d.flags?.[scope]?.migratedBy){
   if(old.some(k=>k!=="cat"&&k!=="dae"&&k!=="midi-qol"&&!k.startsWith("flags.midi-qol.")))return answer(review("Khuzoe e un’altra automazione sulla stessa voce"));
   return answer({state:"existing",reason:"Già gestita da Khuzoe"});
 }
 const sig=reviewed[key];
 if(!d.flags?.[scope]?.compatibility&&!sig&&info.native&&["form","passive"].includes(info.category)){
   return answer({state:"native",reason:info.category==="form"?"Fusione riconosciuta · nessuna scrittura":"Passivo nativo · nessuna scrittura"});
 }
 if(sig?.model&&!cache.has(key)){
   const def=resolve?.(item);
   const uuid=!sig.modelRules||def?.rules===sig.modelRules?def?.uuid:undefined;
   cache.set(key,uuid?.startsWith("Compendium."+scope+".")?(await fromUuid(uuid))?.toObject():undefined);
 }
 const profile=d.flags?.[scope]?.compatibility;
 const result=await inspect(d,cache.get(key),{inUse:!!sig&&!profile&&inUse(item)});
 if(profile)return answer(result);
 if(result.state!=="ready"){
   if(info.category==="aid"&&!info.native)return answer(review("Aid · controlla attività ed effetti"));
   if(info.native&&info.category==="aid")return answer({state:"native",reason:"Aid riconosciuto · nessuna scrittura"});
   if(info.old&&result.state!=="review"&&!old.length)return answer(review("Reazione nel vecchio formato"));
   if(old.length&&result.state!=="review")return answer(review("Configurazione importata da verificare"));
   if(result.state==="recognized"&&!["2014","2024"].includes(String(meta.edition)))return answer(review("Edizione da verificare"));
   return answer(result);
 }
 if(!item.uuid||findItem(item.uuid)!==item)return answer(review("Documento non disponibile nel mondo"));
 if((d.effects??[]).some(e=>e.origin&&!e.origin.startsWith("Compendium.")&&e.origin!==item.uuid))return answer(review("Effetto collegato a una fonte esterna"));
 if((d.system?.sourceItem&&!/^class:[a-z0-9-]+$/.test(d.system.sourceItem))||d.flags?.["times-up"]||d.flags?.["dfreds-convenient-effects"])return answer(review("Collegamento o durata da conservare"));
 validate(result.before);
 const projectedItem=projected(d,result.after);
 if(canonical(withoutProfile(projectedItem))!==canonical(d))return answer(review("Il profilo altererebbe dati originali"));
 if(canonical(projected(projectedItem,result.before))!==canonical(d))return answer(review("Ripristino incompleto"));
 return answer({...result,detail:preview(result),beforeHash:await stamp(d),afterHash:await stamp(projectedItem)});
}
export async function scanWorld(resolve,{charactersOnly=false,imported=pending,tick,signal}={}){
 requireGM();
 const cache=new Map(),rows=[],tasks=[],groups=new Map();
 let characters=0,npcs=0;
 function extra(doc,kind,actor,token){
   const tags=kind==="token"&&doc.system?.activities?legacy(doc):traces(doc);
   if(!tags.length&&kind!=="token")return;
   if(kind==="token"&&!tags.length)return;
   const title=token?[token.name,doc.name].filter(Boolean).join(" · "):doc.name;
   rows.push({kind,actor,item:title||"Variante locale",uuid:token?.uuid??doc.uuid,type:kind,legacy:tags,
     ...review(kind==="token"?"Variante su token non collegato. Verifica nella scena.":kind==="effect"?"Effetto dell’attore. Verifica durata e modificatori.":"Verifica i richiami ai vecchi moduli." )});
 }
 const inUse=references(charactersOnly?null:extra);
 for(const a of values(game.actors)){
   if(!known(a)||charactersOnly&&a.type!=="character")continue;
   if(a.type==="character")characters++;else npcs++;
   tasks.push(...values(a.items));
 }
 if(!charactersOnly)tasks.push(...values(game.items));
 let done=0,now=Date.now();
 for(const it of tasks){
   if(signal?.aborted)throw Error("Analisi interrotta");
   try{
     const plan=await planItem(it,resolve,cache,inUse);
     const {before,after,...result}=plan;
     if(result.state==="review"&&globalThis.crypto?.subtle)result.reviewHash=await stamp(it.toObject());
     const row={...result,fresh:imported.has(it.uuid)};
     rows.push(row);
     if(row.type==="spell"&&row.id){
       const g=groups.get(row.id)??new Map();
       const key=canonical([row.edition,shapeOf(it._source??it.toObject())]);
       if(!g.has(key))g.set(key,[]);
       g.get(key).push(row);groups.set(row.id,g);
     }
   }catch{rows.push({kind:it.parent?.type??"world",actor:it.parent?.name??"Oggetti del mondo",item:it.name,uuid:it.uuid,legacy:[],...review("Dati incompleti o modello non disponibile")});}
   if(++done%20===0&&Date.now()-now>=15){
     tick?.(done,tasks.length);await new Promise(r=>setTimeout(r,0));now=Date.now();
   }
 }
 let variants=0;
 for(const g of groups.values())if(g.size>1){
   variants++;let index=0;
   for(const bucket of g.values()){
     index++;for(const row of bucket){row.variant=index;row.variants=g.size;}
   }
 }
 return {rows,characters,npcs,variants,items:tasks.length};
}
export function trackImports(){
 const add=it=>{
   if(!game.user?.isGM||it.pack||it.parent?.pack||it.parent?.isToken||!it.uuid)return;
   if(pending.size>=5000)pending.delete(pending.values().next().value);
   pending.add(it.uuid);
 };
 Hooks.on("createItem",add);
 Hooks.on("createActor",a=>{if(game.user?.isGM&&known(a)&&!a.pack)for(const it of values(a.items))add(it);});
 Hooks.on("deleteItem",it=>pending.delete(it.uuid));
 Hooks.on("deleteActor",a=>{if(game.user?.isGM)for(const it of values(a.items))pending.delete(it.uuid);});
}

// A GM can share these counts without sharing any document identifiers,
// player names, descriptions, flag values or executable content.
export function migrationSummary(rows){
 const groups=new Map();
 for(const r of rows){
   const edition=["2014","2024"].includes(String(r.edition))?String(r.edition):"other";
   const type=["weapon","equipment","consumable","spell","feat","class","subclass","tool","race","background"].includes(r.type)?r.type:"other";
   const key=edition+":"+type+":"+r.id;
   const model=Object.hasOwn(reviewed,key)?key:null;
   const modules=[...new Set((r.legacy??[]).map(x=>{
     if(/midi/i.test(x))return "Midi";
     if(/dae|times-up/i.test(x))return "DAE";
     if(/premades/i.test(x))return "Premades";
     if(/macro/i.test(x))return "Macro";
     if(/^cat$/i.test(x))return "CAT";
     return "other";
   }))].sort();
   const group={kind:r.kind,type,edition,state:r.prior??r.state,model,modules,
     category:Object.hasOwn(categories,r.category)?r.category:"ordinary",variant:!!r.variants};
   const id=JSON.stringify(group);
   if(!groups.has(id))groups.set(id,{...group,count:0});
   groups.get(id).count++;
 }
 return {schema:1,rows:rows.length,groups:[...groups.values()]};
}
