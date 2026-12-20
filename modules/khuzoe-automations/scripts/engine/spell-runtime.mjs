import {list,doc,state,hp,caster,each,live,context,affect,prompt,choose,askText,tell,save,throwDice,resolveCast,resolveRoll,outcome,logFailure,discard} from "./spell-tools.mjs";
import {growth,formula} from "./spell-plans.mjs";
import {dialogUtils} from "../runtime/choices.mjs";
import {restoreGroup} from "./restoration.mjs";
import {health,heal} from "./spell-health.mjs";
import {makeArea,relocate,unlock,identify,bookmark,inspectLocations,geometry} from "./spell-scene.mjs";
import {makeCommands,commandSpecial} from "./spell-actions.mjs";
import {registerTurns} from "./spell-turns.mjs";
import {recipients} from "./dispatch.mjs";
import {condition,writeSpellDocument} from "./effect-adapter.mjs";
import {whenDamageApplied,appliedDamageAmount} from "../damage-adjustment.mjs";
export {spellEvent} from "./spell-turns.mjs";
const care=new Set(["threshold","kill","word","pool","divide","hitDice","wish","feast","greater","curse","harm","flood","revive","stable"]);
let create;
export function registerSpellEvents(allowed,fn){create=fn;registerTurns(allowed,fn,executeCommand);}
const fallback=new Set(["move","bookmark","contract","identify","unlock","barbs","backlash","contact","time","lift"]);
const hasEffect=s=>s.statuses?.length||s.changes?.length||s.tick||s.next||s.label&&!s.area;
const wasDamaged=w=>list(w.damageRolls).length||list(w.damageList).length||w.activity?.damage?.parts?.length;
const mod=(s,...changes)=>({...s,changes:[...s.changes??[],...changes]});
async function optional(i,s){
 if(!s.optionalSave)return s;
 if(i.instance.activity?.type==="save")return {...s,cast:{save:s.optionalSave}};
 const v=await choose(i,"Bersagli",["Consenzienti","Tiro salvezza"]);
 if(!v)return null;
 return v==="Consenzienti"?s:{...s,cast:{save:s.optionalSave}};
}
async function detonate(i,s){
 const n=await throwDice(i,"1d4","Scherzo");
 if(n===4)return tell(i,"Melassa · terreno difficile fino al turno successivo");
 const statuses=[["charmed"],["blinded"],["incapacitated"]][n-1];
 const data={save:n===2?"dex":"wis"};
 const result=await resolveRoll(i,data);
 return each({...i,targets:outcome(result,data,i.targets)},t=>affect(i,t,{statuses,seconds:6,expiry:["turnStartSource"]}));
}
async function prism(i){
 const colors=["fire","acid","lightning","poison","cold"];
 const errors=[];
 for(const t of i.targets){
  try{
   const first=await throwDice(i,"1d8",t.name);
   const rays=first===8?[await throwDice(i,"1d8rr8",t.name),await throwDice(i,"1d8rr8",t.name)]:[first];
   for(const n of rays){
     if(n<=5)await resolveRoll(i,{save:"dex",half:true,damage:[[10,6,colors[n-1]]]},[t]);
     else if(await save(i,t,"dex")===false)await affect(i,t,n===6?{statuses:["restrained"],tick:"stone",seconds:60}:{statuses:["blinded"],repeat:"wis",seconds:60});
   }
  }catch(e){errors.push(e);}
 }
 return {errors};
}
async function drain(i){
 const w=i.result??i.instance;
 for(const d of list(w.damageList)){
   const t=i.original.find(t=>t.uuid===d.tokenUuid||t.id===d.tokenId||t.actor.uuid===d.actorUuid);
   if(t)await whenDamageApplied(w,t,"Enervation",()=>heal(i,caster(i),Math.floor(appliedDamageAmount(d)/2)),d);
 }
}
export async function executeCommand(i,cmd){
 let s={...cmd,seconds:cmd.seconds??i.rule.spell.seconds,concentration:!!i.rule.spell.concentration&&!cmd.seconds};
 i.original=i.targets;
 if(s.types){
   i.type=await choose(i,"Tipo di danno",s.types);
   if(!i.type)return false;
 }
 if(s.roll){
   i.result=await resolveRoll(i,s.roll,i.targets,i.type);
   if(!i.result)return false;
   i.targets=outcome(i.result,s.roll,i.targets);
   if(s.banish)i.targets=i.targets.filter(t=>hp(t).value<=50);
   if(s.banish)s.statuses=["incapacitated"];
   if(s.mechanic==="drain")await drain(i);
   if(s.statuses?.length||s.tick||s.label==="Possessione")return each(i,t=>affect(i,t,{...s,suffix:"-secondary"}));
   return true;
 }
 if(s.heal)return restoreGroup(i,formula(i,s.heal),s.healType);
 if(s.dice)return throwDice(i,s.dice,s.label);
 if(s.move)return relocate(i,s);
 if(s.note)return tell(i,s.label);
 if(s.mechanic==="mischief")return detonate(i,s);
 if(s.mechanic==="hitDice")return health(i,s,s.mechanic);
 if(["immune","resist"].includes(s.mechanic))return affect(i,caster(i),{suffix:"-temporary",changes:[["trait",s.mechanic==="immune"?"di":"dr",i.type]],seconds:6});
 return commandSpecial(i,s);
}
async function process(i,s){
 const n=i.rule.id,op=s.mechanic;
 if(care.has(op))return health(i,s,op);
 if(op==="mischief")return detonate(i,s);
 if(op==="identify")return identify(i);
 if(op==="unlock")return unlock(i);
 if(op==="move"||op==="pull"||op==="lift"){
   if(s.scatter)await throwDice(i,"1d100","Esito del teletrasporto");
   if(op!=="lift")return i.targets.length||s.selfMove?relocate(i,s):undefined;
   await relocate(i,s);
 }
 if(op==="ice"){
   const targets=recipients([...i.original,...game.user.targets]);
   return resolveRoll(i,{save:"dex",damage:[[2,6,"cold",1]]},targets);
 }
 if(op==="prism")return prism(i);
 if(op==="drain")return drain(i);
 if(op==="burst"){
   if(wasDamaged(i.instance))return;
   const count=1+growth(i),max=Math.max(1,i.abilityMod);
   const data={damage:[[count,8,i.type]]};
   const r=await resolveRoll(i,data);
   let dice=list(r?.damageRolls).flatMap(d=>d.dice??[]).flatMap(d=>d.results??[]).filter(d=>d.result===8).length;
   for(let left=max;left>0&&dice>0;){
     const n=Math.min(left,dice);left-=n;
     const next=await resolveRoll(i,{damage:[[n,8,i.type]]});
     dice=list(next?.damageRolls).flatMap(d=>d.dice??[]).flatMap(d=>d.results??[]).filter(d=>d.result===8).length;
   }
   return;
 }
 if(op==="divine"){
   if(wasDamaged(i.instance))return;
   return each(i,t=>resolveRoll(i,{damage:[[[ "undead","fiend"].includes(t.actor.system.details?.type?.value)?3:2,8,"radiant",1]]},[t]));
 }
 if(op==="backlash"){await throwDice(i,"{4}d6+@mod","Riduzione del danno");return;}
 if(op==="barbs"){
   await throwDice(i,"1d20","Conserva il risultato più basso");
   const {result:t}=(await dialogUtils.selectTargetDialog(i.item.name,"Scegli a chi dare vantaggio.",
     list(globalThis.canvas?.scene?.tokens).filter(t=>t.actor&&t.object?.visible)))??{};
   if(t)return affect(i,t,{seconds:60,changes:[["attackAdvantage"],["saveAdvantage","all"],["checkAdvantage","all"]],expiry:["1Attack","1Check","1Save"]});
   return;
 }
 if(op==="time"){
   const turns=await throwDice(i,"1d4+1","Turni supplementari");
   s={...s,label:turns+" turni supplementari",seconds:6*turns};
 }
 if(op==="contact"){
   for(const t of i.targets)if(await save(i,t,"int",15)===false){
     await resolveRoll(i,{damage:[[6,6,"psychic"]]},[t]);
     await affect(i,t,{seconds:28800,label:"Follia · fino al riposo lungo",expiry:["longRest"]});
   }
   return;
 }
 if(op==="suppress"){
   for(const t of i.targets){
     const effects=list(t.actor.effects).filter(e=>live(e)&&!e.transfer&&list(e.statuses).some(v=>["frightened","charmed"].includes(v)));
     if(!effects.length)continue;
     await affect(i,t,s,{suspended:effects.map(e=>e.id)});
     for(const e of effects)await writeSpellDocument(e,{disabled:true});
   }
   return;
 }
 if(op==="tether"){
   if(i.targets.length<2)return;
   return each(i,(t,j)=>affect(i,t,{...s,tether:true},{other:i.targets[j%2?j-1:j+1]?.uuid}));
 }
 if(op==="contract"){
   const v=await choose(i,"Durata",[{label:"Minuti",seconds:600},{label:"Ore",seconds:3600},{label:"Giorni",seconds:86400}]);
   if(!v)return;
   s={...s,seconds:v.seconds};
 }
 if(op==="jump")return each(i,t=>{
   const str=t.actor.system.abilities.str;
   return affect(i,t,{...s,label:"Con rincorsa · lungo "+3*str.value+" ft · alto "+Math.max(0,3*(3+str.mod))+" ft"});
 });
 if(op==="weapon"){
   const plus=i.level>=6?3:i.level>=4?2:1;
   s=mod(s,["weaponHit",plus],["weaponDamage",plus]);
 }
 if(op==="stride")s=mod(s,["speed",20+5*growth(i)]);
 if(op==="resist")s=mod(s,["trait","dr",i.type]);
 if(op==="bane")s={...s,label:s.label+" · "+i.type};
 if(op==="observe")await inspectLocations(i);
 if(op==="alias"){
   const v=await askText(i,s.label);
   if(v)s={...s,label:s.label+" · "+v};
 }
 if(!hasEffect(s)||s.tick==="charge")return;
 return each(i,t=>affect(i,t,s,{linked:i.linked}));
}
export async function resolveSpell(raw){
 const i={...raw,create:raw.create??create,targets:recipients(raw.targets)};
 let s=geometry(i,i.rule.spell);
 const w=i.instance;
 if(s.options){
   const opt=await choose(i,"Effetto",s.options);
   if(!opt)return;
   i.option=s.options.indexOf(opt);s={...s,...opt};
 }
 s=await optional(i,s);
 if(!s||i.cancelled())return;
 if(s.types&&s.cast&&w.activity?.damage?.parts?.length){s={...s,types:null};}
 if(s.types){
   i.type=await choose(i,"Tipo di danno",s.types);
   if(!i.type)return;
 }
 if(!i.targets.length&&(s.personal||s.caster||s.selfMove||fallback.has(s.mechanic)&&!s.cast))i.targets=[caster(i)];
 if(s.lamp&&!i.targets.length)s={...s,area:{radius:2.5,lamp:s.lamp,label:s.label}};
 i.original=i.targets;
 const errors=[];
 async function stage(fn){
   if(i.cancelled())return;
   try{const r=await fn();if(r?.errors?.length)errors.push(...r.errors);return r;}
   catch(e){errors.push(e);}
 }
 if(s.mechanic==="bookmark"){
   const info=await bookmark(i,s);
   if(!info)return;
   i.linked=info.linked;s={...s,label:info.description};
 }
 if(s.area?.mobile&&i.targets.length){
   // The token selected for a personal emanation may differ from the caster.
   for(const anchor of i.targets)await stage(()=>makeArea({...i,anchor},s));
 }else if(s.area)await stage(()=>makeArea(i,s));
 if(s.cast)i.targets=await resolveCast(i,s);
 if(s.stepped&&growth(i)>=2&&w.activity?.type==="attack"&&i.targets.length&&w.activity?.flags?.["khuzoe-automations"]?.fromIndex){
   const increase=Math.floor(growth(i)/2);
   await stage(()=>resolveRoll({...i,rule:{...i.rule,id:"supplement"}},{damage:[[increase,8,"force"]]}));
 }
 if(s.heal&&!wasDamaged(w)&&w.activity?.type!=="heal")await stage(()=>restoreGroup(i,formula(i,s.heal),s.healType??"healing"));
 if(s.commands)await stage(()=>makeCommands(i,s,{linked:i.linked}));
 if(s.activate&&i.original.length){
   const cmd=await choose(i,"Attivazione",s.commands);
   if(cmd)await stage(()=>executeCommand({...i,follow:true},cmd));
 }
 if(!wasDamaged(w)||!["harm","flood","prism","divide","hitDice","pool"].includes(s.mechanic))await stage(()=>process(i,s));
 return {count:i.targets.length,errors};
}
