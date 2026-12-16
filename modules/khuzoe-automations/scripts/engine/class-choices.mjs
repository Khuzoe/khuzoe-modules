import {choose,prompt,tell,escape,askText} from "./spell-tools.mjs";
import {scope,values,definition,mod,norm,turnKey,matchingEffect} from "./class-model.mjs";
import {asItem,capacity,spent,exchange,pay} from "./class-resources.mjs";
import {features,choice} from "./class-events.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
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
export async function classIdentity(i){
 const cls=await choose(i,"Formula della CA",i.spec.classes);
 if(cls)await remember(i,{cls},cls);
}
async function proficiency(i,op){
 const names=Object.fromEntries(Object.keys(i.owner.system.skills).map(k=>[k,CONFIG.DND5E.skills[k]?.label??k]));
 const form=await prompt(i,'<p>Scegli le abilità da applicare. Controlla i punti già concessi dall’avanzamento.</p>'+
   opts(names).map(({id,label})=>'<label class="form-group">'+escape(label)+'<input type="checkbox" name="skills" value="'+escape(id)+'" '+(choice(i.item).skills?.includes(id)?"checked":"")+'></label>').join(""));
 if(!form)return;
 const skills=form.getAll("skills").filter(k=>Object.hasOwn(names,k));
 await remember(i,{skills},skills.map(k=>names[k]).join(", "));
}
async function ability(i){
 const options=opts(abilities).map(x=>'<option value="'+x.id+'">'+x.label+'</option>').join("");
 const form=await prompt(i,'<p>Applica soltanto i punti non ancora assegnati dal sistema. Seleziona due volte la stessa caratteristica per +2.</p>'+
   ["a","b"].map(k=>'<select name="'+k+'"><option value="">Nessun punto</option>'+options+'</select>').join(""));
 if(!form)return;
 const stats=[form.get("a"),form.get("b")].filter(k=>Object.hasOwn(abilities,k));
 await remember(i,{stats},stats.map(k=>abilities[k]+" +1").join(", "));
}
async function prepare(i){
 const options=spells(i).filter(t=>t.system.prepared!==2&&(!i.spec.id.includes("cantrip")||!t.system.level));
 const ready=options.filter(t=>t.system.prepared),other=options.filter(t=>!t.system.prepared);
 if(!other.length)return missing(i);
 const old=ready.length?await choose(i,"Togli dalla preparazione",[...ready,{name:"Conserva tutte le magie"}]):{};
 if(!old)return;
 const next=await choose(i,"Prepara",other);
 if(!next||i.cancelled())return;
 await i.owner.updateEmbeddedDocuments("Item",[{_id:next.id,"system.prepared":1},...(old.id?[{_id:old.id,"system.prepared":0}]:[])]);
}
const freeIds=["signature-spells","spell-mastery","primal-awareness","spell-storing-item","faithful-steed","paladins-smite","contact-patron"];
const awareness=new Set(["speakwithanimals","beastsense","speakwithplants","locatecreature","communewithnature"]);
async function grant(i){
 const a=i.owner,id=i.spec.id,c=choice(asItem(i)),op=i.spec.op;
 const free=freeIds.includes(id)||id.startsWith("mystic-arcanum");
 const permitted=spells(i).filter(x=>{
   const name=norm(x.system.identifier);
   if(i.spec.spells)return i.spec.spells.includes(name);
   if(op==="awareness")return awareness.has(name);
   const n=x.system.level;
   if(id==="signature-spells")return n===3;
   if(id==="spell-mastery")return n===1||n===2;
   if(op==="store")return n===1||n===2;
   if(id.startsWith("mystic-arcanum"))return id.match(/\d/)?.[0]?n===Number(id.match(/\d/)[0]):n>=6;
   return true;
 });
 if(!free&&op!=="always"&&id!=="magical-secrets")permitted.push(...own(i).filter(t=>t.type==="feat"&&!definition(t)));
 if(!permitted.length)return missing(i);
 const pool=op==="store"?permitted.filter(t=>t.id===c.spell):permitted;
 const mode=free&&pool.length?await pick(i,"Modalità",{cast:"Lancia senza slot",setup:"Prepara o configura"}):"setup";
 if(!mode)return;
 if(mode==="setup"&&op==="always"){
   if(!await choose(i,"Prepara sempre le magie trovate",[permitted.map(f=>f.name).join(", ")]))return;
   return a.updateEmbeddedDocuments("Item",permitted.map(t=>({_id:t.id,"system.prepared":2})));
 }
 const spell=await choose(i,"Opzione",mode==="cast"?pool:permitted);
 if(!spell||i.cancelled())return;
 if(mode==="setup"){
   if(op==="store"){
     const item=await choose(i,"Conserva in",gear(i));
     if(item)return remember(i,{item:item.id,spell:spell.id},item.name+" · "+spell.name);
     return;
   }
   if(spell.type==="spell"&&["magical-secrets","signature-spells","primal-awareness"].includes(id)){
      const data={"system.prepared":2};
      if(id==="magical-secrets")data["system.classIdentifier"]="bard";
      await spell.update(data);
   }
   await remember(i,{spell:spell.id},spell.name);
   if(spell.type==="feat")spell.sheet?.render({force:true});
   return;
 }
 const list=values(spell.system.activities).filter(x=>!x.flags?.[scope]?.payment&&!x.flags?.[scope]?.saveOnly);
 if(!list.length)return missing(i);
 const act=list.length===1?list[0]:await choose(i,"Attività",list);
 if(!act)return;
 const max=op==="store"?2*Math.max(1,mod(a,"int")):id==="spell-mastery"?Infinity:1;
 return withDocumentLock(asItem(i),"freeCast",async()=>{
   const owner=asItem(i),s=owner.flags?.[scope]?.classSpent??{};
   const key=op==="store"?"stored":spell.id;
   const n=Number(s[key]??0);
   if(n>=max&&!await choose(i,"Usi gratuiti esauriti",["Prosegui in deroga senza slot"]))return;
   if(i.cancelled())return;
   const result=await act.use({consume:{spellSlot:false,resources:false},scaling:0},{configure:false});
   if(result&&!result.aborted&&n<max&&Number.isFinite(max))await owner.setFlag(scope,"classSpent",{...s,[key]:n+1,recovery:id==="signature-spells"?"sr":"lr"});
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
 const list=gear(i).filter(x=>["infuse","createTool","recharge"].includes(op)||x.type==="weapon");
 if(op==="createTool")return copy(i,list.filter(x=>["tool","loot","consumable"].includes(x.type)));
 if(!list.length)return missing(i);
 let mode=op;
 if(op==="recharge"){
   mode=await pick(i,"Modifica",{charge:"Recupera una carica spendendo uno slot",copy:"Cambia modello"});
   if(mode==="charge"){
     const f=await choose(i,"Oggetto da ricaricare",list.filter(t=>capacity(t)&&spent(t)));
     if(!f)return;
     const slots=Object.entries(i.owner.system.spells??{}).filter(([k,s])=>/^spell[1-9]$/.test(k)&&s.value>0).map(([key,s])=>({key,label:"Slot "+key.at(-1),rank:Number(key.at(-1)),value:s.value}));
     const slot=await choose(i,"Spendi",slots);
     if(slot&&!await exchange(i,f,slot,-1,-1))await tell(i,"Ricontrolla slot e cariche.",true);
     return;
   }
 }
 if(op==="infuse")mode=await pick(i,"Infusione",{bonus:"Bonus magico a un’arma o alla CA",copy:"Crea o rimuovi una copia da modello"});
 if(!mode)return;
 if(mode==="copy")return copy(i,list);
 const item=await choose(i,"Oggetto",list);
 if(!item)return;
 if(mode==="bonus"){
   const bonus=await choose(i,"Potenziamento",[1,2,3]);
   if(!bonus)return;
   if(item.system.magicalBonus||item.system.armor?.magicalBonus)return tell(i,"Bonus magico già presente. Nessun doppione.",true);
   if(!["equipment","weapon"].includes(item.type))return tell(i,"Il bonus richiede un’arma o un’armatura.",true);
   return remember(i,{item:item.id,bonus},item.name+" +"+bonus);
 }
 if(op==="mastery"){
   const mastery=await choose(i,"Maestria",["cleave","graze","nick","push","sap","slow","topple","vex"]);
   if(mastery)await item.update({"system.mastery":mastery});
   return;
 }
 await remember(i,{item:item.id},item.name);
}
const styles={defense:"Difesa",archery:"Tiro",dueling:"Duellare",thrown:"Armi da lancio",protection:"Protezione"};
async function option(i,options){
 const v=await pick(i,"Scegli",options);
 if(v)return remember(i,{option:v},options[v]);
}
export const choices={
 classIdentity,ability,expertise:i=>proficiency(i),proficiency:i=>proficiency(i),prepare,grant,always:grant,awareness:grant,store:grant,
 style:i=>option(i,styles),role:i=>option(i,{attacker:"Attacco +2",protection:"Difesa · Protezione"}),
 sharp:async i=>{const stat=await pick(i,"Competenza nei TS",{int:"Int",wis:"Sag",cha:"Car"});if(stat)return remember(i,{stat},abilities[stat]);},
 school:async i=>{const school=await pick(i,"Scuola",CONFIG.DND5E.spellSchools);if(school)return remember(i,{school},school);},
 order:i=>option(i,i.spec.id==="divine-order"?{protector:"Protector",thaumaturge:"Thaumaturge"}:{warden:"Warden",magician:"Magician"}),
 strikeChoice:async i=>{
   const strike=i.spec.id==="blessed-strikes"?"divine-strike":"primal-strike";
   const id=await pick(i,"Potenziamento",{[strike]:"Colpo extra","potent-spellcasting":"Trucchetti potenti",use:"Usa il colpo",shield:"PF temporanei da trucchetto potenziato"});
   if(id==="use")return i.strike(strike);
   if(id==="shield")return i.temp();
   if(id)await remember(i,{option:id},id);
 },
 favoredChoice:async i=>{
   const current=choice(i.item);
   if(current.label){
     const skill=await pick(i,current.label,{sur:"Sopravvivenza con vantaggio",nat:"Natura con vantaggio",his:"Storia con vantaggio",inv:"Indagare con vantaggio",change:"Cambia scelta"});
     if(!skill)return;
     if(skill!=="change")return i.owner.rollSkill({skill,rolls:[{options:{advantage:true}}]});
   }
   const name=await askText(i,"Specie o ambiente");
   if(name)await remember(i,{name},name);
 },
 deft:async i=>{
   const id=await pick(i,"Esploratore",{expertise:"Maestria","roving-2014":"Movimento",tireless:"Recupera PF temporanei"});
   if(id==="expertise")return proficiency(i);
   if(id==="tireless")return i.tireless();
   if(id)await remember(i,{option:id},id);
 },
 retrain:async i=>{
   const f=await choose(i,"Sostituisci una scelta Khuzoe",own(i).filter(t=>choice(t).label&&definition(t)));
   if(!f)return;
   const spec=definition(f),fn=choices[spec.op];
   if(fn&&spec.op!=="retrain")return fn({...i,spec,item:f});
   return remember({...i,item:f},null);
 },
 metamagic:async i=>{
   const op=await pick(i,"Metamagia",{transmute:"Trasmutato",distant:"Distante",extend:"Esteso",subtle:"Celato",quick:"Rapido",careful:"Preciso",empower:"Potente",heighten:"Intensificato",twin:"Raddoppiato",seeking:"Cercatore"});
   if(!op)return;
   const cost=op==="twin"?await choose(i,"Costo in punti",[1,2,3,4,5,6,7,8,9]):({heighten:3,quick:2,seeking:2}[op]??1);
   if(!cost)return;
   const damageType=op==="transmute"?await choose(i,"Tipo",["acid","cold","fire","lightning","poison","thunder"]):null;
   if(op==="transmute"&&!damageType)return;
   const apex=features(i.owner).get("arcane-apotheosis"),turn=turnKey();
   const free=apex&&turn&&apex.flags?.[scope]?.freeTurn!==turn&&values(i.owner.effects).some(e=>!e.disabled&&!e.duration?.expired&&e.flags?.[scope]?.expandedSpell?.classKind==="innate");
   if(free)await apex.setFlag(scope,"freeTurn",turn);
   else if(!await pay(i,i.spec?.row===87?"self":"sorcery",cost))return;
   if(["transmute","extend","quick","careful","distant","subtle","twin"].includes(op)){
     const selected=op==="careful"?i.selected.map(t=>t.actor.uuid):[];
     await i.buff({id:"metamagic-"+op,label:op,seconds:60,extraState:{classKind:op,damageType,selected}});
     if(op==="twin")return tell(i,"Seleziona insieme tutti i destinatari del prossimo lancio.");
     if(op==="careful")return tell(i,"TS riuscito per "+selected.length+" destinatari selezionati al prossimo lancio.");
     return;
   }
   if(op==="heighten")return i.buff({seconds:60,changes:[["penalty","ability.save.all"]],expiry:["isSave"]},true);
   if(op==="empower"){
     const die=await choose(i,"Dado da ritirare",[4,6,8,10,12]);
     if(die)return i.dice("1d"+die);
   }
   return tell(i,"Metamagia · "+op+" · "+(free?0:cost)+" punti. Applica la scelta all’incantesimo.");
 }
};
for(const name of ["infuse","dedicated","mastery","recharge","createTool"])choices[name]=i=>equip(i,name);
export async function classChoice(i){
 const current=choice(i.item);
 if(current.label&&!["favoredChoice","store","grant","deft","strikeChoice"].includes(i.spec.op)){
   const mode=await pick(i,current.label,{change:"Cambia scelta",reset:"Rimuovi il bonus",...(current.option==="protection"?{protect:"Proteggi un bersaglio per un attacco"}:{})});
   if(!mode)return;
   if(mode==="reset")return remember(i,null);
   if(mode==="protect"&&current.option==="protection")return i.buff({seconds:6,changes:[["defence"]],expiry:["isAttacked"]},true);
 }
 return choices[i.spec.op??"classIdentity"](i);
}
