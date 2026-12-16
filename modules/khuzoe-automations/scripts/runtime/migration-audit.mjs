import {digest} from "./migration.mjs";
import {previous,saveSnapshot,snapshot,compare,groups,temporary} from "./migration-stats.mjs";
import {scope,values} from "./provider.mjs";
import {requireGM} from "./migration-world.mjs";
import {describe,mechanical,displayValues,differences,advice,impact,MODIFIERS,TRAITS} from "./migration-values.mjs";
import {environment,traceActor,cleanName} from "./migration-context.mjs";
import {skillFlags,physicalValues} from "./prepared-stats.mjs";

export const labels={change:"Valori diversi",check:"Da verificare",record:"Schede",state:"Stato e risorse"};
const hash=value=>typeof value==="string"&&/^[a-f0-9]{64}$/.test(value);
const pause=()=>new Promise(resolve=>setTimeout(resolve,0));
const codeFor=async id=>(await digest(["khuzoe-integrity",id])).slice(0,20);
function guard(signal){
 requireGM();
 if(signal?.aborted)throw Error("Controllo interrotto.");
}
// Preserve the v2 storage key and all comparison hashes. Only replace on
// explicit confirmation. One atomic write, including the optional details.
async function pack(details){
 if(!globalThis.CompressionStream||!globalThis.DecompressionStream)return {values:details};
 const zip=new Blob([JSON.stringify(details)]).stream().pipeThrough(new CompressionStream("gzip"));
 const bytes=new Uint8Array(await new Response(zip).arrayBuffer());
 let text="";
 for(let i=0;i<bytes.length;i+=16384)text+=String.fromCharCode(...bytes.subarray(i,i+16384));
 return {gzip:btoa(text)};
}
async function unpack(data){
 if(data.values)return data.values;
 const bytes=Uint8Array.from(atob(data.gzip),x=>x.charCodeAt(0));
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
 return new Response(stream).json();
}
export async function saveDetailed(now,baseline,signal){
 guard(signal);
 const archive=await pack(now.actors.map(x=>x.details));
 const clean={...now,actors:now.actors.map(({details,...row})=>row),archive};
 guard(signal);
 if((previous()?.at??null)!==(baseline?.at??null))throw Error("Il riferimento è cambiato in un’altra finestra. Riapri il controllo.");
 try{saveSnapshot(clean);}
 catch(e){
  if(e.name==="QuotaExceededError")throw Error("Spazio locale insufficiente. Riferimento invariato. Esporta il TXT prima di chiudere.");
  throw e;
 }
}
export async function readReference(){
 const before=previous();
 if(before?.archive)try{
  const details=await unpack(before.archive);
  if(!Array.isArray(details)||details.length!==before.actors.length)throw Error();
  before.actors.forEach((row,i)=>row.details=details[i]);
 }catch{before.partial=true;}
 return before;
}
export async function scanStats(signal){
 guard(signal);
 const now=await snapshot(undefined,signal,describe);
 guard(signal);
 now.environment=environment();
 return now;
}
// Use only literal values from a narrow set of D&D effect changes. These
// hypotheses never run macros or change a document, even in the backup.
function effectCandidates(actor,group,current){
 const options=[];
 const traits=new Map(),checks={};
 const effects=[...values(actor.effects),...values(actor.items).flatMap(i=>values(i.effects).filter(e=>e.transfer))];
 for(const effect of effects)for(const c of values(effect.system?.changes??effect.changes)){
  if(options.length>=48)return options;
  const check=/^flags\.midi-qol\.advantage\.ability\.check\.([a-z]{3})$/.exec(c.key);
  if(group===MODIFIERS&&check&&/^(?:true|1)$/.test(String(c.value)))checks[check[1]]=1;
  const flag=/^flags\.(midi-qol|khuzoe-automations)\.(advantage|disadvantage|magicResistance|superSaver)\.(skill\.)?([a-z]{3})$/.exec(c.key);
  if(group===MODIFIERS&&flag&&/^(?:true|1)$/.test(String(c.value))){
   const [,ns,type,skill,key]=flag,i=ns==="midi-qol"?0:1;
   const j={advantage:0,disadvantage:1,magicResistance:4,superSaver:3}[type];
   for(const v of [1,"1","true"]){
    const block=current[i].slice(),entry=block[j]??{};
    block[j]=skill?{...entry,skill:{...entry.skill,[key]:v}}:{...entry,[key]:v};
    options.push(current.map((row,index)=>index===i?block:row));
   }
  }
  const trait=/^system\.traits\.(dr|di|dv|ci|idr|idi|idv)\.value$/.exec(c.key);
  if(group===TRAITS&&trait&&typeof c.value==="string"&&/^[a-z-]{2,28}$/.test(c.value)){
   if(c.type==="custom"){
    if(!traits.has(trait[1]))traits.set(trait[1],new Set());
    traits.get(trait[1]).add(c.value);
   }
   options.push(current.map(([key,list,custom])=>key!==trait[1]?[key,list,custom]:
    [key,list.includes(c.value)?list.filter(x=>x!==c.value):[...list,c.value].sort(),custom]));
  }
 }
 if(traits.size)options.push(current.map(([k,list,custom])=>
  [k,[...new Set([...list,...(traits.get(k)??[])])].sort(),custom]));
 if(Object.keys(checks).length){
  const block=current[0].slice(),entry=block[0]??{},ability=entry.ability??{};
  block[0]={...entry,ability:{...ability,check:{...ability.check,...checks}}};
  options.push([block,...current.slice(1)]);
 }
 return options;
}
// An old local reference still contains the digest of the actual effect IDs.
// Check a bounded set of status changes against that digest, never the short
// display codes. Missing or edited effects may still require an older copy.
function stateCandidates(rows,transfer){
 if(rows.length>24||JSON.stringify(rows).length>24576)return [];
 const result=[[]],offset=transfer?2:1;
 const toggle=(test,j)=>rows.map((r,i)=>{
  if(!test(r,i))return r;
  const copy=r.slice();copy[j]=!r[j];return copy;
 });
 rows.forEach((_,i)=>{
  for(let j=offset;j<=3;j++)result.push(toggle((_,n)=>n===i,j));
  if(!transfer)result.push(rows.filter((_,n)=>n!==i));
 });
 if(transfer)for(const id of new Set(rows.map(r=>r[0])))result.push(toggle(r=>r[0]===id,3));
 result.push(toggle(()=>true,offset+1),rows.map(r=>r.map((v,j)=>j===offset+1?false:v)));
 return result;
}
// For an old reference, a candidate is evidence only when the SHA-256
// of the ENTIRE original group agrees. Never present a plausible delta as fact.
async function legacyMatch(actor,group,expected,rawCache){
 if(!actor||!["Abilità",MODIFIERS,TRAITS,"Velocità","Effetti attivi","Effetti trasferiti"].includes(group))return;
 let fields=rawCache.get(actor);
 if(!fields){fields=groups(actor);rawCache.set(actor,fields);}
 const current=fields[group],candidates=[];
 if(group==="Abilità"){
  candidates.push(current.map(row=>{
   const next=row.slice(),{advantage,disadvantage}=skillFlags(actor.flags,row[0],row[5]);
   if(Number.isFinite(row[4]))next[4]+=5*(Number(advantage)-Number(disadvantage));
   return next;
  }));
  for(const delta of [-5,5]){
   const edit=r=>r.map((v,k)=>k===4&&Number.isFinite(v)?v+delta:v);
   candidates.push(current.map(edit));
   current.forEach((r,i)=>{
    if(Number.isFinite(r[4]))candidates.push(current.map((x,j)=>j===i?edit(r):x));
   });
  }
 }else if(group==="Velocità"){
  if(current[6]==="ft")for(const sign of [-10,10])candidates.push(current.map((v,i)=>i<5&&v>0?v+sign:v));
 }else if(group==="Effetti attivi"||group==="Effetti trasferiti"){
  candidates.push(...stateCandidates(current,group==="Effetti trasferiti"));
 }else{
  candidates.push(groups({})[group]);
  if(group===TRAITS)candidates.push(current.map(([key,list,custom])=>
   [key,list.includes("physical")?physicalValues(list).sort():list,custom]));
  candidates.push(...effectCandidates(actor,group,current));
  if(actor._source?.system)candidates.push(groups({system:actor._source.system,flags:actor._source.flags})[group]);
  if(group===MODIFIERS){
   const [midi,khuzoe,cpr]=current;
   const armored=midi.slice(),penalty=midi[1]??{};
   armored[1]={...penalty,skill:{...penalty.skill,ste:1}};
   candidates.push([armored,khuzoe,cpr]);
   candidates.push([khuzoe,midi,cpr]);
   for(const drop of [0,1,2])candidates.push(current.map((row,i)=>i===drop?row.map(()=>null):row));
  }
 }
 const digests=await Promise.all(candidates.map(digest));
 const match=digests.indexOf(expected);
 if(match!==-1)return mechanical(group,candidates[match]);
}
const groupKey=(g,h)=>g+"|"+h;
function facts(now){
 const map=new Map();
 for(const actor of now.actors){
  if(!actor.details)continue;
  for(const [g,value]of Object.entries(actor.details))map.set(groupKey(g,actor.fields[g]),value);
 }
 return map;
}
function linkCounts(logs,at){
 const counts=new Map();
 for(const log of logs??[]){
  if(log.at<at||log.invalid)continue;
  for(const e of log.entries){
   const id=/^Actor\.([^.]+)\.Item\.[^.]+$/.exec(e.uuid)?.[1];
   if(!id)continue;
   const data=counts.get(id)??{done:0,restored:0,other:0};
   data[e.status==="done"?"done":e.status==="restored"?"restored":"other"]++;
   counts.set(id,data);
  }
 }
 return counts;
}
function stateOf(row){
 if(row.temporary)return "state";
 if(row.record)return "record";
 return row.lines.length?"change":"check";
}
export async function buildReport(before,now,{logs,signal}={}){
 guard(signal);
 const previousRows=new Map((before?.actors??[]).map(r=>[r.id,r]));
 const latest=new Map(now.actors.map(r=>[r.id,r]));
 const matches=facts(now),rawCache=new WeakMap(),actors=new Map(),totals=new Map();
 const attempts=linkCounts(logs,before?.at??now.at);
 const diffs=before?compare(before,now):now.actors.filter(a=>a.error).map(a=>({id:a.id,group:"Dati non leggibili"}));
 let verified=0,missing=0;
 for(const d of diffs){
  if(actors.size%20===0&&!actors.has(d.id)){await pause();guard(signal);}
  const actor=game.actors.get(d.id);
  if(!actors.has(d.id)){
   const count=values(actor?.items).filter(i=>i.flags?.[scope]?.compatibility).length;
   actors.set(d.id,{id:d.id,key:await codeFor(d.id),type:actor?.type==="character"?"PG":actor?"PNG":"—",
    name:actor?.name??"Scheda assente",count,log:attempts.get(d.id),rows:[]});
  }
  const group=d.group,x=previousRows.get(d.id),y=latest.get(d.id);
  const old=x?.fields?.[group],current=y?.fields?.[group];
  const row={...d,lines:[],impact:advice[group]??(temporary.has(group)?
   "Controlla consumi, riposi e durata degli effetti al momento delle due letture.":"Controlla la scheda.")};
  if(!x?.fields||!y?.fields)row.record=true;
  else if(hash(old)||hash(current)){
   row.expected=old;
   row.current=y.details?.[group]??{};
   const key=groupKey(group,old);
   let prior=x.details?.[group];
   if(prior)row.origin="riferimento dettagliato";
   else{
    prior=matches.get(key);
    if(!prior&&hash(old)){
     try{prior=await legacyMatch(actor,group,old,rawCache);}
     catch{ /* Keep the original difference visible when a live source is unreadable. */ }
     if(prior)matches.set(key,prior);
    }
    if(prior){row.origin="impronta precedente verificata";verified++;}
   }
   if(prior){
    row.lines=differences(prior,row.current);
    row.impact=impact(group,prior,row.current,row.impact);
    const stealth="Svantaggio (midi-qol) · abilità · Furtività";
    if(group===MODIFIERS&&row.lines.length===1&&prior[stealth]==="attivo"&&row.current[stealth]==null&&
       actor?.system?.skills?.ste?.roll?.mode===-1){
     row.impact="Manca il flag Midi. D&D 5e registra già lo svantaggio in Furtività. Eventuali vantaggi possono compensarlo.";
    }
    if(!row.lines.length)row.note="Impronta diversa, stessi valori esposti. Controlla impostazioni, formule ed effetti personalizzati.";
   }else{
    row.note="Valori precedenti non disponibili. Sono mostrati solo i dati attuali.";
    row.missing=true;missing++;
   }
  }else{
   row.origin="valori salvati";
   row.lines=differences({[group]:old},{[group]:current});
   row.impact=impact(group,{[group]:old},{[group]:current},row.impact);
  }
  row.state=stateOf(row);
  totals.set(group,(totals.get(group)??0)+1);
  actors.get(d.id).rows.push(row);
 }
 const priority={record:0,change:1,check:2,state:3};
 const cards=[...actors.values()];
 for(const card of cards){
  card.rows.sort((a,b)=>priority[a.state]-priority[b.state]);
  card.state=card.rows[0].state;
 }
 cards.sort((a,b)=>(b.type==="PG")-(a.type==="PG")||priority[a.state]-priority[b.state]||a.name.localeCompare(b.name,"it"));
 const changed=cards.filter(a=>a.rows.some(r=>!r.temporary));
 return {before,now,cards,verified,missing,changed:changed.length,linked:changed.filter(a=>a.count).length,
  states:diffs.filter(d=>d.temporary).length,unreadable:now.actors.filter(a=>a.error).length,
  totals:[...totals].sort((a,b)=>b[1]-a[1])};
}
export function activity(card){
 const l=card.log;
 return "Profili presenti "+card.count+(l?" · registro dal riferimento, collegamenti "+l.done+", ripristini "+l.restored+", altri esiti "+l.other:"");
}
const date=ts=>new Date(ts).toISOString();
export const marker="KHUZOE | INTEGRITÀ SCHEDE | 1";
export async function exportText(report,names=false,signal){
 guard(signal);
 const {now,before,cards}=report;
 const out=[marker,"Controllo "+date(now.at),before?"Riferimento "+date(before.at):"Nessun riferimento in questo browser.",
  "Nomi di schede, oggetti ed effetti "+(names?"inclusi":"omessi")+". Riferimenti tecnici locali. File per il GM.",
  "Schede lette "+now.actors.length+" · illeggibili "+report.unreadable+" · schede con differenze "+report.changed+
  " · variazioni di stato e risorse "+report.states,
  "Fra le schede con differenze · "+report.linked+" con profili Khuzoe ora, "+(report.changed-report.linked)+" senza profili visibili.",
  "Gruppi verificati tramite impronta "+report.verified+" · gruppi senza valori precedenti "+report.missing,
  "Variazioni per gruppo",...report.totals.map(([key,n])=>"  "+key+" · "+n),"",
  "Configurazione attuale",...now.environment,"","Configurazione di riferimento",...(before?.environment??["Non salvata nel riferimento precedente."]),"",
  "Il confronto riguarda valori preparati. Le differenze possono dipendere anche da effetti temporanei o moduli disattivati.",
  "Le tracce indicano cosa controllare, senza attribuire la causa. — indica un campo assente. I valori personalizzati sono oscurati.",
  "Le righe KZ1 permettono il riscontro su una copia precedente. Non servono per modificare le schede."];
 for(const [i,card]of cards.entries()){
  if(i%15===0){await pause();guard(signal);}
  const actor=game.actors.get(card.id);
  out.push("","=== "+card.type+" "+card.key+(names?" · "+cleanName(card.name):"")+" ===",activity(card));
  for(const r of card.rows){
   out.push("","["+labels[r.state]+"] "+r.group+(r.origin?" · "+r.origin:""));
   if(r.note)out.push(r.note);
   out.push(...r.lines.map(x=>"  "+x),"Controllo · "+r.impact);
   if(r.current){
    const lines=displayValues(r.current);
    out.push("Valori attuali",...(lines.length?lines.map(x=>"  "+x):["  Nessuna voce standard."]));
   }
   if(hash(r.expected))out.push(["KZ1",card.key,r.group,r.expected].join("|"));
  }
  out.push("",...traceActor(actor,new Set(card.rows.map(r=>r.group)),names));
 }
 guard(signal);
 return out.join("\r\n")+"\r\n";
}

