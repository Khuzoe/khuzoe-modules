// Public v1 contract. Only data enters the runtime, never macros or executable expressions.
export const PATH = "flags.khuzoe-automations.composition";
export const VERSION = 1;
export const CATALOG = 4;
export const emptyPlan = () => ({version: VERSION, rules: []});
export const events = {
  use:"All’uso", hit:"Quando colpisci", critical:"Al colpo critico", failedSave:"Quando il bersaglio fallisce il TS",
  damage:"Dopo aver inflitto danni", heal:"Dopo aver curato", incoming:"Passivo sul portatore",
  miss:"Quando manchi il bersaglio",saved:"Quando il bersaglio supera il TS",
  start:"Inizio del turno del portatore",end:"Fine del turno del portatore",
  enter:"Entra nell’aura",leave:"Esce dall’aura",aura:"Finché resta nell’aura",pulse:"Ingresso o inizio turno nell’aura"
};
export const conditions = {
  always:"Sempre", below:"PF sotto la soglia", stacks:"Almeno queste cariche",
  status:"Bersaglio in una condizione", element:"Danno inflitto di tipo", critical:"Solo su critico",
  alive:"Almeno 1 PF",wounded:"Ferito e con almeno 1 PF",without:"Senza una condizione",
  ally:"Alleato del portatore",enemy:"Nemico del portatore",living:"Creatura vivente"
};
export const elements = {acid:"Acido",bludgeoning:"Contundente",cold:"Freddo",fire:"Fuoco",force:"Forza",
  lightning:"Fulmine",necrotic:"Necrotico",piercing:"Perforante",poison:"Veleno",psychic:"Psichico",
  radiant:"Radiante",slashing:"Tagliente",thunder:"Tuono"};
export const statuses = {blinded:"Accecato",charmed:"Affascinato",deafened:"Assordato",frightened:"Spaventato",
  grappled:"Afferrato",incapacitated:"Incapacitato",invisible:"Invisibile",paralyzed:"Paralizzato",
  petrified:"Pietrificato",poisoned:"Avvelenato",prone:"Prono",restrained:"Trattenuto",stunned:"Stordito",unconscious:"Privo di sensi"};
export const transforms = {
  invert:"Inverti cure e danni", absorb:"Converti un tipo di danno in cura", corrupt:"Trasforma cure in danni",
  reduce:"Dimezza i danni", weaken:"Dimezza le cure",blockHeal:"Impedisci il recupero di PF", convert:"Cambia tipo di danno"
};
export const actions = {damage:"Infliggi danni",heal:"Cura",temp:"Concedi PF temporanei",condition:"Applica condizione",
  add:"Aggiungi cariche",spend:"Spendi cariche",reset:"Azzera cariche",...transforms,
  progress:"Condizione in due stadi",progressCurse:"Due stadi con maledizione iniziale",
  strike:"Esegui un attacco della scheda",saveEnd:"Condizione con TS a fine turno",
  tick:"Danni a inizio turno",adjust:"Modifica una statistica",
  resist:"Concedi resistenza",immune:"Concedi immunità",magicWard:"Vantaggio ai TS contro la magia",
  echo:"Ripeti parte della cura al prossimo turno",curse:"Blocca cure e punisci i fallimenti",
  regenerate:"Rigenerazione interrompibile",legendary:"Resistenza leggendaria",
  push:"Spingi lontano dal portatore",pull:"Attira verso il portatore",
  hazard:"TS e danni dimezzati se riesce",leech:"TS, riduci PF massimi e assorbi metà"};
export const stats={ac:"Classe Armatura",walk:"Velocità a piedi",save:"Tiri salvezza",attack:"Tiri per colpire"};
export const abilities={str:"Forza",dex:"Destrezza",con:"Costituzione",int:"Intelligenza",wis:"Saggezza",cha:"Carisma"};
const extra=new Set(["miss","saved","start","end","alive","wounded","without","strike","saveEnd","tick","adjust","resist","immune","magicWard","blockHeal"]);
const recent=new Set(["hazard","leech","living","pulse","enter","leave","aura","ally","enemy","echo","curse","regenerate","legendary","push","pull"]);
export const staged=r=>r.action==="progress"||r.action==="progressCurse";
export const requiredCatalog=r=>staged(r)?4:r.once||r.ask||recent.has(r.event)||recent.has(r.when)||recent.has(r.action)?3:
  extra.has(r.event)||extra.has(r.when)||extra.has(r.action)?2:1;
