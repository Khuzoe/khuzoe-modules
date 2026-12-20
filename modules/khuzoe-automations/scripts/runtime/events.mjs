import {mechanics} from "./mechanics.mjs";
import {offer} from "../mf-offer.mjs";
import {postToCard} from "./compact-chat.mjs";
import {isTeleportAction,positionChanged} from "../movement-compat.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {captureRoll,consume} from "./effects.mjs";
import {bonusFlags} from "./combat-turn.mjs";
import {listen as onCombat,nativeCombat} from "./combat-provider.mjs";
import {doc,values,primary,gm,owner,actorToken,scope,choiceCancelled} from "./provider.mjs";
import {restoreVisibility} from "./documents.mjs";
import {summons,tokenUtils} from "./scene.mjs";
import {dialogUtils} from "./choices.mjs";
import {rollUtils} from "./midi.mjs";

const permitted=(a,b,m)=>!m.dispositions?.length||m.dispositions.includes("all")||
  (m.dispositions.includes("ally")&&tokenUtils.isAlly(a,b))||(m.dispositions.includes("enemy")&&tokenUtils.isEnemy(a,b));
const inside=(region,t)=>region?.tokens?.has?.(t)||region?.tokens?.has?.(t?.object)||t?.regions?.has?.(region);
export function createEvents(registry){
 class AuraTrigger{
   constructor(e){Object.assign(this,e);this.fnMacros=[e.macroClass];this.distances={};}
   filterDistance(m){
     const n=this.distances[this.targetToken.id]??tokenUtils.getDistance(this.token,this.targetToken);
     const max=m.configDistance?this.document.flags?.cat?.config?.[m.configDistance]??m.distance:m.distance;
     return n<=max;
   }
 }
 class AuraEvent{
   constructor(t){this.setContext(t.actor,{token:t});}
   setContext(actor,{token}){this.actor=actor;this.token=doc(token);this.scene=this.token.parent;}
   get sortedTriggers(){
     return this._sortedTriggers??=registry.sort(registry.collect("aura","update",{token:this.token,actor:this.actor,scene:this.scene})
       .filter(e=>permitted(e.targetToken,e.token,e.definition)&&new AuraTrigger(e).filterDistance(e.definition)));
   }
   async run(){return registry.run(this.sortedTriggers);}
 }
 class CombatEvent{
   constructor(combat,phase,t,extra){
     const ctx={...extra,combat,token:doc(t),actor:t.actor,scene:combat.scene??t.parent};
     const rows=[];
     const suffix=phase==="turnEnd"?"TurnEnd":"TurnStart";
     for(const where of ["actor","scene"])registry.collect("combat",where+suffix,ctx,rows);
     for(const r of values(ctx.scene?.regions))if(inside(r,ctx.token))
       registry.collect("combat","region"+suffix,{...ctx,only:r,region:r},rows);
     this.sortedTriggers=registry.sort(rows);
   }
 }
 return {Events:{AuraEvent,CombatEvent},Triggers:{AuraTrigger}};
}
class D20Bonus{
 constructor(document,{formula,actor,targetActor}){
   Object.assign(this,{document,formula,actor,targetActor,rollClass:Roll});
 }
 withOnUse(fn){this.consume=fn;return this;}
 withDefaultRequest(){this.request=true;return this;}
 withValidation(fn){this.validate=fn;return this;}
 initialize(){return this;}
 async apply(roll,w){
   if(this.validate&&!await this.validate())return;
   if(!await offer(w,this.actor,{heading:this.document.name+" · "+(this.targetActor?.name??"Tiro")+" · "+roll.total,
     entries:[{title:"Aggiungi "+this.formula}],accept:"Aggiungi"}))return;
   if(this.validate&&!await this.validate())return;
   const next=await rollUtils.addToRoll(roll,this.formula,{rollData:this.actor.getRollData()});
   if(this.consume&&await this.consume()===false)return;
   return next;
 }
}
const report=err=>console.error("Khuzoe | Evento",err);
const on=(name,fn)=>onCombat(name,(...args)=>{
 try{const task=fn(...args);if(task?.catch)return task.catch(report);}
 catch(e){report(e);}
});
const optional=async (rows,roll)=>{
 let next=roll;
 for(const e of rows){
   const b=await e.macro({...e,roll:next,D20Bonus});
   if(b instanceof D20Bonus)next=await b.apply(next,e.workflow)??next;
   else if(b?.terms&&Number.isFinite(b.total))next=b;
 }
 return next;
};
const stages={
 "midi-qol.preTargetingV2":["itemPreTargeting"],
 "midi-qol.preItemRollV2":["itemPreItemRoll","targetPreItemRoll"],
 "midi-qol.premades.postPreambleComplete":["itemPreambleComplete"],
 "midi-qol.premades.preAttackRollConfig":["actorAttackRollConfig","targetAttackRollConfig","sceneAttackRollConfig"],
 "midi-qol.premades.postWaitForAttackRoll":["actorAttackRollBonuses"],
 "midi-qol.premades.postAttackRollComplete":["actorAttackRollComplete","itemAttackRollComplete","sceneAttackRollComplete","targetAttackRollComplete","targetOnHit"],
 "midi-qol.premades.postSavesComplete":["itemDamage"],
 "midi-qol.premades.preDamageRollComplete":["actorDamageRoll","itemDamageRoll","actorDamageRollBonuses","itemDamageRollBonuses"],
 "midi-qol.premades.postRollFinished":["itemRollFinished","actorRollFinished"]
};
const damagePasses=["targetDamage","targetDamageBonuses","targetDamageFlatReductions","targetDamageComplete"];
export const eventNames=()=>[...Object.values(stages).flat(),...damagePasses,"actorOptionalBonusAttack","sceneOptionalBonusAttack"];
export function bindEvents(registry,custom){
 const collect=(w,phases,extra={})=>{
   const rows=[],base={workflow:w,token:doc(w.token)??actorToken(w.actor),actor:w.actor,item:w.item,activity:w.activity,...extra};
   for(const pass of phases){
     if(pass.startsWith("target")&&!extra.targetToken){
       const targets=pass==="targetOnHit"?w.hitTargets:w.targets;
       for(const t of values(targets))registry.collect("roll",pass,{...base,targetToken:doc(t)},rows);
     }else registry.collect("roll",pass,base,rows);
   }
   return rows;
 };
 for(const [name,phases] of Object.entries(stages))on(name,async data=>{
   const w=data?.workflow??data;
   if(!w?.item||w.aborted||(w.workflowOptions?.khuzoeInternalActivity&&!w.workflowOptions.mfNpcBlow))return;
   const before=name==="midi-qol.preTargetingV2"||name==="midi-qol.preItemRollV2";
   // V2 supplies the live usage config (including spell slot consumption).
   const extra=before?{config:data.usage,dialog:data.dialog,message:data.message}:{};
   await registry.run(collect(w,phases,extra),w,name);
   if(before&&choiceCancelled(w))return false;
   if(name.endsWith("postWaitForAttackRoll")&&w.attackRoll){
      const rows=collect(w,["actorOptionalBonusAttack","sceneOptionalBonusAttack"]);
      const next=await optional(registry.sort(rows),w.attackRoll);
      if(next!==w.attackRoll)await w.setAttackRoll(next);
   }
   if(name.endsWith("postRollFinished"))await custom?.finish(w);
 });
 on("midi-qol.preTargetDamageApplication",async (t,{workflow:w,damageItem:ditem}={})=>{
   if(!w||!ditem||!t?.actor||w.aborted)return;
   for(const pass of damagePasses)await registry.run(collect(w,[pass],{targetToken:doc(t),ditem,damageItem:ditem}),ditem,pass);
 });
 for(const type of ["Item","ActiveEffect"])for(const action of ["create","update","delete"]){
   on(action+type,(d,options,user,id)=>{
     const a=d.actor??d.parent?.actor??d.parent;
     registry.forget(a);
     if(type==="ActiveEffect"&&action==="delete"&&(primary()||!gm()&&user===game.user.id))
       return Promise.all([registry.run(registry.collect("effect","deleted",{only:d,effect:d,actor:a,token:actorToken(a),options}),d,"deleted"),restoreVisibility(d)]);
   });
 }
 on("updateActor",a=>registry.forget(a));
 for(const [hook,pass] of [["preCreateActiveEffect","actorPreCreated"],["preUpdateActiveEffect","actorPreUpdated"]]){
   on(hook,(effect,updates,options)=>{
     const actor=effect.parent?.actor??effect.parent;
     for(const row of registry.sort(registry.collect("effect",pass,{actor,effect,updates,options})))row.macro(row);
   });
 }
 on("updateWorldTime",now=>summons.expire(now));
 on("moveToken",async(t,movement,options)=>{
   if(!primary()||!movement?.origin||!t.actor||options?.cat?.movement?.ignore)return;
   const path=[movement.origin,...(movement.passed?.waypoints??[])];
   if(path.length<2)return;
   const {ENTER,EXIT}=CONST.REGION_MOVEMENT_SEGMENTS;
   for(const r of values(t.parent.regions)){
     if(!r.flags?.cat?.macros?.region)continue;
     const segments=t.segmentizeRegionMovementPath(r,path);
     const enters=segments.some(s=>s.type===ENTER),leaves=segments.some(s=>s.type===EXIT);
     const ctx={only:r,region:r,actor:t.actor,token:t,tokens:[t],options,movement};
     const phases=[];
     if(enters)phases.push(leaves&&!inside(r,t)?"passedThrough":"enter");
     if(leaves&&!inside(r,t))phases.push("left");
     for(const pass of phases)await registry.run(registry.collect("region",pass,ctx),movement,r.uuid+pass);
   }
 });
 on("moveToken",async(t,movement,options,user)=>{
   if(!t.actor||!(primary()||!gm()&&user?.id===game.user.id))return;
   const end=movement?.passed?.waypoints?.at(-1);
   if(!end)return;
   const updates=options?.updates?.find(change=>change._id===t.id)??end;
   if(!positionChanged(updates))return;
   const c={token:t,actor:t.actor,scene:t.parent,options,updates,movement,teleport:isTeleportAction(end.action)};
   const rows=registry.collect("move","actorMoved",c);
   // A summon may carry the movement reference on the actor rather than an item.
   const near=registry.collect("move","nearbyMoved",c);
   for(const from of values(t.parent.tokens))if(from.actor?.flags?.cat?.macros?.move)
      registry.collect("move","nearbyMoved",{...c,only:from.actor,targetToken:from},near);
   for(const e of near)if(e.targetToken&&permitted(e.targetToken,t,e.definition)&&tokenUtils.getDistance(t,e.targetToken)<=e.definition.distance)rows.push(e);
   await registry.run(rows);
 });
 // D&D5e's roll hooks are synchronous. Wait for optional choices in the
 // actual async build stages, before building the die and before chat output.
 try{onDice(registry);}catch(e){report(e);khuzoeLog.warn("Khuzoe · Verifica il collegamento ai tiri di abilità.");}
}
export function getGroup(c){
 // D&D5e 5.3 sends "AbilityCheck" / "SavingThrow" for direct rolls,
 // but "abilityCheck" for derived ones. Specific rolls take precedence.
 const names=new Set((c?.hookNames??[]).map(name=>String(name).toLowerCase()));
 if(names.has("skill"))return "skill";
 if(names.has("toolcheck")||names.has("tool"))return "tool";
 if(names.has("savingthrow")||names.has("concentration"))return "save";
 if(names.has("abilitycheck"))return "check";
}
export function onDice(registry){
 if(!globalThis.libWrapper?.register||!globalThis.CONFIG?.Dice?.D20Roll)return;
 const rollsPending=new WeakMap();
 const context=(config,group)=>{
   const actor=config?.subject?.actor??config?.subject,token=actorToken(actor);
   const roll=config?.rolls?.[0];
   return {actor,token,config,options:roll?(roll.options??={}):{},workflow:config?.workflow??config?.midiOptions?.workflow,
     checkId:group==="check"?config.ability:undefined,saveId:group==="save"?config.ability:undefined,
     skillId:config.skill??config.skillId,toolId:config.tool??config.toolId};
 };
 libWrapper.register(scope,"CONFIG.Dice.D20Roll.buildConfigure",async function(wrapped,config={},...args){
   if(nativeCombat())bonusFlags(config);
   const group=getGroup(config);
   if(group){
     const ctx=context(config,group),rows=[];
     const init=config.hookNames?.some(h=>String(h).toLowerCase()==="initiativedialog");
     const list=captureRoll(ctx.actor,init?"initiative":group);
     if(list.length)rollsPending.set(config,list);
     for(const p of ["actorContext","actorSituational","sceneSituational"])registry.collect(group,p,ctx,rows);
     for(const result of (await registry.run(rows))??[]){
       if(result?.type==="advantage"||result?.advantage)ctx.options.advantage=true;
       if(result?.type==="disadvantage"||result?.disadvantage)ctx.options.disadvantage=true;
     }
   }
   return wrapped(config,...args);
 },"WRAPPER");
 libWrapper.register(scope,"CONFIG.Dice.D20Roll.buildPost",async function(wrapped,rolls,config={},...args){
   const group=getGroup(config);
   if(group&&rolls?.length){
     const ctx=context(config,group),rows=[];
     for(const p of ["actorBonus","actorOptionalBonus","sceneOptionalBonus","actorPost"])registry.collect(group,p,ctx,rows);
     if(rows.length)try{rolls[0]=await optional(registry.sort(rows),rolls[0]);}catch(e){report(e);}
     if(group!=="tool"&&nativeCombat())try{
       rolls[0]=await mechanics.reduce("roll.after",rolls[0],ctx,group);
     }catch(e){report(e);}
   }
   const result=await postToCard(wrapped,rolls,config,...args);
   const list=rollsPending.get(config);rollsPending.delete(config);
   if(list?.length&&rolls?.some(r=>Number.isFinite(r?.total)))await consume(list,"roll");
   return result;
 },"MIXED");
}
