import {list,hp,caster,each,live,affect,prompt,choose,askText,tell,save,throwDice,resolveCast,resolveRoll,outcome,escape} from "./spell-tools.mjs";
import {growth,formula,poolTargets} from "./spell-plans.mjs";
import {dialogUtils} from "../runtime/choices.mjs";
import {restoreGroup} from "./restoration.mjs";
import {spendDice,heal,targetHealthPorts,divide,cappedDamage} from "./spell-health.mjs";
import {makeArea,relocate,unlock,identify,bookmark,inspectLocations} from "./spell-scene.mjs";
import {makeCommands,commandSpecial} from "./spell-actions.mjs";
import {registerTurns} from "./spell-turns.mjs";
import {recipients} from "./dispatch.mjs";
import {writeSpellDocument} from "./effect-adapter.mjs";
import {whenDamageApplied,appliedDamageAmount} from "../damage-adjustment.mjs";
import {effectiveMaximum} from "../automation-runtime.mjs";
import {plans as commands,commandId} from "../blocks/follow.mjs";
import {plans,spellId} from "../blocks/spells.mjs";
export {spellEvent} from "./spell-turns.mjs";

let create;
export function registerSpellEvents(allowed,fn){create=fn;registerTurns(allowed,fn,executeCommand);}
const wasDamaged=w=>Boolean(list(w.damageRolls).length||list(w.damageList).length||w.activity?.damage?.parts?.length);
const cancelled=Symbol("cancelled");
async function runProgram(i,id,input,ports){
 const signal={throwIfAborted(){if(i.cancelled())throw cancelled;}};
 try{return await plans.run(id,input,ports,{signal});}
 catch(error){if(error!==cancelled)throw error;}
}
async function drain(i,fraction){
 const w=i.result??i.instance;
 for(const d of list(w.damageList)){
   const t=i.original.find(t=>t.uuid===d.tokenUuid||t.id===d.tokenId||t.actor.uuid===d.actorUuid);
   if(t)await whenDamageApplied(w,t,i.item.name,()=>plans.run("spell.leech",{
     loss:appliedDamageAmount(d),fraction
   },{"healing.grant":({amount})=>heal(i,caster(i),amount)}),d);
 }
}

async function explodingDice(i,{number,faces,type,limit}){
 let n=number;
 while(n>0&&!i.cancelled()){
   const next=await resolveRoll(i,{damage:[[n,faces,type]]});
   const dice=list(next?.damageRolls).flatMap(d=>d.dice??[]).flatMap(d=>d.results??[]);
   ({number:n,limit}=plans.runSync("spell.explode",{limit,matches:dice.filter(d=>d.result===faces).length}));
 }
}

function labelFor(value){
 if(!Array.isArray(value))return value;
 const [key,a,b]=value;
 if(key==="jump")return "Con rincorsa · lungo "+a+" ft · alto "+b+" ft";
 if(key==="turns")return a+" turni supplementari";
 if(a==="CD"&&b!=null)return key+" · CD "+b;
 return a?key+" · "+a:key;
}
function apply(i,t,{label,recovery,...spec}){
 return affect(i,t,{...spec,label:labelFor(label)},{
   ...(i.linked?{linked:i.linked}:{}),...(recovery?{recovery}:{})
 });
}
const dice=(i,{formula,number,faces,label},fallback)=>throwDice(i,formula??(number+"d"+faces),label??fallback);

