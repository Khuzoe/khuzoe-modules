import {choose,prompt,tell,escape,askText} from "./spell-tools.mjs";
import {scope,values,definition,mod,norm,turnKey,matchingEffect} from "./class-model.mjs";
import {asItem,capacity,spent,exchange,pay} from "./class-resources.mjs";
import {features,choice} from "./class-events.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {plans} from "../blocks/classes.mjs";
export async function rollChosenSkill(i,skill=null){
 let result;
 await plans.run("class.skill",{kind:i.spec.op,skill},{
   "skill.roll":async({skill,advantage})=>{result=await i.owner.rollSkill({skill,...(advantage?{rolls:[{options:{advantage}}]}:{})});}
 });
 return result;
}
export const abilities={str:"Forza",dex:"Destrezza",con:"Costituzione",int:"Intelligenza",wis:"Saggezza",cha:"Carisma"};
const equipment=["weapon","equipment","tool","loot","consumable"];
const opts=o=>Object.entries(o).map(([id,label])=>({id,label:label?.label??label}));
export const pick=async(i,label,options)=>(await choose(i,label,opts(options)))?.id;
const own=i=>values(i.owner.items).filter(f=>f.id!==i.item.id);
const spells=i=>own(i).filter(f=>f.type==="spell");
const gear=i=>own(i).filter(f=>equipment.includes(f.type));
const missing=i=>tell(i,"Aggiungi alla scheda un’opzione compatibile e riprova.",true);
async function remember(i,data,label){
 const f=asItem(i);
 if(i.cancelled()||!f.isOwner||!i.owner.items?.has(f.id))return;
 if(data){
    const removed=Object.fromEntries(Object.keys(choice(f)).filter(k=>!(k in data)&&k!=="label").map(k=>["-="+k,null]));
    await f.setFlag(scope,"classChoice",{...removed,...data,label});
 }
 else await f.unsetFlag(scope,"classChoice");
 await tell(i,label??"Scelta rimossa.",true);
}
const labels={
 defense:"Difesa",archery:"Tiro",dueling:"Duellare",thrown:"Armi da lancio",protection:"Protezione",
 attacker:"Attacco +2",protector:"Protector",thaumaturge:"Thaumaturge",warden:"Warden",magician:"Magician",
 int:"Int",wis:"Sag",cha:"Car",sur:"Sopravvivenza con vantaggio",nat:"Natura con vantaggio",his:"Storia con vantaggio",inv:"Indagare con vantaggio",
 "divine-strike":"Colpo extra","primal-strike":"Colpo extra","potent-spellcasting":"Trucchetti potenti",use:"Usa il colpo",shield:"PF temporanei da trucchetto potenziato",
 expertise:"Maestria","roving-2014":"Movimento",tireless:"Recupera PF temporanei",change:"Cambia scelta",reset:"Rimuovi il bonus",protect:"Proteggi un bersaglio per un attacco",
 transmute:"Trasmutato",distant:"Distante",extend:"Esteso",subtle:"Celato",quick:"Rapido",careful:"Preciso",empower:"Potente",heighten:"Intensificato",twin:"Raddoppiato",seeking:"Cercatore",
 cast:"Lancia senza slot",setup:"Prepara o configura",charge:"Recupera una carica spendendo uno slot",copy:"Crea o rimuovi una copia da modello",bonus:"Bonus magico a un’arma o alla CA"
};
async function configure(i,program,input={},ports={}){
 const label=k=>program==="school"?CONFIG.DND5E.spellSchools[k]?.label??CONFIG.DND5E.spellSchools[k]:labels[k]??k;
 const choices=async({prompt,options})=>{
   const answer=await choose(i,prompt,options.map(k=>({key:k,label:label(k)})));
   return i.cancelled()?null:answer?.key??null;
 };
 return plans.run("class.config."+program,{feature:i.spec.id??null,kind:i.spec.op??null,...input},{
   "choice.pick":choices,
   "choice.store":({key,value})=>remember(i,{[key]:value},key==="stat"?abilities[value]:key==="option"?label(value):value),
   ...ports
 });
}
export const classIdentity=i=>configure(i,"classIdentity",{classes:i.spec.classes});
async function proficiency(i){
 const names=Object.fromEntries(Object.keys(i.owner.system.skills).map(k=>[k,CONFIG.DND5E.skills[k]?.label??k]));
 return configure(i,"skills",{options:Object.keys(names)},{
   "choice.multiple":async({options})=>{
     const form=await prompt(i,'<p>Scegli le abilità da applicare. Controlla i punti già concessi dall’avanzamento.</p>'+
       options.map(id=>'<label class="form-group">'+escape(names[id])+'<input type="checkbox" name="skills" value="'+escape(id)+'" '+(choice(i.item).skills?.includes(id)?"checked":"")+'></label>').join(""));
     return form?.getAll("skills").filter(k=>Object.hasOwn(names,k))??null;
   },
   "choice.store":({value})=>remember(i,{skills:value},value.map(k=>names[k]).join(", "))
 });
}
async function ability(i){
 return configure(i,"scores",{},{
   "choice.multiple":async({options,limit})=>{
     const names=options.map(k=>'<option value="'+k+'">'+abilities[k]+'</option>').join("");
     const fields=Array.from({length:limit},(_,n)=>String.fromCharCode(97+n));
     const form=await prompt(i,'<p>Applica soltanto i punti non ancora assegnati dal sistema. Seleziona due volte la stessa caratteristica per +2.</p>'+
       fields.map(k=>'<select name="'+k+'"><option value="">Nessun punto</option>'+names+'</select>').join(""));
     return form?fields.map(k=>form.get(k)).filter(k=>options.includes(k)):null;
   },
   "choice.store":({value})=>remember(i,{stats:value},value.map(k=>abilities[k]+" +1").join(", "))
 });
}
async function prepare(i){
 const profile=plans.runSync("class.preparation",{feature:i.spec.id});
 const options=spells(i).filter(t=>!profile.excluded.includes(t.system.prepared)&&(!profile.cantrip||!t.system.level));
 const ready=options.filter(t=>t.system.prepared).map(t=>t.id),other=options.filter(t=>!t.system.prepared).map(t=>t.id);
 if(!other.length)return missing(i);
 if(ready.length)ready.push("keep");
 return configure(i,"prepare",{ready,other},{
   "choice.pick":async({prompt,options})=>(await choose(i,prompt,options.map(k=>i.owner.items.get(k)??{id:"keep",name:"Conserva tutte le magie"})))?.id??null,
   "spell.prepare":({add,remove,prepared,unprepared})=>!i.cancelled()&&i.owner.updateEmbeddedDocuments("Item",[
     {_id:add,"system.prepared":prepared},...(remove&&remove!=="keep"?[{_id:remove,"system.prepared":unprepared}]:[])
   ])
 });
}
async function grant(i){
 const a=i.owner,id=i.spec.id,c=choice(asItem(i)),op=i.spec.op;
 const profile=plans.runSync("class.grants",{feature:id,kind:op,arcanum:id.startsWith("mystic-arcanum"),
   tier:Number(id.match(/[0-9]/)?.[0])||null,spells:i.spec.spells??null,intelligence:mod(a,"int")});
 const permitted=spells(i).filter(x=>profile.spells?profile.spells.includes(norm(x.system.identifier)):!profile.levels||profile.levels.includes(x.system.level));
 if(profile.allowFeatures)permitted.push(...own(i).filter(t=>t.type==="feat"&&!definition(t)));
 if(!permitted.length)return missing(i);
 const options=permitted.map(f=>f.id),pool=profile.stored?options.filter(k=>k===c.spell):options;
 let act,spell;
 return configure(i,"grant",{options,pool,free:profile.free,always:profile.always,class:profile.class,feats:permitted.filter(t=>t.type==="feat").map(t=>t.id)},{
   "choice.pick":async({prompt,options})=>{
     const picked=await choose(i,prompt,options.map(k=>a.items.get(k)??{label:labels[k],id:k}));
     return i.cancelled()?null:picked?.id??null;
   },
   "choice.confirm":async({prompt})=>!!await choose(i,prompt,[permitted.map(f=>f.name).join(", ")]),
   "spell.prepareAll":({prepared})=>!i.cancelled()&&a.updateEmbeddedDocuments("Item",options.map(_id=>({_id,"system.prepared":prepared}))),
   "item.select":async()=>(await choose(i,"Conserva in",gear(i)))?.id??null,
   "spell.prepare":({id,prepared,cls})=>!i.cancelled()&&a.items.get(id)?.update({"system.prepared":prepared,...(cls?{"system.classIdentifier":cls}:{})}),
   "spell.remember":({id,item})=>remember(i,item?{item,spell:id}:{spell:id},[item,id].filter(Boolean).map(k=>a.items.get(k)?.name).join(" · ")),
   "sheet.open":({id})=>{if(!i.cancelled())a.items.get(id)?.sheet?.render({force:true});},
   "activity.select":async({id})=>{
      spell=a.items.get(id);
      const list=values(spell?.system.activities).filter(x=>!x.flags?.[scope]?.payment&&!x.flags?.[scope]?.saveOnly);
      if(!list.length){await missing(i);return false;}
      act=list.length===1?list[0]:await choose(i,"Attività",list);
      return !!act;
   },
   "program.run":({input:{stored}})=>withDocumentLock(asItem(i),"freeCast",async()=>{
      const owner=asItem(i),s=owner.flags?.[scope]?.classSpent??{},key=stored?"stored":spell.id;
      return configure(i,"freeCast",{used:Number(s[key]??0),maximum:profile.maximum,recovery:profile.recovery},{
        "choice.confirm":async({prompt})=>!!await choose(i,prompt,["Prosegui in deroga senza slot"]),
        "activity.use":async({spellSlot,resources,scaling})=>{
          if(i.cancelled())return false;
          const result=await act.use({consume:{spellSlot,resources},scaling},{configure:false});
          return !!result&&!result.aborted;
        },
        "resource.mark":({count,recovery})=>owner.setFlag(scope,"classSpent",{...s,[key]:count,recovery})
      });
   })
 });
}
export async function copy(i,templates){
 const owned=own(i).filter(x=>x.flags?.[scope]?.classCopy===i.item.id);
 if(!templates.length&&!owned.length)return missing(i);
 const entry=await choose(i,"Modello della scheda",[...templates.filter(x=>!x.flags?.[scope]?.classCopy).map(t=>({label:"Crea · "+t.name,t})),...owned.map(t=>({label:"Rimuovi la copia · "+t.name,t,remove:true}))]);
 if(!entry||i.cancelled())return;
 const t=entry.t;
 if(entry.remove){
   if(t.actor===i.owner&&t.flags?.[scope]?.classCopy===i.item.id&&await choose(i,"Rimuovi solo la copia creata da questo privilegio",[t.name]))return t.delete();
   return;
 }
 const data=t.toObject();
 delete data._id;delete data._stats;delete data.folder;
 data.name=t.name+" · "+i.item.name;
 (data.flags[scope]??={}).classCopy=i.item.id;
 Object.assign(data.system,{quantity:1,equipped:false,attuned:false});
 if(data.system.container)data.system.container=null;
 return i.owner.createEmbeddedDocuments("Item",[data]);
}
async function equip(i,op){
 const profile=plans.runSync("class.equipment",{kind:op});
 const list=gear(i).filter(x=>profile.types.includes(x.type));
 if(!list.length&&!profile.allowEmpty)return missing(i);
 let item,slot;
 return configure(i,"equipment",{kind:op,masteries:profile.masteries},{
   "item.copyChoice":()=>copy(i,list),
   "item.select":async({depleted})=>{
     item=await choose(i,depleted?"Oggetto da ricaricare":"Oggetto",depleted?list.filter(t=>capacity(t)&&spent(t)):list);
     if(!item||i.cancelled())return null;
     return {type:item.type,magic:!!(item.system.magicalBonus||item.system.armor?.magicalBonus)};
   },
   "slot.select":async()=>{
     const slots=Object.entries(i.owner.system.spells??{}).filter(([k,s])=>/^spell[1-9]$/.test(k)&&s.value>0)
       .map(([key,s])=>({key,label:"Slot "+key.at(-1),rank:Number(key.at(-1)),value:s.value}));
     slot=await choose(i,"Spendi",slots);
     return !!slot;
   },
   "slot.exchange":async({delta,cost})=>{if(!await exchange(i,item,slot,delta,cost))await tell(i,"Ricontrolla slot e cariche.",true);},
   "notice.show":({key})=>tell(i,key==="type"?"Il bonus richiede un’arma o un’armatura.":"Bonus magico già presente. Nessun doppione.",true),
   "item.mastery":({key})=>!i.cancelled()&&item.update({"system.mastery":key}),
   "item.remember":({bonus})=>remember(i,{item:item.id,...(bonus?{bonus}:{})},item.name+(bonus?" +"+bonus:""))
 });
}
export const choices={
 classIdentity,ability,expertise:proficiency,proficiency,prepare,grant,always:grant,awareness:grant,store:grant,
 style:i=>configure(i,"style"),role:i=>configure(i,"role"),sharp:i=>configure(i,"sharp"),
 school:i=>configure(i,"school",{schools:Object.keys(CONFIG.DND5E.spellSchools)}),order:i=>configure(i,"order"),
 strikeChoice:i=>configure(i,"strike",{wisdom:mod(i.owner,"wis")},{
   "program.run":({input:{primal}})=>i.strike(primal?"primal-strike":"divine-strike"),
   "hp.temporary":({amount})=>i.temp(amount),
   "choice.store":({value})=>remember(i,{option:value},value)
 }),
 favoredChoice:i=>configure(i,"favored",{label:choice(i.item).label??null},{
   "skill.roll":({skill})=>rollChosenSkill(i,skill),
   "choice.text":({prompt})=>askText(i,prompt)
 }),
 deft:i=>configure(i,"deft",{},{
   "program.run":({program})=>program==="class.config.skills"?proficiency(i):i.tireless(),
   "choice.store":({value})=>remember(i,{option:value},value)
 }),
 retrain:async i=>{
   const list=own(i).filter(t=>choice(t).label&&definition(t));
   const id=await plans.run("class.retrain",{options:list.map(t=>t.id)},{
     "choice.pick":async({prompt})=>(await choose(i,prompt,list))?.id??null,
     "state.current":({id})=>{
       const f=list.find(t=>t.id===id);
       return !!f&&i.owner.items?.get(id)===f&&!!choice(f).label&&!!definition(f)&&!i.cancelled();
     }
   });
   if(!id)return;
   const f=list.find(t=>t.id===id);
   const spec=definition(f),fn=choices[spec.op];
   if(fn&&spec.op!=="retrain")return fn({...i,spec,item:f});
   return remember({...i,item:f},null);
 },
 metamagic:async i=>{
   let apex,turn;
   const targets=i.selected.map(t=>t.actor.uuid);
   return configure(i,"metamagic",{talent:i.spec.row===87,selected:targets},{
     "state.read":()=>{
       apex=features(i.owner).get("arcane-apotheosis");turn=turnKey();
       return {turn:!!turn,used:apex?.flags?.[scope]?.freeTurn===turn,innate:!!apex&&values(i.owner.effects)
         .some(e=>!e.disabled&&!e.duration?.expired&&e.flags?.[scope]?.expandedSpell?.classKind==="innate")};
     },
     "turn.consume":async()=>{if(i.cancelled())return false;await apex.setFlag(scope,"freeTurn",turn);return true;},
     "resource.spend":({pool,amount})=>!i.cancelled()&&pay(i,pool,amount),
     "effect.add":({mode,damageType,selected,...data})=>mode?
       i.buff({...data,id:"metamagic-"+mode,label:mode,extraState:{classKind:mode,damageType,selected}}):
       i.buff(structuredClone(data),true),
     "dice.roll":({count,sides})=>i.dice(count+"d"+sides),
     "notice.show":({key,cost})=>tell(i,key==="twin"?"Seleziona insieme tutti i destinatari del prossimo lancio.":
        key==="careful"?"TS riuscito per "+targets.length+" destinatari selezionati al prossimo lancio.":
        "Metamagia · "+key+" · "+cost+" punti. Applica la scelta all’incantesimo.")
   });
 }
};
for(const name of ["infuse","dedicated","mastery","recharge","createTool"])choices[name]=i=>equip(i,name);
export async function classChoice(i){
 const current=choice(i.item);
 if(current.label&&i.profile.choiceMenu){
   const change=await configure(i,"replace",{label:current.label,protection:current.option==="protection"},{
     "choice.clear":()=>remember(i,null),
     "effect.add":data=>i.buff(structuredClone(data),true)
   });
   if(!change)return;
 }
 return choices[i.profile.action]?.(i);
}
