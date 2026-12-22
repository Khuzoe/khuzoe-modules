import {mechanics} from "./mechanics.mjs";
import {installOffers,windowFor,receiveControl,receiveOffer} from "../mf-offer.mjs";
import {reactionOwner} from "./reaction-owner.mjs";
import {installReactionIcon} from "./reaction-icon.mjs";
import {decide} from "./decision.mjs";
import {approvedEffect,readyPassive} from "./effect-policy.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {syntheticItem} from "./documents.mjs";
import {owner,gm,doc,scope,values,primary} from "./provider.mjs";
import {prepareHit} from "./concurrent-hits.mjs";
import {serialize} from "./combat-core.mjs";
import {legendary,historyFacts,motionRule,progressRule} from "../composer/runtime.mjs";
import {stageHistory,recentSource} from "../composer/memory.mjs";
import {finishSave} from "../composer/failures.mjs";
import {advanceStage,restoreStage} from "../composer/progression.mjs";
import {displace} from "../composer/areas.mjs";
import {receiveForcedMotion} from "./forced-motion.mjs";
import {plans as spellPlans} from "../blocks/spells.mjs";
let socket;
const marker="turnUse";
const marks=a=>a?.flags?.[scope]?.[marker]??{};
export async function ask(title,text){
 // Long approval details already appear in the body. Keep all of them there.
 const heading=title.length>65 && text.includes(title.slice(9)) ? "Khuzoe · Richiesta del giocatore" : title;
 return await decide({heading,text})===true;
}
const activeActor=async id=>{
 const a=await fromUuid(id);
 if(a?.documentName!=="Actor"||a.pack||!a.isOwner)throw Error("Scheda indisponibile");
 return a;
};
export function used(a,key){
 const v=marks(a)[key];
 return !!v&&(v.combat?game.combat?.started&&v.combat===game.combat.id:Date.now()<v.until);
}
export async function mark(a,key,on=true){
 if(!a)return;
 if(!a.isOwner)return remote.executeAsGM("mark",{actorUuid:a.uuid,key,on});
 return serialize("marks:"+a.uuid,async()=>{
   if(!!on===!!used(a,key))return;
   const val=on?{combat:game.combat?.started?game.combat.id:null,until:Date.now()+30000}:null;
   return a.update({["flags."+scope+"."+marker+"."+key]:val},{render:false});
 });
}
export async function requestRoll(actor,kind,ability,{origin,dc,interactive=false,advantage=false,disadvantage=false,magic=false}={}){
 const id=owner(actor);
 if(!actor.isOwner||(interactive||kind==="save")&&id&&id!==game.user.id&&!game.users.get(id)?.isGM){
   if(!id)throw Error("Nessun proprietario disponibile");
   return send(id,"roll",{actorUuid:actor.uuid,kind,ability,origin,dc,interactive,advantage,disadvantage,magic});
 }
 return localRoll(actor,{kind,ability,origin,dc,interactive,advantage,disadvantage,magic});
}
async function localRoll(actor,{kind,ability,origin,dc,interactive,advantage,disadvantage,magic}){
 const skill=kind==="skill";
 if(!Object.hasOwn(skill?CONFIG.DND5E.skills:CONFIG.DND5E.abilities,ability))throw Error("Tiro non valido");
 const config={...(skill?{skill:ability}:{ability}),advantage:!!advantage,disadvantage:!!disadvantage};
 if(Number.isFinite(dc))config.target=dc;
 const data={};
 const defense=kind==="save"?legendary(actor):null;
 const key=defense?foundry.utils.randomID():null;
 if(key)data["flags."+scope+".saveKey"]=key;
 const parent=origin?.source&&game.messages.get(origin.source);
 if(kind==="save"&&parent?.isContentVisible&&origin.target&&typeof origin.target==="string"&&
     fromUuidSync(origin.target,{strict:false})?.actor?.uuid===actor.uuid){
   data["flags."+scope+".actionOrigin"]=origin.source;
   data["flags."+scope+".saveTarget"]=origin.target;
 }
 const run=()=>actor[skill?"rollSkill":kind==="check"?"rollAbilityCheck":"rollSavingThrow"](config,{configure:!!interactive},{create:true,data});
 const rolls=magic===true&&kind==="save"&&ability!=="con"?
   await mechanics.save(actor,config,run):await run();
 const roll=rolls?.[0]??null;
 if(kind==="save"&&roll){
   const message=key?game.messages?.contents?.findLast(m=>m.flags?.[scope]?.saveKey===key&&m.isAuthor):null;
   const token=origin?.target&&typeof origin.target==="string"?globalThis.fromUuidSync?.(origin.target,{strict:false}):null;
   await finishSave(actor,roll,dc,defense,{message,token});
 }
 return roll;
}
const send=async(id,action,params,limit=45000)=>{
 if(!socket||!game.users.get(id)?.active)throw Error("Proprietario o GM non collegato");
 let timer;
 try{
   return await Promise.race([socket.executeAsUser("khuzoeCombat",id,action,params),
     new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error("Richiesta senza risposta. Verifica prima di riprovare.")),limit);})]);
 }finally{clearTimeout(timer);}
};
export const remote={
 executeAsGM:(action,p)=>send(gm()?.id,action,p),
 async executeAsUser(action,id,p){
   if(action==="rollAbilityV2"){
     const d=p.saveDetails;
     return [await send(id,"roll",{actorUuid:d.actorUuid,kind:"save",ability:d.rollAbilities[0],dc:d.rollDC,interactive:true,advantage:d.advantage,disadvantage:d.disadvantage===true,magic:d.isMagicSave===true})];
   }
   if(action==="completeItemUse")return send(id,"activity",p,90000);
   throw Error("Richiesta non gestita");
 }
};
const allowedHp=new Set(["value","temp","tempmax"].map(k=>"system.attributes.hp."+k));
function safeHP(updates){
 if(!updates||!Object.entries(updates).every(([k,n])=>allowedHp.has(k)&&Number.isSafeInteger(n)&&Math.abs(n)<1000000))
   throw Error("Aggiornamento PF inatteso");
 return updates;
}
export async function commit(a,updates,expected,origin,undo=false,amount=null,facts=null,sender=game.user?.id){
 const lead=gm();
 if(!a.isOwner||(!game.user.isGM&&lead?.active&&(facts||amount>0&&!undo)))
   return remote.executeAsGM("hp",{actorUuid:a.uuid,updates,expected,origin,undo,amount,...(facts?{events:{ticket:facts.ticket,types:facts.types,itemUuid:facts.itemUuid,activity:facts.activity,follow:facts.follow}}:{})});
 return serialize("hp:"+a.uuid,async()=>{
   const source=typeof origin==="string"&&game.messages.get(origin);
   const hit=prepareHit(a,safeHP(updates),expected,origin,source&&!undo?amount:null);
   const staged=stageHistory(a,hit.before,hit.patch,facts,sender,undo);
   const body={...safeHP(hit.patch),...staged.patch};
   // Never bake an ActiveEffect bonus or penalty into the stored maximum.
   const k="system.attributes.hp.tempmax",base=a.system?._source?.attributes?.hp?.tempmax??a._source?.system?.attributes?.hp?.tempmax;
   if(body[k]===hit.before.tempmax)delete body[k];
   else if(k in body&&Number.isFinite(base))body[k]=base+body[k]-hit.before.tempmax;
   const updated=await a.update(body,undo?{dnd5e:{concentrationCheck:false}}:source?.isContentVisible?{khuzoeConcentrationSource:source.id}:{});
   if(updated===false||updated===null)throw Error("Aggiornamento PF annullato");
   hit.record();staged.record();
   return {...(staged.ticket?{ticket:staged.ticket}:{}),value:a.system.attributes.hp.value,temp:a.system.attributes.hp.temp??0,before:hit.before};
 });
}
// A remote request cannot run code or choose an arbitrary document update.
// A connected player can resolve combat without a second GM dialog. Only
// typed operations below may cross ownership, never arbitrary document patches.
const delivered=new WeakMap();
const participant=sender=>sender.isGM||sender.character?.testUserPermission?.(sender,"OWNER")||
 globalThis.canvas?.tokens?.placeables?.some(t=>t.actor?.testUserPermission?.(sender,"OWNER"))||
 game.actors?.some?.(a=>a.testUserPermission?.(sender,"OWNER"))||
 !game.actors?.some&&values(game.actors).some(a=>a.testUserPermission?.(sender,"OWNER"));
