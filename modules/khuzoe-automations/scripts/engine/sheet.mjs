import {toolkit} from "../runtime/provider.mjs";
import {engineEdition,indexEdition} from "../editions.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {spellPatch} from "./spell-sheet.mjs";
import {lookup,ruleCount,keys} from "./generated.mjs";
import {normalize} from "./standard.mjs";
import {effectChanges} from "./effect-adapter.mjs";

import {talent,talentPlan,ownBonus} from "./talent-model.mjs";
import {subclass,subclassSheet} from "./subclass-model.mjs";
import {actionPlan} from "./class-model.mjs";
const scope="khuzoe-automations";
let enabled=()=>false, index, available=true;
export const canPrepareSheet=()=>enabled()&&available;
const types={spell:"spell",equipment:"gear",weapon:"gear",consumable:"gear",tool:"gear",loot:"gear",feat:"feat",background:"background"};
// Some entries have only a sheet recipe (uses, activities or passive effects).
for(const key of keys()){
  const [edition,category,id]=key.split(":");
  indexEdition(category,id,edition);
}
export const sheetEdition=item=>engineEdition(item,types[item.type]);
const any=x=>!!(x?.size??x?.length??Object.keys(x??{}).length);
export function sheetPlan(item){
  const sys=item?.system, id=normalize(sys?.identifier);
  if(!id||!Object.hasOwn(types,item.type))return;
  const type=types[item.type];
  const ed=sheetEdition(item);
  const lookupId=type==="spell"&&id==="sylunesviper"?"sylunsviper":id;
  const plan=lookup([ed,type,lookupId].join(":"));
  const ft=talent(item);
  if(ft&&item.actor?.system)return talentPlan(item,ft,plan);
  const sub=subclass(item);
  if(sub&&item.actor?.system)return subclassSheet(item,sub);
  return item.type==="feat"?actionPlan(item,plan):plan;
}
function competing(item,ft){
  const f=item.flags??{};
  return f[scope]?.manualOnly||(f[scope]?.sheet&&!ft&&(!item.actor?.system||!subclass(item)?.recipe||any(item.system?.activities)))||f.cat?.automation?.source||f["chris-premades"]?.info?.identifier||
    f.itemacro?.macro?.command||f["midi-qol"]?.onUseMacroName||f.dae?.macro||
    Object.values(f.cat?.macros??{}).some(any)||any(item.system?.advancement)||(ft?Array.from(item.effects?.values?.()??Object.values(item.effects??{})).some(e=>!ownBonus(e)):any(item.effects));
}
function spells(){
 if(index)return index;
 const table=new Map();
 for(const [name,ed] of [["dnd5e.spells","2014"],["dnd5e.spells24","2024"],["khuzoe-automations.KhuzoeSpells2014","2014"],["khuzoe-automations.KhuzoeSpells2024","2024"]]){
   const pack=globalThis.game?.packs?.get?.(name);
   if(!pack||pack.visible===false)continue;
   for(const doc of pack.index?.values?.()??[]){
    if(doc.type!=="spell"||!doc._id)continue;
    const uuid="Compendium."+name+".Item."+doc._id;
    for(const id of [doc.name,doc.system?.identifier])if(id)table.set(ed+":"+normalize(id),{name:doc.name,uuid});
   }
 }
 if(table.size)index=table;
 return table;
}
function change(op){
 const [key,a,b]=op;
 const row=(key,value,type="add")=>[{key,value:String(value),type,priority:20}];
 switch(key){
  case "nativeFlag":return row("flags.dnd5e."+a,b??1,"override");
  case "ceiling":return row("system.abilities."+a+".max",b,"upgrade");
  case "attunement":return row("system.attributes.attunement.max",a,"upgrade");
  case "skillProficiency":return row("system.skills."+a+".value",1,"upgrade");
  case "saveProficiency":return row("system.abilities."+a+".proficient",1,"upgrade");
  case "score":return row("system.abilities."+a+".value",b,"upgrade");
  case "ability":return row("system.abilities."+a+".value",b);
  case "walk":return row("system.attributes.movement.walk",a);
  case "perLevel":return row("system.attributes.hp.bonuses.level",a);
  case "initiative":return row("system.attributes.init.bonus",a);
  case "passive":return row("system.skills."+a+".bonuses.passive",b);
  case "initiativeAdvantage":return row("system.attributes.init.roll.mode",1);
  case "concentrationAdvantage":return row("flags.midi-qol.advantage.concentration",1,"override");
  case "spellDC":return row("system.bonuses.spell.dc",a);
  case "spellAttack":return ["msak","rsak"].flatMap(t=>row("system.bonuses."+t+".attack",a));
  default:return effectChanges([op],{});
 }
}
function useData([max,recovery]){
 return {max,spent:0,recovery:recovery.map(([period,type,formula])=>({period,type,formula}))};
}
const cost=n=>({targets:n?[{type:"itemUses",target:"",value:String(n)}]:[],spellSlot:false,scaling:{allowed:false}});
function castData(id,doc,entry){
 const [,n,dc,bonus,recovery]=entry;
 return {_id:id,type:"cast",name:doc.name,activation:bonus?{type:"bonus",value:1,override:true}:{type:"action",value:1,override:true},
  spell:{uuid:doc.uuid,challenge:dc?{override:true,save:dc}:{override:false},spellbook:false},
  ...(recovery?{uses:useData([recovery[0],[[recovery[1],"recoverAll",""]]])}:{}),
  consumption:recovery?{...cost(0),targets:[{type:"activityUses",target:"",value:"1"}]}:cost(n)};
}
export function additions(item,find=spells,missingLevel=false){
 const plan=sheetPlan(item);
 if(!plan||competing(item,plan.talent))return;
 if(plan.kind==="spell")return spellPatch(item,plan,missingLevel);
 const sys=item.system,patch={},missing=[];
 const activities=Array.from(sys.activities?.values?.()??Object.values(sys.activities??{}));
 const occupied=activities.some(a=>a.midiProperties?.automationOnly||any(a.effects)||a.flags?.["midi-qol"]?.onUseMacroName);
 if(occupied)return;
 const unused=!sys.uses?.max&&!sys.uses?.spent&&!any(sys.uses?.recovery);
 const equipped=typeof sys.equipped==="boolean";
 const requiresAttunement=plan.attuned&&sys.attunement!=="required";
 if(plan.magic&&plan.magic[0]===item.type&&equipped&&!requiresAttunement&&
    !sys.armor?.magicalBonus&&!sys.magicalBonus&&
    !activities.some(a=>a.attack?.bonus||a.damage?.includeBase===false||a.damage?.parts?.some?.(p=>p.bonus))){
   if(item.type==="weapon"||Number(sys.armor?.value)>0){
     patch[item.type==="weapon"?"system.magicalBonus":"system.armor.magicalBonus"]=String(plan.magic[1]);
     const props=new Set(sys.properties??[]);
     if(!props.has("mgc"))patch["system.properties"]=[...props,"mgc"];
   }
 }
 let payment;
 if(plan.shared&&unused&&!activities.some(a=>a.uses?.max||any(a.consumption?.targets))){
   const [ids,n]=plan.shared;
   const pools=Array.from(item.actor?.items?.values?.()??[]).filter(p=>
     p!==item&&p.type==="feat"&&p.id&&p.system?.uses?.max&&
     p.system.source?.rules===sys.source?.rules&&ids.includes(normalize(p.system.identifier)));
   if(pools.length===1){
     const pool=pools[0];
     payment={...cost(n),targets:[{...cost(n).targets[0],target:pool.id}]};
     if(!plan.button||activities.length){
       // A resource may only be spent on success or have a variable cost.
       // Offer an independent expenditure, never charge an existing roll.
       patch["system.activities.KhzPayPool000001"]={_id:"KhzPayPool000001",type:"utility",
        name:"Spendi "+n+" · "+pool.name,flags:{[scope]:{payment:true}},
        activation:{type:"special",override:true},range:{override:true,units:"self"},
        target:{override:true,affects:{type:"self",count:""},template:{type:"",units:"ft"}},
        consumption:payment};
     }
   }
 }
 if(!plan.shared&&plan.uses&&unused&&!activities.some(a=>a.uses?.max||any(a.consumption?.targets))){
  patch["system.uses"]=useData(plan.uses);
  if(plan.sub?.n===614)patch["system.uses"].spent=Number(item.actor?.system?.attributes?.prof)||2;
 }
 const oldCast=plan.talent&&item.flags?.[scope]?.sheet&&activities.every(a=>a.type==="cast"&&a.id?.startsWith("KhzCast"));
 if((!activities.length||oldCast)&&plan.button){
  patch["system.activities.KhzUseFeat000001"]={_id:"KhzUseFeat000001",type:"utility",name:item.name,...(plan.talent?{flags:{[scope]:{talentAction:plan.talent.row}}}:{}),...(plan.sub?{flags:{[scope]:{subAction:plan.sub.n}}}:{}),...(plan.classDef?{flags:{[scope]:{classAction:plan.classDef.id}}}:{}),
    activation:{type:plan.button,value:1,override:true},
    range:{override:true,units:plan.personal?"self":"any"},
    target:{override:true,prompt:false,affects:{type:plan.personal?"self":"creature",count:""},template:{type:"",units:"ft"}},
    consumption:payment??cost(patch["system.uses"]&&plan.uses?.[2]?1:0)};
 }
 if(!activities.length&&plan.casts){
  let i=0;
  for(const entry of plan.casts){
   const [key,n]=entry;
   const doc=(String(sys.source?.rules)==="2024"&&find().get("2024:"+key))
     ||find().get("2014:"+key)||find().get("2024:"+key);
   if(!doc||n>Number(patch["system.uses"]?.max??sys.uses?.max??0)){missing.push(key);continue;}
   const id="KhzCast"+String(++i).padStart(9,"0");
   patch["system.activities."+id]=castData(id,doc,entry);
  }
 }
 if(plan.changes.length&&!(plan.talent&&(any(item.effects)||item.flags?.[scope]?.sheet))&&(!plan.attuned||sys.attunement==="required")&&
    !(types[item.type]==="gear"&&typeof sys.equipped!=="boolean")&&!sys.armor?.magicalBonus&&!sys.magicalBonus){
   patch.effects=[{name:item.name,type:"base",img:item.img,transfer:true,system:{changes:plan.changes.flatMap(change)},
    flags:{[scope]:{sheetTransfer:true,...(plan.classDef?{classTransfer:plan.classDef.id}:{})}}}];
 }
 if(!Object.keys(patch).length&&(!plan.select||item.flags?.[scope]?.sheet))return;
 patch["flags."+scope+".sheet"]={version:plan.talent?38:plan.sub?37:33,missing,...(plan.select?{choice:true}:{})};
 return patch;
}
export function prepareSheetItem(item,data){
 if(!enabled()||!available||!item?.actor||item.parent!==item.actor||item.parent?.isToken&&item.parent?.pack||item.pack)return;
 // preCreateItem runs on the initiating client. Never persist half a patch
 // or cancel the import if Foundry cannot validate a generated activity.
 try{
  // D&D5e initializes a missing level to 1, including on cantrips.
  // Leave an explicitly set spell level alone, even when it is zero.
  const patch=additions(item,spells,!!data?.system&&!Object.hasOwn(data.system,"level"));
  if(patch){
   item.updateSource(patch);
   if(patch["flags."+scope+".sheet"].missing.length)console.info("Khuzoe | Incantesimi non presenti nel compendio",patch["flags."+scope+".sheet"].missing);
  }
 }catch(error){console.warn("Khuzoe | Importazione mantenuta",error);}
}
const abilityNames={str:"Forza",dex:"Destrezza",con:"Costituzione",int:"Intelligenza",wis:"Saggezza",cha:"Carisma"};
function canEdit(item){
 return !!item?.isOwner&&!!item.actor&&item.parent===item.actor&&!item.pack&&!item.actor.pack&&item.actor.items.get(item.id)===item;
}
function ownedChoices(item){
 return Array.from(item.effects?.values?.()??[]).filter(e=>e.flags?.[scope]?.sheetChoice);
}
export function featOptions(item){
 const spec=sheetPlan(item)?.select;
 if(!spec||!canEdit(item)||!enabled()||!available)return;
 if(competing({flags:{...item.flags,[scope]:{...item.flags?.[scope],sheet:null}},system:item.system,
  effects:Array.from(item.effects?.values?.()??[]).filter(e=>!e.flags?.[scope]?.sheetChoice&&!e.flags?.[scope]?.sheetTransfer)}))return;
 const choices=ownedChoices(item);
 if(choices.length>1)return;
 return {current:choices[0]?.flags?.[scope]?.sheetChoice,limit:spec.limit,save:spec.save,
   values:spec.from.map(id=>[abilityNames[id],id])};
}
export function featChoiceEffect(item,id,options=featOptions(item)){
 if(!options||!options.values.some(entry=>entry[1]===id))throw Error("Talento non disponibile o scelta non valida.");
 const changes=[...(options.limit>20?[...change(["ceiling",id,options.limit])]:[]),...change(["ability",id,1]),...(options.save?change(["saveProficiency",id]):[])];
 return {name:item.name+" · "+abilityNames[id],type:"base",img:item.img,transfer:true,
    system:{changes},flags:{[scope]:{sheetChoice:id}}};
}
export function chooseFeat(item,id){
 return withDocumentLock(item,"complete",async()=>{
   const options=featOptions(item);
   const effect=featChoiceEffect(item,id,options);
   const previous=ownedChoices(item)[0];
   if(previous&&options.current===id)return;
   if(previous){
     await previous.update({name:effect.name,"system.changes":effect.system.changes,["flags."+scope+".sheetChoice"]:id});
   }else{
     await item.createEmbeddedDocuments("ActiveEffect",[effect]);
   }
 });
}
async function offerFeat(item,options,userId){
 if(userId!==game.user?.id||options?.khuzoeSkipPrompt||!game.settings.get(scope,"offerFeat")||item.type!=="feat")return;
 const choice=featOptions(item);
 if(!choice||choice.current||!toolkit()?.utils?.dialogUtils?.buttonDialog)return;
 const name=foundry.utils.escapeHTML(item.name);
 const picked=await toolkit().utils.dialogUtils.buttonDialog(name,
   "Applica +1 alla caratteristica"+(choice.save?" e la competenza nel TS associato":"")+
   ". Limite suggerito "+choice.limit+". Se il bonus è già assegnato, scegli Rimanda.",
   [...choice.values,["Rimanda",""]],{displayAsRows:true,userId});
 if(picked&&!featOptions(item)?.current)await chooseFeat(item,picked);
}
export function registerSheetRules(master){
 enabled=master;
 game.settings.register(scope,"completeSheet",{name:"Completa le nuove voci di scheda",scope:"world",config:true,
   hint:"Durante l’aggiunta alla scheda completa riserve, recuperi, incantesimi ed effetti compatibili. Le modifiche native già salvate restano sulla scheda.",
   restricted:true,type:Boolean,default:true,onChange:v=>available=v===true});
 available=game.settings.get(scope,"completeSheet")===true;
 game.settings.register(scope,"offerFeat",{name:"Proponi la caratteristica dei talenti",scope:"client",config:true,
   hint:"Dopo aver aggiunto un talento compatibile puoi assegnare il bonus o rimandare al catalogo GM.",type:Boolean,default:true});
 globalThis.Hooks?.on?.("preCreateItem",prepareSheetItem);
 globalThis.Hooks?.on?.("createItem",(item,options,userId)=>{
   if(item.type==="feat"&&item.flags?.[scope]?.sheet?.choice)
     void offerFeat(item,options,userId).catch(error=>console.warn("Khuzoe | Scelta del talento rimandata",error));
 });
 globalThis.Hooks?.on?.("updateCompendium",()=>{index=undefined;});
}
export async function completeExisting(item,expected){
 if(!game.user?.isGM||!enabled()||!available)throw Error("Completamento scheda disattivato o permessi insufficienti.");
 return withDocumentLock(item,"complete",async()=>{
   if(!item?.actor||item.parent!==item.actor||item.pack||item.actor.pack||
     item.actor.items.get(item.id)!==item||!item.isOwner)throw Error("La scheda selezionata è cambiata.");
   const patch=additions(item);
   if(!patch||JSON.stringify(patch)!==JSON.stringify(expected))throw Error("Rileggi la scheda prima di applicare le modifiche.");
   await item.update(patch);
 });
}
export const sheetInfo=Object.freeze({ruleCount,featOptions,chooseFeat,preview:item=>structuredClone(additions(item)??{})});
