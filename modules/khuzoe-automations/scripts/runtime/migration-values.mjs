// Read-only projection. Neither a flag tree nor a formula, command, UUID or name
// goes into the reference. Keep groups() in migration-stats unchanged for v2.
import {canonical} from "./migration.mjs";
import {scope} from "./provider.mjs";

export const MODIFIERS="Modificatori di tiri e condizioni",TRAITS="Resistenze e immunità";
export const namespaces=["midi-qol",scope,"chris-premades"];
export const abilities={str:"Forza",dex:"Destrezza",con:"Costituzione",int:"Intelligenza",wis:"Saggezza",cha:"Carisma"};
export const skills={acr:"Acrobazia",ani:"Addestrare animali",arc:"Arcano",ath:"Atletica",dec:"Inganno",his:"Storia",
 ins:"Intuizione",itm:"Intimidire",inv:"Indagare",med:"Medicina",nat:"Natura",prc:"Percezione",prf:"Intrattenere",
 per:"Persuasione",rel:"Religione",slt:"Rapidità di mano",ste:"Furtività",sur:"Sopravvivenza"};
const traits=["Resistenze","Immunità ai danni","Vulnerabilità","Immunità alle condizioni","IDR","IDI","IDV"];
const damage={acid:"acido",bludgeoning:"contundenti",cold:"freddo",fire:"fuoco",force:"forza",lightning:"fulmine",necrotic:"necrotici",
 piercing:"perforanti",poison:"veleno",psychic:"psichici",radiant:"radiosi",slashing:"taglienti",thunder:"tuono",
 charmed:"affascinato",frightened:"spaventato",poisoned:"avvelenato",paralyzed:"paralizzato",stunned:"stordito",
 restrained:"trattenuto",prone:"prono",petrified:"pietrificato",blinded:"accecato",deafened:"assordato",exhaustion:"indebolimento"};
const flags=["advantage","disadvantage","grants","superSaver","magicResistance","potentCantrip","concentrationSaveBonus","min","CR","senses"];
const flagLabels=["Vantaggio","Svantaggio","Concede","Super Saver","Resistenza magica","Trucchetto potente","Bonus concentrazione","Minimo","CR","Sensi"];
export const flagLabel=(i,j)=>flagLabels[j]+" ("+namespaces[i]+")";
const terms={...skills,...abilities,...damage,all:"tutti",attack:"attacco",ability:"caratteristica",skill:"abilità",save:"TS",check:"prova",
 deathSave:"TS morte",concentration:"concentrazione",advantage:"vantaggio",disadvantage:"svantaggio",bonus:"bonus",rwak:"rwak",mwak:"mwak",rsak:"rsak",msak:"msak"};
