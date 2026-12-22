import {khuzoeLog} from "../diagnostics.mjs";
import {plans as recipePlans} from "../blocks/recipes.mjs";
import {plans as progression} from "../blocks/progression.mjs";
import {response} from "../blocks/response-events.mjs";
import {spellPacks} from "../editions.mjs";
import {values,scope,norm,prof} from "./class-model.mjs";
import {talent,configOf,talentSpellId} from "./talent-model.mjs";
import {asItem,pay} from "./class-resources.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {choose,tell,prompt,escape} from "./spell-tools.mjs";
import {buff} from "./subclass-effects.mjs";
import {concentrationOf} from "./effect-adapter.mjs";
import {multiple,canSelectActivity} from "./subclass-options.mjs";
import {activeTalents} from "./talent-passives.mjs";

const spells=a=>values(a.items).filter(t=>t.type==="spell");
const owner=(i,f)=>!i.cancelled()&&i.owner?.isOwner&&f?.isOwner&&i.owner.items?.get?.(f.id)===f;
export async function saveTalent(i,key,value){
 const f=asItem(i);
 if(owner(i,f))await f.setFlag(scope,"talentChoice."+key,value);
}
export const charge=(f,k)=>Number(f?.flags?.[scope]?.talentCharges?.[k]?.count??0);
const warning=message=>khuzoeLog.warn("Khuzoe · "+message);
// Record success, not opening a menu. Native counters on the originating
// activity win. A depleted resource never makes the actor unusable.
async function withCounter(i,f,maximum,native,read,write,perform){
 if(!owner(i,f))return;
 let result;
 await recipePlans.run("recipe.counter",{maximum,native},{
   "counter.read":read,"message.warn":({text})=>warning(text),
   "action.perform":async()=>!!(result=await perform()),
   "counter.write":({expected,next})=>{if(owner(i,f)&&read()===expected)return write(next);}
 });
 return result;
}
export async function counted(i,key,max,period,perform){
 const f=asItem(i);
 return withDocumentLock(f,"talent/"+key,()=>withCounter(i,f,max,false,()=>charge(f,key),
   count=>f.setFlag(scope,"talentCharges."+key,{count,period}),perform));
}
const ownedMark=(a,row)=>Array.from(activeTalents(a).values(),talent).filter(d=>d&&(row?d.row===row:d.expanded));
const mental={int:"Intelligenza",wis:"Saggezza",cha:"Carisma"};
const chooseAbility=async i=>{
 const {choose:promptAbility,origin}=response("spellSetup",{ability:i.spec.ability??null,row:i.spec.row??null});
 if(!promptAbility)return i.spec.stat;
 if(origin){
   const f=values(i.owner.items).find(t=>talent(t)?.row===origin);
   if(configOf(f).ability)return configOf(f).ability;
 }
 const keys=Object.keys(mental);
 keys.sort((a,b)=>Number(b===i.spec.stat)-Number(a===i.spec.stat));
 return (await choose(i,"Caratteristica per le nuove magie",keys.map(key=>({key,label:mental[key]}))))?.key;
};
async function catalogue(i,expanded,program){
 const d=i.spec,index=new Map();
 const {third}=response("spellSetup",{ability:d.ability??null,row:d.row??null});
 const list=expanded?(d.expanded??ownedMark(i.owner).flatMap(m=>m.expanded)):d.spells??[];
 const names=new Set(list.map(norm)),open=!expanded&&d.pick;
 function add(t,uuid){
   if(t.type!=="spell")return;
   const id=names.has(norm(t.name))?norm(t.name):talentSpellId(t);
   const level=Number(t.system?.level);
   if(!id||index.has(id))return;
   const fixed=names.has(id),gate=fixed&&d.third?.some(s=>norm(s)===id)?third:null;
   const candidate=recipePlans.runSync(program,{fixed,open:open||null,base:Number.isFinite(level)?level:null,gate,stats:{L:i.stats.L}});
   if(!candidate)return;
   const later=candidate.future;
   index.set(id,{id,level,uuid,doc:uuid?null:t,fixed,label:(later?"Dal 3° · ":"")+
     (Number.isFinite(level)?(level===0?"Trucchetto":level+"°")+" · ":"")+t.name+(uuid?" · importa":" · in scheda")});
 }
 for(const t of spells(i.owner))add(t);
 for(const name of spellPacks(asItem(i))){
   const pack=globalThis.game?.packs?.get?.(name);
   if(!pack||pack.visible===false)continue;
   let rows;
   try{rows=await pack.getIndex({fields:["system.level","system.identifier"]});}
   catch(error){console.warn("Khuzoe | Compendio non accessibile",name,error);continue;}
   for(const t of values(rows))add(t,"Compendium."+name+".Item."+t._id);
 }
 const missing=list.filter(s=>!index.has(norm(s)));
 const rows=[...index.values()].sort((a,b)=>Number(b.fixed)-Number(a.fixed)||a.level-b.level||a.label.localeCompare(b.label));
 return {rows,missing};
}
export async function talentSpells(i,expanded=false,program="recipe.spellCandidate"){
 const f=asItem(i),{rows,missing}=await catalogue(i,expanded,program);
 return {
   count:rows.length,
   async select({key}){
     if(!rows.length){
       await tell(i,"Nessuna magia corrispondente. Controlla la scheda, il marchio di origine o i compendi.",true);
       return null;
     }
     const selected=await multiple(i,(expanded?"Lista del marchio":"Scegli le magie da associare")+
       ". Le voci deselezionate rimangono in scheda."+(missing.length?" Mancano nei compendi disponibili · "+missing.join(", "):""),rows,configOf(f)[key]??[]);
     return selected?.map(t=>t.id)??null;
   },
   ability:()=>chooseAbility(i),
   commit:({selection,ability,key,program="recipe.grantPolicy"})=>{
     const byId=new Map(rows.map(t=>[t.id,t]));
     const policy=recipePlans.runSync(program,{row:i.spec.row,expanded,ability:i.spec.ability??null});
     return importTalentSpells(i,f,key,selection.map(id=>byId.get(id)),ability,policy);
   }
 };
}
async function importTalentSpells(i,f,key,selected,stat,{prepare,source,remember}){
 const docs=await Promise.all(selected.map(r=>r.doc??fromUuid(r.uuid)));
 if(!owner(i,f))return;
 await withDocumentLock(i.owner,"talentGrants",async()=>{
    if(!owner(i,f))return;
    const create=[],updates=[],linked=new Set(),labels=[];
    for(const t of docs){
       if(t?.type!=="spell")continue;
       const id=talentSpellId(t);
       if(linked.has(id))continue;
       const existing=spells(i.owner).find(it=>talentSpellId(it)===id);
       if(!existing){
         if(!t.pack)continue;
         const data=t.toObject();
         delete data._id;delete data._stats;delete data.ownership;delete data.folder;
         ((data.flags??={})[scope]??={}).grantedByTalent=f.id;
         data.system.ability=stat;
         if(prepare)data.system.prepared=2;
         if(source)data.system.sourceItem="class:"+source;
         create.push(data);
       }else{
         const patch={_id:existing.id};
         if(prepare&&existing.system.prepared!==2)patch["system.prepared"]=2;
         if(existing.flags?.[scope]?.grantedByTalent===f.id)patch["system.ability"]=stat;
         if(Object.keys(patch).length>1)updates.push(patch);
       }
       linked.add(id);labels.push(t.name);
    }
    if(i.cancelled())return;
    if(create.length)await i.owner.createEmbeddedDocuments("Item",create,{renderSheet:false});
    if(updates.length)await i.owner.updateEmbeddedDocuments("Item",updates);
    await saveTalent(i,key,[...linked]);
    if(remember)await saveTalent(i,"ability",stat);
    await tell(i,labels.join(", ")||"Nessuna modifica.",true);
 });
}
// A 0.36/0.37 sheet may already expose a Khuzoe cast with a native
// activity counter. Reuse that balance even when casting the linked spell.
const legacyCounter=(f,t)=>values(f?.system?.activities).find(a=>
 a.type==="cast"&&a.id?.startsWith("KhzCast")&&Number(a.uses?.max)>0&&
 [norm(t.name),talentSpellId(t)].includes(norm(a.name)));
