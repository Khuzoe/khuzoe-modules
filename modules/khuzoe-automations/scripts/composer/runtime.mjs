import {VERSION,CATALOG,attackOptions,onTurn,stats,PATH,actions,validatePlan,expression,amount,charge,amountUsed,timed,zone,motion,staged,saveParts,transforms,elements,emptyPlan} from "./khuzoe-rules.mjs";
import {scope,values,toolkit,actorToken,gm} from "../runtime/provider.mjs";
import {nativeCombat,combat,listen} from "../runtime/combat-provider.mjs";
import {serialize,uniqueActors} from "../runtime/combat-core.mjs";
import {khuzoeLog} from "../diagnostics.mjs";

import {turnId,stageHistory,beginTurn,hasPending,interrupted,damageKinds,installHistory} from "./memory.mjs";
import {advanceStage,abilityIcon} from "./progression.mjs";
import {installFailures} from "./failures.mjs";
import {decide} from "../runtime/decision.mjs";
import {installAreas,displace} from "./areas.mjs";
const compiled=new WeakMap(),indexes=new WeakMap(),completed=new WeakSet();
const warn=error=>khuzoeLog.warn("Automazione · "+error.message);
const read=item=>item?.flags?.[scope]?.composition;
const activityId=a=>a?.id??a?._id;
// D&D5e prepares a fresh Item clone for each use. Serialize on the owned
// document and re-read its counter after the previous hit has finished.
export const motionRule=(item,index)=>Number.isInteger(index)?rules(item).find(r=>r.index===index&&motion(r)):undefined;
export function progressRule(item,index){
  if(!Number.isInteger(index))return;
  const r=rules(item)[index];
  if(r&&staged(r)&&r.activity&&item.system?.activities?.get?.(r.activity)?.type==="save")return r;
}
const owned=item=>item.actor?.items?.get?.(item.id)??item;
const chargesOf=item=>Math.min(999,Math.max(0,Math.trunc(Number(item?.flags?.[scope]?.charges)||0)));
const indexKey="transformation";
const has=(o,k)=>typeof k==="string"&&Object.hasOwn(o,k);
export function compile(plan){
  validatePlan(plan);
  return plan.rules.map((r,index)=>({...r,index,tokens:amountUsed(r)?expression(r.amount):null}));
}
function rules(item){
  const plan=read(item);
  if(!plan?.rules?.length)return [];
  let result=compiled.get(item);
  if(result?.plan!==plan){
    try{result={plan,list:compile(plan)};}catch(error){warn(error);result={plan,list:[]};}
    compiled.set(item,result);
  }
  return result.list;
}
export function invalidate(doc){
  compiled.delete(doc);
  const a=doc?.actor??doc?.parent??doc;
  if(a)indexes.delete(a);
  if(doc)indexes.delete(doc);
}
function indexed(actor){
  let index=indexes.get(actor);
  if(!index){
    const effects=values(actor.effects).filter(e=>e.flags?.[scope]?.[indexKey]);
    const passive=[],turns=new Map(),wards=[],defenses=[],areas=[],watched=new Set();
    for(const item of values(actor.items)){
      if(!read(item)?.rules?.length)continue;
      for(const rule of rules(item)){
        if(zone(rule)){areas.push({item,rule});continue;}
        if(onTurn(rule)){
          if(rule.action==="regenerate"){
            if(rule.kind==="vampire"){watched.add("radiant");watched.add("holyWater");}
            else watched.add(rule.kind);
          }
          if(!turns.has(item))turns.set(item,[]);
          turns.get(item).push(rule);
        }else if(rule.action==="magicWard")wards.push(item);
        else if(rule.action==="legendary")defenses.push(item);
        else if(rule.event==="incoming")passive.push({item,rule});
      }
    }
    index={effects,passive,turns,wards,defenses,areas,watched};indexes.set(actor,index);
  }
  return index;
}
const equipped=item=>item.system?.equipped!==false&&!(item.system?.attunement==="required"&&!item.system?.attuned)&&!item.areEffectsSuppressed;
export const legendary=a=>a&&indexed(a).defenses.find(equipped);
export const areasOf=a=>a?indexed(a).areas.filter(x=>equipped(x.item)):[];
export function magicWard(actor,w){
  if(!actor||!(w.item?.type==="spell"||w.activity?.type==="cast"||w.item?.system?.properties?.has?.("mgc")||w.activity?.magical===true))return false;
  return indexed(actor).wards.some(equipped);
}
function activeTransforms(actor){
  const index=indexed(actor);
  if(!index.effects.length&&!index.passive.length)return;
  const result=[];
  // Temporary effects have priority over equipment. Never convert the result twice.
  for(const e of index.effects){
    if(e.disabled||e.isSuppressed||e.duration?.expired||e.transfer)continue;
    const t=e.flags[scope][indexKey];
    if(t&&has(transforms,t.action)&&(["reduce","weaken","blockHeal"].includes(t.action)||has(elements,t.kind)))result.push(t);
  }
  for(const {item,rule} of index.passive){
    if(!equipped(item))continue;
    result.push(rule);
  }
  return result;
}
export function transform(parts,list){
  if(!list?.length)return;
  for(const p of parts){
    const healing=p.type==="healing";
    if(healing&&p.value>0&&list.some(r=>r.action==="blockHeal")){p.value=0;continue;}
    if(!(p.value>0)||(!healing&&!has(elements,p.type)&&p.type!=="none"))continue;
    for(const r of list){
      if(r.action==="invert")p.type=healing?r.kind:"healing";
      else if(healing&&r.action==="corrupt")p.type=r.kind;
      else if(!healing&&r.action==="absorb"&&p.type===r.kind)p.type="healing";
      else if(!healing&&r.action==="convert")p.type=r.kind;
      else if(healing?r.action==="weaken":r.action==="reduce")p.value=Math.floor(p.value/2);
      else continue;
      if(p.type==="healing"&&list.some(t=>t.action==="blockHeal"))p.value=0;
      break;
    }
  }
}
export function calculate(actor,parts,options={}){
  // Exclude bookkeeping, hit dice previews and already calculated scalar amounts.
  if(!actor||!Array.isArray(parts)||options.ignore===true||options.invertHealing===false||options.only)return;
  transform(parts,activeTransforms(actor));
}
// Pair native D&D5e calculations with their own write only. Previews never
// create memory. Khuzoe's receipt writer uses the authenticated path instead.
const nativeDetails=new WeakMap();
export function noteCalculation(actor,parts,options){
  if(!actor||!options||typeof options!=="object")return;
  nativeDetails.delete(options);
  if(!indexed(actor).watched.size&&!parts?.some?.(p=>p.type==="healing"))return;
  nativeDetails.set(options,{actor,parts,item:options.item??options.originatingMessage?.item??options.origin?.item});
}
export function ownReceipt(options){nativeDetails.delete(options);}
export function nativeHistory(actor,n,patch,options){
  const prior=nativeDetails.get(options);
  nativeDetails.delete(options);
  const hp=actor?.system?.attributes?.hp;
  if(!hp||!patch)return;
  if(n<0&&patch["system.attributes.hp.value"]>hp.value&&activeTransforms(actor)?.some(r=>r.action==="blockHeal"))
    patch["system.attributes.hp.value"]=hp.value;
  if(!prior||prior.actor!==actor)return;
  const entry={hpDamage:hp.value-(patch["system.attributes.hp.value"]??hp.value),
    tempDamage:(hp.temp??0)-(patch["system.attributes.hp.temp"]??hp.temp??0),damageDetail:prior.parts};
  const item=prior.item;
  const activity=options.activity?.id??options.originatingMessage?.flags?.dnd5e?.activity?.id;
  const facts=historyFacts(actor,item,activity,entry);
  if(facts)Object.assign(patch,stageHistory(actor,hp,patch,facts,game.user.id).patch);
}
const changesFor=r=>{
  const change=(key,value,type="add")=>({key,value,type,priority:20});
  if(r.action==="adjust"){
    const keys={ac:["system.attributes.ac.bonus"],walk:["system.attributes.movement.walk"],save:["system.bonuses.abilities.save"],
      attack:["mwak","rwak","msak","rsak"].map(k=>"system.bonuses."+k+".attack")};
    return keys[r.kind].map(key=>change(key,r.amount));
  }
  if(r.action==="resist"||r.action==="immune")return [change("system.traits."+(r.action==="resist"?"dr":"di")+".value",r.kind)];
  if(r.action==="tick")return [change("flags."+scope+".OverTime","turn=start,damageRoll="+r.amount+",damageType="+r.kind,"custom")];
  if(["saveEnd","curse"].includes(r.action)){
    const [ability,dc]=saveParts(r.amount);
    return [change("flags."+scope+".OverTime","turn=end,saveAbility="+ability+",saveDC="+dc+",saveCount=1-","custom")];
  }
  return [];
};
export function effectFor(item,index,statusEffects=[]){
  if(!Number.isInteger(index)||index<0||index>=12)return;
  const r=rules(item)[index];
  if(!r||!timed(r)||!item.uuid)return;
  const antiheal=r.action==="curse"||r.action==="saveEnd"&&r.kind==="blockedHealing";
  const condition=!antiheal&&["condition","saveEnd"].includes(r.action);
  const status=condition?values(statusEffects).find(s=>s.id===r.kind):null;
  if(condition&&!status)return;
  const flags={ruleIndex:index,lifetime:{remove:true,stack:"origin"}};
  if(has(transforms,r.action))flags[indexKey]={action:r.action,kind:r.kind};
  if(r.action==="curse")flags.failure={kind:r.kind,dice:saveParts(r.amount)[2]};
  if(antiheal)flags[indexKey]={action:"blockHeal",kind:""};
  const label=flags.failure?"Putrefazione · "+flags.failure.dice+" · "+elements[r.kind]:antiheal?"Recupero PF impedito · TS":status?(globalThis.game?.i18n?.localize?.(status.name)??r.kind):actions[r.action]+(r.kind?" · "+(stats[r.kind]??elements[r.kind]??r.kind):"");
  return {name:item.name+" · "+label,img:r.action==="condition"&&status?.img?status.img:abilityIcon(item,status),type:"base",
    origin:item.uuid,transfer:false,disabled:false,showIcon:2,statuses:status?[r.kind]:[],
    duration:{value:r.rounds,units:"rounds",expiry:"turnEnd"},
    system:{changes:[...structuredClone(status?.system?.changes??status?.changes??[]),...changesFor(r)]},flags:{[scope]:flags}};
}
function hpOf(a){
  const hp=a?.system?.attributes?.hp??{};
  return {hp:Number(hp.value??0),max:Number(hp.effectiveMax??hp.max??0)};
}
function contexts(w){
  const byId=new Map();
  for(const d of values(w.damageList)){
    if(d.applied!==true||d.isHit===false)continue;
    byId.set(d.actorUuid??d.actorId,d);
  }
  return uniqueActors(values(w.targets)).map(t=>{
    const a=t.actor,d=byId.get(a.uuid)??byId.get(a.id);
    // Temporary HP granted on the same receipt must not hide a real loss of HP.
    const damage=Number(d?.tempDamage)<0?Math.max(0,Number(d?.hpDamage??0)):Math.max(0,Number(d?.appliedDamage??0));
    const healing=Math.max(0,-Number(d?.hpDamage??0));
    const hit=w.activity?.type==="attack"&&w.hitTargets?.has(t);
    return {t,a,damage,healing,hit,critical:hit&&w.isCritical,failedSave:w.failedSaves?.has(t),
      saved:w.saves?.has(t),miss:!!(w.activity?.type==="attack"&&w.attackRoll&&!hit),
      types:damage?values(d?.damageDetail).filter(x=>x.value>0&&has(elements,x.type)).map(x=>x.type):[]};
  });
}
function matches(r,c,stacks){
  if(!onTurn(r)&&!zone(r)&&r.event!=="use"&&!c[r.event==="heal"?"healing":r.event])return false;
  switch(r.when){
    case "ally":case "enemy":return true; // Selected by the spatial index.
    case "element":return c.types.includes(r.compare);
    case "below":{const {hp,max}=hpOf(c.a);return max>0&&100*hp<max*Number(r.compare);}
    case "alive":return hpOf(c.a).hp>0;
    case "wounded":{const {hp,max}=hpOf(c.a);return hp>0&&hp<max;}
    case "without":return !c.a?.statuses?.has?.(r.compare);
    case "status":return !!c.a?.statuses?.has?.(r.compare);
    case "critical":return c.critical;
    case "stacks":return stacks>=Number(r.compare);
    default:return true;
  }
}
// The same evaluator is used by the local writer and by the GM. Incoming
// details can identify a compendium rule but cannot supply healing amounts.
export function historyFacts(a,item,activity,entry,follow=false,internal=false){
  if(entry.hpDamage>0||entry.tempDamage>0){
    const types=damageKinds(item,entry.damageDetail,indexed(a).watched);
    if(types.length)return {types};
  }
  if(!(entry.hpDamage<0)||internal||!read(item)?.rules?.length)return;
  const echo=rules(item).filter(r=>r.action==="echo"&&(r.activity?r.activity===activity:!follow)&&
    matches(r,{a,healing:-entry.hpDamage,types:[]},chargesOf(item)));
  if(echo.length)return {echo,itemUuid:item.uuid,activity,follow};
}
function variables(w,list,recipient,stacks){
  const {hp,max}=hpOf(recipient);
  const ctx={stacks,level:Number(w.spellLevel??w.item.system?.level??0),prof:Number(w.actor.system?.attributes?.prof??0),
    damage:list.reduce((s,c)=>s+c.damage,0),healing:list.reduce((s,c)=>s+c.healing,0),missing:Math.max(0,max-hp)};
  for(const k of ["str","dex","con","int","wis","cha"])ctx[k]=Number(w.actor.system?.abilities?.[k]?.mod??0);
  return ctx;
}
function services(w){
  return {
    choose:(r,t)=>decide({heading:w.item.name,text:actions[r.action]+" · "+(t.name??t.actor.name)+"?",accept:"Usa"}),
    roll:async formula=>{
      const roll=await new Roll(formula).evaluate();
      await roll.toMessage({speaker:ChatMessage.getSpeaker({actor:w.actor}),flavor:foundry.utils.escapeHTML(w.item.name)});
      return roll.total;
    },
    apply:async (t,type,n)=>{
      const result=await combat().applyTokenDamage([{type,value:n,properties:new Set()}],n,new Set([t]),w.item,new Set(),{forceApply:true,...(type==="healing"&&w.activity?{initialHeal:{activity:activityId(w.activity),follow:!!w.workflowOptions?.khuzoeFollowUp}}:{})});
      if(!result?.length)throw Error("Verifica i PF di "+(t.name??t.actor.name));
    },
    progress:async(t,r)=>{
      const item=owned(w.item),useId=w.workflowOptions?.khuzoeFollowUpOrigin||w.id;
      if(!progressRule(item,r.index))throw Error("Verifica il tiro salvezza collegato alla trasformazione");
      if(game.user.isGM||!gm()&&t.actor.isOwner)return advanceStage(t.actor,item,r,useId);
      const {remote}=await import("../runtime/combat-bridge.mjs");
      const result=await remote.executeAsGM("progressCondition",{actorUuid:t.actor.uuid,itemUuid:item.uuid,index:r.index,useId});
      if(typeof result!=="boolean")throw Error("Trasformazione da verificare");
      return result;
    },
    move:async(t,r)=>{
      const source=w.token??actorToken(w.actor);
      if(!source)return;
      if(t.actor?.isOwner&&((t.document??t).isOwner!==false))return displace(source,t,r);
      const {remote}=await import("../runtime/combat-bridge.mjs");
      const result=await remote.executeAsGM("displace",{actorUuid:t.actor.uuid,itemUuid:w.item.uuid,index:r.index,
        sourceUuid:(source.document??source).uuid,targetUuid:(t.document??t).uuid});
      if(result==="gmBlocked")throw Error("Spostamento da verificare");
      return result;
    },
    effect:async(t,r)=>{
      const data=effectFor(w.item,r.index,CONFIG.statusEffects);
      if(!data)throw Error("Condizione non disponibile nel sistema");
      const [effect]=await toolkit().utils.effectUtils.createEffects(t.actor,[data]);
      if(effect&&w.concentration)await combat().addConcentrationDependent(w.actor,effect,w.item);
    },
    strike:async(t,ref)=>{
      const [itemId,id]=ref.split(":");
      const source=w.actor.items?.get(itemId),attack=source?.system?.activities?.get(id);
      if(!attack||itemId===w.item.id||!Object.hasOwn(attackOptions([source]),ref))
        throw Error("Attacco collegato assente sulla scheda");
      const flow=await combat().completeActivityUse(attack,{
        midiOptions:{targetsToUse:new Set([t]),fastForward:true,
          workflowOptions:{khuzoeSequence:true,autoRollAttack:true,autoRollDamage:"onHit"}}
      },{configure:false});
      return !!flow&&!flow.aborted;
    },
    store:n=>owned(w.item).setFlag(scope,"charges",n),
    report:warn
  };
}
async function resolveRules(w,list,ops){
  const targets=contexts(w);
  const self=w.token?.actor?w.token:actorToken(w.actor)??{actor:w.actor};
  if(!targets.length)targets.push({a:w.actor,damage:0,healing:0,types:[]});
  const initial=chargesOf(owned(w.item));
  let stacks=initial,cursor=0,stopAttacks=false;
  for(const r of list){
    if(w.aborted)break;
    if(r.action==="echo")continue; // Scheduled atomically with the initial HP update.
    if(r.action==="regenerate"&&(!matches({event:"start",when:"wounded"},{a:w.actor},0)||
      interrupted(r,self,w.recent??new Set())))continue;
    const stamp=r.once?turnId():"", source=stamp?owned(w.item):null;
    const key="r"+r.index;
    if(stamp&&source.flags?.[scope]?.turnLimits?.[key]===stamp)continue;
    const found=targets.filter(c=>matches(r,c,stacks));
    if(!found.length)continue;
    if(r.action==="strike"){
      if(w.workflowOptions?.khuzoeSequence||stopAttacks)continue;
      const pool=found.filter(c=>c.t);
      if(!pool.length)continue;
      try{
        for(let i=0;i<Number(r.amount)&&!w.aborted;i++){
          if(await ops.strike(pool[cursor++%pool.length].t,r.kind)===false){stopAttacks=true;break;}
        }
      }catch(error){ops.report(error);}
      continue;
    }
    const recipients=r.target==="self"?[[self,found]]:found.filter(c=>c.t).map(c=>[c.t,[c]]);
    for(const [t,hits] of stamp?recipients.slice(0,1):recipients){
      try{
        if(r.ask&&!await ops.choose(r,t))continue;
        if(w.aborted)break;
        const mark=()=>source?.setFlag?.(scope,"turnLimits."+key,stamp);
        if(motion(r)){if(await ops.move(t,r)!==false&&stamp)await mark();continue;}
        if(staged(r)){
          const linked=Object.values(w.item.flags?.[scope]?.followUps??{}).includes(r.activity);
          if(!linked||w.workflowOptions?.khuzoeFollowUp)await ops.progress(t,r);
          continue;
        }
        if(timed(r)){await ops.effect(t,r);if(stamp)await mark();continue;}
        const n=r.tokens?await amount(r.tokens,variables(w,hits,t.actor,stacks),ops.roll):0;
        if(charge(r)){
          stacks=r.action==="add"?Math.min(r.cap,stacks+n):r.action==="reset"?0:Math.max(0,stacks-n);
        }else if(n)await ops.apply(t,r.action==="damage"?r.kind:["heal","regenerate"].includes(r.action)?"healing":"temphp",n);
        if(stamp&&(charge(r)||n))await mark();
      }catch(error){ops.report(error);}
    }
  }
  if(stacks!==initial)await ops.store(stacks);
}
export function turnRules(t,phase,ops,c=globalThis.game?.combat,state=c?.current){
  if(!t?.actor||!["start","end"].includes(phase))return;
  const {turns}=indexed(t.actor);
  const pending=phase==="start"&&hasPending(t.actor);
  if(!turns.size&&!pending)return;
  return (async()=>{
    const recent=pending?await beginTurn(t,c,state):{types:new Set(),delayed:[]};
    for(const n of recent.delayed){
      try{
        if(ops)await ops.apply(t,"healing",n);
        else{
          const result=await combat().applyTokenDamage([{type:"healing",value:n,properties:new Set()}],n,new Set([t]));
          if(!result?.[0]?.applied)throw Error("Cura differita da verificare · "+t.actor.name+" · "+n+" PF");
        }
      }catch(error){(ops?.report??warn)(error);}
    }
    for(const [item,all] of turns){
      if(!equipped(item))continue;
      const list=all.filter(r=>r.event===phase);
      if(!list.length)continue;
      const w={actor:t.actor,item,token:t,targets:[t],damageList:[],recent:recent.types};
      const io=ops??services(w);
      try{
        await serialize("composition:"+item.uuid,()=>resolveRules(w,list,io));
      }catch(error){io.report(error);}
    }
  })();
}
export function complete(w,ops){
  if(!w?.item||w.aborted||w.workflowOptions?.khuzoeInternalActivity||completed.has(w)||
    (w.userId&&w.userId!==globalThis.game?.user?.id))return;
  const id=activityId(w.activity),cfg=w.item.flags?.[scope];
  const next=w.workflowOptions?.khuzoeFollowUp?undefined:cfg?.followUps?.[id];
  if(!next&&!cfg?.composition?.rules?.length)return;
  const list=rules(owned(w.item)).filter(r=>!onTurn(r)&&!zone(r)&&r.action!=="echo"&&r.event!=="incoming"&&(r.activity?r.activity===id:!w.workflowOptions?.khuzoeFollowUp));
  if(!list.length&&!next)return;
  completed.add(w);
  const io=ops??services(w);
  const run=async()=>{
    if(list.length){
      const resolve=()=>resolveRules(w,list,io);
      if(list.some(r=>r.once||charge(r)||r.when==="stacks"||r.amount.toLowerCase().includes("@stacks")))
        await serialize("composition:"+w.item.uuid,resolve);
      else await resolve();
    }
    if(w.aborted||!next||w.activity.type!=="attack"||!w.hitTargets?.size)return;
    const activity=w.item.system.activities?.get?.(next);
    if(!activity||!["save","damage"].includes(activity.type)||activityId(activity)===id)return;
    const targets=uniqueActors(values(w.hitTargets));
    if(targets.length)await combat().completeActivityUse(activity,{
      consume:{resources:false,spellSlot:false},concentration:{begin:false,end:null},midiOptions:{targetsToUse:new Set(targets),
      fastForward:true,workflowOptions:{autoRollDamage:"always",khuzoeFollowUp:true,khuzoeFollowUpOrigin:w.id,khuzoeSequence:!!w.workflowOptions?.khuzoeSequence}}
    },{configure:false});
  };
  return run();
}
let installed=false;
export function installComposition(){
  const module=game.modules?.get?.(scope);
  if(!module||installed)return;
  installed=true;
  const native=nativeCombat()&&!game.modules.get("midi-qol")?.active;
  (module.api??={}).composition=Object.freeze({version:VERSION,native,catalog:CATALOG,validate:validatePlan,describeItem:item=>read(item)??emptyPlan()});
  if(!native)return;
  for(const type of ["Item","ActiveEffect"])for(const prefix of ["create","update","delete"])Hooks.on(prefix+type,invalidate);
  Hooks.on("updateActor",(actor,changes)=>{
    if(changes?.effects||changes?.items)invalidate(actor);
  });
  installHistory();installFailures(legendary);
  installAreas({areasOf,effectFor,invalidate,fire:async(item,rule,source,target)=>{
    const w={actor:item.actor,item,token:source,targets:[target],damageList:[]};
    await resolveRules(w,[rule],services(w));
  }});
  Hooks.on("dnd5e.preCalculateDamage",calculate);
  Hooks.on("dnd5e.calculateDamage",noteCalculation);
  Hooks.on("dnd5e.preApplyDamage",nativeHistory);
  listen("midi-qol.RollComplete",async w=>{try{await complete(w);}catch(error){warn(error);}});
  Hooks.on("getHeaderControlsApplicationV2",(app,controls)=>{
    const item=app.document??app.item;
    if(item?.documentName!=="Item"||!item.isOwner||item.pack||!Array.isArray(controls)||controls.some(c=>c.action==="khuzoeRules"))return;
    controls.unshift({action:"khuzoeRules",label:"Automazioni Khuzoe",icon:"fa-solid fa-wand-magic-sparkles",visible:true,
      onClick:async()=>{
        try{
          const {openEditor}=await import("./khuzoe-editor.mjs");
          let original=structuredClone(read(item)??emptyPlan());
          const activities=()=>Object.fromEntries(values(item.system.activities).map(a=>[activityId(a),a.name||a.type]));
          const attacks=()=>attackOptions(values(item.actor?.items),item.id);
          openEditor({name:item.name,activities:activities(),activityTypes:Object.fromEntries(values(item.system.activities).map(a=>[activityId(a),a.type])),attacks:attacks(),plan:original,charges:chargesOf(item),save:async plan=>{
            if(JSON.stringify(read(item)??emptyPlan())!==JSON.stringify(original))throw Error("Elemento modificato altrove. Riapri l’editor.");
            validatePlan(plan,activities(),{attacks:attacks()});
            const changes={[PATH]:plan};
            if(!plan.rules.some(charge))changes["flags."+scope+".charges"]=0;
            if(!await item.update(changes))throw Error("Salvataggio annullato");
            const saved=read(item);
            if(saved?.version!==plan.version||saved.rules?.length!==plan.rules.length||
                plan.rules.some((row,i)=>Object.keys(row).some(k=>row[k]!==saved.rules[i]?.[k])))
              throw Error("Le regole salvate sono diverse. Riapri l’editor.");
            original=structuredClone(saved);
          }});
        }catch(error){warn(error);}
      }});
  });
}