export const code=value=>typeof value==="string"&&/^[a-z][a-z0-9_-]{0,40}$/i.test(value)&&!/[0-9A-Za-z]{16}/.test(value)?value:null;
const label=(dict,k,index)=>Object.hasOwn(dict,k)?dict[k]:code(k)??"voce "+(index+1);
const empty=v=>v==null||v==="";
export function scalar(v){
 if(empty(v))return null;
 if(typeof v==="number"&&Number.isFinite(v))return v;
 if(typeof v==="boolean"||v==="true"||v==="false")return v===true||v==="true"?"sì":"no";
 if(typeof v==="string"&&/^[+-]?\d{1,7}(?:\.\d{1,8})?$/.test(v))return Number(v);
 if(typeof v==="string"&&/^[+-]?\d{1,3}d\d{1,3}(?:[+-]\d{1,3})?$/.test(v))return v;
 return "personalizzato";
}
export const asText=v=>v==null?"—":String(v);
function entries(out,prefix,names,row){
 names.forEach((name,i)=>{
  if(!empty(row[i]))out[prefix+name]=scalar(row[i]);
 });
}
function flagsOf(out,node,prefix,depth=0){
 if(empty(node))return;
 if(depth<6&&typeof node==="object"){
  let other=0;
  for(const [k,v]of Object.entries(node)){
   if(Object.hasOwn(terms,k))flagsOf(out,v,prefix+" · "+terms[k],depth+1);
   else other++;
  }
  if(other)out[prefix+" · altre chiavi"]=other;
 }else{
  const value=scalar(node);
  const toggle=flagLabels.slice(0,6).some(k=>prefix.startsWith(k+" ("))&&!prefix.includes(" · bonus");
  out[prefix]=toggle&&value===1?"attivo":toggle&&value===0?"disattivo":value;
 }
}
const signed=n=>typeof n==="number"&&n>0?"+"+n:asText(n);
export function mechanical(group,raw){
 const out=Object.create(null);
 if(group==="Bonus"&&raw)raw=Object.entries(raw).map(([k,row])=>[k,...row]);
 if(!Array.isArray(raw))return out;
 switch(group){
  case "Abilità":case "Strumenti":
   raw.forEach(([k,value,total,mod,passive,ability,mult,flat,bonus],i)=>{
    const prefix=label(skills,k,i)+" · ";
    entries(out,prefix,["totale","passiva","modificatore","grado","moltiplicatore","competenza","bonus prova"],[total,passive,mod,value,mult,flat,bonus]);
    if(ability)out[prefix+"caratteristica"]=label(abilities,ability,i);
   });
   break;
  case "Caratteristiche":case "Tiri salvezza":
   raw.forEach(([k,...v],i)=>entries(out,label(abilities,k,i)+" · ",group==="Caratteristiche"?
    ["punteggio","modificatore","massimo"]:["competenza","totale","modificatore","bonus"],v));
   break;
  case "Iniziativa":entries(out,"",["Modificatore","Totale","Bonus"],raw);
   if(raw[3])out.Caratteristica=label(abilities,raw[3],0);
   break;
  case "Velocità":entries(out,"",["Camminare","Volare","Scalare","Nuotare","Scavare","Fluttuare"],raw);
   if(code(raw[6]))out.Unità=raw[6];break;
  case "Sensi":entries(out,"",["Scurovisione","Vista cieca","Percezione tellurica","Vista pura"],raw);break;
  case TRAITS:case "Competenze e lingue":{
   const names=group===TRAITS?traits:["Lingue","Armature","Armi","Strumenti"];
   raw.forEach(([,list,custom],i)=>{
    for(const [n,k] of (list??[]).entries())out[names[i]+" · "+label(damage,k,n)]="presente";
    if(custom)out[names[i]+" · testo personalizzato"]="presente";
   });break;
  }
  case MODIFIERS:
   raw.forEach((block,i)=>block.forEach((node,j)=>flagsOf(out,node,flagLabel(i,j))));
   break;
  case "Bonus":
   raw.forEach(([k,...v],i)=>entries(out,label(terms,k,i)+" · ",["attacco","danno","TS","prova","abilità","CD"],v));break;
  case "Slot massimi":case "Slot residui":case "Risorse":
   raw.forEach(([k,...v],i)=>entries(out,(code(k)??"Voce "+(i+1))+" · ",group==="Slot massimi"?["livello","massimo","override"]:
    group==="Risorse"?["massimo","riposo breve","riposo lungo"]:["disponibili"],v));break;
  case "Classi e progressione":
   raw.forEach(([id,identifier,level,progression,ability])=>{
    const prefix=(code(identifier)??"Classe")+" "+ref(id)+" · ";
    entries(out,prefix,["livello"],[level]);
    if(code(progression))out[prefix+"progressione"]=progression;
    if(code(ability))out[prefix+"caratteristica"]=ability;
   });break;
  case "Inventario e capacità":
   for(const [id,type,quantity,equipped,attuned,attunement,prepared,level]of raw){
    const prefix=ref(id)+" · ";
    out[prefix+"tipo"]=code(type)??"altro";
    entries(out,prefix,["quantità","equipaggiato","in sintonia","sintonia","preparato","livello"],[quantity,equipped,attuned,attunement,prepared,level]);
   }break;
  case "Cariche massime":case "Usi residui":{
   const spent=group==="Usi residui";
   if(spent)raw[0].forEach(([k,n],i)=>entries(out,(code(k)??"Risorsa "+(i+1))+" · ",["spesi"],[n]));
   for(const [id,n,activities]of spent?raw[1]:raw){
    const title=spent?" · spesi":" · massimo";
    entries(out,ref(id),[title],[n]);
    for(const [aid,x]of activities)entries(out,ref(id)+" / "+ref(aid),[title],[x]);
   }break;
  }
  case "Effetti attivi":case "Effetti trasferiti":
   for(const row of raw){
    const [item,id,disabled,suppressed,changes]=group==="Effetti attivi"?[null,...row]:row;
    const prefix=(item?ref(item)+" / ":"")+ref(id);
    out[prefix]=disabled?"disabilitato":suppressed?"soppresso":changes===true?"scaduto":"abilitato";
    if(Array.isArray(changes))changes.forEach(([key,type,value],i)=>{
     out[prefix+" · "+(i+1)+" "+effectPath(key)+" "+(code(type)??scalar(type)??"")]=scalar(value);
    });
   }break;
 }
 return out;
}
// Short, stable display references only. Never used as proof of equality.
export function ref(id){
 let hash=2166136261;
 for(const ch of String(id))hash=Math.imul(hash^ch.charCodeAt(0),16777619);
 return "#"+(hash>>>0).toString(16).padStart(8,"0");
}
export function describe(fields){
 return Object.fromEntries(Object.entries(fields).filter(([,v])=>v&&typeof v==="object").map(([g,v])=>[g,mechanical(g,v)]));
}
export function differenceEntries(before,after){
 const lines=[];
 for(const k of new Set([...Object.keys(before),...Object.keys(after)])){
  const a=Object.hasOwn(before,k)?before[k]:null,b=Object.hasOwn(after,k)?after[k]:null;
  if(canonical(a)===canonical(b))continue;
  const delta=Number.isFinite(a)&&Number.isFinite(b)?" ("+signed(Math.round((b-a)*1000)/1000)+")":"";
  const side=v=>v==null&&[a,b].some(x=>["attivo","disattivo","presente"].includes(x))?"assente":asText(v);
  lines.push({key:k,from:a,to:b,text:k+"  "+side(a)+" → "+side(b)+delta});
 }
 return lines;
}
export const differences=(before,after)=>differenceEntries(before,after).map(d=>d.text);
export function displayValues(details){
 return Object.entries(details??{}).map(([k,v])=>k+" = "+asText(v));
}
// Only state consequences that follow directly from the measured totals.
export function impact(group,before,after,otherwise){
 const changed=[...new Set([...Object.keys(before),...Object.keys(after)])].filter(k=>before[k]!==after[k]);
 if(!changed.length)return otherwise;
 if(group==="Abilità"&&changed.every(k=>k.endsWith(" · passiva"))){
  return "Differenza limitata alle passive. I totali delle prove registrate coincidono. Verifica vantaggio e svantaggio sul rilevamento senza tiro.";
 }
 if(group===TRAITS){
  const removed=changed.filter(k=>before[k]==="presente"&&!after[k]&&!k.includes("personalizzato"));
  const gained=changed.filter(k=>after[k]==="presente"&&!before[k]&&!k.includes("personalizzato"));
  const parts=[];
  if(removed.length)parts.push("Voci rimosse dalla scheda calcolata · "+removed.join(", ")+".");
  if(gained.length)parts.push("Voci aggiunte nella scheda calcolata · "+gained.join(", ")+".");
  if(parts.length)return parts.join(" ")+" "+otherwise;
 }
 const a=before[group],b=after[group];
 if(group==="CA"&&Number.isInteger(a)&&Number.isInteger(b)){
  const min=Math.min(a,b),max=Math.max(a,b)-1;
  return "A parità di altri bonus, con un totale "+(min===max?"di "+min:"tra "+min+" e "+max)+
   (a>b?" un attacco ordinario ora può colpire.":" un attacco ordinario ora può mancare.")+" "+otherwise;
 }
 return otherwise;
}
export const advice={
 "PF massimi":"Cambia la soglia massima di cura. Controlla bonus e riduzioni dei PF.",
 "PF base":"Controlla dadi vita, Costituzione e bonus permanenti ai PF.",
 "CA":"Confronta la soglia per essere colpiti e verifica armatura, scudo ed effetti.",
 "Competenza":"Controlla il bonus applicato a prove, TS e attacchi competenti.",
 "CD incantesimi":"Verifica la difficoltà dei tiri salvezza contro gli incantesimi.",
 "Livello":"Verifica la progressione delle classi e i valori derivati.",
 "Caratteristiche":"Verifica i modificatori usati da attacchi, abilità e TS.",
 "Tiri salvezza":"Prova un TS per la caratteristica indicata e controlla la competenza.",
 "Abilità":"Controlla i totali delle prove e le passive. Per una passiva diversa prova anche il rilevamento senza tiro.",
 "Strumenti":"Verifica caratteristica e competenza della prova con lo strumento.",
 "Iniziativa":"Controlla il totale usato per entrare nel combattimento.",
 "Velocità":"Verifica distanze disponibili, unità di misura e modalità di movimento.",
 "Sensi":"Verifica le distanze dei sensi e il rilevamento sulla scena.",
 [MODIFIERS]:"Prova il tiro interessato. Flag diversi possono produrre lo stesso risultato. Verifica vantaggio, svantaggio e condizioni.",
 [TRAITS]:"Controlla un danno del tipo indicato o l'applicazione della condizione. Verifica eccezioni e immunità.",
 "Competenze e lingue":"Controlla ciò che il personaggio sa usare e comprendere.",
 "Bonus":"Confronta i bonus nel dialogo del tiro e il risultato.",
 "Classi e progressione":"Verifica livelli, caratteristica da incantatore e progressione.",
 "Slot massimi":"Controlla gli slot disponibili a risorse piene.",
 "Risorse":"Verifica i limiti e il recupero al riposo.",
 "Inventario e capacità":"Verifica quantità, equipaggiamento, sintonia e preparazione.",
 "Cariche massime":"Controlla gli utilizzi disponibili per oggetto e attività.",
 "Effetti trasferiti":"Controlla i bonus conferiti dagli oggetti equipaggiati e le eventuali soppressioni.",
 "Nuova scheda":"Scheda presente solo nel controllo attuale.",
 "Scheda assente":"Verifica se la scheda è stata rimossa, ricreata o sostituita.",
 "Dati non leggibili":"La scheda non è confrontabile. Verifica permessi e caricamento."
};
const allowed=/^(?:system\.(?:skills|tools|abilities|attributes|traits|bonuses|spells|resources|details)|flags\.(?:midi-qol|chris-premades|khuzoe-automations|dae|dnd5e))(\.[a-z0-9_-]{1,15}){1,6}$/i;
export const effectPath=k=>typeof k==="string"&&allowed.test(k)&&!/(?:macro|command|script|uuid)/i.test(k)?k:"altra modifica";
