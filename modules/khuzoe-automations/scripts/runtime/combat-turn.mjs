import {reactionKind,reactionReady,offering,offerOnce} from "./variants.mjs";
import {response as policy} from "../blocks/response-events.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {decide} from "./decision.mjs";
import {enabledFlag,appliesProtection,attackAbility,checkMinimum,rollBonus,darknessModifiers} from "./combat-flags.mjs";
import {values,doc,scope,toolkit,escape} from "./provider.mjs";
import {mark,used,askReaction} from "./combat-bridge.mjs";
const usable=x=>!x.flags?.[scope]?.saveOnly&&!x.flags?.[scope]?.payment;
// A merged import may retain the stock +5 Cast next to the Khuzoe cast.
// dnd5e inherits "reaction" on both, even if the stored activation is "action".
// Prefer the version with turn-start expiry only for this known duplicate.
function shieldCasts(source){
 const all=values(source).filter(usable);
 if(all.length<2)return all;
 const simple=(a,id)=>{
   if((a.id??a._id)!==id||a.type!=="utility"||!a.activation?.type?.startsWith("reaction")||
      a.flags?.cat?.hidden||a.midiProperties?.automationOnly||a.roll?.formula||a.damage?.parts?.length||
      !a.consumption?.spellSlot||a.consumption.targets?.length||a.uses?.max||a.effects?.length!==1)return false;
   const effect=a.effects[0].effect;
   if(!effect||effect.disabled||effect.transfer||effect.isSuppressed||effect.statuses?.size)return false;
   const changes=values(effect.system?.changes??effect.changes);
   return changes.length===1&&changes[0].key==="system.attributes.ac.bonus"&&
      changes[0].type==="add"&&Number(changes[0].value)===5;
 };
 const managed=all.find(a=>simple(a,"KhzShieldCast001")&&a.effects[0].effect.flags?.cat?.identifier==="khuzoe-shield-active");
 return managed?all.filter(a=>!simple(a,"dnd5eactivity000")):all;
}
export function candidates(a){
 const out=[];
 if(!a?.isOwner||used(a,"reaction")||offering(a)||!reactionReady(a))return out;
 for(const i of a.items?.values?.()??values(a.items)){
   const source=i.system?.activities;
   if(!source||source.size===0||i.flags?.[scope]?.manualOnly)continue;
   const shield=i.type==="spell"&&i.system.identifier==="shield";
   const activities=shield?shieldCasts(source):source.values?.()??values(source);
   for(const activity of activities){
     if((!shield&&!usable(activity))||activity.flags?.cat?.hidden||activity.midiProperties?.automationOnly||activity.canUse===false)continue;
     if(!policy("hitActivity",{kind:reactionKind(i,activity),shield,multiple:activities.length>1,
       explicit:!!activity.activation?.type?.startsWith("reaction"),type:activity.type??null,damage:!!activity.damage?.parts?.length}))continue;
     if((activity.requiresSpellSlot??i.type==="spell")&&activity.consumption?.spellSlot){
       const slots=Object.entries(a.system.spells??{}).filter(([k,s])=>eligibleSlot(i,k,s));
       for(const [key,s] of slots)out.push({activity,slot:key,name:i.name+" · "+(key==="pact"?"Patto ":"")+(s.level??key.slice(5))+"°"});
     }else out.push({activity,name:i.name});
   }
 }
 return out;
}
function eligibleSlot(item,key,slot){
 const available=Number(slot?.value),level=Number(slot?.level??key.slice(5)),base=Number(item.system.level);
 return [available,level,base].every(Number.isFinite)&&policy("hitSlot",{available,level,base});
}
const shieldMarker=e=>e?.flags?.cat?.identifier==="khuzoe-shield-active"&&!e.disabled&&!e.isSuppressed&&!e.duration?.expired;
const protectedFromMissiles=a=>values(a.effects).some(e=>e.active!==false&&shieldMarker(e));
function missileShield({activity}){
 // Only offer a Shield that can actually block the darts, never an unrelated
 // on-hit reaction or a plain AC-only variant.
 return policy("missile",{spell:activity.item?.type==="spell"?activity.item.system.identifier??null:null,
   marked:values(activity.applicableEffects).some(shieldMarker)}).eligible;
}
export async function react(a,{total,tokenId,trigger,signal,claim}){
 const {missile,blocked}=policy("missile",{trigger:trigger??null,protected:protectedFromMissiles(a)});
 if(blocked)return true;
 const options=missile?candidates(a).filter(missileShield):candidates(a);
 if(!options.length||(!missile&&!Number.isFinite(total)))return false;
 return offerOnce([a],async()=>{
   const request={actor:a,total,trigger,options:[...options],selected:null};
   Hooks.callAll(scope+".reactionOptions",request);
   const heading=a.name+(missile?" · Bersaglio di Magic Missile":" · Colpito con "+total);
   const choice=options.includes(request.selected)?request.selected:await decide({heading,entries:options,signal});
   if(missile&&protectedFromMissiles(a))return true;
   if(!choice||!a.isOwner||!reactionReady(a)||used(a,"reaction"))return false;
   const {activity,slot}=choice,token=canvas.tokens.get(tokenId);
   const item=a.items.get(activity.item?.id);
   if(!token||token.actor?.uuid!==a.uuid||!item||activity.canUse===false||!values(item.system?.activities).includes(activity)||
      item.flags?.[scope]?.manualOnly||reactionKind(item,activity)!=="hit"||slot&&!eligibleSlot(item,slot,a.system.spells[slot]))return false;
   if(signal?.aborted||claim&&!await claim())return false;
   const result=await activity.use({...(slot?{spell:{slot}}:{}),midiOptions:{targetsToUse:new Set([token]),
      workflowOptions:{isReaction:true,autoRollDamage:"always",autoRollAttack:true}}},{configure:false},{});
   return !!result&&!result.khuzoeFlow?.aborted&&(!missile||protectedFromMissiles(a));
 });
}
export async function missileResponse(token){
 const a=token.actor;
 if(protectedFromMissiles(a))return true;
 if(used(a,"reaction"))return false;
 // Do not wait on a remote client for a spell absent from a sheet we own.
 if(a.isOwner&&!values(a.items).some(i=>i.type==="spell"&&i.system?.identifier==="shield"))return false;
 try{
   const reply=await askReaction(a,{trigger:"magic-missile",tokenId:token.id},react);
   if(typeof reply!=="boolean")throw Error("Risposta alla reazione assente");
   return reply;
 }catch(error){
   // The owner could have spent a slot before losing the connection.
   console.warn("Khuzoe | Magic Missile",error);
   const warning="Shield non confermato per "+token.name+". Verifica i dardi su questo bersaglio a mano.";
   khuzoeLog.warn(warning);
   globalThis.ui?.notifications?.warn?.(escape(warning));
   return null;
 }
}
export async function hitResponses(w){
 const opts=w.workflowOptions;
 if(!policy("hitWindow",{reaction:!!opts.isReaction,fumble:!!w.isFumble,internal:!!opts.khuzoeInternalActivity,
   projectile:!!opts.khuzoeProjectile,blow:!!opts.mfNpcBlow}))return;
 const seen=new Set();
 for(const t of [...w.hitTargets]){
   const key=t.actor?.uuid??t.actor;
   if(w.aborted||!t.actor||seen.has(key)||used(t.actor,"reaction"))continue;
   seen.add(key);
   try{
     const response=await askReaction(t.actor,{total:w.attackTotal,tokenId:t.id},react,w);
     if(typeof response!=="boolean")throw Error("Risposta alla reazione assente");
     if(response){
       if(!t.actor.isOwner)await new Promise(r=>setTimeout(r,80));
       w.checkHits();
     }
   }catch(e){
     // A disconnected owner may already have spent a slot. Only an explicit
     // pass or the normal client timer should release a queued damage request.
     w.reactionUnconfirmed=true;
     w.errors.push(e.message);console.warn("Khuzoe | Reazione",e);
     khuzoeLog.warn("Reazione non confermata per "+t.name+". Verifica il colpo prima di tirare i danni.");
   }
 }
}
export async function spendAction(w){
 const type=w.activity?.activation?.type??w.item?.system?.activation?.type??"";
 const cost=policy("expense",{activation:type,internal:!!w.workflowOptions.khuzoeInternalActivity,
   reaction:!!(w.workflowOptions.isReaction||w.workflowOptions.khuzoeReaction),combat:!!game.combat?.started});
 if(cost)await mark(w.actor,cost);
}
function hasFlag(f,kind,id){
 if(!f)return false;
 const group=f[kind];
 if(enabledFlag(f.all)||enabledFlag(group)||enabledFlag(group?.all)||(id&&enabledFlag(group?.[id])))return true;
 const ability=f.ability?.[kind];
 return enabledFlag(ability?.all)||!!(id&&enabledFlag(ability?.[id]));
}
export function flagBonus(a,kind,id){
 const own=a?.flags?.[scope],old=a?.flags?.["midi-qol"];
 return {
   advantage:hasFlag(own?.advantage,kind,id)||hasFlag(old?.advantage,kind,id),
   disadvantage:hasFlag(own?.disadvantage,kind,id)||hasFlag(old?.disadvantage,kind,id)
 };
}
function grantFlag(target,name,id){
 return hasFlag(target?.flags?.[scope]?.grants?.[name],"attack",id)||
        hasFlag(target?.flags?.["midi-qol"]?.grants?.[name],"attack",id);
}
export function attackCode(activity){
 const kind=activity?.attack?.type;
 if(!kind)return activity?.actionType;
 return (kind.value==="ranged"?"r":"m")+(kind.classification==="weapon"?"wak":"sak");
}
export function bonusFlags(config){
 const a=config.subject?.actor??config.subject;
 if(!a?.system)return;
 const hooks=values(config.hookNames).map(s=>s.toLowerCase());
 // Attacks invoked from the sheet without a Khuzoe workflow also need flags.
 // Workflow attacks already applied them before their roll hooks.
 if(hooks.includes("attack")){
   if(config.workflow?.attackRollModifierTracker)return;
   const code=attackCode(config.subject);
   const roll=config.rolls?.[0];if(!roll||!code)return;
   const targets=values(config.targets??globalThis.game?.user?.targets);
   const defender=targets.length===1?targets[0]?.actor:null;
   const bonus=flagBonus(a,"attack",code);
   for(const name of ["advantage","disadvantage"]){
     if(bonus[name]||attackAbility(a,name,config.subject.ability)||grantFlag(defender,name,code)||
        name==="disadvantage"&&appliesProtection(defender,a))(roll.options??={})[name]=true;
   }
   const bonusPart=rollBonus(defender);
   if(bonusPart)(roll.parts??=[]).push(bonusPart);
   return;
 }
 const kind=hooks.includes("concentration")?"concentration":hooks.includes("deathsave")?"deathSave":
   hooks.includes("skill")?"skill":hooks.includes("savingthrow")?"save":hooks.includes("abilitycheck")?"check":null;
 if(!kind)return;
 const id=kind==="skill"?config.skill??config.skillId:config.ability;
 const bonus=flagBonus(a,kind,id);
 // Skills are also ability checks. Concentration uses the save of the
 // configured ability. Carry both sources to the system so opposite
 // modifiers cancel according to D&D5e's roll rules.
 if(kind==="skill"||kind==="concentration"||kind==="deathSave"){
   const base=flagBonus(a,kind==="skill"?"check":"save",config.ability);
   bonus.advantage||=base.advantage;
   bonus.disadvantage||=base.disadvantage;
 }
 const roll=config.rolls?.[0];if(!roll)return;
 if(kind==="skill"||kind==="check"){
   const min=checkMinimum(a,config.ability);
   if(min){const opts=roll.options??={};opts.minimum=Math.max(opts.minimum??0,min);}
 }
 if(kind==="concentration"){
   const part=rollBonus(a,true);
   if(part)(roll.parts??=[]).push(part);
 }
 if(!bonus.advantage&&!bonus.disadvantage)return;
 const options=roll.options??={};
 if(bonus.advantage)options.advantage=true;
 if(bonus.disadvantage)options.disadvantage=true;
}

