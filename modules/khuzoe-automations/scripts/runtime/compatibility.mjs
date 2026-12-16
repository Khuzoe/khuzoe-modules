import {expandStats,statExpression,statField} from "../effect-stats.mjs";
import {entries,defaultDae,defaultMidi,activeData,hasMacro,aidVariant,mergePreference,mainReaction,reactionKind} from "./variants.mjs";
const ns="khuzoe-automations";
export const categories={aid:"Aid e PF",reaction:"Reazioni",passive:"Passivi",form:"Forma selvatica",macro:"Macro",cost:"Usi e risorse",multi:"Più attività",effects:"Effetti",ordinary:"Altre"};
const changes=e=>entries(e.system?.changes??e.changes);
const nativeKey=/^system\.(?:attributes\.(?:ac\.bonus|movement\.(?:walk|climb|fly|swim|burrow))|abilities\.(?:str|dex|con|int|wis|cha)\.value|traits\.(?:dr|idr|di|dv|ci)\.value|bonuses\.(?:msak|rsak|mwak|rwak)\.(?:attack|damage))$/;
// During the first actor preparation pass dnd5e has the score but may
// not yet have a modifier. Translate only this exact, whitelisted case
// on the transient change. No edits to effect data or actor sources.
export function passiveChange(c){
 if(c?.type!=="add"||typeof c.value!=="string"||!nativeKey.test(c.key)||!statField(c.key))return c;
 const ref=/^@abilities\.(str|dex|con|int|wis|cha)\.mod$/.exec(c.value);
 return ref?{...c,value:expandStats(ref[1].toUpperCase())}:c;
}
function safeTransfer(e){
 const d=e.duration;
 return e.transfer===true&&(!e.type||e.type==="base")&&!d?.value&&!d?.seconds&&!d?.rounds&&!d?.turns&&!d?.expiry&&!d?.expired&&
  !e.flags?.ActiveAuras?.isAura&&!hasMacro(e)&&!e.flags?.["times-up"]&&!e.flags?.["chris-premades"]&&
  defaultDae(e.flags?.dae)&&changes(e).length>0&&changes(e).every(c=>nativeKey.test(c.key)&&c.type==="add"&&
    (c.key.startsWith("system.traits.")?/^[a-zA-Z0-9_-]+$/.test(c.value):/^[+-]?\d+(?:\.\d+)?$/.test(c.value)||statField(c.key)&&statExpression(passiveChange(c).value,false)));
}
const cost=a=>!!(entries(a?.consumption?.targets).length||a?.uses?.max||a?.uses?.spent);
export function preserveItem(item,{ignoreMidiDefaults=false}={}){
 if(item?.flags?.[ns]?.compatibility||item?.flags?.[ns]?.manualOnly)return true;
 if(item?.flags?.cat?.automation?.source===ns)return false;
 return [item,...entries(item?.system?.activities),...entries(item?.effects)].some(x=>hasMacro(x)||
   ["dae","itemacro","midi-qol","midiProperties","chris-premades","cat"].some(k=>
     activeData(x?.flags?.[k])&&!(ignoreMidiDefaults&&k==="midi-qol"&&defaultMidi(x.flags[k])))||
   changes(x).some(c=>/^(?:flags\.(?:midi-qol|dae|cat|itemacro)\.|macro\.)/i.test(c.key)));
}
export function configuration(i,tags=[]){
 const s=i.system??{},a=entries(s.activities),fx=entries(i.effects),all=[i,...a,...fx];
 const hasCost=cost(s)||a.some(cost);
 const old=a.filter(x=>/^reaction(?:manual|damage|hit|attacked|spell)$/.test(x.activation?.type??s.activation?.type)).length;
 const reaction=a.some(x=>reactionKind(i,x));
 const macro=all.some(x=>x.flags?.itemacro?.macro?.command||x.flags?.itemacro?.macro?.data?.command||x.flags?.dae?.macro?.command||
   x.flags?.dae?.macro?.data?.command||x.flags?.["midi-qol"]?.onUseMacroName||changes(x).some(c=>/^macro\./i.test(c.key)));
 const aid=i.type==="spell"&&s.identifier==="aid";
 const form=mergePreference(i)==="merge";
 const passive=fx.length>0&&fx.every(x=>x.transfer);
 const category=macro?"macro":aid?"aid":form?"form":passive?"passive":reaction?"reaction":hasCost?"cost":a.length>1?"multi":fx.length?"effects":"ordinary";
 const signals=[category,...(reaction?["reaction"]:[]),...(aid?["aid"]:[]),...(hasCost?["cost"]:[]),...(a.length>1?["multi"]:[]),...(passive?["passive"]:[]),...(form?["form"]:[])];
 const meta={category,signals:[...new Set(signals)],old,hasCost};
 const summary=a.map(x=>[x.type,x.activation?.type??s.activation?.type,x.consumption?.spellSlot?"slot":"",cost(x)?"risorsa":""].filter(Boolean).join(" · "));
 meta.structure=[...summary.slice(0,4),summary.length>4?"+"+(summary.length-4):"",fx.length?fx.length+" eff.":"",s.uses?.max?"usi limitati":""].filter(Boolean).join(" / ");
 const info=(advice,native=false)=>({...meta,advice,native});
 if(macro)return info("Conserva la macro. Verifica evento, risorse e destinatari prima di sostituirla.");
 if(form){
   const f=i.flags?.["chris-premades"];
   const simple=["weapon","equipment"].includes(i.type)&&!fx.length&&f&&Object.keys(f).length===1&&Object.keys(f.wildShape??{}).length===1&&tags.every(t=>t==="chris-premades");
   return info("L’oggetto resta sulla scheda originale con usi, sintonia ed equipaggiamento. Verifica il ritorno dalla trasformazione.",simple);
 }
 if(passive&&tags.length&&tags.every(k=>k==="dae")&&fx.every(safeTransfer))
   return info("Modifiche native trasferite. Mantieni i flag e verifica il bonus equipaggiando e rimuovendo l’oggetto.",true);
 if(aid){
   const variant=aidVariant(i,a[0]);
   return info(variant?"Un solo aggiornamento dei PF attuali e massimi. Verifica rilancio e scadenza.":"Controlla cura, modifiche ai PF ed eventuali gestori esterni. Non sommare due bonus.",!!variant&&!tags.length);
 }
 if(reaction){
   const supported=["counterspell","absorb-elements"].includes(s.identifier)&&mainReaction(i,s.identifier)&&!fx.length&&!tags.length;
   return info(supported?"Proposta facoltativa 2014 con slot disponibile e reazioni abilitate.":"Verifica evento e costo. Mantieni l’uso manuale anche senza proposta automatica.");
 }
 if(hasCost)return info("Preserva usi residui, cariche, attività secondarie e collegamenti alle risorse.");
 if(a.length>1)return info("Conserva le scelte. Confronta le attività prima di sostituirle.");
 if(fx.length)return info("Verifica durata, trasferimento, condizioni e modificatori degli effetti.");
 return meta;
}
// Only compared in memory. No labels, formulas or actor IDs leave the GM.
export function shapeOf(i){
 const s=i.system??{};
 return [s.level,s.duration,s.activation?.type,s.range,s.target,s.uses?.max,entries(s.activities).map(x=>[
  x.type,x.activation?.type,x.activation?.value,x.activation?.condition,x.duration,x.range,x.target,x.consumption?.spellSlot,
  entries(x.consumption?.targets).map(c=>[c.type,c.value,c.scaling]),x.uses?.max,x.healing,x.damage,x.save,x.roll?.formula,entries(x.effects).length
 ]),entries(i.effects).map(e=>[e.transfer,e.duration,changes(e).map(c=>[c.key,c.type,c.value])])];
}
