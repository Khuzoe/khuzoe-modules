import {values,actorToken,doc,primary,scope,escape,toolkit} from "./runtime/provider.mjs";
import {combat,listen} from "./runtime/combat-provider.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {offer} from "./mf-offer.mjs";
import {tokenDistanceFeet} from "./geometry.mjs";
import {pickSceneTargets} from "./runtime/scene-targets.mjs";
import {validSwap,swap,swapCandidate} from "./mf-swap.mjs";
import {decide} from "./blocks/form-events.mjs";
import {adjustAppliedDamage,appliedDamageAmount} from "./damage-adjustment.mjs";
import {rollTargetSavingThrow} from "./target-saves.mjs";
import {plans} from "./blocks/party.mjs";
import {extraDice,reservation} from "./mf-lila-ports.mjs";
const name=i=>String(i?.name??"").trim().toLowerCase();
const feature=(a,n)=>values(a?.items).find(i=>name(i)===n&&!i.flags?.[scope]?.manualOnly&&
 decide("gear.active",{type:i.type??null,suppressed:!!i.isSuppressed,attuned:!!i.system?.attuned,equipped:!!i.system?.equipped}));
const song=a=>values(a.effects).some(e=>e.flags?.cat?.identifier==="bladesong-active"&&!e.disabled&&!e.isSuppressed&&!e.duration?.expired);
const turn=()=>game.combat?.started?[game.combat.id,game.combat.round,game.combat.turn].join("/"):"";
const notify=t=>globalThis.ui?.notifications?.warn(t);
const skipped=new WeakMap();
const counter=i=>Math.max(0,Number(i.system.uses?.spent??0));
const spent=(i,n)=>i.update({"system.uses.spent":n});
const lastTurn=(a,k)=>a.flags?.[scope]?.[k];
const movementTraits=actor=>({
 proficiency:Number(actor.system.attributes.prof)||0,intelligence:Number(actor.system.abilities.int.mod)||0
});
export const lightningDice=(actor,feet)=>Number.isFinite(feet)&&feet>0?
 plans.runSync("party.stride",{...movementTraits(actor),feet}):0;