export const extendedRule=r=>requiredCatalog(r)>1;
export const zone=r=>["pulse","enter","leave","aura"].includes(r.event);
export const motion=r=>["push","pull"].includes(r.action);
export const eligibleOnce=r=>!staged(r)&&!onTurn(r)&&!zone(r)&&r.event!=="incoming"&&!["strike","echo"].includes(r.action);
export const interrupts={vampire:"Radiante, acqua santa, sole o acqua corrente",...elements};
export const families={living:"Escludi non morti e costrutti",any:"Tutte le creature"};
export const saveParts=s=>{const [save,dice]=s.split("/");const [ability,dc]=save.split(":");return [ability,dc,dice];};
export const onTurn=r=>r.event==="start"||r.event==="end";
export const passives={...transforms,magicWard:actions.magicWard,legendary:actions.legendary};
export const fixed=r=>staged(r)||["hazard","leech","strike","saveEnd","tick","adjust","echo","curse","push","pull"].includes(r.action);
export function choicesFor(r,version=CATALOG){
  const keep=(src,check=()=>true)=>Object.fromEntries(Object.entries(src).filter(([k])=>
    (version>=2||!extra.has(k))&&(version>=3||!recent.has(k))&&check(k)));
  const turn=onTurn(r), area=zone(r);
  const allowed=k=>{
    if(staged({action:k}))return version>=4&&r.event==="failedSave";
    if(r.event==="incoming")return true;
    if(r.event==="pulse")return ["hazard","leech"].includes(k);
    if(k==="hazard"||k==="leech")return false;
    if(r.event==="aura")return ["resist","immune","adjust","condition"].includes(k)||Object.hasOwn(transforms,k);
    if(area)return ["damage","heal","temp","condition","resist","immune","adjust","tick","saveEnd","curse"].includes(k);
    if(k==="regenerate")return r.event==="start";
    if(turn)return ["damage","heal","temp","add","spend","reset"].includes(k);
    if(k==="echo")return r.event==="heal";
    return !["magicWard","legendary"].includes(k)&&(k!=="strike"||r.event==="use");
  };
  return {events:keep(events),actions:keep(r.event==="incoming"?passives:actions,allowed),
    conditions:keep(conditions,k=>staged(r)?k==="always":area?["always","ally","enemy","living"].includes(k):
      !["ally","enemy","living"].includes(k)&&(r.event==="incoming"?k==="always":!(turn||r.event==="miss"||r.action==="echo")||!["element","critical"].includes(k)))};
}
export function attackOptions(items,except=""){
  const choices={};
  for(const entry of items??[]){
    const id=entry.itemId??entry.id??entry._id;
    const type=entry.type;
    if(!id||id===except||!["weapon","feat"].includes(type))continue;
    const data=entry.definition??entry.system;
    const acts=data?.activities;
    const all=acts?.entries?acts.entries():Object.entries(acts??{});
    for(const [key,a] of all){
      if(a?.type!=="attack"||a.flags?.cat?.hidden||a.midiProperties?.automationOnly||
        a.activation?.type?.startsWith("reaction"))continue;
      const ref=id+":"+(a.id??a._id??key);
      if(!attackRef.test(ref))continue;
      choices[ref]=[entry.name,a.name!==entry.name?a.name:""].filter(Boolean).join(" · ")||"Attacco";
    }
  }
  return choices;
}
const attackRef=/^[A-Za-z0-9_-]{1,64}:[A-Za-z0-9_-]{1,64}$/;
export const recipients = {target:"Bersaglio",self:"Utilizzatore"};
export const variables = {prof:"Competenza",str:"Mod. Forza",dex:"Mod. Destrezza",con:"Mod. Costituzione",int:"Mod. Intelligenza",
  wis:"Mod. Saggezza",cha:"Mod. Carisma",level:"Livello incantesimo",damage:"Danni applicati",healing:"Cura applicata",
  missing:"PF mancanti",stacks:"Cariche"};
