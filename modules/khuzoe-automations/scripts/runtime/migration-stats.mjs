import {canonical,digest} from "./migration.mjs";
import {scope,values} from "./provider.mjs";
import {requireGM} from "./migration-world.mjs";
// Keep the exact v2 field layout and hashes. The optional local archive
// contains only the report's allowlisted mechanical values.
const finite=v=>typeof v==="number"&&Number.isFinite(v)?v:null;
// DAE booleans and numeric Khuzoe switches represent the same modifier.
const switches=v=>typeof v==="boolean"?Number(v):Array.isArray(v)?v.map(switches):
 v&&typeof v==="object"?Object.fromEntries(Object.entries(v).map(([k,x])=>[k,switches(x)])):v;
const special=actor=>["midi-qol","khuzoe-automations","chris-premades"].map(ns=>{
 const f=actor.flags?.[ns];
 return [...keys(f,"advantage","disadvantage","grants","superSaver","magicResistance","potentCantrip").map(switches),...keys(f,"concentrationSaveBonus","min","CR","senses")];
});
const sorted=obj=>Object.entries(obj??{}).sort(([a],[b])=>a.localeCompare(b));
const list=x=>typeof x==="string"?(x.trim()?[x.trim()]:[]):values(x).map(String).sort();
const keys=(o,...names)=>names.map(k=>o?.[k]??null);
const ordered=xs=>values(xs).slice().sort((x,y)=>String(x.id??x._id).localeCompare(y.id??y._id));
const skills=s=>sorted(s).map(([k,v])=>[k,...keys(v,"value","total","mod","passive","ability"),v?.prof?.multiplier,v?.prof?.flat,v?.bonuses?.check]);
export const temporary=new Set(["PF attuali","PF temporanei","Slot residui","Usi residui","Effetti attivi"]);
export function groups(actor){
 const s=actor.system??{},a=s.attributes??{},hp=a.hp??{};
 const items=ordered(actor.items);
 const acts=i=>ordered(i.system?.activities);
 const charges=i=>acts(i).filter(x=>x.uses?.max||x.uses?.spent);
 return {
  "PF massimi":finite(hp.effectiveMax??hp.max),"PF base":finite(hp.max),"CA":finite(a.ac?.value),"Competenza":finite(a.prof),
  "CD incantesimi":finite(a.spell?.dc??a.spelldc),"Livello":finite(s.details?.level),
  "Caratteristiche":sorted(s.abilities).map(([k,v])=>[k,v.value,v.mod,v.max]),
  "Tiri salvezza":sorted(s.abilities).map(([k,v])=>[k,v.proficient,v.save?.value??v.save,v.save?.mod,v.bonuses?.save]),
  "Abilità":skills(s.skills),"Strumenti":skills(s.tools),
  "Iniziativa":keys(a.init,"mod","total","bonus","ability"),
  "Velocità":keys(a.movement,"walk","fly","climb","swim","burrow","hover","units"),
  "Sensi":keys(a.senses?.ranges??a.senses,"darkvision","blindsight","tremorsense","truesight"),
  "Modificatori di tiri e condizioni":special(actor),
  "Resistenze e immunità":["dr","di","dv","ci","idr","idi","idv"].map(k=>[k,list(s.traits?.[k]?.value),s.traits?.[k]?.custom||""]),
  "Competenze e lingue":["languages","armorProf","weaponProf","toolProf"].map(k=>[k,list(s.traits?.[k]?.value),s.traits?.[k]?.custom]),
  "Bonus":Object.fromEntries(sorted(s.bonuses).map(([k,v])=>[k,keys(v,"attack","damage","save","check","skill","dc")])),
  "Classi e progressione":items.filter(i=>i.type==="class"||i.type==="subclass").map(i=>[i.id??i._id,i.system?.identifier,i.system?.levels,i.system?.spellcasting?.progression]),
  "Slot massimi":sorted(s.spells).map(([k,t])=>[k,t.level,t.max,t.override]),
  "Risorse":sorted(s.resources).map(([k,t])=>[k,t.max,t.sr,t.lr]),
  "Inventario e capacità":items.map(i=>[i.id??i._id,i.type,i.system?.quantity,i.system?.equipped,i.system?.attuned,i.system?.attunement,i.system?.prepared,i.system?.levels]),
  "Cariche massime":items.map(i=>[i.id??i._id,i.system?.uses?.max,charges(i).map(x=>[x.id??x._id,x.uses.max])]),
  "Effetti trasferiti":items.flatMap(i=>ordered(i.effects).filter(e=>e.transfer).map(e=>[i.id??i._id,e.id??e._id,e.disabled,e.isSuppressed,values(e.system?.changes??e.changes).map(c=>[c.key,c.type,c.value])])),
  "PF attuali":finite(hp.value),"PF temporanei":finite(hp.temp),
  "Slot residui":sorted(s.spells).map(([k,t])=>[k,t.value]),
  "Usi residui":[sorted(s.resources).map(([k,t])=>[k,t.value]),items.map(i=>[i.id??i._id,i.system?.uses?.spent,charges(i).map(x=>[x.id??x._id,x.uses.spent])])],
  "Effetti attivi":ordered(actor.effects).map(e=>[e.id??e._id,e.disabled,e.isSuppressed,e.duration?.expired])
 };
}
const schema=2;
const storageKey=()=>scope+".integrity."+schema+"."+game.world.id+"."+game.user.id;
function compatible(data){
 return data?.schema===schema&&data.world===game.world.id&&Array.isArray(data.actors);
}
export function previous(){
 requireGM();
 try{
   const data=JSON.parse(localStorage.getItem(storageKey()));
   if(compatible(data))return data;
 }catch{}
}
export function saveSnapshot(data){
 requireGM();
 if(!compatible(data))throw Error("Riferimento incompatibile con questo mondo o versione.");
 if(data.actors.some(row=>row.error))throw Error("Riferimento non salvato. Controlla le schede non leggibili.");
 localStorage.setItem(storageKey(),JSON.stringify(data));
}
export async function snapshot(actors=values(game.actors),signal,describe){
 requireGM();
 if(!globalThis.crypto?.subtle)throw Error("Confronto disponibile su localhost o HTTPS.");
 const rows=[];
 for(const a of actors){
   if(signal?.aborted)throw Error("Confronto interrotto");
   if(!["npc","character"].includes(a.type))continue;
   try{
     const fields=Object.entries(groups(a));
     const refs=await Promise.all(fields.map(async ([group,value])=>[group,value!==null&&typeof value==="object"?await digest(value):value]));
     const row={id:a.id??a._id,fields:Object.fromEntries(refs)};
     if(describe)row.details=describe(Object.fromEntries(fields));
     rows.push(row);
   }catch{rows.push({id:a.id??a._id,error:true});}
   if(rows.length%20===0)await new Promise(r=>setTimeout(r,0));
 }
 return {schema,at:Date.now(),world:game.world.id,actors:rows};
}
export function compare(before,after){
 if(before?.world!==after.world||before?.schema!==after.schema)throw Error("Confronto non compatibile");
 const a=new Map(before.actors.map(x=>[x.id,x])),b=new Map(after.actors.map(x=>[x.id,x]));
 const changes=[];
 for(const id of new Set([...a.keys(),...b.keys()])){
   const x=a.get(id),y=b.get(id);
   if(!x||!y||x.error||y.error){
     changes.push({id,group:!x?"Nuova scheda":!y?"Scheda assente":"Dati non leggibili",temporary:false});continue;
   }
   for(const k of Object.keys({...x.fields,...y.fields})){
     const left=x.fields[k],right=y.fields[k];
     if(canonical(left)!==canonical(right))changes.push({id,group:k,temporary:temporary.has(k),
       detail:typeof left==="number"&&typeof right==="number"?left+" → "+right:""});
   }
 }
 return changes.sort((a,b)=>Number(a.temporary)-Number(b.temporary));
}
