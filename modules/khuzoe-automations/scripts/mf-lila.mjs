import {values,scope,owner,primary,doc,toolkit,escape} from "./runtime/provider.mjs";
import {combat,listen} from "./runtime/combat-provider.mjs";
import {pickSceneTargets} from "./runtime/scene-targets.mjs";
import {decide} from "./runtime/decision.mjs";
import {syntheticItem} from "./runtime/documents.mjs";
import {reactionReady} from "./runtime/variants.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {key,named,feat,own,living,active,scene,fey,canSee,inRange,turn,currentSource,isLinked,canCommand,
  uniqueTokens,extraTurns,allureRange,loyaltyDuration,spellKey,feyLink} from "./mf-lila-rules.mjs";
import {queenReceipt,pure,resolveLila,restoreFey,attachFeyStrike,extraFeyDamage} from "./mf-lila-damage.mjs";
import {registerPrimula,primulaMenu} from "./mf-lila-primula.mjs";
export {lilaDamage} from "./mf-lila-damage.mjs";

import {plans} from "./blocks/party.mjs";
import {decide as policy} from "./blocks/form-events.mjs";
const link="lilasfeylink",allure="lilasprovokingallure",duty="lilasdutyofloyalty",tidy="lilastidyingword";
const warn=text=>{globalThis.ui?.notifications?.warn?.("Khuzoe · "+text);return false;};
const info=text=>globalThis.ui?.notifications?.info?.(text);
const changed=new WeakMap(),auraTurns=new WeakMap();
const effects=(a,kind,caster)=>values(a?.effects).filter(e=>active(e)&&own(e).mfLila?.kind===kind&&(!caster||own(e).mfLila.caster===caster));
const concentrating=(a,item)=>toolkit().utils.effectUtils.getConcentrationEffect(a,item);
const isElf=t=>policy("lila.elf",{name:key(t.actor.name)});
const copyable=(e,item,existing=false)=>policy("lila.effect",{active:!!active(e),
  concentration:!!e.statuses?.has("concentrating"),origin:e.origin===item.uuid||!!e.origin?.startsWith(item.uuid+"."),existing});
