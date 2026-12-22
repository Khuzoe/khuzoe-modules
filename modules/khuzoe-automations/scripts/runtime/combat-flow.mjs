import {mechanics} from "./mechanics.mjs";
import {publishResolution,markResolvedEffects} from "./card-resolution.mjs";
import {fixedSpellSlot,isSpellFollowUp} from "../activity-keys.mjs";
import {prepareRollSenses} from "../sense-ranges.mjs";
import {installAttackRepeats, rememberAttack} from "./attack-repeat.mjs";
import {runtimeActivity} from "./compat-cast.mjs";
import {isCatalogFocus,useCatalogFocus} from "../catalog-spell-focus.mjs";
import {reserveAid} from "./variants.mjs";
import {inheritAudience,postToCard,registerCompactChat,rollForChat} from "./compact-chat.mjs";
import {publishHits} from "./chat-report.mjs";
import {khuzoeLog} from "../diagnostics.mjs";
import {sessionItem} from "./session-items.mjs";
import {prepareStepTeleport} from "./step-teleport.mjs";
import {installVitality} from "./vitality.mjs";
import {saveAdvantage,evades,attackAbility,rollBonus} from "./combat-flags.mjs";
import {values,doc,scope,owner,actorToken,toolkit,choiceCancelled,escape} from "./provider.mjs";
import {capture,consume,captureAttack,afterAttack} from "./effects.mjs";
import {saveResolved,onMiss} from "../composer/failures.mjs";
import {magicWard} from "../composer/runtime.mjs";
import {installPeriodic} from "./combat-periodic.mjs";
import {installLinks} from "./combat-links.mjs";
import {getSaveDC,syntheticItem} from "./documents.mjs";
import {activateCombat,signal} from "./combat-provider.mjs";
import {critical,checkHits,actionQueue,uuid,hasDamage,factor,uniqueActors} from "./combat-core.mjs";
import {remote,installBridge,requestRoll,used,mark} from "./combat-bridge.mjs";
import {damageParts,applyDamage,modifyDamageBy,applyEffects,summary,installReceipts} from "./combat-damage.mjs";
import {spendAction,hitResponses,missileResponse,react,flagBonus,attackModifiers} from "./combat-turn.mjs";
import {classEvasion} from "../engine/class-events.mjs";
import {intelligenceEvasion,cancelCampaignAttack} from "../campaign-features.mjs";
const notice=msg=>khuzoeLog.info("Khuzoe · "+msg);
const queue=actionQueue(notice);
const open=new Map(),preparing=new Map();
// Keep optional roll handlers off the data D&D5e copies to a dialog. Each
// attempt (including a retry after Cancel) gets its own config and callback.
import {continueRoll,readyForDamage,advanceCast} from "../mf-offer.mjs";
const damageSteps=new WeakMap(),committedFeatures=new WeakSet();
const counters={started:0,completed:0,aborted:0,errors:0,attacks:0,damage:0,saves:0};
const profile=Object.freeze({autoApplyDamage:"yesCard",enforceReactions:"all",reactionTimeout:30,autoCheckHit:"all",
 autoCheckSaves:"all",singleConcentrationRoll:true,autoRollDamage:"none",defaultSaveMultiplier:0.5,
 autoItemEffects:"applyRemove",checkRange:"none",gmAutoDamage:"none",autoCEEffects:"none"});
