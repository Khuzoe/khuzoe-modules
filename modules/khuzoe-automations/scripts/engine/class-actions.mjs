import {choose,tell,throwDice,each,caster,live,state,discard,escape} from "./spell-tools.mjs";
import {scope,values,featureLevel,mod,dc,creatureKind,definition,featureProfile} from "./class-model.mjs";
import {features} from "./class-events.mjs";
import {choices,classChoice,pick} from "./class-choices.mjs";
import {pay,recover,pool,convert,asItem,exchange} from "./class-resources.mjs";
import {combatActions,classStrike,effect,play} from "./class-combat.mjs";
import {restoreGroup} from "./restoration.mjs";
import {cleanse} from "./operations.mjs";
import {resolveSummon} from "./companions.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {recipients} from "./dispatch.mjs";
import {selectedTokens} from "./selection.mjs";
import {plans} from "../blocks/classes.mjs";
import {plans as policies} from "../blocks/activation.mjs";
const buff=(id,facts=()=>({}))=>async i=>{
 let result;
 await plans.run("class."+id,{rank:i.rank,...facts(i)},{
   "effect.add":async data=>{result=await i.buff(structuredClone(data));}
 });
 return result;
};
const healing=(i,value)=>restoreGroup(i,String(value),"healing");
const temp=(i,value)=>restoreGroup(i,String(value),"temphp");
const inspiration=e=>live(e)&&state(e)?.classKind==="inspiration"&&[6,8,10,12].includes(state(e).die);
async function spendDie(e,fn){
 if(!e?.parent?.isOwner)return;
 return withDocumentLock(e,"inspiration",async()=>{
   if(!inspiration(e))return;
   const die=state(e).die;
   await discard(e);
   return fn(die);
 });
}
export function renderClassCard(message,html,active){
 const uuid=message?.flags?.[scope]?.inspiration;
 if(typeof uuid!=="string"||!active()||!html?.querySelector)return;
 const e=globalThis.fromUuidSync?.(uuid);
 if(!inspiration(e)||!e.parent?.isOwner)return;
 const button=document.createElement("button");
 button.type="button";button.textContent="Usa ispirazione · 1d"+state(e).die;
 button.addEventListener("click",async()=>{
   button.disabled=true;
   try{await spendDie(e,die=>throwDice({item:{actor:e.parent,name:e.name},rule:{}},"1d"+die));}
   catch(error){console.warn("Khuzoe | Ispirazione",error);}
 });
 html.querySelector(".message-content")?.append(button);
}
async function inspire(i){
 const {die,seconds}=plans.runSync("class.inspiration",{rank:i.rank,die:i.spec.die??null});
 return each(i,async t=>{
   const [e]=await effect(i,t,{id:"bardic-inspiration",seconds,label:"1d"+die,extraState:{classKind:"inspiration",die}});
   return ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:i.owner}),
    flags:{[scope]:{inspiration:e.uuid}},content:escape(t.name+" · "+i.item.name+" 1d"+die)});
 });
}
async function magicInspiration(i){
 const e=values(i.owner.effects).find(inspiration);
 if(!e)return tell(i,"Nessun dado di ispirazione attivo sul personaggio.",true);
 const k=await pick(i,"Usa il dado",{healing:"Cura",damage:"Aggiungi al danno della magia"});
 if(k)return spendDie(e,async die=>{
   let result;
   await plans.run("class.magicInspiration",{kind:k,die},{
     "healing.grant":async({count,sides})=>{result=await healing(i,count+"d"+sides);},
     "damage.roll":async({count,sides})=>{result=await throwDice(i,count+"d"+sides,"Danno aggiuntivo");}
   });
   return result;
 });
}
async function intervention(i){
 const f=asItem(i),rest=Number(f.flags?.[scope]?.intervention)||0;
 if(rest&&!await choose(i,"Restano "+rest+" riposi",["Ritenta comunque"]))return;
 const greater=i.profile.greater;
 const {success,rests:n}=await plans.run("class.intervention",{greater,rank:i.rank,features:[...i.known.keys()]},{
   "dice.roll":({formula})=>throwDice(i,formula)
 });
 if(!i.cancelled())await f.setFlag(scope,"intervention",n);
 return tell(i,(success?"Intervento riuscito":"Intervento fallito")+" · "+n+" riposi");
}
async function detect(i){
 const sense=i.spec.op==="sense";
 let rank=1;
 if(sense){
   const slots=Object.entries(i.owner.system.spells??{}).filter(([k,s])=>/^spell[1-9]$/.test(k)&&s.value>0)
     .map(([key,s])=>({key,label:"Slot "+key.at(-1),rank:Number(key.at(-1)),value:s.value}));
   const slot=await choose(i,"Durata in minuti",[...slots,{label:"Un minuto senza slot"}]);
   if(!slot)return;
   if(slot.key&&!await exchange(i,null,slot,-1,0))return;
   rank=slot.rank??1;
 }
 const {seconds,kinds}=plans.runSync("class.sense",{extended:sense,rank});
 const seen=values(caster(i).parent?.tokens).filter(t=>t.actor&&!t.hidden&&t.object?.visible&&kinds.includes(creatureKind(t.actor)));
 const names=[...new Set(seen.map(t=>sense?creatureKind(t.actor):t.name+" · "+creatureKind(t.actor)))];
 await tell(i,names.join(", ")||"Nessuna presenza visibile riconosciuta.",true);
 return i.buff({seconds,label:"Percezione attiva"});
}
async function cleanSpell(i){
 let used=false;
 for(const t of i.targets){
   const list=[];
   for(const e of values(t.actor.effects)){
     if(!live(e)||!e.origin||e.transfer)continue;
     const doc=await fromUuid(e.origin);
     if((doc?.item??doc)?.type==="spell")list.push(e);
   }
   let denied=false;
   await plans.run("class.cleanSpell",{options:list.map(e=>e.id)},{
     "choice.pick":async()=>(await choose(i,"Termina un effetto su "+t.name,list))?.id??null,
     "state.current":({id})=>!!live(list.find(e=>e.id===id))&&!i.cancelled(),
     "resource.spend":async()=>{
       if(!used&&!await pay(i)){denied=true;return false;}
       used=true;return true;
     },
     "effect.remove":async({id})=>{
       const e=list.find(e=>e.id===id);
       if(live(e)&&!i.cancelled())await discard(e);
     }
   });
   if(denied)return;
 }
}
async function restore(i){
 const allowed=plans.runSync("class.cleanse",{kind:i.spec.op});
 const options=allowed.filter(id=>i.targets.some(t=>t.actor.statuses?.has(id)||values(t.actor.effects).some(e=>live(e)&&values(e.statuses).includes(id))));
 if(!options.length)return tell(i,"Nessuna condizione compatibile.",true);
 let result;
 await play(i,"restore",{options},{
   "condition.remove":async({status,all})=>{result=await each(i,t=>cleanse(i,t,[status],all));}
 });
 return result;
}
async function infusionRestore(i){
 const list=values(i.owner.items).filter(f=>definition(f)?.op==="infuse"&&f.flags?.[scope]?.classChoice?.bonus);
 return play(i,"infusionRestore",{hp:Number(i.owner.system.attributes.hp.value),options:list.map(f=>f.id)},{
   "choice.pick":async({prompt})=>(await choose(i,prompt,list.map(f=>({label:f.flags[scope].classChoice.label,id:f.id}))))?.id??null,
   "state.current":({id,hp})=>!i.cancelled()&&i.owner.system.attributes.hp.value===hp&&!!i.owner.items.get(id)?.flags?.[scope]?.classChoice?.bonus,
   "choice.clear":async({id})=>{await i.owner.items.get(id).unsetFlag(scope,"classChoice");}
 });
}
const tireless=i=>play(i,"tireless");
const innate=buff("innate");
const actions={
 ...combatActions,inspire,magicInspiration,intervention,divineSense:detect,sense:detect,cleanseSpell:cleanSpell,still:restore,restoring:restore,selfRestore:restore,
 genius:i=>play(i,"genius"),help:i=>play(i,"help"),tinker:i=>play(i,"tinker"),tireless,innate,incarnate:innate,infusionRestore,
 favored:buff("favored"),countercharm:buff("countercharm"),
 song:i=>play(i,"song"),
 empty:buff("empty"),superior:buff("superior"),veil:buff("veil"),hide:buff("hide"),
 metabolism:i=>play(i,"metabolism",{},{"resource.recover":()=>recover(i.owner,i.kiPool)}),
 companion:async i=>{
   let result;
   await play(i,"companion",{},{
     "summon.place":async({profile,seconds,edition})=>{
       result=await resolveSummon({...i,rule:{id:profile,edition,spell:{seconds}}});
       return !!result?.count;
     }
   });
   return result;
 },
 harness:convert,resurgence:convert,convert,pact:convert
};
export const implemented=s=>!!(actions[s.op]||choices[s.op]);
export async function runClass(raw,create){
 const spec=raw.rule.feature;
 const known=features(raw.owner),profile=featureProfile(raw.item,spec);
 const targets=recipients(raw.targets),selected=recipients(selectedTokens(raw.instance));
 const i={...raw,create,spec,profile,rank:featureLevel(raw.item,spec),known,targets,selected,dc:dc(raw.owner,"wis")};
 i.buff=(data,chosen=false)=>each(chosen?{...i,targets:selected.length?selected:targets}:i,t=>effect(i,t,data));
 i.strike=id=>classStrike({...i,targets:selected.length?selected:targets},id);
 i.temp=amount=>temp({...i,targets:selected.length?selected:targets},amount);
 i.tireless=()=>tireless(i);
 i.dice=formula=>throwDice(i,formula);
 const selectedAction=await policies.run("policy.class-use",{profile},{
   "pool.select":async({key})=>{i.kiPool=await pool(i,key);return i.kiPool!==undefined;},
   "pool.spend":async({pool,amount})=>!!await pay(i,pool,amount)
 });
 if(!selectedAction)return;
 const action=actions[selectedAction]??classChoice;
 return action(i);
}
