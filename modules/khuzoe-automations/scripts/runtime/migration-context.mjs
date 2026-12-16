// Diagnostic context is gathered only for the GM's explicit local export.
// Never serialize documents, macro bodies, effect descriptions or user settings.
import {scope,values} from "./provider.mjs";
import {oldModules} from "./compat-cast.mjs";
import {groups} from "./migration-stats.mjs";
import {MODIFIERS,TRAITS,namespaces,ref,code,scalar,asText,mechanical,displayValues,effectPath} from "./migration-values.mjs";

export const cleanName=str=>String(str??"").replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").trim().slice(0,120);
const tech=s=>typeof s==="string"&&/^[\w.-]{1,90}$/.test(s)?s:"?";
const modules=["midi-qol","dae","cat","chris-premades","itemacro","lib-wrapper","socketlib",scope,"khuzoe-auras","times-up"];
function settings(){
 const result=[];
 for(const key of ["automationEngine","engineLegacy"]){
  try{
   const value=game.settings.get(scope,key);
   if(Array.isArray(value))result.push(key+" = "+value.length+" eccezioni "+value.map(tech).join(", "));
   else if(typeof value==="boolean")result.push(key+" = "+scalar(value));
  }catch{}
 }
 return result;
}
export function environment(){
 const found=values(game.modules).filter(m=>m.active).map(m=>tech(m.id)+"@"+tech(m.version)).sort();
 const list=modules.map(id=>{
  const mod=game.modules?.get?.(id);
  return id+" "+(mod?tech(mod.version)+(mod.active?" attivo":" disattivato"):"assente");
 });
 const blocked=oldModules();
 return [
  "Foundry "+tech(game.version)+" · "+tech(game.system?.id)+" "+tech(game.system?.version)+" · lingua "+tech(game.i18n?.lang),
  "Profili di compatibilità · "+(blocked.length?"sospesi con "+blocked.join(", "):"nessun blocco dai moduli precedenti"),
  ...settings(),...list,"Tutti i moduli attivi ("+found.length+") · "+(found.join(", ")||"nessuno")
 ];
}
const flagNamespaces=[...namespaces,"dae","cat","itemacro","dnd5e"];
const marks=doc=>flagNamespaces.filter(k=>doc?.flags?.[k]&&Object.keys(doc.flags[k]).length).join(", ");
const name=(doc,names)=>names&&doc?.name?' «'+cleanName(doc.name)+'»':"";
function itemLabel(item,names){
 const s=item.system??{},p=item.flags?.[scope]?.compatibility;
 const rules=["2014","2024"].includes(s.source?.rules)?s.source.rules:"?";
 const fields=[ref(item.id)+name(item,names),tech(item.type),code(s.identifier)??"id personalizzato",rules];
 if(p){
  fields.push("profilo Khuzoe"+(p.modelRules==="2014"?" → 2014":""));
  if(typeof p.key==="string"&&/^(?:2014|2024):[a-z]+:[a-z0-9-]{1,60}$/.test(p.key))fields.push("regola "+p.key);
 }
 if(item.flags?.[scope]?.manualOnly)fields.push("solo manuale");
 for(const k of ["equipped","attuned","attunement","prepared","quantity"])if(s[k]!=null)fields.push(k+"="+scalar(s[k]));
 if(s.equipped&&s.properties?.has?.("stealthDisadvantage"))fields.push("svantaggio Furtività");
 if(item.type==="equipment"&&s.equipped){
  if(code(s.type?.value))fields.push("tipo="+s.type.value);
  if(Number.isFinite(s.armor?.value))fields.push("CA="+s.armor.value);
 }
 const flags=marks(item);
 if(flags)fields.push("tracce "+flags);
 return fields.join(" · ");
}
function effectLines(e,names,owner,applied){
 const changes=values(e.system?.changes??e.changes);
 const flags=marks(e);
 const state=[e.disabled?"disabilitato":"abilitato",e.isSuppressed?"soppresso":"",e.duration?.expired?"scaduto":"",
  e.transfer?"trasferibile":"",applied?.has(e)?"applicabile":"",flags?"tracce "+flags:""].filter(Boolean);
 const conditions=values(e.statuses).map(code).filter(Boolean);
 if(conditions.length)state.push("condizioni "+conditions.join(", "));
 const lines=["  Effetto "+ref(e.id)+name(e,names)+" · "+owner+" · "+state.join(" · ")];
 for(const c of changes){
  const key=effectPath(c.key);
  const type=code(c.type)??scalar(c.mode)??"?";
  const signed=key==="system.attributes.movement.all"&&typeof c.value==="string"&&/^[+*/-]\d{1,3}(?:\.\d{1,3})?$/.test(c.value);
  const v=signed?c.value:key.startsWith("system.traits.")&&code(c.value)||scalar(c.value);
  lines.push("    "+key+" · tipo "+type+" · valore "+asText(v)+(Number.isFinite(c.priority)?" · priorità "+c.priority:""));
 }
 return lines;
}
function rawLines(actor,changed){
 const raw=actor._source;
 if(!raw?.system)return ["Dati di base non disponibili."];
 const base=groups({system:raw.system,flags:raw.flags});
 const lines=[];
 for(const group of changed){
  if(["Inventario e capacità","Cariche massime","Usi residui","Classi e progressione","Effetti attivi","Effetti trasferiti"].includes(group))continue;
  const data=base[group];
  if(data===undefined)continue;
  const shown=data&&typeof data==="object"?displayValues(mechanical(group,data)).join(" | "):asText(data);
  lines.push("  "+group+" · "+(shown||"nessuna voce standard salvata"));
 }
 return lines.length?["Base salvata ora, prima del calcolo degli effetti (non è il riferimento storico)",...lines]:[];
}
export function traceActor(actor,changed,names=false){
 const lines=[];
 if(!actor)return ["Scheda non disponibile in questo mondo."];
 try{
  const s=actor.system??{},a=s.attributes??{},f=actor.flags?.dnd5e??{};
  lines.push("Dati attuali · livello "+asText(scalar(s.details?.level))+" · GS "+asText(scalar(s.details?.cr))+
   " · competenza "+asText(scalar(a.prof))+" · CA "+asText(scalar(a.ac?.value))+" · PF max "+asText(scalar(a.hp?.effectiveMax??a.hp?.max)));
  const statuses=values(actor.statuses).map(code).filter(Boolean);
  if(changed.has("CA")){
   const ac=a.ac??{},source=actor._source?.system?.attributes?.ac??{};
   const describeAC=entry=>["calc","flat","base","dex","shield","bonus","cover","value"].map(k=>
    k+"="+(k==="calc"?code(entry[k])??"—":asText(scalar(entry[k])))).join(" · ");
   lines.push("CA di base · "+describeAC(source),"CA calcolata · "+describeAC(ac));
  }
  if(changed.has(TRAITS))for(const k of ["dr","di","dv"]){
   const bypass=values(s.traits?.[k]?.bypasses).map(code).filter(Boolean);
   if(bypass.length)lines.push("Eccezioni "+k+" · "+bypass.join(", "));
  }
  lines.push("Condizioni · "+(statuses.join(", ")||"nessuna")+" · osservatore "+asText(scalar(f.observantFeat))+" · tuttofare "+asText(scalar(f.jackOfAllTrades)));
  if(changed.has("Abilità")||changed.has("Strumenti")||changed.has(MODIFIERS)){
   for(const [k,v]of Object.entries(s.skills??{})){
    if(!code(k))continue;
    const ability=s.abilities?.[v.ability],source=actor._source?.system?.skills?.[k];
    lines.push("  "+k+" · "+(code(v.ability)??"?")+" "+asText(scalar(ability?.value))+
     " · grado base "+asText(scalar(source?.value))+" · grado "+asText(scalar(v.value))+" · mod "+asText(scalar(v.mod))+
     " · competenza "+asText(scalar(v.prof?.flat))+" · bonus "+asText(scalar(v.bonus))+
     " · totale "+asText(scalar(v.total))+" · passiva "+asText(scalar(v.passive))+" · modalità "+asText(scalar(v.roll?.mode))+
     " · modalità caratteristica "+asText(scalar(ability?.check?.roll?.mode)));
   }
  }
  const prepared=groups(actor);
  for(const g of [TRAITS,MODIFIERS,"Bonus"]){
   if(changed.has(g))continue;
   const data=displayValues(mechanical(g,prepared[g]));
   if(data.length)lines.push(g+" (contesto attuale) · "+data.join(" | "));
  }
  lines.push(...rawLines(actor,changed));
  const items=values(actor.items),all=new Set(),origins=new Map();
  if(typeof actor.allApplicableEffects==="function")for(const e of actor.allApplicableEffects())all.add(e);
  for(const e of values(actor.effects))origins.set(e,"scheda");
  const inventory=changed.has("Inventario e capacità")||changed.has("Cariche massime")||changed.has("Usi residui")||changed.has("Classi e progressione");
  const itemsShown=[];
  for(const item of items){
   const effects=values(item.effects);
   const relevant=effects.filter(e=>e.transfer||all.has(e)||changed.has("Effetti trasferiti"));
   const hasLegacy=namespaces.concat("dae","cat","itemacro").some(k=>item.flags?.[k]&&Object.keys(item.flags[k]).length);
   if(inventory||relevant.length||hasLegacy||item.system?.equipped||["class","subclass"].includes(item.type))itemsShown.push(itemLabel(item,names));
   for(const e of relevant)origins.set(e,"oggetto "+ref(item.id));
  }
  for(const e of all)if(!origins.has(e))origins.set(e,"applicabile");
  lines.push("Oggetti pertinenti · "+itemsShown.length+" su "+items.length,...itemsShown.map(t=>"  "+t));
  lines.push("Effetti di scheda, trasferibili e applicabili · "+origins.size);
  for(const [e,source]of origins)lines.push(...effectLines(e,names,source,all));
 }catch{lines.push("Contesto supplementare incompleto. Verificare la scheda nel client GM.");}
 return lines;
}
