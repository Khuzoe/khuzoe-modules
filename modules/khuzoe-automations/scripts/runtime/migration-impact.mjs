// Views are a projection of the GM's comparison. Keep its original groups,
// order, hashes and TXT markers even when one group contains several kinds.
import {abilities,skills,flagLabel,MODIFIERS,TRAITS} from "./migration-values.mjs";
import {nativeCombat} from "./combat-provider.mjs";

export const views={game:"In gioco",review:"Da verificare",technical:"Tecniche",state:"Stato e risorse",all:"Tutte"};
const order=["game","review","state","technical"];

// Match the allowlisted keys of the v2 projection, never a translated delta
// string, an actor ID, a name or the presence of a compatibility profile.
const rolls=new Map();
function registerRoll(ns,index,suffix,data={}){
 const other=flagLabel(1-ns,index)+suffix;
 rolls.set(flagLabel(ns,index)+suffix,{ns,other,...data});
}
for(const ns of [0,1]){
 for(const sign of [0,1]){
  const mode=sign===0?1:-1;
  for(const [id,title]of Object.entries(skills)){
   registerRoll(ns,sign," · abilità · "+title,{id,mode,title});
  }
  for(const title of [...Object.values(abilities),"tutti"]){
   for(const kind of ["prova","TS"])registerRoll(ns,sign," · caratteristica · "+kind+" · "+title);
  }
  for(const key of ["tutti","abilità · tutti","attacco · tutti","concentrazione","TS morte",
   ...["mwak","rwak","msak","rsak",...Object.values(abilities)].map(k=>"attacco · "+k)]){
   registerRoll(ns,sign," · "+key);
  }
 }
 for(const title of [...Object.values(abilities),"tutti"])registerRoll(ns,4," · "+title,{magic:title});
 registerRoll(ns,3," · Destrezza");
 registerRoll(ns,5,"");
}

const on=v=>v==="attivo"||v==="sì";
const known=v=>v==null||on(v)||v==="disattivo"||v==="no";
function modifier({key,from,to},actor,current,previous){
 const roll=rolls.get(key);
 if(!roll||!known(from)||!known(to)){
  return ["review","La chiave o il valore del modificatore richiede una verifica sull’effetto di origine."];
 }
 if(on(from)===on(to)){
  return ["technical","La rappresentazione del modificatore cambia, il suo stato resta invariato."];
 }
 // Khuzoe checks both namespaces for these exact switches. Compare the
 // combined state so a rename is not presented as a lost and a gained roll.
 const otherNow=current?.[roll.other];
 const otherBefore=previous.has(roll.other)?previous.get(roll.other):otherNow;
 if(nativeCombat()&&(on(from)||on(otherBefore))&&(on(to)||on(otherNow))){
  return ["technical","Il motore Khuzoe riconosce entrambe le chiavi. Il modificatore resta attivo."];
 }
 if(roll.ns===0&&roll.id&&on(from)&&!on(to)&&actor?.system?.skills?.[roll.id]?.roll?.mode===roll.mode){
  const what=roll.mode===1?"il vantaggio":"lo svantaggio";
  return ["technical","Manca il flag Midi. D&D 5e registra già "+what+" in "+roll.title+". Eventuali modificatori opposti possono compensarlo."];
 }
 if(roll.magic){
  const suffix=roll.magic==="tutti"?"":" ("+roll.magic+")";
  return ["game","La resistenza magica incide sui tiri salvezza contro gli incantesimi. Verifica la capacità che la concede.",
   "Vantaggio sui TS contro incantesimi"+suffix+" · "+(on(to)?"attivato":"rimosso")];
 }
 return ["game"];
}

function classify(row,entry,actor,previous){
 if(row.record||row.missing)return ["review"];
 if(row.temporary)return ["state"];
 if(!entry)return ["review"];
 if(row.group===MODIFIERS)return modifier(entry,actor,row.current,previous);
 if(row.group==="Effetti trasferiti")return ["review","Verifica cosa conferisce l’effetto dell’oggetto. Gli eventuali cambiamenti ai valori calcolati compaiono anche nella vista In gioco."];
 if([entry.from,entry.to].includes("personalizzato")||row.group===TRAITS&&entry.key.endsWith(" · testo personalizzato")){
  return ["review","Il confronto contiene valori personalizzati. Verifica il testo o la formula sulla scheda."];
 }
 return ["game"];
}

// Assign individual deltas, so a technical change never hides a real one on
// the same sheet or even within the same group of roll modifiers.
export function classifyRow(row,entries,actor){
 const parts=new Map();
 const previous=row.group===MODIFIERS?new Map(entries.map(e=>[e.key,e.from])):null;
 for(const entry of entries.length?entries:[null]){
  const [kind,reason,preview]=classify(row,entry,actor,previous);
  if(!parts.has(kind))parts.set(kind,{kind,lines:[],reasons:new Set(),preview});
  const part=parts.get(kind);
  if(entry)part.lines.push(entry.text);
  if(reason)part.reasons.add(reason);
 }
 return order.filter(k=>parts.has(k)).map(k=>{
  const {kind,lines,reasons,preview}=parts.get(k);
  return {kind,lines,preview,impact:[...reasons].join(" ")||row.impact};
 });
}

export function panelViews(cards){
 const result=Object.fromEntries(Object.keys(views).map(id=>[id,[]]));
 for(const card of cards){
  const sections=card.rows.flatMap(row=>row.parts.map(part=>({...row,...part})));
  sections.sort((a,b)=>order.indexOf(a.kind)-order.indexOf(b.kind));
  result.all.push({...card,rows:sections});
  for(const kind of order){
   const rows=sections.filter(r=>r.kind===kind);
   if(rows.length)result[kind].push({...card,rows});
  }
 }
 return result;
}