async function receive(action,p,sender,run,react){
 if(!sender?.active||!p||!game.user.active)return;
 if(action==="mfClose"||action==="mfClaim")return receiveControl(action,p,sender);
 if(action==="addDependent"){
   const [parent,child]=await Promise.all([p.documentUuid,p.dependentUuid].map(id=>fromUuid(id)));
   if(!game.user.isGM||!parent?.testUserPermission(sender,"OWNER")||child?.documentName!=="ActiveEffect"||
      !child.parent?.isOwner||child.pack||parent.pack||child===parent||parent.documentName!=="ActiveEffect"||
      !sender.isGM&&(delivered.get(child)!==sender.id||child.flags?.dnd5e?.dependentOn))return "gmBlocked";
   await child.setFlag("dnd5e","dependentOn",parent.uuid);delivered.delete(child);return true;
 }
 const a=await activeActor(p.actorUuid);
 const trusted=sender.isGM||a.testUserPermission(sender,"OWNER");
 if(!trusted&&!participant(sender))return "gmBlocked";
 if(action==="reaction")return react(a,p);
 if(action==="mfHit"||action==="mfOffer"||action==="mfCounter"||action==="mfAbsorb")return receiveOffer(action,p,a,sender,react);
 if(action==="roll"){
   if(!["save","skill","check"].includes(p.kind))return null;
   const roll=await localRoll(a,p);
   return roll?{total:roll.total,...(roll.khuzoeResisted?{khuzoeResisted:true}:{}),isCritical:roll.isCritical,isFumble:roll.isFumble}:null;
 }
 if(action==="activity"){
   if(!sender.isGM)throw Error("Solo il GM può delegare un’attività temporanea");
   const item=syntheticItem(p.itemData,a),activity=item?.system.activities.get(p.config?.midiOptions?.activityId);
   if(!activity)throw Error("Attività non presente sulla scheda del proprietario");
   const w=await run(activity,{consume:false,midiOptions:{targetUuids:p.config.midiOptions.targetUuids,
     workflowOptions:{khuzoeInternalActivity:true,autoRollAttack:true,autoRollDamage:"always"}}},{configure:false},{});
   return {aborted:!w||!!w.aborted,damageTotal:w?.damageTotal,hitTargetUuids:values(w?.hitTargets).map(t=>doc(t).uuid),
     failedSaves:values(w?.failedSaves).map(t=>doc(t).uuid),workflowOptions:{khuzoeActivitySnapshotAborted:!w||!!w.aborted}};
 }
 if(!game.user.isGM)throw Error("Serve il GM");
 if(action==="forcedMotion")return receiveForcedMotion(a,p,sender,ask);
 const handler=mechanics.handler(action);
 if(handler)return handler(a,p,sender,ask);
 if(action==="progressCondition"||action==="restoreCondition"){
   if(!game.modules.get(scope)?.api?.composition?.native||
     typeof p.itemUuid!=="string"||p.itemUuid.length>240||!/^(Actor|Scene)\.[\w.-]+$/.test(p.itemUuid)||
     typeof p.useId!=="string"||!/^[a-zA-Z0-9_-]{1,64}$/.test(p.useId))return "gmBlocked";
   const item=await fromUuid(p.itemUuid);
   if(!sender.active||item?.documentName!=="Item"||item.pack||item.uuid!==p.itemUuid||
     !item.actor?.testUserPermission(sender,"OWNER")||item.actor.items.get(item.id)!==item)return "gmBlocked";
   if(action==="restoreCondition"){
     if(item.type!=="spell"||typeof p.effectId!=="string"||p.effectId.length>64)return "gmBlocked";
     return restoreStage(a,p.effectId,item.system.identifier,p.useId);
   }
   const rule=progressRule(item,p.index);
   if(!rule)return "gmBlocked";
   return advanceStage(a,item,rule,p.useId);
 }
 if(action==="displace"){
   if(!game.modules.get(scope)?.api?.composition?.native||
     ![p.sourceUuid,p.targetUuid,p.itemUuid].every(v=>typeof v==="string"&&v.length<240&&/^(Actor|Scene)\.[\w.-]+$/.test(v)))return "gmBlocked";
   const [s,t,item]=await Promise.all([p.sourceUuid,p.targetUuid,p.itemUuid].map(v=>fromUuid(v)));
   if(s?.documentName!=="Token"||t?.documentName!=="Token"||t.actor!==a||s.parent!==t.parent||
     s.parent!==globalThis.canvas?.scene||item?.documentName!=="Item"||item.pack||s.actor!==item.actor||
     !s.actor?.testUserPermission(sender,"OWNER")||s.actor.items.get(item.id)!==item)return "gmBlocked";
   const rule=motionRule(item,p.index);
   if(!rule)return "gmBlocked";
   return displace(s,t,rule);
 }
 if(action==="aid"){
   const {amount,itemUuid}=p;
   if(!Number.isSafeInteger(amount)||
      typeof itemUuid!=="string"||! /^(?:Actor\.|Scene\.)/.test(itemUuid)||!itemUuid.includes(".Item."))return "gmBlocked";
   const request=spellPlans.runSync("spell.proc.aid.request",{amount});
   if(!request)return "gmBlocked";
   const spell=await fromUuid(itemUuid);
   const usable=()=>sender.active&&spell?.documentName==="Item"&&spell.uuid===itemUuid&&!spell.pack&&
     spell.type==="spell"&&spell.system?.identifier==="aid"&&Number(spell.system?.level)===request.level&&
     spell.actor?.items?.get(spell.id)===spell&&spell.actor.testUserPermission(sender,"OWNER");
   if(!usable())return "gmBlocked";
   const {applyOrUpgradeAid}=await import("../spells-2014.mjs");
   return withDocumentLock(a,"aid",async()=>{
     if(!usable()||await fromUuid(a.uuid)!==a||await fromUuid(itemUuid)!==spell)return "gmBlocked";
     return applyOrUpgradeAid(a,spell,amount,null,1);
   });
 }
 if(action==="hp"||action==="updateActor"){
   const u=safeHP(p.updates),hp=a.system.attributes.hp;
   const old=p.expected??{value:hp.value,temp:hp.temp??0,tempmax:hp.tempmax??0};
   if(!trusted){
     // A reduction of maximum HP legitimately makes tempmax negative.
     // Bound a combined restoration against its new maximum, including undo.
     const previous=Number(hp.tempmax??0);
     const modifier=u["system.attributes.hp.tempmax"]??previous;
     const limit=Number(hp.effectiveMax??(Number(hp.max??0)+previous))+modifier-previous;
     if(!Object.keys(u).length||!Number.isFinite(limit)||modifier<Math.min(previous,-Number(hp.max??0))||
       modifier>Math.max(previous,1000)||Object.entries(u).some(([k,n])=>
         k.endsWith(".value")&&(n<0||n>Math.max(hp.value,limit))||
         k.endsWith(".temp")&&(n<0||n>Math.max(1000,hp.temp??0))))return "gmBlocked";
   }
   let facts;
   if(action==="hp"&&p.events&&game.modules.get(scope)?.api?.composition?.native){
     const f=p.events;
     if(typeof f.ticket==="string")facts={ticket:f.ticket};
     else if(!p.undo){
       const hpDamage=hp.value-(u["system.attributes.hp.value"]??hp.value);
       const tempDamage=(hp.temp??0)-(u["system.attributes.hp.temp"]??hp.temp??0);
       if(Array.isArray(f.types)&&(hpDamage>0||tempDamage>0)){
         const types=f.types.slice(0,14).filter(t=>typeof t==="string"&&t.length<24);
         facts=historyFacts(a,types.includes("holyWater")?{name:"Holy Water"}:null,"",
           {hpDamage,tempDamage,damageDetail:types.map(type=>({type,value:1}))});
       }else if(hpDamage<0&&typeof f.itemUuid==="string"&&/^(Actor|Scene)\.[\w.-]{1,192}\.Item\.[\w-]{1,64}$/.test(f.itemUuid)){
         const item=await fromUuid(f.itemUuid).catch(()=>null)??recentSource(f.itemUuid);
         if(item?.documentName==="Item"&&!item.pack&&item.actor?.testUserPermission?.(sender,"OWNER"))
           facts=historyFacts(a,item,f.activity,{hpDamage,tempDamage},f.follow===true);
       }
     }
   }
   return commit(a,u,old,p.origin,p.undo===true,action==="hp"?p.amount:null,facts,sender.id);
 }
 if(action==="mark"&&["reaction","action","bonus"].includes(p.key)&&(trusted||p.on===true)){
   await mark(a,p.key,p.on===true);return true;
 }
 if(action==="disablePassive"){
   // Only attack events are resolved on the other actor's client.
   if(!["attacked","struck"].includes(p.event)||typeof p.itemId!=="string"||typeof p.effectId!=="string")return "gmBlocked";
   const effect=a.items?.get(p.itemId)?.effects?.get(p.effectId);
   const valid=()=>sender.active&&effect?.isOwner&&readyPassive(a,effect,p.event)&&
     (effect._stats?.modifiedTime??null)===p.stamp;
   if(!valid())return "gmBlocked";
   return serialize("passive:"+effect.uuid,async()=>{
     if(await activeActor(a.uuid)!==a||!valid())return "gmBlocked";
     await effect.update({disabled:true},{khuzoePassive:p.event});return true;
   });
 }
 if(action==="removeEffects"){
   if(!Array.isArray(p.effects)||!p.effects.length||p.effects.length>32)return "gmBlocked";
   for(const id of p.effects){
     const effect=a.effects.get(id);
     if(!effect||effect.transfer)return "gmBlocked";
     if(!trusted&&delivered.get(effect)!==sender.id){
       const src=effect.origin&&await fromUuid(effect.origin);
       if(src?.documentName!=="Item"||src.pack||!src.actor?.testUserPermission(sender,"OWNER"))return "gmBlocked";
     }
   }
   await a.deleteEmbeddedDocuments("ActiveEffect",p.effects);return true;
 }
 if(action==="createEffects"||action==="updateEffects"){
   let data=action==="createEffects"?p.effects:p.updates;
   if(!Array.isArray(data)||!data.length||data.length>32)return "gmBlocked";
   if(!sender.isGM){
     if(action==="updateEffects"&&data.length!==1)return "gmBlocked";
     const clean=[],known=new Set(CONFIG.statusEffects.map(s=>s.id));
     for(const e of data){
       let origin=null,identifier,source;
       if(e?.origin){
         if(typeof e.origin!=="string"||!e.origin.includes(".Item.")||!e.origin.startsWith("Actor.")&&!e.origin.startsWith("Scene."))return "gmBlocked";
         const src=await fromUuid(e.origin);
         if(src?.documentName!=="Item"||!src.actor?.testUserPermission(sender,"OWNER")||src.pack)return "gmBlocked";
         origin=src.uuid;identifier=src.system?.identifier;source=src;
       }
       // Only the rule index travels across the trust boundary. Rebuild on the GM.
       const index=e?.flags?.[scope]?.ruleIndex;
       if(index!==undefined){
         if(action!=="createEffects"||!source||!game.modules.get(scope)?.api?.composition?.native)return "gmBlocked";
         const {effectFor}=await import("../composer/runtime.mjs");
         const own=source.flags?.[scope]?.composition?.rules?.[index];
         if(own?.event==="aura"||own?.target==="self"&&source.actor.uuid!==a.uuid)return "gmBlocked";
         const rebuilt=effectFor(source,index,CONFIG.statusEffects);
         if(!rebuilt)return "gmBlocked";
         clean.push(rebuilt);
         continue;
       }
       const effect=approvedEffect(e,known,origin,!game.modules.get("dae")?.active,identifier,source);
       if(!effect)return "gmBlocked";
       // Derive presentation and special runtime metadata from the GM's
       // copy of the source. Never execute flags provided by the caller.
       const template=values(source?.effects).find(f=>f.name===effect.name&&!f.transfer);
       const icon=template?.img&&!/\/aura\.svg$/.test(template.img)?template.img:source?.img||template?.img;
       if(icon)effect.img=icon;
       if(identifier==="booming-blade"&&e.flags?.cat?.identifier==="khuzoe-booming-blade-moved"){
         const {movementFlags}=await import("../spells-2014.mjs");
         const flags=movementFlags(source);
         effect.flags.cat=flags.cat;
         (effect.flags[scope]??={}).boomingBlade=flags[scope].boomingBlade;
       }
       if(identifier==="thunder-gauntlets"&&e.flags?.[scope]?.gauntletSource===source.actor.uuid){
         const {gauntletMark}=await import("../armorer.mjs");
         const mark=gauntletMark(source.actor,source);
         if(action==="updateEffects"){
           const existing=a.effects.get(e._id);
           if(!existing||existing.transfer||existing.origin!==origin||
             existing.flags?.[scope]?.gauntletSource!==source.actor.uuid)return "gmBlocked";
           mark._id=existing.id;
         }
         clean.push(mark);
       }else{
         if(action==="updateEffects")return "gmBlocked";
         clean.push(effect);
       }
     }
     data=clean;
   }
   const docs=await a[action==="createEffects"?"createEmbeddedDocuments":"updateEmbeddedDocuments"]("ActiveEffect",data);
   if(action==="createEffects")for(const e of docs)delivered.set(e,sender.id);
   return docs.map(e=>({_id:e.id}));
 }
 return "gmBlocked";
}
export async function askReaction(a,p,react,w){
 const id=reactionOwner(a);
 if(!id)return false;
 const result=await windowFor(w,id,"Reazione · "+a.name,control=>id===game.user.id?react(a,{...p,...control}):send(id,"mfHit",{actorUuid:a.uuid,...p,id:control.id},35000));
 return result===null?false:result;
}
export function installBridge(run,react){
 installOffers(send);
 Hooks.once("setup",()=>installReactionIcon(a=>used(a,"reaction")?marks(a).reaction:null));
 const init=()=>{
   if(socket||!globalThis.socketlib)return;
   socket=socketlib.registerModule(scope);
   socket.register("khuzoeCombat",function(action,data){
     return receive(action,data,game.users.get(this.socketdata?.userId),run,react);
   });
 };
 Hooks.once("socketlib.ready",init);Hooks.once("ready",init);
 Hooks.on("combatTurnChange",async combat=>{
   const a=combat.combatant?.actor;
   if(primary()&&a&&Object.values(marks(a)).some(Boolean))await a.unsetFlag(scope,marker);
 });
}
