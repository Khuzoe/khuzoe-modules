// The wiki approves a description. Foundry recomputes the additions on its own
// item, using the same profile resolver and exclusions as the sheet importer.
import {additions,sheetEdition,canPrepareSheet,featOptions,featChoiceEffect} from "./sheet.mjs";
import {featureSet} from "./traits.mjs";
import {standardRule} from "./standard.mjs";
import {eligible,isSelected,extensionsActive} from "./extension.mjs";
import {bound} from "./bindings.mjs";
import {activeTalents} from "./talent-passives.mjs";
import {feats} from "./subclass-model.mjs";
import {features} from "./class-events.mjs";
import {definition} from "./class-model.mjs";
import {SDK} from "../blocks/binding.mjs";
import {campaignCommand} from "../mf-dispatch.mjs";
const scope="khuzoe-automations";
const present=x=>!!(x?.size??x?.length??Object.keys(x??{}).length);
const values=x=>typeof x?.values==="function"?[...x.values()]:Object.values(x??{});
function external(entry) {
 const f=entry?.flags;
 return !!(f?.cat?.automation?.source&&f.cat.automation.source!==scope||f?.["chris-premades"]?.info?.identifier||
   f?.itemacro?.macro?.command||f?.itemacro?.macro?.data?.command||
   (typeof f?.dae?.macro==="string"?f.dae.macro.trim():f?.dae?.macro?.command||f?.dae?.macro?.data?.command)||
   f?.["midi-qol"]?.onUseMacroName||
   (!(f?.cat?.automation?.source===scope && f.cat.automation.version) && Object.values(f?.cat?.macros??{}).some(present)));
}
export function reservedForProfile(item,activity) {
 const f=item?.flags?.[scope];
 return !!(f?.manualOnly||f?.profileSetup||external(item)||external(activity)||campaignCommand(item)||
   values(item?.system?.activities).some(a=>external(a)||a?.midiProperties?.automationOnly));
}
// Compute each actor's effective, non-suppressed passive features once per
// snapshot. Reuse the same policies, duplicate handling and exclusions as play.
function registered(item,cache){
 const actor=item.actor;
 if(item.type!=="feat"||!actor||!extensionsActive())return false;
 let items=cache?.get(actor);
 if(!items){
   items=new Set();
   items.traits=featureSet(actor);
   for(const f of activeTalents(actor).values())items.add(f);
   for(const f of feats(actor).values())items.add(f);
   for(const f of features(actor).values())items.add(f);
   cache?.set(actor,items);
 }
 return items;
}
function describe(item,patch,installed=false){
  const sys=item.system, changes=[];
  if(!patch||patch["flags."+scope+".sheet"]?.missing?.length)return;
  for(const [path,value] of Object.entries(patch)){
    if(path==="flags."+scope+".sheet")continue;
    if(path.startsWith("system.activities.")){
      if(!value?._id||path!=="system.activities."+value._id||(!installed&&values(sys.activities).some(a=>(a.id??a._id)===value._id)))return;
      changes.push("Attività · "+(value.name||item.name)+" ("+value.type+")");
    }else if(path==="effects"){
      if(!installed&&present(item.effects))return;
      for(const effect of value)for(const e of values(effect.system.changes))
        changes.push("Effetto · "+e.key+" "+e.type+" "+String(e.value));
    }else if(path==="system.uses"){
      if(!installed&&(sys.uses?.max||sys.uses?.spent||present(sys.uses?.recovery)))return;
      changes.push("Usi · "+value.max+(value.recovery?.length?" · "+value.recovery.map(r=>r.period).join(", "):""));
    }else if(path==="system.properties"){
      if(!installed&&[...(sys.properties??[])].some(x=>!value.includes(x)))return;
      changes.push("Proprietà · "+value.join(", "));
    }else if(path==="system.duration"){
      if(!installed&&(sys.duration?.value||sys.duration?.units&&!["","inst"].includes(sys.duration.units)))return;
      changes.push("Durata · "+value.value+" "+value.units+(value.concentration?" · concentrazione":""));
    }else if(["system.magicalBonus","system.armor.magicalBonus","system.school","system.level"].includes(path)){
      const old=path.split(".").slice(1).reduce((a,k)=>a?.[k],sys);
      if(!installed&&old!=null&&old!==""&&old!==0)return;
      changes.push((path.endsWith("school")?"Scuola":path.endsWith("level")?"Livello":"Bonus magico")+" · "+value);
    }else return;
  }
  if(!changes.length||changes.length>32||changes.some(x=>x.length>280))return;
  return changes;
}
// A receipt by itself is not evidence that the planned activities and
// passive effects still exist. Read back only fields introduced by this tool.
export function profileInstalled(item) {
 try{
   const f=item.flags?.[scope], offer=f?.profileSetup, fields=f?.sheet?.wikiFields;
   if(!offer||offer.version!==1||offer.sdk!==SDK||offer.type!==item.type||offer.identifier!==item.system.identifier||
      !Array.isArray(fields)||!fields.length||fields.length>32)return false;
   const source=item._source??item, actual={};
   for(const key of fields){
     if(key==="effects")actual.effects=values(source.effects).filter(e=>e.flags?.[scope]?.sheetTransfer||
        (offer.choice&&e.flags?.[scope]?.sheetChoice===offer.choice));
     else if(/^system\.(?:activities\.\w+|uses|properties|duration|(?:armor\.)?magicalBonus|level|school)$/.test(key))
       actual[key]=key.split(".").reduce((o,k)=>o?.[k],source);
     else return false;
   }
   return Array.isArray(offer.changes)&&JSON.stringify(describe(item,actual,true))===JSON.stringify(offer.changes);
 }catch{return false;}
}
export function nativeProfile(item,lookup,cache,selection){
 const f=item.flags?.[scope]??{},sys=item.system;
 if(!sys||f.program||f.composition?.rules?.length||present(f.npcRules?.activities))return;
 const actions=values(sys.activities);
 const identity=sys.identifier;
 const cat=item.flags?.cat?.automation?.source;
 if(f.manualOnly)return {state:"protected",message:"Gestione manuale scelta in Foundry."};
 if(external(item)||actions.some(external))return {state:"protected",message:"Una macro o un altro modulo gestisce già questa capacità."};
 if(f.profileSetup&&!profileInstalled(item))return {state:"review",message:"La preparazione registrata è cambiata. Verifica le attività e gli effetti in Foundry."};
 if(actions.some(a=>bound(item,a)))return {state:"managed",message:"Attività già collegata dal GM in Foundry."};
 if(cat&&cat!==scope)return {state:"protected",message:"Un altro modulo gestisce già questa capacità."};
 if(cat===scope||f.compatibility)return {state:"managed",message:"Profilo Khuzoe già collegato a questa voce."};
 if(actions.some(a=>a.midiProperties?.automationOnly))return {state:"protected",message:"Attività interna già riservata a un’automazione."};
 const command=campaignCommand(item);
 if(command)return {state:"managed",message:"Comando di campagna già collegato in Foundry. Il motore controlla le condizioni al momento dell’uso."};
 if(!identity)return;
 const native=standardRule(item);
 const legacy=lookup(item);
 const year=String(native?.edition??legacy?.rules??sheetEdition(item));
 const title=identity+(year?" · "+year:"");
 const managed=!!native && extensionsActive() && isSelected(native) && actions.some(a=>eligible(item,a));
 if(!f.sheet && !f.profileSetup && !legacy && canPrepareSheet() && ["2014","2024"].includes(year) &&
     (!native || extensionsActive()&&isSelected(native)) && !actions.some(a=>a.midiProperties?.automationOnly)){
   const patch=additions(item);
   const sheet="flags."+scope+".sheet";
   if(patch?.[sheet]?.choice&&!patch[sheet].missing?.length&&!present(item.effects)){
     const options=featOptions(item);
     const choices=[];
     for(const [name,id] of options?.values??[]){
       const score=Number(item.actor?.system?.abilities?.[id]?.value);
       if(!Number.isFinite(score)||score<=0||score>=options.limit)continue;
       const effect=featChoiceEffect(item,id,options);
       const combined={...patch,effects:[...(patch.effects??[]),effect]};
       const changes=describe(item,combined);
       if(!changes)continue;
       const offer={version:1,sdk:SDK,identifier:identity,edition:year,type:item.type,choice:id,changes};
       const label=name+" +1"+(options.save?" e competenza nel TS":"");
       if(id===selection){
         combined[sheet]={...patch[sheet],wikiFields:Object.keys(combined).filter(k=>k!==sheet)};
         return {state:"setup",offer,patch:combined};
       }
       choices.push({label,offer});
     }
     if(choices.length)return {state:"setup",choices,message:"Scegli la caratteristica da aumentare. Se il bonus è già incluso nelle statistiche, lascia la voce invariata."};
   }
   const changes=describe(item,patch);
   if(changes){
     const offer={version:1,sdk:SDK,identifier:identity,edition:year,type:item.type,changes};
     const fields=Object.keys(patch).filter(k=>k!=="flags."+scope+".sheet");
     patch["flags."+scope+".sheet"]={...patch["flags."+scope+".sheet"],wikiFields:fields};
     return {state:"setup",offer,patch,message:"Foundry può completare la scheda usando il profilo "+title+"."+
        (patch[sheet].choice?" Il bonus alla caratteristica resta da verificare sulla scheda.":"")};
   }
 }
 if(managed)return {state:"managed",message:"Il motore gestisce direttamente l’attività con il profilo "+title+"."};
 const spec=native?.talent??native?.sub??(item.type==="feat"&&definition(item));
 if(native?.event==="trait"&&!item.disabled&&!item.isSuppressed&&registered(item,cache)?.traits?.has(native.id))
   return {state:"managed",message:"Il motore verifica questo tratto durante i tiri e gli eventi pertinenti · "+title+"."};
 if(spec && !spec.recipe && (spec.pass||spec.event||["passive","event"].includes(spec.type)) && registered(item,cache)?.has?.(item))
   return {state:"managed",message:"Passiva registrata nel motore di gioco · "+title+". Verifica i requisiti al tavolo."+(spec.hint?" "+spec.hint:"")};
 if(f.sheet)return {state:"managed",message:"Scheda preparata da Khuzoe · "+title+". Verifica le attività disponibili."};
 if(native||legacy)return {state:"review",message:legacy?"Profilo "+title+" disponibile. Verifica la bacchetta sulla scheda in Foundry prima di aggiungere altre regole.":
   "Profilo "+title+" riconosciuto. Controlla in Foundry i requisiti della passiva, le attività e le impostazioni del motore."};
}
export function inspectProfile(item,lookup,cache){
 try{
   const plan=nativeProfile(item,lookup,cache);
   if(!plan)return;
   const {patch,...info}=plan;
   return info;
 }catch{return {state:"review",message:"Verifica il profilo in Foundry prima di aggiungere regole."};}
}