// The declarative programs never retain a live actor or return a Roll.
// A host can iterate targets in parallel for isolated changes. Prompts are
// serialized, and the next step is skipped once a workflow is cancelled.
async function eachTarget(i,{program,serial,amount=null}){
 async function run(t){
   const a=t.actor,attrs=a.system.attributes??{},str=a.system.abilities?.str;
   const facts={
     dc:i.dc??null,level:i.level??0,amount,kind:a.system.details?.type?.value??null,
     hp:attrs.hp?.value??null,maximum:attrs.hp?effectiveMaximum(attrs.hp):0,
     dead:!!a.statuses?.has("dead"),deathSaves:!!attrs.death,
     strength:str?.value??0,strengthMod:str?.mod??0
   };
   const adapters={
     ...targetHealthPorts(i,t),
     "save.roll":async ({ability,dc})=>(await save(i,t,ability,dc))??null,
     "roll.resolve":spec=>resolveRoll(i,spec,[t]),
     "effect.apply":spec=>apply(i,t,spec),
     "dice.roll":args=>dice(i,args,t.name),
     "target.confirm":async ({prompt:message})=>!!await prompt(i,"<p>"+escape(message+" "+a.name)+"?</p>","Conferma")
   };
   await runProgram(i,program,facts,adapters);
 }
 if(!serial)return each(i,run);
 const errors=[];
 for(const t of i.targets){
   if(i.cancelled())break;
   try{await run(t);}catch(e){errors.push(e);}
 }
 return {errors};
}

async function suspend(i,{match,...spec}){
 for(const t of i.targets){
   const effects=list(t.actor.effects).filter(e=>live(e)&&!e.transfer&&list(e.statuses).some(v=>match.includes(v)));
   if(!effects.length)continue;
   await affect(i,t,spec,{suspended:effects.map(e=>e.id)});
   for(const e of effects)await writeSpellDocument(e,{disabled:true});
 }
}

function spellPorts(i,errors){
 async function stage(fn){
   if(i.cancelled())return;
   try{const r=await fn();if(r?.errors?.length)errors.push(...r.errors);return r;}
   catch(e){errors.push(e);}
 }
 // Preserve independent stages. A failed area placement should not suppress
 // a native attack, but a failed save must not cause unconditional effects.
 return {
   "choice.pick":({prompt,options})=>choose(i,prompt,options),
   "choice.text":({prompt})=>askText(i,prompt),
   "target.resolve":({fallback,option,type})=>{
     if(option!=null)i.option=option;
     if(type!=null)i.type=type;
     if(!i.targets.length&&fallback==="caster")i.targets=[caster(i)];
     i.original=i.targets;
     return i.targets.length;
   },
   "target.choose":async ({prompt})=>{
     const {result:t}=(await dialogUtils.selectTargetDialog(i.item.name,prompt,
       list(globalThis.canvas?.scene?.tokens).filter(t=>t.actor&&t.object?.visible)))??{};
     i.targets=t?[t]:[];
     return !!t;
   },
   "target.locate":()=>inspectLocations(i),
   "target.pool":({budget,sleep})=>{i.targets=poolTargets(i.targets,budget,sleep);},
   "target.each":args=>stage(()=>eachTarget(i,args)),
   "effect.apply":spec=>stage(()=>each(i,t=>apply(i,t,spec))),
   "effect.suspend":spec=>suspend(i,spec),
   "effect.pair":spec=>{
     if(i.targets.length<2)return;
     return stage(()=>each(i,(t,j)=>affect(i,t,{...spec,tether:true},{other:i.targets[j%2?j-1:j+1]?.uuid})));
   },
   "area.create":async area=>{
     const spec={area,seconds:area.seconds,level:area.level,concentration:area.focus};
     if(area.mobile&&i.targets.length){
       for(const anchor of i.targets)await stage(()=>makeArea({...i,anchor},spec));
     }else await stage(()=>makeArea(i,spec));
   },
   "item.link":async spec=>{
     const info=await bookmark(i,spec);
     if(!info)return null;
     i.linked=info.linked;
     return info.name;
   },
   "item.identify":()=>identify(i),
   "door.unlock":()=>unlock(i),
   "notice.show":({text})=>tell(i,text),
   "movement.offer":({self,allowEmpty})=>{
     if(i.targets.length||self||allowEmpty)return relocate(i,{selfMove:self});
   },
   "action.publish":spec=>stage(()=>makeCommands(i,spec,{linked:i.linked})),
   "action.choose":async ({commands,prompt})=>{
     const cmd=await choose(i,prompt,commands);
     if(cmd)return stage(()=>executeCommand({...i,follow:true},cmd));
   },
   "roll.cast":async ({alwaysDamage,...cast})=>{i.targets=await resolveCast(i,{cast,alwaysDamage});},
   "roll.resolve":async ({supplement,group,filter,exclude,...spec})=>{
     const targets=group==="originalAndSelected"?recipients([...i.original,...game.user.targets]):
       exclude?i.targets.filter(t=>t.actor.system.details?.type?.value!==exclude):i.targets;
     if(supplement)return stage(()=>resolveRoll({...i,rule:{...i.rule,id:"supplement"}},spec,targets));
     const result=await resolveRoll(i,spec,targets);
     if(filter)i.targets=outcome(result,spec,targets);
   },
   "dice.roll":args=>dice(i,args),
   "roll.health":({formula:expression,type})=>stage(()=>restoreGroup(i,formula(i,expression),type)),
   "hp.distribute":args=>stage(()=>divide(i,args)),
   "damage.leech":({fraction})=>drain(i,fraction),
   "damage.capped":args=>stage(()=>cappedDamage(i,args)),
   "damage.explode":args=>explodingDice(i,args)
 };
}
export async function resolveSpell(raw){
 const i={...raw,create:raw.create??create,targets:recipients(raw.targets)};
 const w=i.instance,a=w.activity,errors=[];
 const facts={
   level:i.level??0,modifier:i.abilityMod??0,dc:i.dc??0,growth:growth(i),
   nativeSave:a?.type==="save",nativeHeal:a?.type==="heal",nativeParts:!!a?.damage?.parts?.length,
   indexedAttack:a?.type==="attack"&&!!a?.flags?.["khuzoe-automations"]?.fromIndex,rolled:wasDamaged(w)
 };
 const ports=spellPorts(i,errors);
 try{await runProgram(i,spellId(i.rule.id),facts,ports);}catch(e){errors.push(e);}
 return {count:i.targets.length,errors};
}

