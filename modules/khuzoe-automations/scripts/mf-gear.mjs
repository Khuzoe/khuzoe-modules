import {values,scope,actorToken,toolkit,doc,primary,escape} from "./runtime/provider.mjs";
import {combat,listen,nativeCombat} from "./runtime/combat-provider.mjs";
import {reactionReady} from "./runtime/variants.mjs";
import {decide} from "./runtime/decision.mjs";
import {pickSceneTargets} from "./runtime/scene-targets.mjs";
import {forceMovement} from "./runtime/forced-motion.mjs";
import {rollTargetSavingThrow} from "./target-saves.mjs";
import {reserveResources,refundResources,commitResources} from "./resource-transactions.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {available,named,canonical,worn,spent,spend,refund,resetGear,castFracture,fracture} from "./mf-gear-resources.mjs";
import {modifyGearRoll,gearEffect,gearFacts,within} from "./mf-gear-passive.mjs";
import {plans} from "./blocks/gear.mjs";
import {response} from "./blocks/response-events.mjs";
import {fateEligible} from "./mf-gear-defense.mjs";
import {grantExtraTurns} from "./mf-gear-turns.mjs";
import {summonsOf,summonToken,sendSummon,actorTurn} from "./summon-service.mjs";
import {summonState,cannonModes,modes,remaining} from "./summon-profiles.mjs";
import {summonDialog,select} from "./summon-dialog.mjs";
export {flashOfGenius,gearDamage,gearLast} from "./mf-gear-defense.mjs";

const ownTurn=a=>!game.combat?.started||game.combat.combatant?.actor?.uuid===a.uuid;
const turnReady=(a,item,facts={})=>plans.runSync("gear.turnReady",{item,ownTurn:ownTurn(a),...facts});
const warn=t=>ui.notifications.warn(escape(t));
const tell=t=>ui.notifications.info(escape(t));
const check=(v,t="Capacità non disponibile.")=>{if(!v)throw Error(t);};
const roll=async (a,formula,flavor)=>{
 const r=await new Roll(formula).evaluate();
 await r.toMessage({speaker:ChatMessage.getSpeaker({actor:a}),flavor:escape(flavor)});
 return r.total;
};
const choose=async(heading,entries,text)=>{
 const f=await summonDialog(heading,(text?"<p>"+escape(text)+"</p>":"")+
    select("choice","Scelta",entries.map((e,i)=>[i,e.title])),"Conferma");
 return f?entries[Number(f.get("choice"))]:null;
};
function effectPorts(item,actor=item?.actor,extra={}){
 return {
   "dice.roll":({formula,label})=>roll(actor,formula,label),
   "exhaustion.add":async({levels,maximum})=>{
     const key=actor.system.attributes.exhaustion;
     check(Number.isFinite(key),"Applica un livello di affaticamento a "+actor.name);
     await actor.update({"system.attributes.exhaustion":Math.min(maximum,key+levels)});
   },
   "effect.add":async({key,label,seconds,movement})=>{
     const changes=movement?movement.axes.map(axis=>({key:"system.attributes.movement."+axis,
       type:movement.mode,value:String(movement.value),priority:movement.priority})):[];
     const [e]=await actor.createEmbeddedDocuments("ActiveEffect",[{name:label,img:item.img,origin:item.uuid,type:"base",
       duration:{value:seconds,units:"seconds",expiry:"turnEnd"},system:{changes},flags:{[scope]:{mfGear:key,...extra}}}]);
     check(e,"Effetto non applicato.");
   }
 };
}
function targetPorts(item,t,source){
 return {
   "token.within":({feet})=>within(source,t,feet),
   "save.roll":async({ability,dc,magic})=>{
     const save=await rollTargetSavingThrow(t,ability,dc,{isMagicSave:magic,saveItemUuid:item.uuid});
     return save?!!save.success:null;
   },
   "notice.show":({text})=>{tell(t.name+text);},
   "token.push":async({feet})=>{await forceMovement(t,{sourceToken:source,item,distance:feet});},
   "condition.apply":async({status})=>{await toolkit().utils.actorUtils.applyConditions(t.actor,[status]);}
 };
}
async function once(item,key,period,fn){
 const a=item.actor;
 check(await spend(a,key,period),"Capacità già usata.");
 try{return await fn();}catch(e){await refund(a,key);throw e;}
}
async function targets(title,max=1){
 const scene=globalThis.canvas?.scene;
 check(scene,"Seleziona un bersaglio sulla scena.");
 const ids=await pickSceneTargets({sceneId:scene.id,title,max},true);
 if(!ids?.length||scene!==canvas.scene)return [];
 return ids.map(id=>scene.tokens.get(id)).filter(t=>t?.actor);
}