// Read the GM's own TXT as plain text in an isolated pre-migration copy.
// Match both actor and exact v2 group fingerprint. No imports into Foundry.
export async function supplement(text,now,signal){
 guard(signal);
 const source=text.replace(/^\uFEFF/,"");
 if(!source.startsWith(marker+"\r\n")&&!source.startsWith(marker+"\n"))throw Error("Seleziona un TXT di integrità Khuzoe.");
 const requested=new Map();
 for(const line of source.split(/\r?\n/)){
  if(!line.startsWith("KZ1|"))continue;
  const [,key,group,expected]=line.split("|");
  if(!/^[a-f0-9]{20}$/.test(key)||!hash(expected)||(!Object.hasOwn(advice,group)&&!temporary.has(group)))continue;
  if(!requested.has(key))requested.set(key,new Map());
  requested.get(key).set(group,expected);
 }
 if(!requested.size)throw Error("Il TXT non contiene impronte da verificare.");
 const matches=[];
 let verified=0,missing=0;
 for(const [index,row]of now.actors.entries()){
  if(index%40===0){await pause();guard(signal);}
  const key=await codeFor(row.id),want=requested.get(key);
  if(!want)continue;
  requested.delete(key);
  const proven=new Set();
  matches.push("","=== "+key+" ===");
  for(const [group,expected]of want){
   if(row.fields?.[group]!==expected||!row.details?.[group]){
    matches.push(group+" · impronta diversa o dati non disponibili. Valori storici esclusi.");missing++;continue;
   }
   verified++;proven.add(group);
   const v=displayValues(row.details[group]);
   matches.push(group+" · PRIMA, impronta verificata",...(v.length?v.map(x=>"  "+x):["  Nessuna voce standard."]));
  }
  if(proven.size)matches.push("Contesto della copia al momento del controllo, solo i gruppi sopra hanno impronta verificata.",
   ...traceActor(game.actors.get(row.id),proven,false));
 }
 for(const [key,want]of requested){
  missing+=want.size;matches.push(key+" · scheda non trovata nella copia.");
 }
 if(!verified)throw Error("Nessuna corrispondenza verificata. Controlla che la copia e i moduli siano quelli del riferimento.");
 guard(signal);
 const appendix=["","RISCONTRO SU COPIA · "+date(now.at),"Gruppi verificati "+verified+" · non verificati "+missing,
  "Configurazione della copia",...now.environment,...matches];
 return {text:source+"\r\n"+appendix.join("\r\n")+"\r\n",verified,missing};
}