const place=t=>t?.object??t;
const tracker=()=>({advantage:new Set(),disadvantage:new Set()});
function targets(activity,options){
 // A Shield cast from the sheet often still has the attacker selected.
 // A deliberately supplied target (including a reaction) takes precedence.
 if(activity.item?.type==="spell"&&activity.item.system?.identifier==="shield"&&
    options.targetsToUse==null&&options.targetUuids==null&&!options.workflowOptions?.khuzoeManualTarget){
   const self=actorToken(activity.item.actor);
   return new Set(self?[place(self)]:[]);
 }
 const input=options.targetsToUse??options.targetUuids?.map(x=>fromUuidSync(x))??(options.ignoreUserTargets?[]:game.user.targets);
 const ts=values(input).map(place).filter(t=>t?.actor);
 const offensiveSave=activity.type==="save"&&["sacred-flame","toll-the-dead"].includes(activity.item?.system?.identifier);
 if(!ts.length&&!offensiveSave&&(activity.target?.affects?.type==="self"||activity.range?.units==="self"&&!activity.target?.template?.type)){
    const self=actorToken(activity.actor);if(self)ts.push(place(self));
 }
 return new Set(ts);
}
function defaultType(a){
 return a?.type==="heal"?values(a.healing?.types)[0]??"healing":values(a?.damage?.parts?.[0]?.types)[0]??"none";
}
const stage=(w,name)=>{if(w.done)return;if(name==="attack")readyForDamage(w);w.phase=name;};
export class Flow {
 constructor(a,usage={}){
   this.id=foundry.utils.randomID();this.phase="start";this.userId=game.user.id;
   this.actionType=(a.attack?.type?.value==="ranged"?"r":"m")+(a.attack?.type?.classification==="weapon"?"wak":"sak");
   this.item=a.item;this.actor=a.item.actor;this.activity=a;this.token=place(actorToken(this.actor));this.tokenUuid=uuid(this.token);
   const options=usage.midiOptions??{};
   this.workflowOptions={...options.workflowOptions};this.rollOptions={};this.usage=usage;
   this.preSelectedTargets=targets(a,options);this.setTargets(this.preSelectedTargets);
   this.castData={castLevel:Number(this.actor.system.spells?.[usage.spell?.slot]?.level??this.item.system.level??0),saveDC:getSaveDC(a)};
   this.aborted=false;this.done=false;this.errors=[];this.attackRollModifierTracker=tracker();
   this.attackRolls=[];this.damageRolls=[];this.saveRolls=[];this.damageList=[];this.otherDamageRolls=[];
   this.attackRollCount=0;this.defaultDamageType=defaultType(a);this.isCritical=false;this.isFumble=false;this.disadvantageSources=new Set();
 }
 get spellLevel(){return this.castData.castLevel;}
 // Once the recipe commits, deleting its card must not interrupt its effects.
 // Explicit cancellation and error handling remain available.
 commitFeature(){
   if(this.aborted||this.done)return false;
   committedFeatures.add(this);
   return true;
 }
 get damageRoll(){return this.damageRolls[0];}
 get saveActivity(){return this.activity.save?this.activity:null;}
 setTargets(ts){
   this.targets=new Set(values(ts).map(place).filter(t=>t?.actor));
   this.hitTargets=new Set(this.activity.type==="attack"?[]:this.targets);
   this.hitTargetsEC=new Set();this.saves=new Set();this.failedSaves=new Set();this.superSavers=new Set();
 }
 setAttackRoll(roll){this.attackRoll=roll;this.attackTotal=roll.total;this.attackRolls=[roll];Object.assign(this,critical(roll));}
 checkHits(){return checkHits(this);}
 setDamageRolls(rolls){this.damageRolls=values(rolls);this.damageTotal=this.damageRolls.reduce((sum,r)=>sum+Number(r.total),0);}
 wrapDamageRoll(key,step){
   if(!damageSteps.has(this))damageSteps.set(this,new Map());
   damageSteps.get(this).set(key,step);
 }
 queueTargetSaveRoll({target,rollInfo}){
   const ability=rollInfo.abilities[0];
   return {promise:requestRoll(target.actor,"save",ability,{origin:this.itemCardId&&!doc(target)?.hidden?{source:this.itemCardId,target:uuid(target)}:undefined,dc:this.castData.saveDC,magic:this.item?.type==="spell",advantage:saveAdvantage(this,target.actor,ability)||magicWard(target.actor,this)||mechanics.advantage(this,target.actor)})};
 }
}
function remember(w){
 if(!w.itemCardId)return;
 open.set(w.itemCardId,w);
 while(open.size>160){
   const old=open.values().next().value;
   queue.drop(old);open.delete(old.itemCardId);
 }
}
function forget(w){
 preparing.delete(w.id);
 if(open.get(w.itemCardId)===w)open.delete(w.itemCardId);
 queue.drop(w);
}
// A card can disappear while a hook or the summary is awaiting a write.
// Claim the terminal state synchronously, before any cleanup hook can re-enter.
async function settleFlow(w,cancel=false){
 if(w.done)return;
 w.done=true;
 if(cancel||w.aborted){
   w.aborted=true;continueRoll(w);w.phase="aborted";counters.aborted++;
 }else{
   w.phase="finished";counters.completed++;
 }
 forget(w);
 if(w.aborted)await signal("preAbort",w);
 await signal("postCleanup",w);
}
const abort=w=>settleFlow(w,true);
async function problem(w,e){
 counters.errors++;w.errors.push(e.message);
 console.error("Khuzoe | Combattimento",w.item?.name,e);
 khuzoeLog.warn("Khuzoe · "+w.item.name+" · "+e.message);
 await abort(w);
}
async function saves(w){
 if(!w.activity.save||w.checkedSaves)return;
 w.checkedSaves=true;const abilities=values(w.activity.save.ability);
 if(!abilities.length)abilities.push("dex");
 const dc=w.castData.saveDC;
 const recipients=uniqueActors(w.activity.type==="attack"?w.hitTargets:w.targets);
 for(const t of recipients){
   let roll;
   try{
     const result=await w.queueTargetSaveRoll({target:t,rollInfo:{type:"save",abilities},saveDetails:{},displayOptions:{}});
     roll=await result?.promise;
   }catch(error){console.warn("Khuzoe | TS",error);}
   if(!Number.isFinite(roll?.total)){w.errors.push("TS non confermato");khuzoeLog.warn("Khuzoe · TS da verificare su "+t.name);continue;}
   counters.saves++;w.saveRolls.push(roll);
   (saveResolved(roll,dc)?w.saves:w.failedSaves).add(t);
   if(evades(t.actor,abilities[0])||classEvasion(w,t,abilities)||intelligenceEvasion(w,t,abilities))w.superSavers.add(t);
 }
 w.savesResolved=recipients.length>0&&w.saveRolls.length===recipients.length;
 await signal("postCheckSaves",w);
}
async function finish(w){
 if(w.done||w.phase==="resolving")return;
 if(w.aborted)return abort(w);
 stage(w,"resolving");
 try{
   await saves(w);
   if(w.aborted)return abort(w);
   await signal("premades.postSavesComplete",w);
   if(w.aborted)return abort(w);
   if(w.damageRolls.length){
     await signal("premades.preDamageRollComplete",w);
     if(w.aborted)return abort(w);
     w.setDamageRolls(w.damageRolls);
     await applyDamage(w);
   }
   if(w.aborted)return abort(w);
   const resolvedEffects=await applyEffects(w);
   await publishResolution(w,resolvedEffects);
   if(w.aborted)return abort(w);
   await signal("premades.postRollFinished",w);
   if(w.aborted)return abort(w);
   await signal("RollComplete",w);
   if(w.aborted)return abort(w);
   await summary(w);
   await settleFlow(w);
 }catch(e){await problem(w,e);}
}
async function attack(w,roll,config){
 if(w.done||w.aborted||w.phase!=="attack")return [];
 if(!w.targets.size&&game.user.targets.size)w.setTargets(game.user.targets);
 stage(w,"attacking");
 try{
   const triggers=captureAttack(w);
   attackModifiers(w);
   await signal("preAttackRollConfig",w,w.activity,config);
   await signal("premades.preAttackRollConfig",w);
   if(w.aborted){await abort(w);return [];}
   const flags=flagBonus(w.actor,"attack",w.actionType);
   const grant=w.targets.size===1&&rollBonus([...w.targets][0].actor);
   if(grant){
     config.rolls??=[];config.rolls[0]??={};
     (config.rolls[0].parts??=[]).push(grant);
   }
   for(const name of ["advantage","disadvantage"]){
     if(w[name]||flags[name]||attackAbility(w.actor,name,w.activity.ability)||w.attackRollModifierTracker[name].size){
       config[name]=true;config.rolls??=[{}];config.rolls[0]??={};(config.rolls[0].options??={})[name]=true;
     }
   }
   const rolled=await roll();
   if(!rolled?.length){await cancelCampaignAttack(w);stage(w,"attack");queue.drop(w,"Attacco annullato.");return [];}
   if(w.itemCardId)rememberAttack(game.messages.get(w.itemCardId),w.targets);
   counters.attacks++;w.attackRollCount++;w.setAttackRoll(rolled[0]);stage(w,"checking");
   await signal("premades.postWaitForAttackRoll",w);
   await signal("preCheckHits",w);
   if(w.aborted||w.done){await abort(w);return [];}
   checkHits(w);
   await hitResponses(w);
   await signal("hitsChecked",w);
   await publishHits(w,scope);
   if(!w.aborted&&!w.done)await afterAttack(w,triggers);
   await signal("premades.postAttackRollComplete",w);
   if(w.aborted||w.done){await abort(w);return [];}
   await onMiss(w);
   if(!hasDamage(w.activity)){await finish(w);return w.attackRolls;}
   readyForDamage(w);stage(w,"damage");
   if(w.targets.size)notice(w.item.name+" · "+w.attackTotal+" · "+w.hitTargets.size+" su "+w.targets.size+" colpiti");
   if(w.reactionUnconfirmed){
     queue.drop(w,"Richiesta sospesa. Puoi tirare i danni dalla scheda in chat.");
     if(!w.itemCardId)await abort(w);
     return w.attackRolls;
   }
   const queued=queue.pending(w);
   if(queued)await queue.release(w);
   else if(w.autoDamage){
     if(w.hitTargets.size||!w.targets.size||w.workflowOptions.autoRollDamage==="always")await damageNow(w);
     else await finish(w);
   }
   return w.attackRolls;
 }catch(e){await problem(w,e);return [];}
}
function damageNow(w){
 // A roll started by the workflow has no chat click to anchor it. Let Foundry
 // center the dialog using its actual size and scale instead of D&D5e's offset.
 const dialog={configure:!w.fast,options:{position:{left:null,top:null}}};
 return w.activity.rollDamage({workflow:w},dialog,{create:true,data:{"flags.dnd5e.originatingMessage":w.itemCardId}});
}
async function damage(w,roll,config){
 if(w.phase==="checking"||w.phase==="attacking")continueRoll(w);
 if(w.phase==="attack")return roll(); // free roll before an attack
 return queue.run(w,async()=>{
   if(w.phase!=="damage")return [];
   stage(w,"rolling");
   try{
     if(w.itemCardId&&(!game.messages.get(w.itemCardId)||open.get(w.itemCardId)!==w)){
       await abort(w);return [];
     }
     if(!w.targets.size&&game.user.targets.size&&!w.attackRoll&&!w.checkedSaves)w.setTargets(game.user.targets);
     if(config.critical?.allow!==false&&w.attackRoll)config.isCritical=w.isCritical;
     if(await signal("preDamageRoll",w,w.activity,config)===false){stage(w,"damage");return [];}
     await signal("premades.preDamageRoll",w,w.activity,config);
     if(w.aborted||w.done)return [];
     let run=roll;
     for(const step of damageSteps.get(w)?.values()??[]){
       const next=run;
       run=()=>step(config,next);
     }
     const rolls=await run();
     if(w.aborted||w.done)return [];
     if(!rolls?.length){stage(w,"damage");return [];}
     counters.damage++;w.setDamageRolls(rolls);await finish(w);
     return w.damageRolls;
   }catch(e){await problem(w,e);return [];}
 });
}
function related(a,c,message){
 if(c.workflow instanceof Flow)return c.workflow;
 const id=c.event?.target?.closest?.("[data-message-id]")?.dataset?.messageId??message?.data?.["flags.dnd5e.originatingMessage"];
 const w=open.get(id);
 if(w&&w.actor?.uuid===a.actor?.uuid&&w.activity.id===a.id&&w.item.id===a.item?.id)return w;
}
async function use(w,wrapped,usage,dialog,message){
 const o=usage.midiOptions??={};
 o.workflowOptions=w.workflowOptions;
 usage.khuzoeFlowId=w.id;
 usage.workflow=w;
 const ctx={workflow:w,usage,dialog,message};
 if(await signal("preTargetingV2",ctx)===false||await signal("preItemRollV2",ctx)===false||
   await signal("preItemRoll",w)===false||choiceCancelled(w)||w.aborted){await abort(w);return;}
 if(await prepareStepTeleport(w)===false){await abort(w);return;}
 const a=w.activity,options=w.workflowOptions;
 const main=["attack","save","damage","heal"].includes(a.type);
 const followUp=isSpellFollowUp(w.item,a,options);
 if(main)usage.subsequentActions=false;
 if(options.khuzoeInternalActivity){
   usage.khuzoeInternalActivity=true;
   usage.create??={};if(usage.create)usage.create.measuredTemplate=false;
   usage.concentration={begin:false,end:null};
   // D&D5e still offers scaling on a spell with no slot cost. Keep explicit
   // scaling and other resource choices, but do not ask for a new spell level.
   if(w.item.type==="spell"&&(usage.consume===false||usage.consume?.spellSlot===false))usage.scaling||=false;
 }else if(followUp){
   // A granted action can cost a bonus action or a charge (Crown of Stars).
   // Keep those choices, but do not offer to cast its parent spell again.
   if(usage.consume!==false)usage.consume={...usage.consume,spellSlot:false};
   usage.scaling||=false;
   // The chat card rebuilds Flame Blade's attack from the spell. Give it
   // the level of the active blade before D&D5e prepares the damage dice.
   if(w.item.system.identifier==="flame-blade"&&a.type==="attack"){
     const blade=values(w.actor.effects).find(e=>e.origin===w.item.uuid&&!e.disabled&&!e.isSuppressed&&
       !e.duration?.expired&&e.flags?.[scope]?.expandedSpell?.identifier==="flame-blade");
     const level=blade?.flags[scope].expandedSpell.castLevel;
     if(level)usage.spell={...usage.spell,slot:fixedSpellSlot(w.actor,level)};
   }
 }
 if(usage.consume&&typeof usage.consume==="object"){
   if(usage.consume.resources===true)delete usage.consume.resources;
   if(usage.consume.spellSlot===true&&!a.requiresSpellSlot)delete usage.consume.spellSlot;
 }
 // Only identifiers are passed to the system. Never deep-clone a live workflow.
 const prepared={...usage};delete prepared.workflow;delete prepared.midiOptions;
 if(!usage.create?.measuredTemplate&&a.target?.template?.type==="emanationNoTemplate"&&w.targets.size)
    prepared.create={measuredTemplate:false};
 const spell=w.item.type==="spell"&&!followUp?capture(w.actor,"spell"):[];
 preparing.set(w.id,w);
 let results;
 try{results=await wrapped(prepared,dialog,message);}finally{preparing.delete(w.id);}
 if(!results){await abort(w);return;}
 Object.defineProperty(results,"khuzoeFlow",{value:w,configurable:true});
 w.itemCardId=results.message?.id;w.itemCardUuid=results.message?.uuid;
 w.template=results.templates?.[0];w.templateUuid=w.template?.uuid;w.templateUuids=values(results.templates).map(t=>t.uuid);
 w.concentration=results.effects?.find(e=>e.statuses?.has?.("concentrating"));
 if(!w.targets.size&&w.template?.object?.shape){
    const object=w.template.object;
    const tokens=canvas.tokens.placeables.filter(t=>t.actor&&!t.document.hidden&&object.shape.contains(t.center.x-w.template.x,t.center.y-w.template.y));
    w.setTargets(tokens);
 }
 remember(w);
 if(await signal("prePreambleComplete",w)===false||w.aborted){
   // A successful Counterspell interrupts a committed cast. D&D5e has
   // already spent the slot. Keep the matching action or reaction spent.
   if(options.khuzoeCountered){
     await spendAction(w);
     await consume(spell,"spell");
   }
   if(w.concentration&&w.actor.effects.has(w.concentration.id))await w.concentration.delete();
   await abort(w);return results;
 }
 await signal("premades.postPreambleComplete",w);
 if(w.aborted){await abort(w);return results;}
 await consume(spell,"spell");
 await spendAction(w);
 w.fast=!!(o.fastForward||o.fastForwardAttack||options.autoFastDamage||options.fastForwardAttack||options.fastForwardDamage);
 readyForDamage(w);
 w.autoDamage=w.mfNext==="rollDamage"||["always","onHit"].includes(options.autoRollDamage)||options.autoRollDamage===true||options.khuzoeInternalActivity||!w.itemCardId;
 if(w.activity.type==="attack"){
   stage(w,"attack");
   if(w.mfNext==="rollAttack"||options.autoRollAttack||options.khuzoeInternalActivity||!w.itemCardId||w.item.type==="spell"&&w.item.system?.identifier==="spiritual-weapon")
     await w.activity.rollAttack({workflow:w},{configure:!w.fast},{create:true,data:{"flags.dnd5e.originatingMessage":w.itemCardId}});
 }else{
   await saves(w);
   if(!reserveAid(w)&&hasDamage(w.activity)){
     stage(w,"damage");
     if(w.autoDamage||w.mfNext==="rollDamage"){readyForDamage(w);await damageNow(w);}
   }else await finish(w);
 }
 return results;
}

