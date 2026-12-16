import {khuzoeLog} from "../diagnostics.mjs";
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
export async function counted(i,key,max,period,perform){
 const f=asItem(i);
 return withDocumentLock(f,"talent/"+key,async()=>{
   if(!owner(i,f))return;
   const before=charge(f,key);
   if(before>=max)warning("Uso già speso. Risoluzione libera, nessun debito aggiuntivo.");
   const result=await perform();
   if(result&&before<max&&owner(i,f)&&charge(f,key)===before)
      await f.setFlag(scope,"talentCharges."+key,{count:before+1,period});
   return result;
 });
}
const ownedMark=(a,row)=>Array.from(activeTalents(a).values(),talent).filter(d=>d&&(row?d.row===row:d.expanded));
const mental={int:"Intelligenza",wis:"Saggezza",cha:"Carisma"};
const chooseAbility=async i=>{
 if(i.spec.ability!=="mental")return i.spec.stat;
 const origin=[52,53,54].includes(i.spec.row)?82:i.spec.row===89?97:null;
 if(origin){
   const f=values(i.owner.items).find(t=>talent(t)?.row===origin);
   if(configOf(f).ability)return configOf(f).ability;
 }
 const keys=Object.keys(mental);
 keys.sort((a,b)=>Number(b===i.spec.stat)-Number(a===i.spec.stat));
 return (await choose(i,"Caratteristica per le nuove magie",keys.map(key=>({key,label:mental[key]}))))?.key;
};
async function catalogue(i,expanded){
 const d=i.spec,index=new Map();
 const list=expanded?(d.expanded??ownedMark(i.owner).flatMap(m=>m.expanded)):d.spells??[];
 const names=new Set(list.map(norm)),open=!expanded&&d.pick;
 function add(t,uuid){
   if(t.type!=="spell")return;
   const id=names.has(norm(t.name))?norm(t.name):talentSpellId(t);
   const level=Number(t.system?.level);
   if(!id||index.has(id)||(!names.has(id)&&(!open||open.length&&!open.includes(level))))return;
   const fixed=names.has(id),later=fixed&&d.third?.some(s=>norm(s)===id)&&i.stats.L<3;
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
export async function grant(i,expanded=false){
 const f=asItem(i),d=i.spec;
 const {rows,missing}=await catalogue(i,expanded);
 if(!rows.length)return tell(i,"Nessuna magia corrispondente. Controlla la scheda, il marchio di origine o i compendi.",true);
 const key=expanded?"expanded":"spells",c=configOf(f);
 const selected=await multiple(i,(expanded?"Lista del marchio":"Scegli le magie da associare")+
    ". Le voci deselezionate rimangono in scheda."+(missing.length?" Mancano nei compendi disponibili · "+missing.join(", "):""),rows,c[key]??[]);
 if(!selected)return;
 if(!selected.length)return saveTalent(i,key,[]);
 const stat=await chooseAbility(i);if(!stat)return;
 const docs=await Promise.all(selected.map(r=>r.doc??fromUuid(r.uuid)));
 if(!owner(i,f))return;
 const prepare=expanded?d.row===258:![43,93].includes(d.row);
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
         if(d.row===149||d.row===150)data.system.sourceItem="class:"+(d.row===149?"paladin":"ranger");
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
    if(["mental","score"].includes(d.ability))await saveTalent(i,"ability",stat);
    await tell(i,labels.join(", ")||"Nessuna modifica.",true);
 });
}
function useLimit(i,t){
 const row=i.spec.row,id=talentSpellId(t);
 if(!Number(t.system.level)||row===65&&id==="detectmagic"||row===108&&id==="nondetection")return null;
 if(row===275)return null;
 const period=[6,71,225].includes(row)?"sr":"lr";
 const max=row===195&&id==="curewounds"&&ownedMark(i.owner,243).length?prof(i.owner):1;
 return {max,period,key:"spell"+id};
}
const slotLevel=(i,t,kind)=>{
 const id=talentSpellId(t),base=Number(t.system.level??0);
 if(kind==="markSlot")return Math.max(base,Math.min(5,Math.ceil(i.stats.L/2)));
 if(kind==="genie")return i.stats.L>=17?3:i.stats.L>=11?2:1;
 if(id==="magicweapon"&&i.spec.row===197&&ownedMark(i.owner,245).length||id==="invisibility"&&i.spec.row===201&&ownedMark(i.owner,249).length)return 3;
 return base;
};
// A 0.36/0.37 sheet may already expose a Khuzoe cast with a native
// activity counter. Reuse that balance even when casting the linked spell.
const legacyCounter=(f,t)=>values(f?.system?.activities).find(a=>
 a.type==="cast"&&a.id?.startsWith("KhzCast")&&Number(a.uses?.max)>0&&
 [norm(t.name),talentSpellId(t)].includes(norm(a.name)));