const eligible=(s,t,kind,level=1)=>{
  if(!s||!t?.actor||t.hidden||s.parent!==t.parent)return false;
  return plans.runSync("party.spell-target",{kind,level,hidden:!!t.hidden,sameScene:s.parent===t.parent,
    living:!!living(t),other:s.actor!==t.actor,visible:kind!==allure&&canSee(s,t),
    feet:kind===link?0:finiteDistance(s,t),linked:kind===link&&isLinked(s.actor,t),fey:kind===link&&fey(t.actor),
    occupied:kind===link&&!!feyLink(t.actor),type:key(t.actor.system.details?.type?.value??t.actor.system.details?.type),
    immune:!!t.actor.system.traits?.ci?.value?.has?.("charmed")});
};
import {tokenDistanceFeet} from "./geometry.mjs";
const finiteDistance=(s,t)=>{const n=tokenDistanceFeet(s,t);return Number.isFinite(n)?n:Number.MAX_SAFE_INTEGER;};
async function choose(title,text,valid,max=1,allowEmpty=false){
  const sc=scene();
  if(!sc)return warn("Apri la scena.");
  const ids=values(sc.tokens).filter(t=>t.actor&&valid(t)).map(t=>t.id);
  if(!ids.length&&!allowEmpty)return warn(title+" · Nessun bersaglio valido.");
  const picks=await pickSceneTargets({sceneId:sc.id,title,text,ids,max,allowEmpty});
  return picks&&uniqueTokens(picks.map(id=>sc.tokens.get(id)));
}
async function request(a,p){
  const data={actorUuid:a.uuid,...p};
  if(primary())return receiveLila(a,data,game.user);
  return combat().socket().executeAsGM("mfLila",data);
}
async function duplicateMenu(a,item){
  return plans.run("party.duplicate",{armed:!!own(a).mfDuplicate},{
    "choice.offer":async({heading=item.name,entries,text,accept="Scegli"})=>(await decide({heading,entries,text,accept}))?.value,
    "state.arm":async({enabled})=>{
      await a.setFlag(scope,"mfDuplicate",enabled);
      info(enabled?"Duplicità pronta per il prossimo incantesimo che ti conferisce un effetto.":"Duplicità disattivata.");
    },
    "program.run":({program,input})=>plans.run(program,input,{"damage.pure":({amount})=>pure(a,amount)})
  });
}
async function duplicate(w){
  const a=w.actor,prior=changed.get(w);
  if(!prior||w.aborted||!own(a).mfDuplicate)return;
  changed.delete(w);
  const list=values(a.effects).filter(e=>!prior.has(e.id)&&copyable(e,w.item));
  if(!list.length)return;
  const candidates=uniqueTokens(values(scene()?.tokens).filter(t=>t.actor&&t.actor!==a&&!t.hidden&&isElf(t)));
  const target=candidates.length===1?candidates[0]:(await choose("Duplicità","Scegli El’Athel.",t=>candidates.includes(t)))?.[0];
  if(!target)return;
  const ok=await request(a,{action:"copy",target:target.id,item:w.item.id,ids:list.map(e=>e.id)});
  if(ok===true)await a.unsetFlag(scope,"mfDuplicate");
  else warn("Duplicità · verifica l’effetto su El’Athel.");
}
async function copyEffect(a,item,t,ids,sender,ask){
  if(!t?.actor||!Array.isArray(ids)||!plans.runSync("party.copy",{spell:item?.type==="spell",elf:isElf(t),other:t.actor!==a,
    enabled:!!feat(a,"Duplicità"),armed:!!own(a).mfDuplicate,count:ids.length}))return "gmBlocked";
  const list=values(a.effects).filter(e=>ids.includes(e.id)&&copyable(e,item));
  if(!list.length)return false;
  if(!sender.isGM&&!t.actor.testUserPermission(sender,"OWNER")&&!await ask?.("Duplicità · "+item.name,"Copiare gli effetti personali di "+a.name+" su "+t.name+"?"))return false;
  const parent=concentrating(a,item);
  if(!policy("lila.copy",{required:!!item.system.properties?.has("concentration"),concentrating:!!parent}))return false;
  for(const e of list){
    if(!copyable(e,item,values(t.actor.effects).some(x=>active(x)&&x.origin===e.origin&&x.name===e.name)))continue;
    const raw=e.toObject();
    delete raw._id;delete raw._stats;raw.transfer=false;
    if(raw.flags?.dnd5e)delete raw.flags.dnd5e.dependentOn;
    // Never propagate commands or script flags supplied by another owner.
    if(!sender.isGM&&!t.actor.testUserPermission(sender,"OWNER")){
      raw.flags={};
      if(values(raw.system?.changes).some(c=>!c.key?.startsWith("system.")||c.key.includes("__proto__")||c.key.includes("constructor")))return false;
    }
    const [child]=await t.actor.createEmbeddedDocuments("ActiveEffect",[raw]);
    if(!child)return false;
    await toolkit().utils.documentUtils.makeDependent(parent??e,[child]);
  }
  return true;
}
async function marker(a,item,t,kind,level,extra={},spec={}){
  const target=t.actor;
  const profile=policy("lila.marker",{kind,stack:spec.stack??null,byDay:Object.hasOwn(spec,"days"),
    days:spec.days??null,seconds:spec.seconds??null});
  const source=profile.concentration?concentrating(a,item):null;
  if(profile.concentration&&!source)return false;
  const lifetime={remove:true,stack:profile.stack};
  if(spec.until)lifetime.until=[spec.until];
  const {seconds}=profile;
  const [e]=await target.createEmbeddedDocuments("ActiveEffect",[{
    type:"base",name:item.name+(extra.label?" · "+extra.label:""),img:item.img,origin:item.uuid,transfer:false,
    ...(seconds?{duration:{units:"seconds",value:seconds}}:{}),
    statuses:spec.condition?[spec.condition]:[],system:{changes:[]},
    flags:{[scope]:{mfLila:{kind,caster:a.uuid,item:item.id,level,...extra},lifetime},...(source?{dnd5e:{dependentOn:source.uuid}}:{})}
  }]);
  return !!e;
}
async function save(t,dc,{ability="wis",magic=true,disadvantage=t.actor.statuses?.has?.("unconscious")}={}){
  const {requestRoll}=await import("./runtime/combat-bridge.mjs");
  const roll=await requestRoll(t.actor,"save",ability,{interactive:true,magic,dc,disadvantage});
  if(!roll)return null;
  return !!roll.khuzoeResisted||roll.total>=dc;
}
const tidyCount=a=>uniqueTokens(values(scene()?.tokens)).reduce((n,t)=>n+effects(t.actor,tidy,a.uuid).length,0);
async function spellGM(a,item,p,t,sender,ask){
  const kind=spellKey(item),s=currentSource(a),level=p.level,dc=Number(a.system.attributes?.spell?.dc??a.system.attributes?.spelldc);
  if(!kind||!s||!Number.isFinite(level)||!plans.runSync("party.cast-valid",{level,minimum:Number(item.system.level)||0}))return "gmBlocked";
  if(p.action==="cast"&&!sender.isGM){
    const card=game.messages?.get(p.card);
    if(!card||card.author?.id!==sender.id||card.flags?.dnd5e?.item?.id!==item.id||
       card.system?.spellLevel!=null&&Number(card.system.spellLevel)!==level){
      if(!await ask?.(item.name,"Confermi il lancio da parte di "+a.name+" al livello "+level+"?"))return false;
    }
  }
  if(kind===allure&&p.action==="cast")return marker(a,item,s,kind,level);
  if(!eligible(s,t,kind,level))return false;
  if(kind===link){
    if(!sender.isGM&&!t.actor.testUserPermission(sender,"OWNER")&&!await ask?.(item.name,"Confermi la sintonia volontaria di "+t.name+" con "+a.name+"?"))return false;
    return marker(a,item,t,kind,level);
  }
  if(kind===tidy){
    const choice=plans.runSync("party.spell-pick",{kind,label:p.label??null});
    if(!choice.valid)return false;
    return plans.run("party.tidy",{instant:choice.instant,active:tidyCount(a)},{
      "effect.apply":spec=>marker(a,item,t,kind,level,{label:p.label},spec)
    });
  }
  const aura=kind===allure&&effects(a,allure,a.uuid).find(e=>own(e).mfLila.level===level&&e.origin===item.uuid);
  if(kind===allure&&(!aura||!concentrating(a,item)))return false;
  if(!Number.isFinite(dc)||dc<=0)return false;
  if(plans.runSync("party.spell-consent",{kind,statuses:values(t.actor.statuses)})&&!sender.isGM&&!t.actor.testUserPermission(sender,"OWNER")&&!await ask?.(item.name,"Confermi che "+t.name+" è consenziente?"))return false;
  const input={dc,unconscious:!!t.actor.statuses?.has?.("unconscious")};
  const roll=args=>save(t,args.dc,args);
  if(kind===duty)return plans.run("party.loyalty",{...input,days:loyaltyDuration(level)},{
    "save.roll":roll,"effect.apply":spec=>marker(a,item,t,kind,level,{dc},spec)
  });
  return plans.run("party.allure",input,{
    "save.roll":roll,
    "state.current":()=>!!(active(aura)&&concentrating(a,item)),
    "effect.remove":async()=>{
      const old=effects(t.actor,"allurePenalty",a.uuid);
      if(old.length)await t.actor.deleteEmbeddedDocuments("ActiveEffect",old.map(e=>e.id));
    },
    "effect.apply":spec=>marker(a,item,t,"allurePenalty",level,{},spec),
    "reaction.available":()=>reactionReady(t.actor)&&!combat().hasUsedReaction?.(t.actor),
    "action.spend":async()=>{await combat().setReactionUsed(t.actor);},
    "message.send":async()=>{
      await ChatMessage.create({whisper:[...new Set([owner(t.actor),owner(a),game.user.id].filter(Boolean))],
        content:"<strong>"+escape(item.name)+" · "+escape(t.name)+"</strong><p>Reazione spesa. Attacca "+escape(s.name)+" con svantaggio se in portata, altrimenti avvicinati fino alla tua velocità. Risolvi sulla mappa.</p>"});
    }
  });
}
// Damage is confirmed by the workflow that actually committed the hit. Match
// the ally on the scene; a shared neutral disposition alone is not consent.
function relevantHit(attacker,e){
  const data=own(e).mfLila;
  if(!attacker||!active(e)||!data)return false;
  const self=attacker.actor.uuid===data.caster;
  const source=!self&&values(scene()?.tokens).find(t=>t.actor?.uuid===data.caster);
  return plans.runSync("party.hit-check",{kind:data.kind??null,self,ally:!!source?.disposition&&source.disposition===attacker.disposition});
}
async function afterHit(w){
  if(!w.actor||w.aborted||!w.damageList?.length)return;
  const token=doc(w.token)??currentSource(w.actor);
  for(const d of w.damageList){
    if(!d.applied||!(d.hpDamage>0||d.tempDamage>0))continue;
    const t=scene()?.tokens?.get(d.tokenId);
    if(!t?.actor||!values(t.actor.effects).some(e=>relevantHit(token,e)))continue;
    const ok=await request(w.actor,{action:"damaged",scene:t.parent.id,attacker:token.id,target:t.id,card:w.itemCardId});
    if(ok!==true)warn("Verifica il vincolo magico su "+t.name+".");
  }
}
async function afterHitGM(a,p,t,sender,ask){
  const token=scene().tokens.get(p.attacker);
  if(token?.actor?.uuid!==a.uuid||!t?.actor)return false;
  const affected=values(t.actor.effects).filter(e=>relevantHit(token,e));
  if(!affected.length)return true;
  if(!sender.isGM&&!t.actor.testUserPermission(sender,"OWNER")&&
    !await ask?.("Vincolo di Lila",token.name+" ha danneggiato "+t.name+" come alleato di Lila?"))return false;
  for(const e of affected){
    const {kind,dc}=own(e).mfLila;
    if(!await plans.run("party.break",{kind,dc:dc??null},{
      "save.roll":args=>save(t,args.dc),
      "effect.remove":async()=>{if(t.actor.effects.get(e.id)===e)await e.delete();}
    }))return false;
  }
  return true;
}
export async function receiveLila(a,p,sender,ask){
  if(!game.user?.isGM||!sender?.active||!a||a.pack||a.uuid!==p.actorUuid)return "gmBlocked";
  if(p.action==="queen")return queenReceipt(a,p,sender);
  if(!sender.isGM&&!a.testUserPermission?.(sender,"OWNER"))return "gmBlocked";
  const sc=scene();
  if(!sc||p.scene&&p.scene!==sc.id)return false;
  const t=sc.tokens.get(p.target),item=a.items.get(p.item);
  if(p.action==="damaged")return afterHitGM(a,p,t,sender,ask);
  if(p.action==="pedine"){
    const list=Array.isArray(p.targets)?p.targets.map(id=>sc.tokens.get(id)):[];
    if(!list.length||list.some(t=>!t||!canCommand(a,t)))return false;
    if(!sender.isGM&&list.some(t=>isLinked(a,t)&&!t.actor.testUserPermission(sender,"OWNER"))&&
      !await ask?.("Muovere le Pedine","Confermi la comunicazione di "+a.name+" con "+list.map(t=>t.name).join(", ")+"?"))return false;
    return extraTurns(a,list,feat(a,"Muovere le Pedine"),p.stamp);
  }
  if(p.action==="copy")return copyEffect(a,item,t,p.ids,sender,ask);
  if(p.action==="cast"||p.action==="pulse"&&spellKey(item)===allure){
    return withDocumentLock(a,"mfSpell",()=>spellGM(a,item,p,t,sender,ask));
  }
  return "gmBlocked";
}
async function pulse(a,item,level){
  const s=currentSource(a),stamp=turn();
  if(!s||!effects(a,allure,a.uuid).length)return;
  const valid=t=>eligible(s,t,allure,level);
  if(!values(scene()?.tokens).some(valid))return;
  const picks=await choose(item.name,"Entro "+allureRange(level)+" ft · scegli le creature da richiamare.",valid,999,true);
  for(const target of picks||[]){
    if(turn()!==stamp||!effects(a,allure,a.uuid).length)return;
    const ok=await request(a,{action:"pulse",scene:s.parent.id,item:item.id,target:target.id,level});
    if(ok!==true)warn(item.name+" · Verifica il TS di "+target.name+".");
  }
}
async function cast(w){
  const options=w.workflowOptions?.mfLilaCast;
  if(!options||w.aborted)return;
  const {actor:a,item}=w,level=Number(w.castData.castLevel),kind=spellKey(item);
  if(kind!==options.kind)return;
  const ok=await request(a,{action:"cast",...options,item:item.id,level,card:w.itemCardId});
  if(ok!==true){warn(item.name+" · Controlla l’effetto e il bersaglio.");return;}
  if(kind===allure)await pulse(a,item,level);
}
async function prepareSpell(activity,kind,config,dialog,message){
  const item=activity.item,a=item.actor,s=currentSource(a);
  if(!s||s.parent!==scene())return warn("Serve un token nella scena attiva.");
  const params={kind,scene:s.parent.id};
  const selection=plans.runSync("party.spell-pick",{kind});
  if(!selection.self){
    if(selection.choices.length){
      const choice=await decide({heading:item.name,entries:selection.choices.map(title=>({title})),accept:"Scegli"});
      if(!choice)return false;
      params.label=choice.title;
      if(!plans.runSync("party.spell-pick",{kind,label:choice.title}).instant&&tidyCount(a)>=selection.limit)return warn("Tre effetti attivi. Rimuovine uno prima di proseguire.");
    }
    const targets=await choose(item.name,selection.text,t=>eligible(s,t,kind));
    if(!targets?.length)return false;
    params.target=targets[0].id;
  }
  // Imported activities include empty effects and sometimes an automatic save.
  // Route the actual cast through dnd5e exactly once, resolving saves afterwards.
  const raw=item.toObject(),id=activity.id==="mf-action"?"KhzLilaSpells001":activity.id;
  raw.effects=[];
  raw.system.activities={[id]:{_id:id,type:"utility",consumption:{targets:[],spellSlot:true,scaling:{allowed:false}},
    activation:{override:false},effects:[],target:{override:true,prompt:false,affects:{type:"creature"},template:{units:"ft"}}}};
  if(selection.concentration){
    raw.system.properties=[...new Set([...(raw.system.properties??[]),"concentration"])];
    raw.system.duration={value:String(selection.seconds/60),units:"minute"};
  }
  if(selection.bonus)raw.system.activation={type:"bonus",value:1};
  const next=syntheticItem(raw,a).system.activities.get(id);
  if(!next)return warn("Impossibile preparare "+item.name+".");
  const opts={...config,khuzoeMFLila:true,midiOptions:{...config.midiOptions,targetsToUse:new Set([scene().tokens.get(params.target)??s]),
    workflowOptions:{...config.midiOptions?.workflowOptions,mfLilaCast:params}}};
  return (await next.use(opts,dialog,message))??false;
}
export async function useLila(activity,config={},dialog={},message={}){
  const item=activity?.item,a=item?.actor;
  if(!a?.isOwner||own(item).manualOnly||config.khuzoeManual||config.khuzoeMFLila||config.midiOptions?.workflowOptions?.mfLilaCast||
    config.midiOptions?.workflowOptions?.khuzoeInternalActivity)return;
  if(item.type==="weapon")return primulaMenu(activity);
  const kind=spellKey(item);
  if(kind)return prepareSpell(activity,kind,config,dialog,message);
  if(item.type!=="feat")return;
  if(named(item,"Duplicità"))return duplicateMenu(a,item);
  if(named(item,"Per la regina")){
    const list=await choose(item.name,"Scegli la creatura permanente in sintonia. Conferma senza bersagli per sciogliere il legame.",
      t=>plans.runSync("party.attune",{living:!!living(t),other:t.actor!==a,hidden:!!t.hidden,summoned:!!own(t.actor).campaignSummon,fey:fey(t.actor),elf:isElf(t)}),1,true);
    if(!list)return false;
    if(list.length)await a.setFlag(scope,"mfAttuned",list[0].actor.uuid);
    else await a.unsetFlag(scope,"mfAttuned");
    info(list.length?"Sintonia · "+list[0].name:"Sintonia rimossa.");
    return true;
  }
  if(named(item,"Muovere le Pedine")){
    const stamp=turn();
    if(!plans.runSync("party.command-ready",{turn:!!stamp,ownTurn:game.combat?.combatant?.actor?.uuid===a.uuid,
      bonusSpent:!!combat()?.hasUsedBonusAction?.(a)}))return warn("Serve un’azione bonus nel tuo turno.");
    const picks=await choose(item.name,"Conferma le creature con cui puoi comunicare entro 120 ft.",t=>canCommand(a,t),999);
    if(!picks?.length)return false;
    const ok=await request(a,{action:"pedine",scene:scene().id,stamp,targets:picks.map(t=>t.id)});
    return ok===true||warn("Concessione non riuscita. Controlla il turno e le creature.");
  }
}
export function transformed(a){
  const attrs=a?.system?.attributes;
  if(!attrs?.movement||a.type!=="character"||!feat(a,"Duplicità"))return;
  const m=attrs.movement,s=attrs.senses;
  plans.runSync("party.transformation",{walk:Number.isFinite(m.walk)?m.walk:null,metric:s?.units==="m"},{
    "speed.minimum":({type,value})=>{if(Number.isFinite(value)&&!(m[type]>=value))m[type]=value;},
    "sense.minimum":({type,value})=>{if(s?.ranges&&!(s.ranges[type]>=value))s.ranges[type]=value;}
  });
}
async function onTurn(c){
  const a=c?.combatant?.actor,stamp=turn();
  if(!a||!stamp||owner(a)!==game.user.id||auraTurns.get(a)===stamp)return;
  const aura=effects(a,allure,a.uuid)[0];
  if(!aura)return;
  const {item,level}=own(aura).mfLila;
  auraTurns.set(a,stamp);
  if(a.items.get(item))await pulse(a,a.items.get(item),level);
}
export function registerLila(){
  registerPrimula();
  listen("midi-qol.preAttackRollConfig",attachFeyStrike);
  listen("dnd5e.preRollDamageV2",extraFeyDamage);
  listen("midi-qol.preItemRoll",w=>{
    if(w.item?.type==="spell"&&own(w.actor).mfDuplicate&&feat(w.actor,"Duplicità"))changed.set(w,new Set(values(w.actor.effects).map(e=>e.id)));
  });
  listen("midi-qol.RollComplete",resolveLila);
  listen("midi-qol.postCleanup",resolveLila);
  listen("midi-qol.RollComplete",restoreFey);
  listen("midi-qol.RollComplete",cast);
  listen("midi-qol.RollComplete",afterHit);
  listen("midi-qol.RollComplete",duplicate);
  listen("combatTurnChange",c=>onTurn(c).catch(e=>warn(e.message)));
  listen("dnd5e.restCompleted",(a,result)=>{
    if(a?.isOwner&&result?.longRest&&own(a).mfPedineSpent)return a.unsetFlag(scope,"mfPedineSpent");
  });
  if(globalThis.libWrapper?.register&&globalThis.CONFIG?.Actor?.documentClass?.prototype?.prepareDerivedData){
    libWrapper.register(scope,"CONFIG.Actor.documentClass.prototype.prepareDerivedData",function(wrapped,...args){
      const out=wrapped(...args);
      transformed(this);
      return out;
    },"WRAPPER");
  }
}