async function completeActivityUse(a,usage={},dialog={},message={}){
 const o=usage.midiOptions??={};
 o.workflowOptions={autoRollAttack:true,autoRollDamage:"always",...o.workflowOptions};
 // A linked attack already has its cost and choice. Use the same attack and
 // damage wrappers as a chat-card click without a second use of its parent.
 if(a.type==="attack"&&(o.workflowOptions.khuzoeWeaponCantrip||o.workflowOptions.khuzoeInternalActivity)&&a.item?.isOwner){
   const w=new Flow(a,usage);
   w.fast=!!(o.fastForward||o.workflowOptions.autoFastDamage||dialog.configure===false&&!o.workflowOptions.khuzoeWeaponCantrip);
   w.autoDamage=true;
   if(!a.actionType&&Object.isExtensible(a))Object.defineProperty(a,"actionType",{value:w.actionType,configurable:true});
   counters.started++;
   stage(w,"attack");
   try{
     const rolls=await a.rollAttack({workflow:w},{configure:!w.fast},{create:true});
     if(!rolls?.length||!w.done)await abort(w);
     return w;
   }catch(error){await problem(w,error);return w;}
 }
 const results=await a.use(usage,dialog,message);
 return results?.khuzoeFlow;
}
// The system recreates an activity when the damage button is pressed.
// Apply the cantrip die to that roll too, keeping scaling and the original Item.
export function tollDamage(config){
 const w=config?.workflow;
 if(w?.item?.type!=="spell"||w.item.system?.identifier!=="toll-the-dead"||w.aborted)return;
 if(!values(w.targets).some(t=>{
   const hp=t.actor?.system?.attributes?.hp;
   return hp&&Number.isFinite(hp.value)&&hp.value<Number(hp.effectiveMax??(Number(hp.max)+Number(hp.tempmax??0)));
 }))return;
 const roll=config.rolls?.[0];
 if(!Array.isArray(roll?.parts)||roll.options?.type&&roll.options.type!=="necrotic")return;
 // Only the base formula belongs to this cantrip. Preserve extra dice
 // from other features and do nothing when the spell already uses a d12.
 if(typeof roll.parts[0]==="string")
   roll.parts[0]=roll.parts[0].replace(/\b(\d*)d8(?=\b|min|max)/i,(_,count)=>count+"d12");
}
export function markResolvedSaves(message,root){
 if(!message.isContentVisible||!message.flags?.[scope]?.savesResolved)return;
 for(const button of root.querySelectorAll('.card-buttons button[data-action="rollSave"]')){
   if(button.closest("[data-khuzoe-reroll]"))continue;
   // D&D5e's manual button uses controlled tokens (often the caster), not
   // attack targets. Keep it available, clearly distinct from automatic saves.
   const details=document.createElement("details"),label=document.createElement("summary");
   details.dataset.khuzoeReroll="true";
   label.textContent="TS già tirati · Tiro manuale";
   label.title="Tira un altro TS per i token controllati. Il risultato automatico resta invariato.";
   button.before(details);
   details.append(label,button);
 }
}
async function repeatAttack(activity,card,targets,mode){
 // Keep the manual Damage step, including the normal reaction queue. The
 // original click event would relink the new d20 to the previous message.
 const w=new Flow(activity,{midiOptions:{targetsToUse:targets}});
 if(!activity.actionType&&Object.isExtensible(activity))Object.defineProperty(activity,"actionType",{value:w.actionType,configurable:true});
 w.itemCardId=card.id;w.itemCardUuid=card.uuid;
 w.castData.castLevel=card.system?.spellLevel??w.castData.castLevel;
 w.fast=false;w.autoDamage=false;
 if(mode)w[mode]=true;
 counters.started++;remember(w);stage(w,"attack");
 try{
   return await activity.rollAttack({workflow:w},{configure:true},{create:true,data:{"flags.dnd5e.originatingMessage":card.id}});
 }catch(error){await problem(w,error);return [];}
}
function installUse(){
 installAttackRepeats(open,repeatAttack);
 if(CONFIG.Dice?.DamageRoll?.buildPost){
   try{libWrapper.register(scope,"CONFIG.Dice.DamageRoll.buildPost",postToCard,"MIXED");}
   catch(error){console.warn("Khuzoe | Messaggio dei danni separato",error);}
 }
 Hooks.on("renderChatMessageHTML",markResolvedSaves);
 Hooks.on("renderChatMessageHTML",markResolvedEffects);
 Hooks.on("dnd5e.preRollDamageV2",tollDamage);
 Hooks.on("dnd5e.preActivityConsumption",(_a,usage)=>mechanics.valid(preparing.get(usage?.khuzoeFlowId),usage));
 Hooks.on("dnd5e.preRollV2",(config,dialog)=>{
   if(config?.workflow instanceof Flow&&dialog?.configure!==false)prepareRollSenses(config);
 });
 Hooks.on("dnd5e.postUseActivity",(a,config,results)=>{
   const w=preparing.get(config.khuzoeFlowId);
   if(!w)return;
   if(a.type==="attack"&&!a.actionType&&Object.isExtensible(a))Object.defineProperty(a,"actionType",{value:w.actionType,configurable:true});
   w.activity=a;w.item=a.item;w.castData.saveDC=w.mfImprovedDC?Math.max(w.mfImprovedDC,Number(getSaveDC(a))||0):getSaveDC(a);
   const slot=w.actor.system.spells?.[config.spell?.slot];
   const base=Number(a.item.system.level??w.castData.castLevel);
   const extra=w.workflowOptions.khuzoeInternalActivity&&a.item.type==="spell"?Number(config.scaling)||0:0;
   w.castData.castLevel=Number(w.workflowOptions.khuzoeSpecial?.castLevel??slot?.level??(base+extra));
 });
 Hooks.on("deleteChatMessage",m=>{const w=open.get(m.id);if(w&&!w.done&&!committedFeatures.has(w))void abort(w);});
 for(const type of ["attack","damage","heal","save","utility","summon","check","enchant","transform","cast","forward"]){
   const cls=CONFIG.DND5E.activityTypes[type]?.documentClass;
   if(!cls?.prototype.use)continue;
   const path="CONFIG.DND5E.activityTypes."+type+".documentClass.prototype.";
   libWrapper.register(scope,path+"use",async function(wrapped,usage={},dialog={},message={}){
     // Only the chosen spell starts a flow and consumes resources.
     if(type==="utility"&&isCatalogFocus(this))return useCatalogFocus(this,[usage,dialog,message]);
     if(!this.item?.actor||!this.item.isOwner||usage.khuzoeManual||this.item.flags?.[scope]?.manualOnly)return wrapped(usage,dialog,message);
     const campaignResult=await mechanics.use(this,usage,dialog,message);
     if(campaignResult!==undefined)return campaignResult;
     if(this.item.flags?.[scope]?.compatibility&&!usage.midiOptions?.workflowOptions?.khuzoeInternalActivity){
       let next;
       try{next=await runtimeActivity(this);}
       catch(error){console.warn("Khuzoe | Profilo sospeso. Uso della scheda originale.",error);}
       // Never retry after a use has started. The slot may already be spent.
       if(next)return next.use(usage,dialog,message);
       return wrapped(usage,dialog,message);
     }
     const fixed=!usage.khuzoeSessionItem&&!usage.midiOptions?.workflowOptions?.khuzoeInternalActivity&&sessionItem(this.item,this.id);
     if(fixed){
       const replacement=syntheticItem(fixed,this.item.actor).system.activities.get(this.id);
       if(replacement){
         const midiOptions={...usage.midiOptions,workflowOptions:{autoRollAttack:true,autoRollDamage:"onHit",...usage.midiOptions?.workflowOptions}};
         return replacement.use({...usage,khuzoeSessionItem:true,midiOptions},dialog,message);
       }
     }
     const item=this.item.clone({},{keepId:true});
     const a=item.system.activities.get(this.id);
     if(!a)return wrapped(usage,dialog,message);
     const opts={...usage,midiOptions:{...usage.midiOptions},consume:usage.consume&&{...usage.consume}};
     const w=new Flow(a,opts);counters.started++;
     try{return await use(w,wrapped,opts,dialog,message);}
     catch(error){await problem(w,error);}
   },"MIXED");
   for(const method of type==="attack"?["rollAttack","rollDamage"]:["damage","heal","save"].includes(type)?["rollDamage"]:[]){
     if(!cls.prototype[method])continue;
     libWrapper.register(scope,path+method,async function(wrapped,config={},dialog={},message={}){
       const w=related(this,config,message);
       if(!config.workflow&&advanceCast(w,method))return [];
       if(method==="rollDamage"&&type==="attack"){
         // D&D5e normally reads these from a separate attack child. The
         // compact version must also work from an old card after a reload.
         const id=w?.itemCardId??config.event?.target?.closest?.("[data-message-id]")?.dataset.messageId;
         const card=id&&game.messages.get(id);
         const attack=card?.flags?.[scope]?.compact?.attack&&card.isContentVisible&&card.rolls?.[0];
         if(attack&&card.flags.dnd5e?.activity?.id===this.id&&card.flags.dnd5e.item?.id===this.item.id){
           config={...config,attackMode:config.attackMode??attack.options?.attackMode,
             isCritical:config.isCritical??w?.isCritical??attack.isCritical};
           if(config.isCritical)dialog={...dialog,options:{defaultButton:"critical",...dialog.options}};
         }
       }
       if(!w)return wrapped(config,dialog,message);
       const cfg={...config,workflow:w};
       const roll=()=>{
         if(!w.itemCardId||message?.create===false)return wrapped(cfg,dialog,message);
         const data={...message?.data,["flags."+scope+".actionOrigin"]:w.itemCardId};
         data["flags.dnd5e.originatingMessage"]=w.itemCardId;
         const source=game.messages.get(w.itemCardId);
         const post={...message,data};
         inheritAudience(source,post);
         // A damage click can have been queued before a reaction resolved.
         if(method==="rollDamage"&&source?.flags?.[scope]?.compact?.attack===w.id){
           cfg.attackMode??=w.attackRoll?.options?.attackMode;
           if(cfg.isCritical)dialog={...dialog,options:{...dialog.options,defaultButton:"critical"}};
         }
         return rollForChat(w,method,()=>wrapped(cfg,dialog,post));
       };
       return method==="rollAttack"?attack(w,roll,cfg):damage(w,roll,cfg);
     },"MIXED");
   }
 }

}
async function applyTokenDamage(parts,total,ts,item,saved=new Set(),options={}){
 const targets=values(ts);
 if(!targets.length)return [];
 const actor=item?.actor??targets[0].actor;
 const source=item?.actor?item:syntheticItem({name:"Khuzoe",type:"feat",system:{}},actor);
 const w=new Flow({type:"damage",item:source},{midiOptions:{targetsToUse:new Set(targets)}});
 if(options.initialHeal)w.initialHeal=options.initialHeal;
 w.damageSource=item?.actor?item:null; // The synthetic host can be the target itself.
 w.saves=new Set(saved);w.workflowOptions.khuzoeInternalActivity=true;
 // Direct damage has no RollComplete. Settle only transfers and actual HP losses.
 try{await applyDamage(w,parts);}
 finally{
   await mechanics.settle("damage.direct",w);
 }
 await summary(w);return w.damageList;
}
class DamageOnlyWorkflow extends Flow{
 constructor(actor,token,amount,type,ts,roll,{itemData}){
   const item=syntheticItem(itemData,actor);
   super({type:"damage",item,midiProperties:{}},{midiOptions:{targetsToUse:new Set(ts),workflowOptions:{khuzoeInternalActivity:true}}});
   this.token=token;this.defaultDamageType=type;this.setDamageRolls([roll]);
   this.ready=Promise.resolve().then(()=>finish(this));
 }
}
const canSee=(a,b)=>a&&b&&!!(a===b||a.vision?.contains?.(b.center?.x,b.center?.y)||!a.vision?.active&&!b.document?.hidden);
const actions={
 hasUsedReaction:a=>used(a,"reaction"),reactionCount:a=>Number(used(a,"reaction")),
 setReactionUsed:(a,on=true)=>mark(a,"reaction",on),removeReactionUsed:a=>mark(a,"reaction",false),
 hasUsedBonusAction:a=>used(a,"bonus"),setBonusActionUsed:a=>mark(a,"bonus"),removeBonusActionUsed:a=>mark(a,"bonus",false),
 hasUsedAction:a=>used(a,"action"),removeActionUsed:a=>mark(a,"action",false)
};
export function installCombat(){
 if(game.system?.id!=="dnd5e"||game.modules.get("midi-qol")?.active||game.modules.get("cat")?.active)return;
 registerCompactChat();
 const api={...actions,source:"khuzoe",configSettings:()=>profile,completeActivityUse,applyTokenDamage,modifyDamageBy,DamageOnlyWorkflow,missileResponse,
   socket:()=>remote,playerForActor:a=>game.users.get(owner(a)),canSee,
   canSense(a,b){
     const range=Number(a?.actor?.system?.attributes?.senses?.ranges?.blindsight);
     return range>0&&toolkit().utils.tokenUtils.getDistance(doc(a),doc(b))<=range;
   },
   addConcentrationDependent:async(actor,document,item)=>{
     const effect=toolkit().utils.effectUtils.getConcentrationEffect(actor,item)??values(actor.concentration?.effects)[0];
     if(effect)await toolkit().utils.documentUtils.makeDependent(effect,[document]);
   },
   async contestedRoll({source,target}){
     const rolls=await Promise.all([source,target].map(x=>requestRoll(x.token.actor,"skill",x.ability,{interactive:true})));
     return {result:rolls.every(r=>Number.isFinite(r?.total))?rolls[0].total-rolls[1].total:null};
   },
   cancel:abort,status:()=>({...counters,open:open.size,preparing:preparing.size})
 };
 activateCombat(api);installPeriodic();installBridge(completeActivityUse,react);
 Hooks.once("setup",()=>{installUse();installReceipts();installVitality();});
 Hooks.once("ready",installLinks);
}