async function onLegacyCounter(i,a,perform){
 const f=asItem(i);
 return withDocumentLock(f,"talent/"+a.id,async()=>{
   if(!owner(i,f))return;
   const current=()=>f.system.activities.get(a.id);
   const count=Number(current()?.uses?.spent??0),max=Number(current()?.uses?.max);
   if(count>=max)warning("Lancio già speso. Risoluzione libera.");
   const ok=await perform();
   if(ok&&owner(i,f)&&count<max&&Number(current()?.uses?.spent??0)===count)
     await f.update({["system.activities."+a.id+".uses.spent"]:count+1});
   return ok;
 });
}
const activeCasts=new WeakMap();
export function activeCast(actor,spell){return activeCasts.get(actor)?.get(spell.id);}
async function useSpell(i,t,act,kind){
 if(i.cancelled()||!i.owner.items.has(t.id))return;
 const level=slotLevel(i,t,kind),row=i.spec.row;
 const free=kind!=="reactspell";
 const usage=free?{consume:{spellSlot:false,resources:false},scaling:Math.max(0,level-Number(t.system.level)),khuzoeTalent:row}:{};
 if([209,236].includes(row)&&free)usage.concentration={begin:false,end:null};
 if(!activeCasts.has(i.owner))activeCasts.set(i.owner,new Map());
 const map=activeCasts.get(i.owner);
 if(free)map.set(t.id,row);
 try{
   const result=await act.use(usage,{configure:!free});
   const ok=result&&!result.aborted&&!result.workflow?.aborted;
   if(!ok||i.cancelled())return;
   const follow=async(seconds,tags,self=false)=>{
     const linked=values(i.owner.concentration?.items).some(s=>s.id===t.id)&&concentrationOf(t);
     const ctx=linked?{...i,item:t,linkConcentration:true}:i;
     return buff(ctx,seconds,tags,self);
   };
   try{
   if(row===192&&talentSpellId(t)==="seeinvisibility"&&ownedMark(i.owner,240).length&&i.explicit)await buff(i,3600,"seeInvisible");
   if(row===193&&i.explicit&&talentSpellId(t)==="huntersmark"&&ownedMark(i.owner,241).length)await follow(3600,"revealed");
   if(row===202&&talentSpellId(t)==="gustofwind"&&ownedMark(i.owner,250).length)await follow(60,"fly:60",true);
   if(row===222)await follow(3600,"fly:20,regen:10,mistForm");
   }catch(error){i.errors.push(error);}
   return true;
 }finally{if(free&&map.get(t.id)===row)map.delete(t.id);}
}
export async function planCast(i,kind){
 const f=asItem(i),d=i.spec,c=configOf(f),row=d.row;
 const choices=new Set(c.spells??(d.spells??[]).map(norm));
 if(kind==="markSlot"){
   choices.clear();
   for(const name of [...(c.expanded??[]),...ownedMark(i.owner).flatMap(m=>[...(m.spells??[]),...m.expanded])])choices.add(norm(name));
 }
 if(kind==="playCard"&&c.card?.until<=Number(game.time.worldTime))warning("Le otto ore della carta sono trascorse.");
 const options=[];
 for(const t of spells(i.owner)){
   const id=talentSpellId(t);
   if(kind==="genie"?Number(t.system.level)!==1:kind==="playCard"?t.id!==c.card?.id:
      !["reactspell","ritual"].includes(kind)&&!choices.has(id)&&!choices.has(norm(t.name)))continue;
   if(kind==="ritual"&&(choices.size?!choices.has(id):!t.system.properties?.has?.("ritual")))continue;
   const limit=kind==="freecast"?useLimit(i,t):null;
   const key=limit?.key;
   const old=limit&&legacyCounter(f,t);
   const balance=old?" · "+old.uses.value+"/"+old.uses.max:limit?" · "+Math.max(0,limit.max-charge(f,key))+"/"+limit.max:"";
   for(const act of values(t.system.activities)){
     if(!canSelectActivity(act))continue;
     options.push({t,act,limit,old,label:t.name+(act.name&&t.name!==act.name?" · "+act.name:"")+balance});
   }
 }
 if(!options.length){
   await tell(i,"Scegli prima le magie del talento o aggiungi l’attività alla scheda.",true);
   return;
 }
 const opt=await choose(i,kind==="reactspell"?"Incantesimo di reazione":"Lancio senza slot ordinario",options);
 if(!opt)return;
 const {t,act,limit,old}=opt;
 // Primary stock and the per-spell counter are separate. A cancelled
 // native spell dialog cannot consume the feat's primary stock.
 const stock=i.payment;
 if(stock)i.payment=null;
 const cast=()=>useSpell(i,t,act,kind);
 return {run:async()=>{
   const ok=old?await onLegacyCounter(i,old,cast):limit?await counted(i,limit.key,limit.max,limit.period,cast):await cast();
   if(ok&&stock)await pay(i,...stock);
   if(ok&&kind==="playCard")await saveTalent(i,"card",null);
   if(ok&&kind==="freecast"&&row===267)await saveTalent(i,"protected",t.id);
   if(!ok)i.targets=[];
 }};
}
export async function storeCard(i){
 const t=await choose(i,"Imprimi una magia",spells(i.owner).filter(t=>Number(t.system.level)>0));
 if(!t)return;
 await saveTalent(i,"card",{id:t.id,until:Number(game.time.worldTime)+28800});
 await tell(i,t.name+" · carta pronta per 8 ore.");
}
export async function invocation(i){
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
 if(!selected)return tell(i,"Aggiungi una supplica alla scheda per associarla.",true);
 let t=selected.t;
 if(!t){
   const template=await fromUuid(selected.uuid);
   if(template?.type!=="feat"||i.cancelled())return;
   t=values(i.owner.items).find(f=>f.type==="feat"&&norm(f.system.identifier)===norm(template.system.identifier));
   if(!t){
     const data=template.toObject();delete data._id;delete data._stats;delete data.folder;
     [t]=await i.owner.createEmbeddedDocuments("Item",[data],{renderSheet:false});
   }
 }
 if(t)await saveTalent(i,"invocation",t.id);
}