export const MAX_RULES = 12;
const has=(o,k)=>typeof k==="string"&&Object.hasOwn(o,k);
export const timed=r=>r.event!=="incoming"&&(["condition","tick","saveEnd","curse","adjust","resist","immune"].includes(r.action)||has(transforms,r.action));
export const charge=r=>["add","spend","reset"].includes(r.action);
export const amountUsed=r=>["damage","heal","temp","add","spend","regenerate"].includes(r.action);
export const recurringConditions={...statuses,blockedHealing:"Recupero PF impedito"};
export const kinds=r=>r.action==="echo"?families:r.action==="regenerate"?interrupts:["curse","hazard","leech"].includes(r.action)?elements:r.action==="saveEnd"?recurringConditions:r.action==="condition"||staged(r)?statuses:r.action==="adjust"?stats:["resist","immune","tick","damage","invert","corrupt","absorb","convert"].includes(r.action)?elements:null;
export function rule(overrides={}) {
  return {event:"use",activity:"",when:"always",compare:"",target:"target",action:"heal",amount:"1d6",kind:"",rounds:0,cap:0,...overrides};
}
export function normalizeRule(r){
  const next=rule(r), choices=kinds(next);
  if(staged(next)){
    next.target="target";next.when="always";
    if(!has(statuses,next.kind))next.kind="restrained";
    if(!has(statuses,next.amount))next.amount=next.kind==="petrified"?"restrained":"petrified";
  }
  if(next.action==="strike"){next.target="target";if(!attackRef.test(next.kind))next.kind="";}
  else if(!choices)next.kind="";
  else if(!has(choices,next.kind))next.kind=Object.hasOwn(choices,"poisoned")?"poisoned":next.action==="adjust"?"ac":next.action==="regenerate"?"vampire":next.action==="echo"?"living":"necrotic";
  if(fixed(next))next.amount||=({saveEnd:"con:15",adjust:"2",tick:"1d6",strike:"1",curse:"con:16/1d6",leech:"con:23/4d10",hazard:"dex:15/3d6",echo:"2",push:"10",pull:"10"})[next.action];
  else if(!amountUsed(next))next.amount="";
  else if(!next.amount)next.amount=charge(next)?"1":"1d6";
  if(charge(next)||next.event==="incoming")next.target="self";
  if(next.event==="incoming"){next.activity="";next.when="always";}
  if(onTurn(next)){next.activity="";next.target="self";}
  if(zone(next))next.activity="";
  if(motion(next)||zone(next)||next.action==="echo")next.target="target";
  if(!eligibleOnce(next)){delete next.once;delete next.ask;}
  if(["always","critical","alive","wounded","ally","enemy","living"].includes(next.when))next.compare="";
  if(next.when==="element"&&!has(elements,next.compare))next.compare="fire";
  if(["status","without"].includes(next.when)&&!has(statuses,next.compare))next.compare="poisoned";
  if(["below","stacks"].includes(next.when)&&!/^[1-9]\d{0,2}$/.test(next.compare))next.compare=next.when==="below"?"50":"3";
  next.rounds=timed(next)&&next.event!=="aura"?next.rounds||3:0;
  next.cap=zone(next)?next.cap||10:next.action==="add"?next.cap||3:0;
  return next;
}
export const templates={
  progression:{name:"Pietrificazione in due stadi",rules:[normalizeRule({event:"failedSave",action:"progressCurse"})]},
  vitality:{name:"Pozione completa · 4d4 + 4",rules:[rule({target:"self",amount:"4d4 + 4"}),normalizeRule(rule({event:"heal",action:"echo",amount:"2"}))]},
  ezzat:{name:"Aura di morte",rules:[normalizeRule(rule({event:"pulse",when:"living",action:"leech",kind:"necrotic",amount:"con:23/4d10",cap:30}))]},
  fracture:{name:"Frattura dell’Io · paralisi",rules:[normalizeRule(rule({event:"failedSave",action:"saveEnd",amount:"cha:18",kind:"paralyzed",rounds:10}))]},
  blood:{name:"Pozione · solo seconda cura",rules:[normalizeRule(rule({event:"heal",action:"echo",amount:"2"}))]},
  decay:{name:"Cancrena Paranoica",rules:[normalizeRule(rule({event:"failedSave",action:"curse",amount:"con:16/1d6",rounds:10}))]},
  vampire:{name:"Rigenerazione vampirica",rules:[normalizeRule(rule({event:"start",action:"regenerate",amount:"20"}))]},
  legendary:{name:"Resistenza leggendaria",rules:[normalizeRule(rule({event:"incoming",action:"legendary"}))]},
  ward:{name:"Aura protettiva",rules:[normalizeRule(rule({event:"aura",when:"ally",action:"adjust",kind:"ac",amount:"1",cap:10}))]},
  repulse:{name:"Spinta",rules:[normalizeRule(rule({event:"failedSave",action:"push",amount:"10"}))]},
  inversion:{name:"Inversione vitale",rules:[normalizeRule(rule({action:"invert"}))]},
  drain:{name:"Morso vampirico",rules:[rule({event:"damage",target:"self",action:"heal",amount:"@damage / 2"})]},
  poison:{name:"Veleno al colpo",rules:[normalizeRule(rule({event:"hit",action:"condition",rounds:2}))]},
  regen:{name:"Rigenerazione",rules:[rule({event:"start",target:"self",when:"wounded",amount:"10"})]},
  antiheal:{name:"Blocca cure",rules:[normalizeRule(rule({event:"hit",action:"blockHeal",amount:"",rounds:1}))]},
  paralysis:{name:"TS ripetuto",rules:[normalizeRule(rule({event:"failedSave",action:"saveEnd",amount:"con:15",kind:"paralyzed",rounds:10}))]},
  armor:{name:"CA +2",rules:[normalizeRule(rule({action:"adjust",kind:"ac",amount:"2",rounds:1}))]},
  fire:{name:"Cariche di fuoco",rules:[
    rule({event:"damage",when:"stacks",compare:"3",action:"damage",kind:"fire",amount:"3d8"}),
    rule({event:"damage",when:"stacks",compare:"3",action:"reset",target:"self",amount:""}),
    rule({event:"damage",when:"element",compare:"fire",action:"add",cap:3,target:"self",amount:"1"})
  ]}
};
function requireValue(ok,msg){if(!ok)throw new Error(msg)}
function shape(obj,keys){
  requireValue(obj&&typeof obj==="object"&&!Array.isArray(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>Object.hasOwn(obj,k)),"Struttura regola non valida");
}
const inRange=(v,max)=>Number.isInteger(v)&&v>0&&v<=max;
// Bounded arithmetic grammar. Dice are separate terms so the UI can show their range.
export function expression(value){
  requireValue(typeof value==="string"&&value.length<=80,"Formula assente o troppo lunga");
  const input=value.trim().toLowerCase();
  const tokens=input.match(/@[a-z]+|\d+d\d+|\d+|[-+*/]/g)??[];
  requireValue(tokens.join("")===input.replace(/\s+/g,"")&&tokens.length%2===1&&tokens.length<=13,"Formula non valida");
  return tokens.map((t,i)=>{
    if(i%2){requireValue(/^[-+*/]$/.test(t),"Usa un operatore");return t;}
    if(tokens[i-1]==="/")requireValue(inRange(Number(t),1000),"Dividi per un numero da 1 a 1000");
    if(t.startsWith("@")){requireValue(has(variables,t.slice(1)),"Riferimento sconosciuto "+t);return t;}
    if(t.includes("d")){const [n,d]=t.split("d").map(Number);requireValue(inRange(n,40)&&[4,6,8,10,12,20,100].includes(d),"Dadi non validi");return t;}
    requireValue(/^\d+$/.test(t)&&Number(t)<=1000,"Valore non valido");return Number(t);
  });
}
export async function amount(tokens,context,roll){
  let sum=0, term=0;
  for(let i=0;i<tokens.length;i+=2){
    const t=tokens[i],op=tokens[i-1]??"+";
    const v=typeof t==="number"?t:t[0]==="@"?Number(context[t.slice(1)]):Number(await roll(t));
    requireValue(Number.isFinite(v),"Valore non disponibile");
    if(op==="+"||op==="-"){sum+=term;term=op==="-"?-v:v;}
    else term=op==="*"?term*v:term/v;
  }
  const total=Math.max(0,Math.floor(sum+term));
  requireValue(inRange(total+1,10001),"Risultato oltre il limite di 10.000");
  return total;
}
export function validatePlan(plan,activities,{catalog=CATALOG,attacks,items,except}={}){
  shape(plan,["version","rules"]);
  requireValue(plan.version===VERSION&&Array.isArray(plan.rules)&&plan.rules.length<=MAX_RULES,"Versione o numero di regole non supportato");
  let strikes=0;
  for(const [i,r] of plan.rules.entries()){
    try{
      const optional=["once","ask"].filter(k=>Object.hasOwn(r??{},k));
      shape(r,[...Object.keys(rule()),...optional]);
      for(const k of optional)requireValue(typeof r[k]==="boolean"&&catalog>=3&&(!r[k]||eligibleOnce(r)),"Frequenza o scelta non applicabile");
      requireValue(has(events,r.event)&&has(actions,r.action)&&has(conditions,r.when)&&has(recipients,r.target),"Evento, azione o destinatario non valido");
      requireValue(typeof r.activity==="string"&&/^[a-zA-Z0-9_-]{0,64}$/.test(r.activity)&&(!r.activity||!activities||Object.hasOwn(activities,r.activity)),"Attività inesistente");
      requireValue(typeof r.compare==="string"&&typeof r.kind==="string"&&typeof r.amount==="string","Campi non validi");
      requireValue(catalog>=requiredCatalog(r),"Aggiorna il catalogo di Khuzoe per questa regola");
      if(extendedRule(r)||r.event==="incoming"){
        const choices=choicesFor(r);
        requireValue(has(choices.actions,r.action)&&has(choices.conditions,r.when),"Evento e azione o condizione incompatibili");
      }
      if(staged(r)){
        requireValue(has(statuses,r.kind)&&has(statuses,r.amount)&&r.kind!==r.amount,"Scegli due condizioni diverse");
        const a=activities?.[r.activity];
        requireValue(!activities||r.activity&&(!a?.type||a.type==="save"),"Collega il tiro salvezza che determina l’avanzamento");
        requireValue(!plan.rules.some(other=>other!==r&&other&&(staged(other)&&other.activity===r.activity||
          ["condition","saveEnd"].includes(other.action)&&["failedSave","use"].includes(other.event)&&(!other.activity||other.activity===r.activity)&&[r.kind,r.amount].includes(other.kind))),
          "Il tiro salvezza ha già una regola per questi stadi");
      }
      if(zone(r))requireValue(inRange(r.cap,999),"Raggio da 1 a 999 piedi");
      if(motion(r)||r.action==="echo")requireValue(/^[1-9]\d{0,2}$/.test(r.amount),"Inserisci un intero da 1 a 999");
      if(["curse","leech","hazard"].includes(r.action))requireValue(/^(str|dex|con|int|wis|cha):([1-9]|[1-3]\d|40)\/(?:[1-9]\d{0,2}|(?:[1-9]|[1-3]\d|40)d(?:4|6|8|10|12|20)(?:[+-]\d{1,3})?)$/.test(r.amount),"Scegli un TS, CD da 1 a 40 e un danno come 1d6");
      if(r.action==="adjust")requireValue(/^-?[1-9]\d?$/.test(r.amount)&&Math.abs(Number(r.amount))<=(r.kind==="walk"?99:20),"Variazione intera diversa da zero, fino a ±20 o ±99 per la velocità");
      if(r.action==="saveEnd")requireValue(/^(str|dex|con|int|wis|cha):([1-9]|[1-3]\d|40)$/.test(r.amount),"Scegli una caratteristica e una CD da 1 a 40");
      if(r.action==="strike"){
        if(!attacks&&items)attacks=attackOptions(items,except);
        requireValue(attackRef.test(r.kind)&&(!attacks||has(attacks,r.kind)),"Scegli un attacco disponibile sulla scheda");
        requireValue(/^[1-6]$/.test(r.amount)&&(strikes+=Number(r.amount))<=12,"Usa da 1 a 6 attacchi per blocco e al massimo 12 in totale");
      }
      if(r.action==="tick")requireValue(/^(?:[1-9]\d{0,2}|(?:[1-9]|[1-3]\d|40)d(?:4|6|8|10|12|20)(?:[+-]\d{1,3})?)$/.test(r.amount),"Danno periodico non valido. Usa ad esempio 1d6+2");
      const n=normalizeRule(r);
      requireValue(Object.keys(n).every(k=>n[k]===r[k]),"Parametri incompatibili con l’azione");
      if(timed(r)&&r.event!=="aura")requireValue(inRange(r.rounds,100),"Durata da 1 a 100 round");
      if(r.action==="add")requireValue(inRange(r.cap,999),"Massimo cariche da 1 a 999");
      if(r.when==="below")requireValue(inRange(Number(r.compare),100),"Soglia PF da 1 a 100");
      if(amountUsed(r)){
        const tokens=expression(r.amount);
        if(onTurn(r)||zone(r))requireValue(!tokens.includes("@damage")&&!tokens.includes("@healing"),"Danni e cure dell’uso non sono disponibili nei turni o nelle aure");
      }
    }catch(error){throw new Error("Regola "+(i+1)+" · "+error.message);}
  }
  return plan;
}
export function describe(r,attacks={}){
  if(staged(r))return "Primo TS fallito → "+statuses[r.kind]+" · Secondo → "+statuses[r.amount]+" · Fino alla rimozione"+(r.action==="progressCurse"?" · Rimuovi maledizione solo al primo stadio":"");
  const cond=r.when==="always"?"":", "+conditions[r.when].toLowerCase()+" "+(elements[r.compare]??statuses[r.compare]??r.compare);
  const object=r.action==="strike"?" · "+(attacks[r.kind]??"attacco collegato"):r.kind?" · "+(kinds(r)?.[r.kind]??""):"";
  const [ability,dc,dice]=saveParts(r.amount);
  const amount=["curse","leech","hazard"].includes(r.action)?" · "+dice+" · "+abilities[ability]+" CD "+dc:r.action==="echo"?" · PF recuperati / "+r.amount:motion(r)?" · "+r.amount+" piedi":r.action==="saveEnd"?" · "+abilities[ability]+" CD "+dc:r.action==="strike"?" × "+r.amount:r.amount?" "+r.amount:"";
  return events[r.event]+cond.trimEnd()+" → "+actions[r.action]+object+amount+
    (r.ask?" · su scelta":"")+(r.once?" · una volta per turno":"")+(zone(r)?" · "+r.cap+" piedi":r.cap?" (max "+r.cap+")":"")+(r.rounds?" · "+r.rounds+" round":"")+" · "+recipients[r.target].toLowerCase();
}
export function capabilities(modules){
  const active=id=>!!modules?.get?.(id)?.active;
  const khuzoe=modules?.get?.("khuzoe-automations"), midi=active("midi-qol");
  const native=!!(khuzoe?.active&&khuzoe.api?.composition?.version===VERSION&&khuzoe.api.composition.native);
  return {version:1,profile:khuzoe?.active?(midi?"hybrid":"khuzoe"):midi?"legacy":"dnd5e",composition:native&&!midi?1:0,
    ...(native&&!midi&&[2,3,CATALOG].includes(khuzoe.api.composition.catalog)?{catalog:khuzoe.api.composition.catalog}:{}),midi,dae:active("dae"),cat:active("cat")};
}