async function bubble(a,item,t){
 const c=game.combat;
 let undo,receipt;
 try{
   const granted=await plans.run("gear.bubble",{started:!!c?.started,ownTurn:ownTurn(a),
     currentToken:c?.combatant?.tokenId===t.id,extra:!!c?.combatant?.flags?.[scope]?.extraReason,
     pending:values(c?.combatants).some(x=>x.flags?.[scope]?.extraReason==="bubble"&&x.flags[scope].extraCaster===a.uuid),
     tracked:Number(item.system?.uses?.max)>0},{
     "resource.reserve":async({amount})=>{
       receipt=await reserveResources(a,{item,amount});
       check(receipt,"Bolla del Tempo già usata.");return true;
     },
     "turn.grant":async()=>{undo=await grantExtraTurns(a,[t],{source:item,reason:"bubble"});return true;}
   });
   check(granted,"Usa Bolla alla fine del tuo turno ordinario.");
   if(receipt)await commitResources(receipt);
   return true;
 }catch(e){try{await undo?.();}finally{if(receipt)await refundResources(receipt);}throw e;}
}
export async function receiveGear(a,p,sender,ask){
 const scene=globalThis.canvas?.scene;
 if(!primary()||!scene||scene.id!==p?.sceneId||!a||a.uuid!==p.actorUuid||!sender?.active||a.pack)return false;
 const t=scene.tokens.get(p.token),source=scene.tokens.get(p.source);
 const valid=()=>scene===canvas.scene&&t?.actor===a&&scene.tokens.get(t.id)===t&&sender.active&&
   (sender.isGM||!t.hidden&&(!sender.viewedScene||sender.viewedScene===scene.id));
 if(!valid())return false;
 return withDocumentLock(a,"gearGM",async()=>{
   if(!valid())return false;
   if(p.action==="bubble"&&(sender.isGM||a.testUserPermission(sender,"OWNER"))){
     const item=named(a,"Bolla del Tempo");
     if(!item||spent(a,"bubble"))return false;
     return once(item,"bubble",response("period",{key:"bubble"}),()=>bubble(a,item,t));
   }
   if(p.action==="fate"){
     const target=scene.tokens.get(p.victim);
     const item=values(a.items).find(i=>canonical(i.name).startsWith("chronolometer")&&worn(i));
     const ready=()=>valid()&&item&&worn(item)&&reactionReady(a)&&!spent(a,"fate")&&target?.actor&&
       scene.tokens.get(target.id)===target&&fateEligible(t,target,!combat().hasUsedReaction(a),sender.isGM||!target.hidden,false)&&
       (sender.isGM||!target.hidden&&source?.actor?.testUserPermission(sender,"OWNER")&&!source.hidden);
     if(!ready()||!sender.isGM&&!a.testUserPermission(sender,"OWNER")&&
       !await ask?.("Fate Swap",a.name+" spende la reazione per concedere un'azione a "+target.name+"?")||!ready())return false;
     const payment=await reserveResources(a,{reaction:true});
     if(!payment)return false;
     try{
       await once(item,"fate",response("period",{key:"fate"}),async()=>{
         await ChatMessage.create({speaker:ChatMessage.getSpeaker({actor:a}),
           content:"<strong>Fate Swap</strong> · "+escape(target.name)+" può effettuare subito un’azione aggiuntiva."});
       });
     }catch(e){await refundResources(payment);throw e;}
     await commitResources(payment);
     return true;
   }
   if(p.action!=="wings"||spent(a,"wings"))return false;
   const item=named(a,"Spallacci Angelici");
   const ready=()=>valid()&&item&&a.items.get(item.id)===item&&Number.isFinite(p.oldHP)&&
      response("wingsReady",{equipped:worn(item),previous:p.oldHP,hp:a.system.attributes.hp.value??null});
   if(!ready())return false;
   if(!sender.isGM&&(!source?.actor?.testUserPermission(sender,"OWNER")||source.hidden||
     !await ask?.("Ali del Martire",a.name+" scenderebbe a 0 PF. Attivare gli Spallacci Angelici?")||!ready()))return false;
   return once(item,"wings",response("period",{key:"wings"}),async()=>{
     await plans.run("gear.wings",{},effectPorts(item));
     return true;
   });
 });
}

