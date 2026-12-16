import {choose,tell,throwDice,each,caster,live,state,discard,escape} from "./spell-tools.mjs";
import {scope,values,featureLevel,mod,dc,bardDie,martialDie,creatureKind,definition,level} from "./class-model.mjs";
import {features} from "./class-events.mjs";
import {choices,classChoice,pick} from "./class-choices.mjs";
import {pay,recover,pool,convert,asItem,exchange} from "./class-resources.mjs";
import {combatActions,classStrike,effect} from "./class-combat.mjs";
import {restoreGroup} from "./restoration.mjs";
import {cleanse} from "./operations.mjs";
import {resolveSummon} from "./companions.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {recipients} from "./dispatch.mjs";
import {selectedTokens} from "./selection.mjs";
const resistance=["acid","bludgeoning","cold","fire","lightning","necrotic","piercing","poison","psychic","radiant","slashing","thunder"].map(x=>["trait","dr",x]);
const healing=(i,value)=>restoreGroup(i,String(value),"healing");
const temp=(i,value)=>restoreGroup(i,String(value),"temphp");
const stats=["str","dex","con","int","wis","cha"];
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
 const die=i.spec.die??bardDie(i.rank);
 return each(i,async t=>{
   const [e]=await effect(i,t,{id:"bardic-inspiration",seconds:600,label:"1d"+die,extraState:{classKind:"inspiration",die}});
   return ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:i.owner}),
    flags:{[scope]:{inspiration:e.uuid}},content:escape(t.name+" · "+i.item.name+" 1d"+die)});
 });
}
async function magicInspiration(i){
 const e=values(i.owner.effects).find(inspiration);
 if(!e)return tell(i,"Nessun dado di ispirazione attivo sul personaggio.",true);
 const k=await pick(i,"Usa il dado",{healing:"Cura",damage:"Aggiungi al danno della magia"});
 if(k)return spendDie(e,die=>k==="healing"?healing(i,"1d"+die):throwDice(i,"1d"+die,"Danno aggiuntivo"));
}
async function intervention(i){
 const f=asItem(i),rest=Number(f.flags?.[scope]?.intervention)||0;
 if(rest&&!await choose(i,"Restano "+rest+" riposi",["Ritenta comunque"]))return;
 const greater=i.spec.id==="greater-divine-intervention";
 const success=greater||i.rank>=20||i.known.has("divine-intervention-improvement")||await throwDice(i,"1d100")<=i.rank;
 const n=greater?await throwDice(i,"2d4"):success?7:1;
 if(!i.cancelled())await f.setFlag(scope,"intervention",n);
 return tell(i,(success?"Intervento riuscito":"Intervento fallito")+" · "+n+" riposi");
}
async function detect(i){
 const sense=i.spec.op==="sense";
 let seconds=6;
 if(sense){
   const slots=Object.entries(i.owner.system.spells??{}).filter(([k,s])=>/^spell[1-9]$/.test(k)&&s.value>0)
     .map(([key,s])=>({key,label:"Slot "+key.at(-1),rank:Number(key.at(-1)),value:s.value}));
   const slot=await choose(i,"Durata in minuti",[...slots,{label:"Un minuto senza slot"}]);
   if(!slot)return;
   if(slot.key&&!await exchange(i,null,slot,-1,0))return;
   seconds=60*(slot.rank??1);
 }
 const kinds=["celestial","fiend","undead",...(sense?["aberration","dragon","elemental","fey"]:[])];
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
   const e=await choose(i,"Termina un effetto su "+t.name,list);
   if(!e||!live(e)||i.cancelled())continue;
   if(!used&&!await pay(i))return;
   used=true;await discard(e);
 }
}
async function restore(i){
 const allowed=i.spec.op==="restoring"?["blinded","charmed","deafened","frightened","paralyzed","stunned"]:
   ["charmed","frightened",...(i.spec.op==="selfRestore"?["poisoned"]:[])];
 const options=allowed.filter(id=>i.targets.some(t=>t.actor.statuses?.has(id)||values(t.actor.effects).some(e=>live(e)&&values(e.statuses).includes(id))));
 if(!options.length)return tell(i,"Nessuna condizione compatibile.",true);
 const option=options.length===1?options[0]:await choose(i,"Condizione",options);
 if(option&&await pay(i))return each(i,t=>cleanse(i,t,[option],true));
}
async function ingenuity(i){
 const key=await pick(i,"Applica al prossimo tiro",{check:"Prova",save:"TS",current:"Correzione del tiro già effettuato"});
 if(!key||!await pay(i))return;
 const n=mod(i.owner,"int");
 if(key==="current")return tell(i,"Correzione "+n);
 return i.buff({seconds:60,changes:[[key==="save"?"allSaves":"allChecks",n]],expiry:[key==="save"?"isSave":"isCheck"]});
}
async function help(i){
 const use=await pick(i,"Aiuta con",{attack:"Attacco",check:"Prova"});
 if(!use)return;
 const a=use==="attack",n=i.rank>=18?2:i.rank>=11?1:0;
 const changes=a?[["attackAdvantage"]]:stats.map(k=>["checkAdvantage",k]);
 if(n)changes.push([a?"attacks":"allChecks",n+"d6"]);
 return i.buff({seconds:6,changes,expiry:[a?"1Attack":"isCheck","turnStartSource"]});
}
async function tinker(i){
 const what=await pick(i,"Proprietà",{light:"Luce",sound:"Suono",image:"Immagine",odor:"Odore"});
 if(what)return i.buff({seconds:86400,label:what,changes:what==="light"?[["light",5,10]]:[]});
}
async function tireless(i){return temp(i,"1d8+"+mod(i.owner,"wis"));}
const innate=i=>i.buff({id:"innate-sorcery",seconds:60,extraState:{classKind:"innate"}});
const actions={
 ...combatActions,inspire,magicInspiration,intervention,divineSense:detect,sense:detect,cleanseSpell:cleanSpell,still:restore,restoring:restore,selfRestore:restore,
 genius:ingenuity,help,tinker,tireless,innate,incarnate:innate,
 favored:i=>i.buff({seconds:60,extraState:{classKind:"favored",die:i.rank>=14?8:i.rank>=6?6:4}}),
 countercharm:i=>i.buff({seconds:6,expiry:["turnEndSource"],extraState:{classKind:"countercharm"}}),
 song:i=>healing(i,"1d"+(i.spec.die??(i.rank>=17?12:i.rank>=13?10:i.rank>=9?8:6))),
 empty:i=>i.buff({seconds:60,statuses:["invisible"],changes:resistance}),
 superior:i=>i.buff({seconds:60,changes:resistance}),
 veil:i=>i.buff({seconds:6,statuses:["invisible"],expiry:["turnStartSource"]}),
 hide:i=>i.buff({seconds:86400,changes:[["skill","ste",10]],extraState:{classKind:"hide"},expiry:["1Attack"]}),
 metabolism:async i=>{await recover(i.owner,i.kiPool);return healing(i,"1d"+martialDie(i.rank,true)+"+"+i.rank);},
 companion:async i=>{
   const result=await resolveSummon({...i,rule:{id:"find-familiar",edition:2014,spell:{seconds:i.rank*1800}}});
   if(result?.count)await pay(i);
   return result;
 },
 harness:convert,resurgence:convert,convert,pact:convert
};
const auto=new Set(["abjure","turn","stun","inspire","divineSense","tireless","innate","incarnate","favored","empty","superior","veil","metabolism"]);
export const implemented=s=>!!(actions[s.op]||choices[s.op]);
export async function runClass(raw,create){
 const spec=raw.rule.feature;
 const known=features(raw.owner);
 const targets=recipients(raw.targets),selected=recipients(selectedTokens(raw.instance));
 const i={...raw,create,spec,rank:featureLevel(raw.item,spec),known,targets,selected,dc:dc(raw.owner,"wis")};
 i.buff=(data,chosen=false)=>each(chosen?{...i,targets:selected.length?selected:targets}:i,t=>effect(i,t,data));
 i.strike=id=>classStrike({...i,targets:selected.length?selected:targets},id);
 i.temp=()=>temp({...i,targets:selected.length?selected:targets},Math.max(1,2*mod(i.owner,"wis")));
 i.tireless=()=>tireless(i);
 i.dice=formula=>throwDice(i,formula);
 if(spec.op==="metabolism"){
   i.kiPool=await pool(i,"ki");
   if(i.kiPool===undefined)return;
 }
 if(auto.has(spec.op)&&!await pay(i))return;
 if(spec.id==="soul-of-artifice"){
   const choices=values(i.owner.items).filter(f=>definition(f)?.op==="infuse"&&f.flags?.[scope]?.classChoice?.bonus);
   if(i.owner.system.attributes.hp.value!==0)return tell(i,"La scheda non è a 0 PF.",true);
   if(!choices.length)return tell(i,"Nessuna infusione Khuzoe da interrompere. Puoi risolvere la reazione dalla scheda.",true);
   const v=await choose(i,"Termina un’infusione per tornare a 1 PF",choices.map(f=>({label:f.flags[scope].classChoice.label,f})));
   if(!v||i.cancelled()||i.owner.system.attributes.hp.value!==0)return;
   await v.f.unsetFlag(scope,"classChoice");
   return healing(i,1);
 }
 const action=actions[spec.op]??classChoice;
 return action(i);
}