export function songBonuses(actor){
 const changes=[];
 const change=(key,type,value)=>changes.push({key,type,value:String(value),priority:20});
 plans.runSync("party.song",{stride:!!feature(actor,"passo impossibile"),supreme:!!feature(actor,"bladesong suprema")},{
  "speed.add":({type,feet})=>{change("system.attributes.movement."+type,"add",feet);},
  "terrain.ignore":({type})=>{change("system.attributes.movement.ignoredDifficultTerrain","add",type);},
  "save.advantage":({ability})=>{change("flags.midi-qol.advantage.ability.save."+ability,"override",1);}
 });
 return changes;
}
export async function movementChoice(actor){
 const Dialog=foundry.applications.api.DialogV2;
 return Dialog.wait({window:{title:"Colpo Fulmineo"},classes:["khuzoe-choice","mf-movement"],modal:false,rejectClose:false,
  position:{width:392},content:'<label>Quanto movimento hai speso in questo turno?</label><small>Escludi spinte e teletrasporti gratuiti.</small><div class="mf-dist">'+
   [10,20,30,40,50,60].map(n=>'<button type="button" data-feet="'+n+'">'+n+' ft</button>').join("")+
   '</div><div class="mf-number"><input name="feet" type="number" step="any" min="0" placeholder="ft" aria-label="Movimento speso in piedi"><output aria-live="polite"></output></div>',
  render:(_e,dialog)=>{
   const el=dialog.element,field=el.querySelector('[name="feet"]');
   function change(){
    const n=lightningDice(actor,field.valueAsNumber);
    el.querySelector("output").textContent=n?"+"+n+"d6":"Minimo 10 ft";
    const b=el.querySelector('button[data-action="apply"]');if(b)b.disabled=!n;
   }
   for(const b of el.querySelectorAll("button[data-feet]"))b.addEventListener("click",e=>{e.preventDefault();field.value=b.dataset.feet;change();});
   field.addEventListener("input",change);change();
  },
  buttons:[{action:"apply",label:"Applica",default:true,callback:(_e,_b,d)=>({feet:d.element.querySelector('[name="feet"]').valueAsNumber})},
   {action:"later",label:"Non ora",callback:()=>0},...(turn()?[{action:"pass",label:"Salta per il turno",callback:()=>-1}]:[])]});
}
export function armLightning(w,choose=movementChoice){
 if(!w?.wrapDamageRoll)return;
 const actor=w.actor,item=feature(actor,"colpo fulmineo");
 if(!item)return;
 const key=turn();
 const unavailable=()=>!decide("stride.ready",{aborted:!!w.aborted,done:!!w.done,changed:key!==turn(),
   used:!!key&&lastTurn(actor,"mfLightning")===key,skipped:!!key&&skipped.get(actor)===key,
   hit:!!w.hitTargets?.size,attack:w.activity?.type==="attack",melee:["mwak","msak"].includes(w.actionType),
   thrown:w.attackMode==="thrown"||w.attackRoll?.options?.attackMode==="thrown"});
 if(unavailable())return;
 w.wrapDamageRoll("mfLightning",(config,roll)=>withDocumentLock(actor,"mfLightning",async()=>{
  let rolled=false,result;
  const before=config.rolls;
  try{
   await plans.run("party.stride-hit",{...movementTraits(actor),ready:!unavailable(),inCombat:!!key,
    type:w.defaultDamageType||"slashing",hit:!!w.hitTargets.size,melee:["mwak","msak"].includes(w.actionType),
    thrown:w.attackMode==="thrown"||w.attackRoll?.options?.attackMode==="thrown"},{
    "movement.request":async()=>{
      let value;
      try{value=await choose(actor);}catch(e){console.warn("Khuzoe | Colpo Fulmineo",e);}
      if(w.done||w.aborted)return null;
      if(Number.isFinite(value?.feet))return {feet:value.feet};
      // Existing callers may supply a count of dice or a skip for this turn.
      return Number.isInteger(value)?{dice:value,skip:value===-1}:null;
    },
    "state.current":()=>!unavailable(),
    "turn.skip":()=>{if(key)skipped.set(actor,key);},
    "damage.addDice":args=>{config.rolls=[...(before??[]),extraDice(args,"khuzoeLightning")];},
    "roll.execute":async()=>{
      rolled=true;
      result=await roll();
      return !!result?.some(r=>r.options?.khuzoeLightning&&Number.isFinite(r.total));
    },
    "turn.mark":async()=>{
      skipped.set(actor,key);
      try{await actor.setFlag(scope,"mfLightning",key);}catch{notify("Colpo Fulmineo applicato. Verifica il limite per turno.");}
    }
   });
  }finally{config.rolls=before;}
  return rolled?result:w.done||w.aborted?[]:roll();
 }));
}
export async function ringSave(a,config,run){
 const ring=feature(a,"anello della costituzione");
 if(!ring||!a.isOwner)return run();
 const payment=reservation(a,{item:ring});
 let rolled=false,result;
 try{
  await plans.run("party.constitution",{spent:counter(ring)},{
   ...payment.ports,
   "reaction.offer":async({ability,amount})=>!!await offer(null,a,{heading:ring.name,
      entries:[{title:"TS su "+(ability==="con"?"COS":ability.toUpperCase())+" · "+amount+" carica"}],accept:"Sostituisci"}),
   "save.substitute":({ability})=>{config.ability=ability;},
   "roll.execute":async()=>{rolled=true;result=await run();return !!result?.length;}
  });
 }finally{await payment.rollback();}
 return rolled?result:run();
}
async function dawn(item){
 if(feature(item.actor,"anello della costituzione")!==item)return notify("Indossa l’anello in sintonia.");
 if(values(item.system.uses?.recovery).some(r=>r.period==="dawn"))return notify("Il recupero all’alba è già configurato sull’oggetto.");
 const day=Math.floor(Number(game.time.worldTime)/86400);
 const ready=()=>plans.runSync("party.dawn-check",{spent:counter(item),repeated:item.flags?.[scope]?.mfDawn===day,
   native:values(item.system.uses?.recovery).some(r=>r.period==="dawn")})==="ready";
 if(!ready())return notify("Cariche complete o recupero già effettuato oggi.");
 if(!await yes(item.name,"È l’alba? Recupera 1d3 cariche una sola volta oggi.")||!ready())return;
 const n=await plans.run("party.ring-dawn",{spent:counter(item)},{
   "dice.roll":async({count,sides})=>(await new Roll(count+"d"+sides).evaluate()).total,
   "resource.restore":async({amount})=>{await item.update({"system.uses.spent":counter(item)-amount,["flags."+scope+".mfDawn"]:day});}
 });
 ui.notifications.info("Anello della Costituzione · recuperate "+n+" cariche.");
}
const hostile=(w,t)=>!!w?.actor&&decide("bond.hostile",{self:w.actor.uuid===t.actor.uuid,
 source:Number(doc(w.token)?.disposition)||0,target:Number(t.disposition)||0});