const ended=new WeakSet();
export async function afterBubble(c,t){
 const a=t?.actor;
 if(!primary()||!a||ended.has(t)||t.flags?.[scope]?.extraReason!=="bubble"||t.flags[scope].extraCaster!==a.uuid)return;
 ended.add(t);
 const item=named(a,"Bolla del Tempo"),level=Number(a.system.details?.level);
 await plans.run("gear.extraTurnEnd",{...gearFacts(a),level:Number.isFinite(level)?level:0},effectPorts(item,a));
}

function slotCost(a,lay,level){
 const pool=a.system.spells?.["spell"+level];
 const value=Number(pool?.value),max=Number(pool?.max),points=Number(remaining(lay));
 if(![value,max,points].every(Number.isFinite))return;
 return plans.runSync("gear.slotCost",{level,value,max,points});
}
export function recoverableSlots(a,lay){
 return response("slots").filter(n=>slotCost(a,lay,n));
}
async function restoreSlot(a){
 const lay=named(a,"Lay on Hands")??named(a,"Imposizione delle Mani");
 check(lay&&turnReady(a,"trascendenzadelmythallar"),"Usa Imposizione delle Mani a inizio turno.");
 const entries=recoverableSlots(a,lay).map(n=>({n,title:"Slot di "+n+"° · "+slotCost(a,lay,n)+" punti"}));
 check(entries.length,"Nessuno slot recuperabile con i punti disponibili.");
 const choice=await choose("Trascendenza del Mythallar",entries,"Conferma l'utilizzo a inizio turno.");
 if(!choice)return;
 const n=choice.n,key="spell"+n,pool=a.system.spells[key];
 const amount=slotCost(a,lay,n);
 const count=Number(pool.value);
 let receipt;
 try{
   const ok=await plans.run("gear.restore",{level:n,cost:amount??0,ownTurn:ownTurn(a)},{
     "resource.reserve":async({amount})=>{
       receipt=await reserveResources(a,{item:lay,amount});
       check(receipt,"Punti insufficienti.");return true;
     },
     "state.current":()=>ownTurn(a)&&a.system.spells[key].value===count&&count<a.system.spells[key].max,
     "slot.restore":async({level,amount})=>!!await a.update({["system.spells.spell"+level+".value"]:count+amount})
   });
   check(ok);
 }catch(e){if(receipt)await refundResources(receipt);throw e;}
 await commitResources(receipt);
}

const locked=i=>!!(i?.system?.cursed||i?.system?.properties?.has?.("cursed")||i?.flags?.[scope]?.cursed||
  i?.flags?.[scope]?.boundTo&&i.flags[scope].boundTo!==i.actor.uuid);