export function attackModifiers(w){
 const source=w.token,defender=values(w.targets)[0];
 const {advantage:adv,disadvantage:dis}=w.attackRollModifierTracker;
 const attacker=policy("attacker",{statuses:values(w.actor.statuses)});
 if(attacker.advantage)adv.add("Attacker invisible");
 for(const key of attacker.disadvantage)if(key)dis.add(key);
 if(!defender?.actor||w.targets.size!==1)return;
 const b=defender.actor.statuses;
 const target=policy("defender",{statuses:values(b)});
 if(target.disadvantage)dis.add("invisible foe");
 for(const key of target.advantage)if(key)adv.add(key);
 for(const [name,set]of [["advantage",adv],["disadvantage",dis]]){
   if(grantFlag(defender.actor,name,w.actionType))set.add("grants");
 }
 if(appliesProtection(defender.actor,w.actor))dis.add("Protection from Evil and Good");
 if(!source?.center||!defender.center)return;
 const utils=toolkit().utils.tokenUtils;
 const feet=utils.getDistance(doc(source),doc(defender));
 darknessModifiers(source,defender,feet,adv,dis);
 const melee=w.activity.attack?.type?.value==="melee";
 const reach=policy("reach",{feet:Number.isFinite(feet)?feet:null,prone:!!b?.has("prone"),melee,
   hostile:melee&&!!utils.isEnemy(doc(source),doc(defender))});
 if(reach.prone)(reach.prone==="advantage"?adv:dis).add("prone target");
 if(!reach.flank)return;
 // Opposite sides of the target. No distance here can prevent a roll.
 const x=source.center.x-defender.center.x,y=source.center.y-defender.center.y;
 for(const ally of values(doc(defender).parent?.tokens)){
   if(!ally.actor||ally.id===source.id||ally.id===defender.id||!ally.object?.center||ally.hidden&&!game.user.isGM)continue;
   const dx=ally.object.center.x-defender.center.x,dy=ally.object.center.y-defender.center.y;
   const length=Math.hypot(x,y)*Math.hypot(dx,dy);
   if(!Number.isFinite(length)||!length)continue;
   if(policy("flank",{dot:x*dx+y*dy,sine:Math.abs(x*dy-y*dx)/length,ally:!!utils.isAlly(ally,doc(source)),
       incapacitated:!!ally.actor.statuses?.has("incapacitated"),down:ally.actor.system?.attributes?.hp?.value<=0},
     {"range.check":({feet})=>utils.getDistance(ally,doc(defender))<=feet})){adv.add("flanking");break;}
 }
}