const ringName="anelli del vincolo vitale";
export async function vaDamage(w,t,d){
 const a=t.actor,ring=feature(a,ringName);
 if(!ring||w.aborted)return;
 const amount=appliedDamageAmount(d);
 const payment=reservation(a,{workflow:w});
 try{
   await plans.run("party.vital-bond",{
     amount,hostile:!!hostile(w,t),spent:counter(ring),attack:!!w.attackRoll,spell:w.item?.type==="spell",
     ready:!combat()?.hasUsedReaction?.(a)
   },{
     ...payment.ports,
     "resource.track":()=>{d.mfRing=true;},
     "reaction.offer":async({amount,restore})=>!!await offer(w,a,{heading:"Vincolo Vitale · "+amount+" danni",
       entries:[{title:"Nega i danni e recupera "+restore+" cariche"}]}),
     "state.current":()=>!w.aborted&&feature(a,ringName)===ring&&hostile(w,t)&&appliedDamageAmount(d)===amount,
     "resource.restore":async({amount})=>counter(ring)===amount&&await ringChange(w,t,ring,0)===true,
     "damage.prevent":({amount})=>{adjustAppliedDamage(d,-amount);}
   });
 }finally{await payment.rollback();}
}
async function ringChange(w,t,item,n){
 const a=t.actor;
 if(a.isOwner)return withDocumentLock(item,"mfRing",async()=>{
  const balance=plans.runSync("party.vital-cost",{spent:counter(item),amount:n});
  if(balance===null)return false;
  const updated=await spent(item,balance);
  return updated!==false&&updated!==null;
 });
 return combat().socket().executeAsGM("mfVa",{actorUuid:a.uuid,kind:"ring",source:doc(w.token)?.uuid,target:t.uuid,itemId:item.id,n});
}
export async function receiveVa(a,p,sender,ask){
 if(!primary()||!sender.active)return "gmBlocked";
 const scene=globalThis.canvas?.scene;
 if(p.kind==="used"){
  const t=values(scene?.tokens).find(t=>t.uuid===p.token),s=values(scene?.tokens).find(t=>t.uuid===p.source);
  const flag=enabledBenefit(t);
  if(t?.actor!==a||!flag?.against||flag.expires!==p.stamp||!s?.actor?.testUserPermission(sender,"OWNER"))return "gmBlocked";
  await t.unsetFlag(scope,keySwap);return true;
 }
 if(p.kind!=="ring"||!Number.isSafeInteger(p.n)||p.n<0)return "gmBlocked";
 const t=values(scene?.tokens).find(t=>t.uuid===p.target),s=values(scene?.tokens).find(t=>t.uuid===p.source);
 const ring=feature(a,ringName);
 if(!ring||ring.id!==p.itemId||t?.actor!==a||!s?.actor?.testUserPermission(sender,"OWNER")||
    !hostile({actor:s.actor,token:s},t))return "gmBlocked";
 if(!await ask("Vincolo Vitale",a.name+" · "+(p.n?"Consuma "+p.n+" cariche per PF persi":"Annulla il danno e ripristina le cariche")))return false;
 return ringChange(null,t,ring,p.n);
}
export async function afterDamage(w){
 for(const d of w?.damageList??[]){
  if(!d.mfRing||!d.applied||!(d.hpDamage>0))continue;
  const t=doc(globalThis.fromUuidSync?.(d.tokenUuid,{strict:false})),i=feature(t?.actor,ringName);
  if(!i)continue;
  d.mfRing=false;
  if(await ringChange(w,t,i,d.hpDamage)!==true)notify("Vincolo Vitale · verifica le cariche.");
 }
}
const keySwap="mfAdvantage";
const fromToken=(a)=>doc(canvas.tokens.controlled?.find(t=>t.actor?.uuid===a.uuid))??actorToken(a);
const yes=(title,text)=>foundry.applications.api.DialogV2.confirm({window:{title},content:"<p>"+escape(text)+"</p>",rejectClose:false});
async function exchange(item){
 const a=item.actor,s=fromToken(a),scene=s?.parent;
 if(!scene||scene!==canvas.scene)return notify("Serve il tuo token nella scena.");
 const prepare=()=>decide("swap.prepare",{...movementTraits(a),dc:Number(a.system.attributes.spelldc)||0,
   bonus:!combat()?.hasUsedBonusAction?.(a),spent:counter(item)});
 const profile=prepare();
 if(!profile.ready)return notify("Azione bonus o utilizzi esauriti.");
 const ids=await pickSceneTargets({sceneId:scene.id,max:profile.maximum,title:item.name,text:"Scegli una creatura visibile entro "+profile.feet+" ft.",
   ids:values(scene.tokens).filter(t=>swapCandidate(s,t,profile)).map(t=>t.id)},true);
 const t=scene.tokens.get(ids?.[0]);if(!t)return;
 const valid=()=>validSwap(s,t,item)&&(game.user.isGM||!t.hidden&&t.object?.isVisible!==false);
 if(!valid())return notify("Spazio o distanza non validi.");
 const payment=reservation(a,{item});
 const {dc}=prepare();
 try{
  await plans.run("party.exchange",{bonus:!combat()?.hasUsedBonusAction?.(a),spent:counter(item),
    proficiency:Number(a.system.attributes.prof),dc,inCombat:!!game.combat?.started},{
   ...payment.ports,
   "target.consent":()=>toolkit().utils.dialogUtils.buttonDialog(item.name,"Conferma visibilità, spazio libero e appoggio per entrambi.",
     [["Consenziente","yes"],["TS Carisma","no"]]),
   "state.current":()=>!!valid(),
   "save.roll":async({ability,dc,magic})=>{
     const save=await rollTargetSavingThrow(t,ability,dc,{isMagicSave:magic,saveItemUuid:item.uuid});
     return save?!!save.success:null;
   },
   "token.swap":async({mode})=>!!await swap(s,t,{item,mode}),
   "action.spend":async()=>{await combat().setBonusActionUsed(a);}
  });
 }finally{await payment.rollback();}
}
export function swapBenefit(source,mode,side){
 const benefit=plans.runSync("party.benefit",{mode:mode??null,side:side??null,now:Date.now()});
 if(!benefit)return null;
 const c=game.combat;
 return {source:source.uuid,combat:c?.started?c.id:null,turn:turn(),...benefit};
}
const enabledBenefit=t=>{
 const flag=t?.flags?.[scope]?.[keySwap];
 return flag&&decide("swap.current",{combat:!!flag.combat,inCombat:!!game.combat?.started,
   sameCombat:game.combat?.id===flag.combat,now:Date.now(),expires:Number(flag.expires)||0})?flag:null;
};
const used=new WeakMap();
function prepareAttack(w){
 if(!w?.actor||w.aborted)return;
 const source=doc(w.token),target=w.targets?.size===1?doc(values(w.targets)[0]):null;
 const self=enabledBenefit(source),enemy=enabledBenefit(target);
 const advantage=()=>{w.advantage=true;};
 if(self||enemy){
  const consume=[];
  plans.runSync("party.advantage",{self:!!self&&!self.against,against:!!enemy?.against},{
    "roll.advantage":advantage,
    "effect.consumeOnRoll":({target:side})=>{consume.push(side==="attacker"?source:target);}
  });
  if(consume.length)used.set(w,consume);
 }
 const sequence=lastTurn(w.actor,"mfCuts");
 if(!sequence||!target)return;
 plans.runSync("party.cut",{melee:["mwak","msak"].includes(w.actionType),song:song(w.actor),
   current:decide("cut.current",{sameTurn:sequence.turn===turn(),combat:!!sequence.turn,
     expires:Number(sequence.expires)||0,now:Date.now()}),selected:sequence.ids.includes(target.uuid)},{
   "token.within":({feet})=>tokenDistanceFeet(source,target)<=feet,
   "notice.show":({text})=>{notify(text);},
   "roll.advantage":advantage,
   "effect.consumeOnRoll":()=>{w.mfCut=target.uuid;}
 });
}
async function useAdvantages(w){
 if(!w.attackRoll)return;
 if(w.mfCut){
  const seq=lastTurn(w.actor,"mfCuts");
  if(seq?.ids.includes(w.mfCut)){
   const ids=seq.ids.filter(t=>t!==w.mfCut);
   if(ids.length)await w.actor.setFlag(scope,"mfCuts",{...seq,ids});
   else{await w.actor.unsetFlag(scope,"mfCuts");ui.notifications.info("Taglio · scegli uno spazio libero entro 10 ft dall’ultimo bersaglio.");}
  }
 }
 for(const t of used.get(w)??[]){
  const flag=enabledBenefit(t);if(!flag)continue;
  if(t.isOwner||game.user.isGM)await t.unsetFlag(scope,keySwap);
  else await combat().socket().executeAsGM("mfVa",{kind:"used",actorUuid:t.actor.uuid,token:t.uuid,source:doc(w.token)?.uuid,stamp:flag.expires});
 }
 used.delete(w);
}
async function cut(item){
 const a=item.actor,s=fromToken(a),scene=s?.parent;
 if(!s||!song(a))return notify("Taglio · attiva Bladesong in scena.");
 if(item.flags?.[scope]?.mfUsed)return notify("Taglio già usato. Recupero al riposo lungo.");
 let targets,marked=false,started=false;
 try{
  started=await plans.run("party.cut-select",{song:song(a),used:!!item.flags?.[scope]?.mfUsed,intelligence:Number(a.system.abilities.int.mod)},{
    "target.choose":async({maximum,feet})=>{
      const ids=await pickSceneTargets({sceneId:scene.id,title:item.name,text:"Scegli fino a "+maximum+" bersagli entro "+feet+" ft. Posizionati a mano accanto a ciascuno e attacca.",
       ids:values(scene.tokens).filter(t=>t.actor&&t!==s&&tokenDistanceFeet(s,t)<=feet).map(t=>t.id),max:maximum},true);
      if(!ids?.length)return null;
      targets=ids.map(id=>scene.tokens.get(id)?.uuid);
      return targets.every(Boolean)?targets.length:null;
    },
    "choice.confirm":({count})=>yes(item.name,"Sostituisci l’azione di Attacco e usa la tecnica su "+count+" bersagli?"),
    "turn.mark":async()=>{await item.setFlag(scope,"mfUsed",true);marked=true;},
    "effect.prepare":({milliseconds})=>a.setFlag(scope,"mfCuts",{ids:targets,turn:turn(),expires:Date.now()+milliseconds})
  });
 }finally{if(marked&&!started)await item.unsetFlag(scope,"mfUsed");}
 if(started)ui.notifications.info("Taglio · posizionati e bersaglia una creatura alla volta. Vantaggio automatico in mischia.");
}
async function supreme(item){
 const a=item.actor;if(!song(a))return notify("Attiva prima Bladesong.");
 let selected,statuses;
 return plans.run("party.supreme",{song:song(a)},{
   "choice.offer":async({conditions,feet})=>{
     statuses=conditions.filter(st=>a.statuses?.has(st));
     const choices=statuses.map(st=>["Liberati · "+(st==="grappled"?"afferrato":"trattenuto")+" ("+feet+" ft)",st]);
     choices.push(["Sostituisci attacco","spell"]);
     const key=await toolkit().utils.dialogUtils.buttonDialog(item.name,"Vantaggio TS DES, terreno difficile ignorato e nessun attacco di opportunità.",choices);
     return choices.some(([,id])=>id===key)?key:null;
   },
   "spell.choose":async({maximum,prepared})=>{
     const items=values(a.items).filter(i=>i.type==="spell"&&i.system.level<=maximum&&(!prepared||i.system.prepared!==false&&i.system.preparation?.prepared!==false));
     if(!items.length){notify("Nessuna magia disponibile fino al "+maximum+"°.");return false;}
     const answer=await foundry.applications.api.DialogV2.prompt({window:{title:item.name},
       content:'<label>Magia al posto di un attacco<select name="spell">'+items.sort((a,b)=>a.name.localeCompare(b.name)).map(i=>'<option value="'+escape(i.id)+'">'+i.system.level+'° · '+escape(i.name)+'</option>').join("")+'</select></label>',
       ok:{label:"Lancia",callback:(_e,_b,d)=>d.element.querySelector("select").value},rejectClose:false});
     selected=items.find(i=>i.id===answer);
     return !!selected;
   },
   "state.current":()=>song(a),
   "spell.use":({replace})=>selected.use({midiOptions:{workflowOptions:{mfReplace:replace}}}),
   "movement.confirm":({feet})=>yes(item.name,"Confermi la spesa manuale di "+feet+" ft di movimento?"),
   "condition.remove":({id})=>a.toggleStatusEffect(id,{active:false})
 });
}
export async function useVa(activity){
 const item=activity.item?.actor?.items?.get(activity.item.id)??activity.item;
 if(activity.id==="mf-action"&&name(item)==="anello della costituzione"){
   await withDocumentLock(item,"mfUse",()=>dawn(item));return false;
 }
 const fn=new Map([["boon del cambio di scena",exchange],["taglio attraverso lo spazio",cut],["bladesong suprema",supreme]]).get(name(item));
 if(typeof fn!=="function"||item.type!=="feat")return;
 await withDocumentLock(item,"mfUse",()=>fn(item));return false;
}
export async function vaRest(a,r){
 if(!a?.isOwner||!r)return;
 const long=r.longRest===true||r.type==="long";
 const items={swap:feature(a,"boon del cambio di scena"),song:feature(a,"bladesong"),
   cut:feature(a,"taglio attraverso lo spazio"),ring:feature(a,ringName)};
 if(!Object.values(items).some(Boolean))return;
 await plans.run("party.rest",{long,swap:items.swap?counter(items.swap):0,
  song:items.song?counter(items.song):0,empty:Number(items.song?.system.uses?.value)===0,
  supreme:!!feature(a,"bladesong suprema"),cut:!!items.cut?.flags?.[scope]?.mfUsed,ring:items.ring?counter(items.ring):0},{
   "resource.restore":async({item,amount})=>{await spent(items[item],Math.max(0,counter(items[item])-amount));},
   "turn.clear":async({item})=>{await items[item].unsetFlag(scope,"mfUsed");}
 });
}
export function validReplacement(w,usage){
 if(!w?.workflowOptions?.mfReplace)return true;
 const level=Number(w.item.system.level);
 const slot=usage?.spell?.slot,paid=w.actor.system.spells?.[slot]?.level;
 const castLevel=Number(paid??(level+Number(usage?.scaling||0)));
 if(!Number.isFinite(castLevel)||!Number.isFinite(level)||!plans.runSync("party.replace",{
   song:song(w.actor),spell:w.item.type==="spell",level,slot:castLevel})){
   notify("Bladesong Suprema · serve il canto attivo e una magia al massimo di 2°.");return false;
 }
 return true;
}
export function registerVa(){
 listen("midi-qol.premades.postAttackRollComplete",w=>armLightning(w));
 listen("midi-qol.preAttackRollConfig",prepareAttack);
 listen("midi-qol.premades.postWaitForAttackRoll",useAdvantages);
 listen("midi-qol.RollComplete",afterDamage);
 Hooks.on("dnd5e.restCompleted",vaRest);
 Hooks.on("dnd5e.postDamageRollConfiguration",(rolls,c)=>{
   if(!c?.workflow?.wrapDamageRoll)return;
   const extra=rolls?.find(r=>r.options?.khuzoeLightning),base=rolls?.[0]?.options;
   if(extra&&base){extra.options.type=base.type??extra.options.type;extra.options.properties=Array.from(base.properties??[]);}
 });
 Hooks.on("combatTurnChange",async (c,previous)=>{
   if(!primary())return;
   const id=previous?.combatantId??c.previous?.combatantId;
   const prev=c.combatants?.get(id);
   for(const t of values(c.scene?.tokens)){
    const flag=t.flags?.[scope]?.[keySwap];
    if(!flag||flag.combat!==c.id)continue;
    const mode=decide("swap.turn",{entered:!!flag.entered,previous:prev?.token?.uuid===flag.source,
      current:c.combatant?.token?.uuid===flag.source,sameTurn:flag.turn===turn()});
    if(mode==="remove")await t.unsetFlag(scope,keySwap);
    else if(mode==="enter")await t.setFlag(scope,keySwap,{...flag,entered:true});
   }
 });
}