export function quickChoices(a){
 const items=values(a.items),bound=items.filter(i=>i.system?.attuned);
 const slots=Number(a.system.attributes.attunement?.max??response("attune").slots);
 const add=[],remove=[];
 for(const i of items){
   const kind=i.system?.attunement;
   const mode=plans.runSync("gear.quickCandidate",{attuned:!!i.system?.attuned,locked:locked(i),
     attunement:typeof kind==="string"||kind===1?kind:null});
   if(mode==="add")add.push(i);
   if(mode==="remove")remove.push(i);
 }
 return {add,remove,allowed:Number.isFinite(slots)&&plans.runSync("gear.attunement",{count:bound.length,slots})};
}
async function attune(item){
 const a=item.actor,{add,remove,allowed}=quickChoices(a),row=i=>[i.id,i.name];
 check(response("attune",{spent:spent(a,"attune"),add:!!add.length,remove:!!remove.length,allowed:!!allowed}).available,"Nessuno scambio disponibile.");
 const f=await summonDialog(item.name,select("add","Entra in sintonia",add.map(row))+
   select("remove","Interrompi", [...(allowed?[["","Nessun oggetto"]]:[]),...remove.map(row)])+
   "<p>Conferma che non ci siano maledizioni o legami con altre creature.</p>","Conferma");
 if(!f)return;
 const now=quickChoices(a),take=now.add.find(i=>i.id===f.get("add")),leave=now.remove.find(i=>i.id===f.get("remove"));
 const swap=plans.runSync("gear.quickSwap",{add:!!take,remove:!!leave,allowed:now.allowed,
   requestedRemoval:!!f.get("remove"),spent:spent(a,"attune")});
 check(swap);
 const updates=[{_id:take.id,"system.attuned":true}];
 if(swap.remove)updates.unshift({_id:leave.id,"system.attuned":false});
 await once(item,"attune",swap.period,async()=>check((await a.updateEmbeddedDocuments("Item",updates))?.length===updates.length));
}
async function switchMode(a){
 const turn=actorTurn(a);
 check(turnReady(a,"switchrapido"),"Usa Switch Rapido a inizio turno.");
 const entries=summonsOf(a,"cannon").flatMap(t=>{
   const state=summonState(t),token=summonToken(t);
   if(!token)return [];
   return cannonModes(a).filter(mode=>plans.runSync("gear.switch",{mode,current:state.mode??null,previous:state.previousMode??null,
     active:!state.disabledAtZero,spent:!!(turn&&state.switchTurn===turn)})).map(mode=>({
       title:token.name+" → "+modes[mode],source:state.item,id:t.uuid,mode}));
 });
 check(entries.length,"Nessuna torretta disponibile per il cambio.");
 const e=await choose("Switch Rapido",entries,"Conferma il cambio a inizio turno.");
 if(!e)return;
 const item=await fromUuid(e.source);
 check(item?.actor===a&&turnReady(a,"switchrapido")&&turn===actorTurn(a));
 await sendSummon(item,"switch",{summons:[e.id],mode:e.mode,sceneId:canvas.scene.id});
}
async function wind(item){
 const a=item.actor;
 check(worn(item),"Lama del Vento richiede sintonia ed equipaggiamento.");
 const read=()=>{
   const limit=Number(item.system.uses?.max);
   const {native:pool,maximum}=response("wind",{maximum:Number.isFinite(limit)?limit:null});
   const balance=pool?remaining(item):Number(item.flags?.[scope]?.windCharges??maximum);
   check(Number.isFinite(balance),"Numero di cariche non valido.");
   const modes=plans.runSync("gear.windChoices",{equipped:worn(item),charges:balance,native:pool,
     danceUsed:spent(a,"dance"),dawnUsed:spent(a,"windDawn")});
   return {pool,balance,modes,maximum};
 };
 const {balance,modes,maximum}=read(),options=[];
 if(modes.dance)options.push({key:"dance",title:"Danza · +10 ft e un attacco aggiuntivo della Lama"});
 if(modes.gust)options.push({key:"gust",title:"Raffica · cono 15 ft · "+balance+"/"+maximum+" cariche"});
 if(modes.restore)options.push({key:"restore",title:"All'alba · recupera 1d3 cariche"});
 check(options.length);
 const mode=(await choose(item.name,options))?.key;
 if(!mode)return;
 const now=read();
 check(now.modes?.[mode]);
 if(mode==="dance")return once(item,"dance",now.modes.dancePeriod,()=>plans.run("gear.dance",{},effectPorts(item)));
 if(mode==="restore")return once(item,"windDawn",now.modes.restorePeriod,async()=>{
    const updated=await plans.run("gear.dawn",{balance:now.balance},effectPorts(item));
    const latest=read();
    check(latest.modes&&!latest.pool&&latest.balance===now.balance,"Cariche modificate durante il recupero.");
    check(await item.setFlag(scope,"windCharges",updated));
 });
 const source=actorToken(a),group=await targets("Raffica · nemici nel cono di 15 ft",canvas.scene.tokens.size);
 if(!group.length)return;
 check(source&&worn(item)&&group.every(t=>plans.runSync("gear.cone",
   {hostile:source.disposition*t.disposition<0},targetPorts(item,t,source))),"Seleziona solo nemici nel cono di 15 ft.");
 const latest=read();
 check(latest.modes?.gust,"Cariche esaurite.");
 if(latest.pool){
   const receipt=await reserveResources(a,{item});
   check(receipt,"Cariche esaurite.");await commitResources(receipt);
 }else check(await item.setFlag(scope,"windCharges",latest.modes.next));
 for(const t of group)await plans.run("gear.gust",{},targetPorts(item,t,source));
}
async function gravity(item){
 const a=item.actor;
 const mode=plans.runSync("gear.gravityMode",{active:!!gearEffect(a,"gravity"),spent:spent(a,"gravity")});
 check(mode,"Capacità già usata.");
 if(mode.mode==="activate"){
   if(await decide({heading:item.name,text:"Attiva il campo di 15 ft per un minuto. Riapri la capacità per verificare un passaggio.",accept:"Attiva"}))
     await once(item,"gravity",mode.period,async()=>{
       const receipt=Number(item.system?.uses?.max)>0?await reserveResources(a,{item}):undefined;
       check(receipt!==null,"Usi di Manipolazione Gravitazionale esauriti.");
       try{await plans.run("gear.gravity",{},effectPorts(item));}
       catch(e){await refundResources(receipt);throw e;}
       await commitResources(receipt);
     });
   return;
 }
 const [t]=await targets("Ingresso o uscita · nemico al confine");
 if(!t)return;
 const s=actorToken(a);
 check(s&&response("cross",{hostile:t.disposition*s.disposition<0,active:!!gearEffect(a,"gravity")}));
 await plans.run("gear.boundary",{proficiency:Number(a.system.attributes.prof),charisma:Number(a.system.abilities.cha.mod)},
   targetPorts(item,t,s));
}
async function chrono(item){
 const a=item.actor;
 const ready=()=>turnReady(a,"chronolometer",{equipped:worn(item),spent:spent(a,"bandit")});
 check(ready(),"Time Bandit richiede sintonia ed è disponibile a inizio turno.");
 if(!await decide({heading:"Time Bandit",text:"A inizio turno tira 1d6. Fate Swap viene proposto quando una creatura subisce danni.",accept:"Tira"}))return;
 if(!ready())return;
 await once(item,"bandit",response("period",{key:"bandit"}),()=>plans.run("gear.bandit",{},effectPorts(item)));
}
async function aegis(item){
 check(worn(item),"Astral Aegis richiede sintonia ed equipaggiamento.");
 const a=item.actor,s=actorToken(a);
 const read=()=>plans.runSync("gear.barrierChoices",{equipped:worn(item),ward:!!gearEffect(a,"ward"),
   time:Number(game.time.worldTime),ready:Number(item.flags?.[scope]?.astralReady)||0});
 const before=read();
 const choices=[{title:before.ward==="challenge"?"Barriera · TS SAG per un'aberrazione":"Al termine del rituale · barriera fissa 50 ft per 24 ore",key:"ward"}];
 if(before.end)choices.push({title:"Fine della Proiezione Astrale · avvia recupero di 7 giorni",key:"end"});
 const mode=(await choose(item.name,choices))?.key;
 if(!mode)return;
 const current=read();
 check(current?.[mode]&&before[mode]===current[mode]);
 if(mode==="end")return item.setFlag(scope,"astralReady",current.next);
 if(mode!=="ward")return;
 if(current.ward==="challenge"){
    const [target]=await targets("Barriera · aberrazione");
    if(!target)return;
    check(read()?.ward==="challenge");
    await plans.run("gear.barrier",{},targetPorts(item,target,s));
    return;
 }
 check(s,"Seleziona il token sulla scena.");
 await plans.run("gear.ward",{},effectPorts(item,a,{sceneId:s.parent.id,x:s.x,y:s.y,elevation:s.elevation}));
 tell("Controlla al tavolo i teletrasporti nel raggio di 50 ft. Astral Defender può scambiare le posizioni.");
}
async function useFracture(a){
 const entries=plans.runSync("gear.fractureChoices",{}).flatMap(id=>{
   const candidate=fracture(a,id);
   return candidate?[{id,title:candidate.item.name+(candidate.grant.reaction?" · reazione":"")+" · "+candidate.grant.level+"° gratuito"}]:[];
 });
 check(entries.length,"Magie gratuite esaurite o attività mancanti.");
 const choice=await choose("Frattura Arcana",entries);
 if(!choice)return;
 const [t]=await targets(choice.title);
 if(!t)return;
 const result=await castFracture(a,choice.id,[t]);
 if(result&&choice.id==="counterspell")tell("Controincantesimo manuale · verifica con il DM l'interruzione del lancio.");
}
async function useBubble(a){
 const source=doc(game.combat?.combatant?.token);
 check(turnReady(a,"bolladeltempo",{currentToken:source?.actor===a,spent:spent(a,"bubble")}),"Usa Bolla alla fine del tuo turno ordinario.");
 if(!await decide({heading:"Bolla del Tempo",text:"Aggiungi un turno subito dopo questo. A seguire, affaticamento e velocità dimezzata.",accept:"Conferma"}))return;
 const p={action:"bubble",actorUuid:a.uuid,token:source.id,sceneId:source.parent.id};
 check((primary()?await receiveGear(a,p,game.user):await combat().socket().executeAsGM("mfGear",p))===true,"Verifica disponibilità e turno con il GM.");
 tell("Turno aggiunto. Termina il turno corrente quando sei pronto.");
}