async function onLegacyCounter(i,a,perform){
 const f=asItem(i),current=()=>f.system.activities.get(a.id);
 return withDocumentLock(f,"talent/"+a.id,()=>withCounter(i,f,Number(current()?.uses?.max??0),true,()=>Number(current()?.uses?.spent??0),
   next=>f.update({["system.activities."+a.id+".uses.spent"]:next}),perform));
}
const activeCasts=new WeakMap();
export function activeCast(actor,spell){return activeCasts.get(actor)?.get(spell.id);}
async function useSpell(i,t,act,{configure,consumeSlot,consumeResources,scaling},policy){
 if(i.cancelled()||!i.owner.items.has(t.id))return;
 const row=i.spec.row,free=!configure;
 const usage=free?{consume:{spellSlot:consumeSlot,resources:consumeResources},scaling,khuzoeTalent:row}:{};
 if(policy.noConcentration&&free)usage.concentration={begin:false,end:null};
 if(!activeCasts.has(i.owner))activeCasts.set(i.owner,new Map());
 const map=activeCasts.get(i.owner);
 if(free)map.set(t.id,row);
 try{
   const result=await act.use(usage,{configure:!free});
   const ok=result&&!result.aborted&&!result.workflow?.aborted;
   if(!ok||i.cancelled())return;
   try{
     if(policy.after){
       const {seconds,tags,self=false,link}=policy.after;
       const linked=link&&values(i.owner.concentration?.items).some(s=>s.id===t.id)&&concentrationOf(t);
       const ctx=linked?{...i,item:t,linkConcentration:true}:i;
       await buff(ctx,seconds,tags,self);
     }
   }catch(error){i.errors.push(error);}
   return true;
 }finally{if(free&&map.get(t.id)===row)map.delete(t.id);}
}
export async function planCast(i,kind,program="recipe.spellEligible",payment=null){
 const f=asItem(i),d=i.spec,c=configOf(f),row=d.row;
 const until=Number(c.card?.until);
 const sources=progression.runSync("progress.spellSources",{kind,chosen:c.spells??null,defaults:(d.spells??[]).map(norm),
   expanded:(c.expanded??[]).map(norm),until:Number.isFinite(until)?until:null,now:Number(globalThis.game?.time?.worldTime)||0});
 const choices=new Set(sources.names);
 if(sources.columns.length)for(const m of ownedMark(i.owner))for(const column of sources.columns)
   for(const name of m[column]??[])choices.add(norm(name));
 if(sources.expired)warning("Le otto ore della carta sono trascorse.");
 const options=[];
 const filter={kind,names:[...choices],row,explicit:!!i.explicit,stats:{L:i.stats.L},proficiency:prof(i.owner),owned:[...activeTalents(i.owner).keys()]};
 for(const t of spells(i.owner)){
   const id=talentSpellId(t);
   const policy=recipePlans.runSync(program,{...filter,id,name:norm(t.name),base:Number(t.system.level??0),card:t.id===c.card?.id,ritual:!!t.system.properties?.has?.("ritual")});
   if(!policy)continue;
   const limit=policy.limit?{...policy.limit,key:"spell"+id}:null;
   const key=limit?.key;
   const old=limit&&legacyCounter(f,t);
   const balance=old?" · "+old.uses.value+"/"+old.uses.max:limit?" · "+Math.max(0,limit.max-charge(f,key))+"/"+limit.max:"";
   for(const act of values(t.system.activities)){
     if(!canSelectActivity(act))continue;
     options.push({t,act,limit,old,policy,label:t.name+(act.name&&t.name!==act.name?" · "+act.name:"")+balance});
   }
 }
 if(!options.length){
   await tell(i,"Scegli prima le magie del talento o aggiungi l’attività alla scheda.",true);
   return;
 }
 const opt=await choose(i,kind==="reactspell"?"Incantesimo di reazione":"Lancio senza slot ordinario",options);
 if(!opt)return;
 const {t,act,limit,old,policy}=opt;
 // Primary stock and the per-spell counter are separate. A cancelled
 // native spell dialog cannot consume the feat's primary stock.
 const stock=payment?[payment.pool,payment.amount]:null;
 return {
   current:()=>({valid:!i.cancelled()&&i.owner.items.has(t.id),base:Number(t.system.level??0),level:policy.level,
     stock:!!stock,protect:policy.protect,id:t.id}),
   use:args=>{
     const cast=()=>useSpell(i,t,act,args,policy);
     return old?onLegacyCounter(i,old,cast):limit?counted(i,limit.key,limit.max,limit.period,cast):cast();
   },
   pay:()=>pay(i,...stock)
 };
}
export async function selectInvocation(i){
 const options=values(i.owner.items).filter(t=>t.type==="feat"&&t.system.type?.subtype==="eldritchInvocation");
 const rows=options.map(t=>({name:t.name,t}));
 for(const name of ["dnd5e.classfeatures","dnd5e.classes24","khuzoe-automations.KhuzoeClassFeatures2014"]){
    const pack=game.packs.get(name);if(!pack||pack.visible===false)continue;
    for(const t of values(await pack.getIndex({fields:["system.type"]}))){
       if(t.type==="feat"&&(/invocation/i.test(t.name)||/invocation/i.test(t.system?.type?.subtype)))
          rows.push({name:t.name+" · importa",uuid:"Compendium."+name+".Item."+t._id});
    }
 }
 for(const t of values(i.owner.items))if(t.type==="feat"&&t.id!==i.item.id&&!options.includes(t))rows.push({name:t.name,t});
 const selected=await choose(i,"Supplica",rows);
 if(!selected)return null;
 return {id:selected.t?.id??null,uuid:selected.uuid??null};
}
export async function importFeature(i,uuid){
 const template=await fromUuid(uuid);
 if(template?.type!=="feat"||i.cancelled())return;
 let t=values(i.owner.items).find(f=>f.type==="feat"&&norm(f.system.identifier)===norm(template.system.identifier));
 if(!t){
   const data=template.toObject();delete data._id;delete data._stats;delete data.folder;
   [t]=await i.owner.createEmbeddedDocuments("Item",[data],{renderSheet:false});
 }
 return t?.id;
}