export async function executeCommand(i,cmd){
 const id=commandId(i.rule.id,cmd);
 let result=true;
 i.original=i.targets;
 const facts={manual:!!i.manualCommand,hitLimit:i.hitLimit??null,level:i.level??0};
 const signal={throwIfAborted(){if(i.cancelled())throw cancelled;}};
 const ports={
   "target.resolve":async({fallback})=>{
     if(!i.targets.length&&fallback==="caster")i.targets=[caster(i)];
     if(!i.targets.length)await tell(i,"Seleziona le pedine per l’azione.",true);
     i.original=i.targets;
     return i.targets.length>0;
   },
   "choice.pick":async({prompt,options})=>(i.type=await choose(i,prompt,options))??null,
   "roll.resolve":async({roll,type})=>{
     i.result=await resolveRoll(i,roll,i.targets,type??i.type);
     if(!i.result)return false;
     i.targets=outcome(i.result,roll,i.targets);
     return true;
   },
   "target.filter":({maxHP})=>{i.targets=i.targets.filter(t=>hp(t).value<=maxHP);},
   "damage.leech":({fraction})=>drain(i,fraction),
   "effect.group":async spec=>{result=await each(i,t=>affect(i,t,{...spec}));},
   "effect.self":async spec=>{result=await affect(i,caster(i),{...spec});},
   "roll.health":async({formula:raw,type})=>{result=await restoreGroup(i,formula(i,raw),type);},
   "dice.roll":async({formula,label})=>{result=await throwDice(i,formula,label);},
   "position.move":async spec=>{result=await relocate(i,spec);},
   "notice.show":async({text})=>{result=await tell(i,text);},
   "hitDice.spend":async({limit})=>{for(const t of i.targets)if(!i.cancelled())await spendDice(i,t,limit);},
   "action.special":async({program,command})=>{
     if(command)result=await commandSpecial(i,command);
     else {
       const errors=[];
       await runProgram(i,program,{},spellPorts(i,errors));
       result={errors};
     }
     return result!==false;
   }
 };
 try{return await commands.run(id,facts,ports,{signal})?result:false;}
 catch(error){if(error===cancelled)return false;throw error;}
}