const actions=new Map([
 ["boondellasintoniarapida",attune],["fratturaarcana",i=>useFracture(i.actor)],["bolladeltempo",i=>useBubble(i.actor)],
 ["manipolazionegravitazionale",gravity],["trascendenzadelmythallar",i=>restoreSlot(i.actor)],["switchrapido",i=>switchMode(i.actor)],
 ["lamadelvento",wind],["astralaegis",aegis]
]);
export async function interceptMfGear(activity,usage={}){
 const item=activity?.item;
 if(!available(item)||!item.actor?.isOwner||usage.khuzoeInternalActivity||usage.khuzoeManual)return;
 const key=canonical(item.name),fn=key.startsWith("chronolometer")?chrono:actions.get(key);
 if(!fn||[wind,aegis].includes(fn)&&activity.id!=="mf-action")return;
 await withDocumentLock(item.actor,"mfGesture",()=>fn(item));
 return false;
}
async function improvedSave({workflow:w}){
 const a=w?.actor,item=w?.item,base=w?.castData?.saveDC;
 if(!item?.system?.attuned||!base||w.aborted||w.activity?.type!=="save")return;
 const proficiency=Number(a?.system?.attributes?.prof),intelligence=Number(a?.system?.abilities?.int?.mod);
 if(![Number(base),proficiency,intelligence].every(Number.isFinite))return;
 const dc=await plans.run("gear.dc",{base:Number(base),proficiency,intelligence,attuned:true,items:gearFacts(a).items},{
   "choice.confirm":async({previous,value})=>!!await decide({heading:item.name,
     text:"Sostituire la CD "+previous+" con la CD "+value+" da artefice?",accept:"Usa "+value})
 });
 if(dc&&!w.aborted&&w.castData.saveDC===base)w.mfImprovedDC=w.castData.saveDC=dc;
}
export function registerMfGear(){
 if(!nativeCombat())return;
 for(const [name,kind] of [["SavingThrow","save"],["Attack","attack"],["Damage","damage"]])
   Hooks.on("dnd5e.preRoll"+name+"V2",c=>modifyGearRoll(kind,c));
 Hooks.on("dnd5e.restCompleted",(a,result)=>{if(a.isOwner)void resetGear(a,result?.longRest||result?.type==="long").catch(e=>warn(e.message));});
 Hooks.on("combatTurnEnd",(c,t)=>void afterBubble(c,t).catch(e=>warn(e.message)));
 listen("midi-qol.preItemRollV2",improvedSave);
 listen("midi-qol.RollComplete",async w=>{
   if(w?.isCritical&&!w.aborted&&w.activity?.type==="attack"&&worn(w.item)){
     for(const t of values(w.hitTargets))await plans.run("gear.critical",
       {critical:true,worn:true,item:canonical(w.item.name)},targetPorts(w.item,doc(t),doc(w.token)));
   }
 });
}
