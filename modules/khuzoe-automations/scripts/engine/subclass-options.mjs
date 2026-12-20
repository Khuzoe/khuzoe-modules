import {values,norm,scope} from "./class-model.mjs";
import {spellPacks} from "../editions.mjs";
import {subChoices,expression,subclass} from "./subclass-model.mjs";
import {asItem,exchange} from "./class-resources.mjs";
import {escape,choose,prompt,tell,throwDice,each} from "./spell-tools.mjs";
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
export async function subclassSpells(i,program="recipe.spellCandidate"){
 const d=i.spec,seen=new Map(),filter=new Set((d.spells??[]).map(norm));
 const gates=new Map(Object.entries(d.gates??{}).map(([k,v])=>[norm(k),v]));
 const add=(t,uuid)=>{
   if(t.type!=="spell")return;
   const id=filter.has(norm(t.name))?norm(t.name):normalizedName(t);
   if(!id||seen.has(id))return;
   const gate=gates.get(id);
   const candidate=plans.runSync(program,{fixed:!filter.size||filter.has(id),gate:gate==null?null:Number(gate),stats:{L:i.stats.L}});
   if(!candidate)return;
   const prefix=gate?"Lv "+gate+(candidate.future?" · futuro":"")+" · ":"";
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
 return {
   count:rows.length,
   async select({prepare}){
     const label=prepare?"Importa o prepara solo le magie selezionate":"Aggiungi alla scheda le magie selezionate";
     const selected=await multiple(i,label+(unavailable.length?" · Mancano nei compendi accessibili "+unavailable.join(", "):""),rows);
     return selected?.map(t=>t.id)??null;
   },
   async commit({selection,prepare}){
     return importSpells(i,selection.map(id=>seen.get(id)),prepare);
   }
 };
}
async function importSpells(i,chosen,auto){
 const d=i.spec;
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
import {plans} from "../blocks/recipes.mjs";
export async function prepareActivity(i,filter,arg,rank){
 let a=i.owner;
 // Keep the low-level attack and spell adapter callable independently.
 if(typeof filter==="string")filter={program:"recipe.activityEligible",weapon:filter==="attack",names:arg?.split(",")??[],upcast:rank};
 const {program,companion,weapon,form=false,school=null,upcast}=filter;
 if(companion){
   const options=values(globalThis.canvas?.scene?.tokens).filter(t=>t.actor?.isOwner);
   const t=await choose(i,"Compagno che agisce",options);if(!t)return;
   a=t.actor;
 }
 const names=filter.names.map(norm),options=[];
 for(const t of values(a.items)){
   const input={weapon,form,school,names,same:t.id===i.item.id,origin:!!t.flags?.[scope]?.subOrigin,id:form?norm(t.system.identifier):normalizedName(t),
     type:t.type??null,itemSchool:t.system.school??null,name:norm(t.name)};
   for(const act of values(t.system.activities)){
     if(!canSelectActivity(act)||!plans.runSync(program,{...input,attack:act.type==="attack"}))continue;
     options.push({act,t,label:t.name+(act.name&&t.name!==act.name?" · "+act.name:"")});
   }
 }
 if(!options.length){await missing(i);return;}
 const chosen=options.length===1?options[0]:await choose(i,"Attività",options);
 if(!chosen)return;
 const cost=Number(chosen.t.system.level??0);
 return {
   current:()=>({valid:!i.cancelled()&&a.items.has(chosen.t.id),base:cost,level:Number(upcast??cost)}),
   use:async({configure,consumeSlot,consumeResources,scaling})=>{
     const usage=configure?{}:{consume:{spellSlot:consumeSlot,resources:consumeResources},scaling};
     const result=await chosen.act.use(usage,{configure});
     if(!result||result.aborted)return false;
     return result.workflow??result;
   }
 };
}
