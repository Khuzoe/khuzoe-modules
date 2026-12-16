import {values,norm,scope} from "./class-model.mjs";
import {spellPacks} from "../editions.mjs";
import {possibleTypes,subChoices,expression,subclass} from "./subclass-model.mjs";
import {asItem,exchange} from "./class-resources.mjs";
import {escape,choose,prompt,tell,throwDice,each} from "./spell-tools.mjs";
import {copy,pick} from "./class-choices.mjs";
import {buff} from "./subclass-effects.mjs";
import {withDocumentLock} from "../operation-locks.mjs";

export const saved=i=>subChoices(asItem(i));
const own=i=>values(i.owner.items).filter(t=>t.id!==i.item.id);
const missing=i=>tell(i,"Nessuna opzione compatibile sulla scheda. Puoi risolvere l’effetto manualmente.",true);
export async function remember(i,key,value){
 const f=asItem(i);
 if(i.cancelled()||!f.isOwner||!i.owner.items?.has(f.id))return;
 await f.setFlag(scope,"subChoice."+key,value);
}
export async function inputNumber(i,label,min=0,start=min){
 const form=await prompt(i,'<label class="form-group">'+escape(label)+'<input type="number" step="1" name="n" min="'+min+'" value="'+start+'"></label>');
 if(!form||i.cancelled()||form.get("n")==="")return;
 const n=Number(form.get("n"));
 if(Number.isSafeInteger(n)&&n>=min&&n<=100000)return n;
}
export async function multiple(i,label,rows,existing=[]){
 if(!rows.length){await missing(i);return;}
 const form=await prompt(i,'<p>'+escape(label)+'</p><div style="max-height:40vh;overflow:auto">'+rows.map((r,n)=>
   '<label style="display:block"><input type="checkbox" name="x" value="'+n+'" '+(existing.includes(r.id)?"checked":"")+'>'+escape(r.label)+'</label>').join("")+'</div>');
 if(!form||i.cancelled())return;
 return form.getAll("x").map(k=>rows[Number(k)]).filter(Boolean);
}
export function slots(a,spent=false){
 return Object.entries(a.system.spells??{}).flatMap(([key,data])=>{
   const rank=Number(key==="pact"?data.level:key.match(/^spell([1-9])$/)?.[1]),value=Number(data.value);
   if(!rank||!(data.max>0)||(spent?value>=data.max:!value))return [];
   return [{key,rank,value,label:(key==="pact"?"Patto ":"Slot ")+rank+"° · "+value+"/"+data.max}];
 }).sort((a,b)=>a.rank-b.rank);
}
export async function recoverSpell(i,raw){
 const natural=i.spec.n===194;
 const limit=raw==="lowest"?Infinity:await throwDice(i,expression(i,raw));
 return each(i,async t=>{
   if(!t.actor.isOwner)return tell(i,"Il proprietario recupera "+(raw==="lowest"?"lo slot minimo":limit+" livelli di slot")+" · "+t.actor.name,true);
   let points=limit;
   do {
     const choices=slots(t.actor,true).filter(s=>s.rank<=points&&(!natural||s.rank<=5));
     const slot=raw==="lowest"?choices[0]:await choose(i,t.actor.name+" · livelli disponibili "+points,choices);
     if(!slot||!await exchange({...i,owner:t.actor},null,slot,1,0))break;
     points-=slot.rank;
     await tell(i,t.actor.name+" · recuperato "+slot.label);
   }while(natural&&points>0&&!i.cancelled());
 });
}
const normalizedName=t=>norm(t.system?.identifier||t.name);
async function spells(i,op){
 const d=i.spec,seen=new Map(),filter=new Set((d.spells??[]).map(norm));
 const gates=new Map(Object.entries(d.gates??{}).map(([k,v])=>[norm(k),v]));
 const add=(t,uuid)=>{
   if(t.type!=="spell")return;
   const id=filter.has(norm(t.name))?norm(t.name):normalizedName(t);
   if(!id||seen.has(id)||filter.size&&!filter.has(id))return;
   const gate=gates.get(id);
   const prefix=gate?"Lv "+gate+(gate>i.stats.L?" · futuro":"")+" · ":"";
   seen.set(id,{id,uuid,doc:uuid?null:t,gate,label:prefix+t.name+(uuid?" · importa":t.system.prepared===2?" · già preparato":" · in scheda")});
 };
 for(const t of own(i))add(t);
 for(const key of spellPacks(asItem(i))){
   const pack=game.packs.get(key);
   if(!pack||pack.visible===false)continue;
   const index=await pack.getIndex({fields:["system.identifier","system.level"]});
   for(const t of values(index))add(t,"Compendium."+key+".Item."+t._id);
 }
 const rows=[...seen.values()].sort((a,b)=>(a.gate??0)-(b.gate??0)||a.label.localeCompare(b.label));
 const unavailable=(d.spells??[]).filter(s=>!seen.has(norm(s)));
 const auto=op==="spells",label=auto?"Importa o prepara solo le magie selezionate":"Aggiungi alla scheda le magie selezionate";
 const chosen=await multiple(i,label+(unavailable.length?" · Mancano nei compendi accessibili "+unavailable.join(", "):""),rows);
 if(!chosen?.length)return;
 const docs=await Promise.all(chosen.map(t=>t.doc??fromUuid(t.uuid)));
 if(i.cancelled()||!i.owner.isOwner)return;
 await withDocumentLock(i.owner,"subclassSpells",async()=>{
    const create=[],update=[],added=[];
    for(const spell of docs){
      if(spell?.type!=="spell")continue;
      const owned=own(i).find(t=>t.type==="spell"&&normalizedName(t)===normalizedName(spell));
      if(owned){
         if(auto&&owned.system.prepared!==2){update.push({_id:owned.id,"system.prepared":2});added.push(owned.name);}
         continue;
      }
      if(!spell.pack)continue;
      const data=spell.toObject();
      delete data._id;delete data._stats;delete data.folder;delete data.ownership;
      if(auto)data.system.prepared=2;
      data.system.classIdentifier=d.cls;
      ((data.flags??={})[scope]??={}).grantedBySubclass=d.n;
      create.push(data);added.push(data.name);
    }
    if(i.cancelled())return;
    if(create.length)await i.owner.createEmbeddedDocuments("Item",create,{renderSheet:false});
    if(update.length)await i.owner.updateEmbeddedDocuments("Item",update);
    await tell(i,added.length?added.join(", "):"Magie già presenti.",true);
 });
}
export function canSelectActivity(act){
 return !!act&&!act.flags?.[scope]?.payment&&!act.flags?.[scope]?.saveOnly&&!act.midiProperties?.automationOnly;
}
export async function prepareActivity(i,op,arg,upcast){
 let a=i.owner;
 if(op==="command"){
   const options=values(globalThis.canvas?.scene?.tokens).filter(t=>t.actor?.isOwner);
   const t=await choose(i,"Compagno che agisce",options);if(!t)return;
   a=t.actor;
 }
 const weapon=["attack","multi","command"].includes(op);
 const names=op==="spcheck"?["counterspell","dispelmagic"]:op==="sp"?(arg?.split(",")??i.spec.spells??[]).map(norm):[];
 const options=[];
 for(const t of values(a.items)){
   if(t.id===i.item.id||t.flags?.[scope]?.subOrigin)continue;
   if(op==="form"){if(norm(t.system.identifier)!=="wildshape")continue;}
   else if(!weapon){
     if(t.type!=="spell"||names.length&&!names.includes(normalizedName(t))&&!names.includes(norm(t.name)))continue;
     if(op==="castschool"&&arg!=="any"&&t.system.school!==arg)continue;
   }
   for(const act of values(t.system.activities)){
     if(weapon&&act.type!=="attack"||!canSelectActivity(act))continue;
     options.push({act,t,label:t.name+(act.name&&t.name!==act.name?" · "+act.name:"")});
   }
 }
 if(!options.length){await missing(i);return;}
 const chosen=options.length===1?options[0]:await choose(i,"Attività",options);
 if(!chosen)return;
 const cost=Number(chosen.t.system.level??0);
 if(op==="psionic"&&cost>0)i.payment=["sorcery",cost];
 const paid=["sp","psionic","form","castschool"].includes(op);
 return async()=>{
   const {act,t}=chosen;
   if(i.cancelled()||!a.items.has(t.id))return;
   const usage=paid?{consume:{spellSlot:false,resources:false},scaling:Math.max(0,Number(upcast??cost)-cost)}:{};
   const result=await act.use(usage,{configure:!paid});
   if(!result||result.aborted)return false;
   return result.workflow??result;
 };
}
async function portent(i){
 const old=saved(i).portent??[];
 const choice=await choose(i,"Presagi",[{label:"Tira una nuova serie"},...old.map((n,k)=>({k,label:"Usa "+n}))]);
 if(!choice)return;
 if(choice.k==null){
   if(old.length&&!await choose(i,"Sostituisci i presagi rimasti",["Conferma"]))return;
   const n=own(i).some(t=>[337,1049].includes(subclass(t)?.n))?3:2;
   const rolls=[];
   for(let j=0;j<n;j++)rolls.push(await throwDice(i,"1d20","Presagio"));
   return remember(i,"portent",rolls);
 }
 return withDocumentLock(i.owner,"portent",async()=>{
   if(JSON.stringify(old)!==JSON.stringify(saved(i).portent))return;
   await remember(i,"portent",old.filter((_,k)=>k!==choice.k));
   return tell(i,"Sostituisci il d20 con "+old[choice.k]+" prima dei modificatori.");
 });
}
export async function option(i,key,arg){
 const conf=CONFIG.DND5E;
 if(["spells","list","anyspell"].includes(key))return spells(i,key);
 if(key==="portent")return portent(i);
 if(key==="chooseelement"){
   const type=await choose(i,"Elemento",possibleTypes[arg]);
   if(type)await remember(i,"element",type);return;
 }
 if(key==="skilltemp"){
   const skill=await pick(i,"Competenza temporanea",conf.skills);
   if(skill)return buff(i,600,"proficiency:"+skill);return;
 }
 if(["skillpick","expertise","language","toolpick"].includes(key)){
   const field=key==="language"?"language":key==="toolpick"?"tool":"skill";
   const options=field==="language"?conf.languages:field==="tool"?Object.fromEntries(Object.entries(conf.tools??{}).map(([id,t])=>[id,t.label??id])):conf.skills;
   const rows=[];
   function flatten(o){
     for(const [id,v] of Object.entries(o??{}))if(v.children)flatten(v.children);else rows.push({id,label:v.label??v});
   }
   flatten(options);
   const result=await multiple(i,"Scegli le competenze",rows,saved(i)[field]);
   if(result)await remember(i,field,result.map(r=>r.id));return;
 }
 if(key==="style"){
   const style=await pick(i,"Stile aggiuntivo",{defense:"Difesa",archery:"Tiro con l’arco",dueling:"Duellare",protection:"Protezione · reazione",two:"Due armi",great:"Armi possenti"});
   if(style)await remember(i,"style",style);return;
 }
 const gear=own(i).filter(t=>["weapon","equipment","loot","tool","consumable"].includes(t.type));
 if(key==="copy")return copy(i,gear);
 if(key==="weapon"||key==="gear"||key==="store"){
   const entry=await choose(i,"Associa un oggetto",[{id:null,name:"Rimuovi associazione"},...gear]);
   if(!entry)return;
   if(key==="store"&&entry.id){
     const spell=await choose(i,"Magia conservata",own(i).filter(t=>t.type==="spell"));
     if(!spell)return;
     await remember(i,"spell",spell.id);
     await tell(i,entry.name+" · "+spell.name);
   }
   await remember(i,"item",entry.id);return;
 }
 throw Error("Scelta di sottoclasse non disponibile · "+key);
}
