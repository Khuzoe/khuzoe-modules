// An approved manifest is data. The live client owns identity, targets, dice,
// permissions and receipts. Neither trial answers nor document patches are ports.
import {compileBinding,sequenceAttack,consumes} from "../blocks/binding.mjs";
import {withDocumentLock} from "../operation-locks.mjs";
import {pickSceneTargets} from "./scene-targets.mjs";
import {canMoveDirectly} from "./forced-motion.mjs";
import {displace} from "../composer/areas.mjs";
import {createStreakCounter} from "../blocks/streak.mjs";
import {effectChanges} from "../engine/effect-adapter.mjs";
import {activeTalents} from "../engine/talent-passives.mjs";
import {synthetic,followupOptions} from "../engine/bindings.mjs";
import {runSyntheticActivityData} from "../activity-compat.mjs";
import {rollTargetSavingThrow} from "../target-saves.mjs";
import {elements,statuses,abilities} from "../composer/khuzoe-rules.mjs";
import {actorToken,doc,escape,primary,scope,toolkit,values} from "./provider.mjs";
import {combat,listen,nativeCombat} from "./combat-provider.mjs";
import {uniqueActors} from "./combat-core.mjs";
import {khuzoeLog} from "../diagnostics.mjs";

const check=(ok,message)=>{if(!ok)throw Error(message);};
const allowed=(list,key)=>typeof key==="string"&&Object.hasOwn(list,key);
function integer(value,min,max){
  check(Number.isSafeInteger(value)&&value>=min&&value<=max,"Numero fuori intervallo.");
  return value;
}
function text(value){
  check(typeof value==="string"&&value.length<=240&&!/[<>{}\[\]\u0000-\u001f]/u.test(value),"Etichetta non valida.");
  return value.trim();
}
const sign=n=>n>0?"+"+n:n<0?String(n):"";
const faces=[4,6,8,10,12,20,100];
function dice(n,d,critical=false,minimum=null){
  check(faces.includes(d)&&typeof critical==="boolean","Dado non valido.");
  const count=integer(integer(n,1,100)*(critical?2:1),1,100);
  return count+"d"+d+(minimum==null?"":"min"+integer(minimum,1,d));
}
// Reconstruct a numeric expression. Never pass an input string to Foundry.
function formula(a){
  const bonus=integer(a.bonus??0,-1000,1000);
  if(a.formula!==undefined){
    check(typeof a.formula==="string"&&a.formula.length<=80,"Formula non valida.");
    const m=/^(\d{1,4})(?:d(4|6|8|10|12|20|100))?([+-]\d{1,4})?$/i.exec(a.formula.replace(/\s+/g,""));
    check(m,"Formula non disponibile. Usa un dado o un valore numerico.");
    const base=m[2]?dice(+m[1],+m[2]):String(+m[1]);
    return base+sign(integer(Number(m[3]??0)+bonus,-9999,9999));
  }
  if(a.number===0)return String(bonus);
  return dice(a.count??a.number,a.sides??a.faces,a.critical,a.minimum)+sign(bonus);
}
function changes(rows){
  check(Array.isArray(rows)&&rows.length<=20,"Modifiche effetto non valide.");
  return rows.map(row=>{
    check(Array.isArray(row),"Modifica non valida.");
    const [key,x,y]=row;
    if(key==="trait"){
      check(row.length===3&&["di","dr"].includes(x)&&allowed(elements,y),"Resistenza non valida.");
      return [key,x,y];
    }
    const save=key==="saveBonus";
    check(save?row.length===3&&allowed(abilities,x):row.length===2&&
      ["attacks","allSaves","allChecks","ac","speed","weaponHit","weaponDamage","meleeDamage"].includes(key),
      "Bonus non supportato.");
    const value=save?y:x;
    const limit=key==="speed"?300:100;
    let n;
    if(typeof value==="string"&&key!=="speed"&&/^-?[1-9]\d?d(?:4|6|8|10|12|20)(?:[+-]\d{1,2})?$/i.test(value))
      n=(value.startsWith("-")?"-":"")+formula({formula:value.replace(/^-/,"")});
    else {
      check(typeof value==="number"||typeof value==="string"&&/^[+-]?\d{1,3}$/.test(value),"Bonus non valido.");
      n=integer(Number(value),-limit,limit);
    }
    return save?[key,x,n]:[key,n];
  });
}
function expiry(raw){
  const list=[raw].flat().filter(v=>v!=null);
  check(list.length<=1&&list.every(v=>v==="turnStart"||v==="turnEnd"),"Scadenza non valida.");
  return list[0]??null;
}
function condition(id){
  check(allowed(statuses,id),"Condizione non supportata.");
  const status=values(CONFIG.statusEffects).find(s=>s.id===id);
  check(status,"Condizione non disponibile in questo mondo.");
  return status;
}
const isSelf=id=>["caster","self"].includes(id);
function one(ctx,id="target"){
  if(isSelf(id))return ctx.self;
  check(id==="target"||id==="first","Destinatario non valido.");
  check(ctx.targets.length&&(id==="first"||ctx.targets.length===1),"Serve un solo bersaglio per questa capacità.");
  return ctx.targets[0];
}
function group(ctx,spec){
  if(!spec)return [one(ctx)];
  check(["self","targets"].includes(spec.selection)&&spec.distinct!==false&&
    (spec.ifEmpty==null||["none","self"].includes(spec.ifEmpty)),"Gruppo non valido.");
  return spec.selection==="self"||!ctx.targets.length&&spec.ifEmpty==="self"?[ctx.self]:ctx.targets;
}
const dist=ctx=>toolkit().utils.tokenUtils.getDistance(doc(ctx.self),doc(one(ctx)));
function vitalType(type){
  check(["healing","temporary","temphp"].includes(type),"Tipo di recupero PF non supportato.");
  return type==="temporary"?"temphp":type;
}
async function apply(ctx,t,type,amount,magic=false){
  check(typeof magic==="boolean"&&(allowed(elements,type)||["healing","temphp"].includes(type)),"Tipo di danno non supportato.");
  if(!integer(amount,0,10000))return true;
  ctx.guard();
  const properties=new Set(magic||ctx.item.type==="spell"||ctx.item.system?.properties?.has?.("mgc")?["mgc"]:[]);
  const result=await combat().applyTokenDamage([{type,value:amount,properties}],amount,new Set([t]),ctx.item,new Set(),{forceApply:true});
  check(result?.some(d=>d.applied===true&&d.actorUuid===t.actor.uuid),"Modifica dei punti ferita non confermata.");
  return true;
}
async function roll(ctx,a){
  const expr=formula(a);
  const title=a.label?text(a.label):ctx.item.name;
  ctx.guard();
  const rolled=await new Roll(expr).evaluate();
  await rolled.toMessage({speaker:ChatMessage.getSpeaker({actor:ctx.actor,token:doc(ctx.self)}),flavor:escape(title)});
  return integer(rolled.total,-1000,10000);
}
async function save(ctx,target,ability,dc,magic,disadvantage=false){
  check(allowed(abilities,ability)&&typeof magic==="boolean"&&typeof disadvantage==="boolean","Tiro salvezza non valido.");
  ctx.guard();
  const result=await rollTargetSavingThrow(target,ability,integer(dc,1,40),{isMagicSave:magic,saveItemUuid:ctx.item.uuid,disadvantage});
  check(typeof result?.success==="boolean","Tiro salvezza non completato.");
  return result.success;
}
async function focus(ctx,seconds){
  const {actor,item,activity}=ctx;
  const current=toolkit().utils.effectUtils.getConcentrationEffect(actor,item);
  if(current)return {current};
  check(activity&&actor.beginConcentrating,"Per iniziare la concentrazione serve un’attività.");
  const active=()=>values(actor.concentration?.effects).filter(e=>!e.disabled&&!e.duration?.expired);
  const limit=actor.system?.attributes?.concentration?.limit??1;
  check(limit>0&&active().length<=limit,"Controlla le concentrazioni attive.");
  let replace;
  if(active().length===limit){
    replace=await toolkit().utils.dialogUtils.buttonDialog(item.name,"Quale concentrazione vuoi terminare?",
      active().map(e=>[e.name,e]));
    if(!replace)return null;
    check(active().length===limit&&active().includes(replace),"La concentrazione è cambiata.");
  }
  ctx.guard();
  // An ordinary attack has no concentration flag and must not ask for it
  // on every use. D&D5e checks the prepared duration on beginConcentrating.
  // Use only an in-memory copy, after the program has requested the effect.
  let source=activity;
  if(!activity.duration?.concentration){
    source=await activity.clone({duration:{override:true,concentration:true,units:"second",value:String(seconds)}});
    source.prepareData();
    source.prepareFinalData();
  }
  check(source.item?.isEmbedded&&source.duration?.concentration,"Concentrazione non disponibile.");
  const started=await actor.beginConcentrating(source,{duration:{value:seconds,units:"seconds"}});
  check(started?.uuid,"Avvio della concentrazione non confermato.");
  return {current:started,started,replace};
}
async function effect(ctx,a,personal=false){
  const recipients=personal?[ctx.self]:group(ctx,a.recipients);
  if(!recipients.length)return false;
  const seconds=integer(a.seconds,1,604800),end=expiry(a.expiry);
  const mods=changes(a.changes??[]);
  const ids=a.statuses??[];
  const marker=a.changes===undefined&&a.statuses===undefined&&a.label&&text(a.label);
  check(Array.isArray(ids)&&ids.length<=14&&(marker||mods.length||ids.length),"Effetto privo di modifiche.");
  check(a.concentration===undefined||typeof a.concentration==="boolean","Concentrazione non valida.");
  const statuses=[...new Set(ids)].map(condition);
  const name=[ctx.item.name,...[a.label,a.suffix].filter(Boolean).map(text)].join(" · ");
  const targets=recipients.flatMap(t=>{
    const present=statuses.filter(s=>!t.actor.system?.traits?.ci?.value?.has?.(s.id));
    if(!present.length&&!mods.length&&!marker)return [];
    const converted=effectChanges(mods,t);
    for(const s of present)converted.push(...structuredClone(s.system?.changes??s.changes??[]));
    const data={name,img:ctx.item.img,type:"base",origin:ctx.item.uuid,showIcon:2,transfer:false,disabled:false,
      statuses:present.map(s=>s.id),duration:{units:"seconds",value:seconds,expiry:end},
      system:{changes:converted},flags:{[scope]:{lifetime:{remove:true,stack:"origin"}}}};
    return [{actor:t.actor,data}];
  });
  if(!targets.length)return false;
  const concentration=a.concentration?await focus(ctx,seconds):null;
  if(a.concentration&&!concentration)return false;
  const created=[];
  try{
    for(const {actor,data} of targets){
      ctx.guard();
      const [added]=await toolkit().utils.effectUtils.createEffects(actor,[data]);
      check(added?.uuid,"Creazione dell’effetto non confermata.");
      created.push(added);
      if(concentration)await toolkit().utils.documentUtils.makeDependent(concentration.current,[added]);
    }
    if(concentration?.replace){
      const {replace}=concentration;
      ctx.guard();
      await ctx.actor.endConcentration(replace.id??replace);
      check(!values(ctx.actor.concentration?.effects).some(e=>e.uuid===replace.uuid),"Concentrazione precedente ancora attiva.");
    }
    return true;
  }catch(error){
    // Undo only the effects created by this invocation, never an old focus.
    for(const e of created.reverse())await toolkit().utils.documentUtils.deleteDocument(e).catch(err=>khuzoeLog.warn(err.message));
    if(concentration?.started)await ctx.actor.endConcentration(concentration.started.id??concentration.started).catch(err=>khuzoeLog.warn(err.message));
    throw error;
  }
}

// Some SDK programs inspect save.success, others test a boolean. Decide from
// the actual consuming rule, not from the spell or the name of the target.
function structuredSave({program,as},engine){
  if(!as)return false;
  const reads=x=>x&&typeof x==="object"&&(x.$ref===as+".success"||x.$ref===as+".failed"||Object.values(x).some(reads));
  return engine.manifest.rules.find(r=>r.id===program)?.steps.some(reads);
}
const counters=new WeakMap();
function streak(ctx,args){
  const {combat:c,turn,event}=ctx;
  if(!c||!turn)return false;
  check(args.hit===ctx.hit,"Esito dell’attacco incoerente.");
  if(!counters.has(c))counters.set(c,createStreakCounter());
  return counters.get(c)(args,{attacker:ctx.actor.uuid,target:doc(one(ctx)).uuid,turn,event});
}
const targetIds=ctx=>ctx.targets.map(t=>t.actor.uuid);
const sceneToken=t=>!!t?.parent&&t.parent===globalThis.canvas?.scene&&t.parent.tokens?.get(t.id)===t;
function targetable(t){
  return sceneToken(t)&&!!t.actor&&(game.user.isGM||!t.hidden&&t.object?.isVisible!==false&&t.object?.visible!==false);
}
async function chooseTargets(ctx,a){
  const scene=globalThis.canvas?.scene;
  check(scene&&sceneToken(doc(ctx.self)),"Per bersagliare serve un token nella scena attiva.");
  const eligible=t=>targetable(t)&&(!a.excludePrimary||t.actor.uuid!==ctx.primary)&&
    (!a.skipDeadAndUnconscious||t.actor.system.attributes.hp.value>0&&!t.actor.statuses.has("unconscious"));
  const ids=values(scene.tokens).filter(eligible).map(t=>t.id);
  const selected=await pickSceneTargets({sceneId:scene.id,ids,title:ctx.item.name,
    text:text(a.prompt??"Scegli il bersaglio"),max:a.multiple===true?64:1,allowEmpty:a.allowEmpty===true});
  ctx.guard(false);
  ctx.targets=[];
  if(!selected){
    if(ctx.sequence)ctx.sequenceCancelled=true;
    return null;
  }
  const targets=selected.map(id=>scene.tokens.get(id));
  check(targets.every(eligible),"Il bersaglio non è più disponibile.");
  ctx.targets=uniqueActors(targets.map(t=>t.object??t));
  return targetIds(ctx);
}
// Resolve a local, unambiguous attack. No UUID lookup, macros, spell casting,
// embedded selection lists or free use of an attack which normally costs uses.
function attackReference(ctx,id){
  if(typeof id!=="string"||!/^[A-Za-z0-9_-]{1,96}(:[A-Za-z0-9_-]{1,96})?$/.test(id))return null;
  const found=[];
  for(const item of values(ctx.actor.items)){
    if(item.id===ctx.item.id||item.actor!==ctx.actor||item.isOwner===false||!available(item))continue;
    for(const a of values(item.system.activities)){
      const key=item.id+":"+a.id;
      if((id===item.id||id===a.id||id===key)&&a.item===item&&sequenceAttack(item,a))
        found.push({key,attack:a});
    }
  }
  return found.length===1?found[0]:null;
}
async function linkedAttack(ctx,a){
  check(!ctx.w.workflowOptions?.khuzoeSequence,"Una sequenza non può avviarne un’altra.");
  const picked=ctx.selectedAttack;
  ctx.selectedAttack=null;
  if(!picked||!ctx.targets.length){
    ctx.sequenceCancelled=true;
    return false;
  }
  const target=one(ctx);
  check(targetable(doc(target))&&sceneToken(doc(ctx.self))&&target.actor!==ctx.actor,
    "Scegli un altro token visibile nella scena.");
  if(a.targets!==undefined){
    check(Array.isArray(a.targets)&&a.targets.length===1&&target.actor.uuid===a.targets[0],
      "I destinatari dell’attacco devono provenire dalla selezione corrente.");
  }
  const current=attackReference(ctx,picked);
  check(current,"L’attacco è cambiato oppure ha un costo proprio.");
  ctx.guard();
  const result=await combat().completeActivityUse(current.attack,{
    consume:false,midiOptions:{targetsToUse:new Set([target]),
      workflowOptions:{khuzoeSequence:true,autoRollAttack:true,autoRollDamage:"onHit"}}
  },{configure:false});
  // A miss still consumes one attack. Never replay a cancelled or partial roll.
  const completed=!!result?.done&&!result.aborted&&!!result.attackRoll;
  if(!completed)ctx.sequenceCancelled=true;
  return completed;
}
async function moveTarget(ctx,a){
  const from=doc(ctx.self),target=doc(one(ctx));
  const allowedNow=()=>sceneToken(from)&&targetable(target)&&target.actor!==ctx.actor&&
    target.level===from.level&&canMoveDirectly(target);
  check(allowedNow(),"Per questo spostamento servono i permessi di modifica sul token nella scena.");
  const amount=integer(a.feet,0,120);
  if(!amount||a.range!=null&&dist(ctx)>integer(a.range,0,10000))return false;
  const action=a.toward===true||["toward","pull"].includes(a.direction)?"pull":"push";
  if(a.optional===true&&!await confirm(ctx,{prompt:"Spingere il bersaglio di "+amount+" piedi?"}))return false;
  ctx.guard();
  return displace(from,target,{action,amount},()=>{ctx.guard(false);return allowedNow();});
}
async function pick(ctx,choices,labels,prompt){
  check(Array.isArray(choices)&&choices.length>0&&choices.length<=24&&
    (labels==null||Array.isArray(labels)&&labels.length===choices.length),"Opzioni non valide.");
  const entries=choices.map((value,i)=>{
    check(["number","string","boolean"].includes(typeof value),"Opzione non valida.");
    return [text(labels?.[i]??String(value)),value];
  });
  return (await toolkit().utils.dialogUtils.buttonDialog(ctx.item.name,text(prompt??"Scegli una voce."),entries))??null;
}
async function confirm(ctx,a){
  const details=Object.entries(a).filter(([k])=>!["prompt","label","text"].includes(k)).map(([key,v])=>{
    const names={bonus:"Bonus",count:"Quantità",formula:"Formula",type:"Tipo",previous:"Prima",value:"Dopo",
      subject:"Soggetto",feet:"Piedi",voluntary:"Volontario",penalty:"Penalità"};
    return names[key]+" "+text(String(v));
  });
  const prompt=a.prompt??a.text??[...details,"Confermi?"].join(" · ");
  return (await toolkit().utils.dialogUtils.buttonDialog(a.label?text(a.label):ctx.item.name,text(prompt),
    [["Sì",true],["No",false]]))??null;
}
function stock(item){
  const uses=item?.system?.uses;
  const max=Number(uses?.max??0),spent=Number(uses?.spent??0);
  return {max,spent,amount:Math.max(0,max-spent),active:Number.isSafeInteger(max)&&max>0&&
    Number.isSafeInteger(spent)&&spent>=0&&spent<=max};
}
// A reservation is local until flow.commit. Re-read inside the item lock
// before any debit. A cancelled choice can never credit an unrelated use.
async function debit(ctx,n,reserve=false){
  const amount=integer(n,1,10000);
  return withDocumentLock(ctx.item,"wiki-use",async()=>{
    ctx.guard();
    const item=owned(ctx.w),a=item.system.activities?.get(ctx.activity?.id);
    check(item.actor===ctx.actor&&item.isOwner!==false&&ctx.actor.isOwner===true&&
      (!ctx.activity||a&&!consumes(a,item)),
      "Spesa non autorizzata o già gestita dalla scheda.");
    const {spent,active,amount:left}=stock(item);
    check(active&&left>=amount,"Usi insufficienti per questa capacità.");
    if(reserve){ctx.reserved=amount;return true;}
    await item.update({"system.uses.spent":spent+amount});
    check(stock(owned(ctx.w)).spent===spent+amount,"Consumo non confermato.");
    return true;
  });
}
function ports(engine,marker){
  return {
    "activity.select":({id},ctx)=>{
      ctx.selectedAttack=attackReference(ctx,id)?.key;
      if(id!=null)check(ctx.selectedAttack,"Attacco assente, ambiguo o non disponibile in questa sequenza.");
      return !!ctx.selectedAttack;
    },
    "activity.use":(a,ctx)=>linkedAttack(ctx,a),
    "attack.roll":(_,ctx)=>{
      check(ctx.rolled,"Manca il tiro per colpire.");
      one(ctx);
      return {hit:ctx.hit,critical:ctx.critical};
    },
    "counter.streak":(a,ctx)=>streak(ctx,a),
    "dice.choose":({sides,label},ctx)=>{
      check(Array.isArray(sides)&&sides.length<=24&&sides.every(n=>faces.includes(n)),"Tipo di dado non valido.");
      return pick(ctx,sides,sides.map(n=>"d"+n),label);
    },
    "dice.roll":(a,ctx)=>roll(ctx,a),
    "damage.apply":async(a,ctx)=>{
      check(allowed(elements,a.type)&&[0,.5,1,2].includes(a.multiplier??1),"Danno non valido.");
      const token=one(ctx,a.recipient);
      const n=a.formula!==undefined?await roll(ctx,a):integer(a.amount,0,10000);
      return apply(ctx,token,a.type,Math.max(0,Math.floor(n*(a.multiplier??1))),a.magic);
    },
    "hp.give":async(a,ctx)=>{
      check(a.self===undefined||typeof a.self==="boolean","Destinatario non valido.");
      await apply(ctx,a.self?ctx.self:one(ctx),vitalType(a.type),a.amount);
    },
    "hp.current":(_,ctx)=>integer(ctx.actor.system.attributes.hp.value,0,1000000),
    "hp.apply":(a,ctx)=>apply(ctx,one(ctx),a.type==="radiant"?a.type:vitalType(a.type),a.amount),
    "hp.restore":async(a,ctx)=>{
      const t=one(ctx);
      if(a.at===undefined||t.actor.system.attributes.hp.value===a.at)await apply(ctx,t,vitalType(a.type),a.amount);
    },
    "hp.grant":async(a,ctx)=>{
      const targets=a.self?[ctx.self]:ctx.targets;
      if(!targets.length)return;
      const type=vitalType(a.type),n=Math.max(0,await roll(ctx,a));
      for(const t of targets)await apply(ctx,t,type,n);
    },
    "hp.heal":async(a,ctx)=>{await apply(ctx,ctx.self,"healing",a.amount);},
    "hp.temporary":async(a,ctx)=>{
      const t=one(ctx,a.target);
      await apply(ctx,t,"temphp",a.amount??Math.max(0,await roll(ctx,a)));
    },
    "condition.apply":async(a,ctx)=>{
      const id=a.status??a.condition;
      condition(id);
      if(a.seconds!=null)await effect(ctx,{seconds:a.seconds,expiry:a.expiry,statuses:[id],label:id});
      else {ctx.guard();await toolkit().utils.actorUtils.applyConditions(one(ctx).actor,[id]);}
    },
    "effect.apply":(a,ctx)=>effect(ctx,a),
    "effect.add":async(a,ctx)=>{await effect(ctx,a);},
    "effect.self":async(a,ctx)=>{await effect(ctx,a,true);},
    "choice.confirm":(a,ctx)=>confirm(ctx,a),
    "choice.pick":(a,ctx)=>pick(ctx,a.options,a.labels,a.prompt),
    "choice.one":(a,ctx)=>pick(ctx,a.choices,null,a.label),
    "choice.key":(a,ctx)=>pick(ctx,Object.keys(a.options),Object.values(a.options),a.label),
    "choice.ability":(a,ctx)=>pick(ctx,Object.keys(abilities),Object.values(abilities),a.prompt),
    "choice.index":({labels,label,indices},ctx)=>{
      check(Array.isArray(labels)&&labels.length<=24,"Scelte non valide.");
      const keys=indices??labels.map((_,i)=>i);
      return pick(ctx,keys,keys.map(k=>labels[integer(k,0,labels.length-1)]),label);
    },
    "resource.info":(_,ctx)=>{
      const {amount,active}=stock(owned(ctx.w));
      return {amount:active?amount:0,active};
    },
    "resource.spend":(a,ctx)=>debit(ctx,a.amount??1),
    "resource.pay":(a,ctx)=>debit(ctx,a.amount,marker.current.op==="resource.pay"&&
      engine.manifest.rules.find(r=>r.id===marker.current.program).steps[marker.current.step].rollback==="resource.refund"),
    "resource.refund":(_,ctx)=>{ctx.reserved=null;},
    "flow.commit":(_,ctx)=>{
      const amount=ctx.reserved;
      ctx.reserved=null;
      return amount?debit(ctx,amount):true;
    },
    "movement.force":async(a,ctx)=>{await moveTarget(ctx,a);},
    "movement.slide":async(a,ctx)=>{await moveTarget(ctx,a);},
    "movement.push":(a,ctx)=>moveTarget(ctx,a),
    "movement.confirm":(a,ctx)=>confirm(ctx,{prompt:"Confermi lo spostamento di "+integer(a.feet,0,120)+" piedi?"}),
    "token.push":async(a,ctx)=>{await moveTarget(ctx,a);},
    "number.request":async(a,ctx)=>{
      const min=integer(a.minimum,0,10000),max=integer(a.maximum??10000,min,10000);
      const value=integer(a.start??a.suggested??min,min,max);
      const n=await toolkit().utils.dialogUtils.numberDialog(ctx.item.name,"",{label:text(a.label??"Quantità"),options:{min,max,value}});
      return n==null?null:integer(n,min,max);
    },
    "save.roll":async(a,ctx)=>{
      const structured=structuredSave(marker.current,engine);
      const success=await save(ctx,one(ctx),a.ability,a.dc??ctx.dc,a.magic??ctx.item.type==="spell",a.disadvantage);
      return structured?{success,failed:!success}:success;
    },
    "save.check":(a,ctx)=>save(ctx,one(ctx),a.ability,a.dc??ctx.dc,a.magic??ctx.item.type==="spell"),
    "save.setDC":(a,ctx)=>{ctx.dc=integer(a.dc,1,40);},
    "range.check":(a,ctx)=>dist(ctx)<=integer(a.feet,0,10000),
    "token.within":(a,ctx)=>toolkit().utils.tokenUtils.getDistance(doc(ctx.self),doc(one(ctx)),{wallsBlock:a.wallsBlock===true})<=integer(a.feet,0,10000),
    "roll.saveDamage":async(a,ctx)=>{
      const targets=group(ctx,a.recipients);
      if(!targets.length)return;
      check(typeof a.half==="boolean"&&allowed(elements,a.type)&&allowed(abilities,a.save),"Danno con tiro salvezza non valido.");
      // One shared roll through the same save/damage pipeline as catalog
      // spells, including Evasion, owner routing and resistance checks.
      const part={custom:{enabled:true,formula:formula(a)},number:null,denomination:0,types:[a.type],
        bonus:"",scaling:{mode:"",number:null}};
      const data=synthetic(ctx.item,[part]);
      data.type="save";
      data.save={ability:[a.save],dc:{calculation:"",formula:String(integer(a.dc,1,40))}};
      data.damage.onSave=a.half?"half":"none";
      ctx.guard();
      const result=await runSyntheticActivityData(data,ctx.item,targets.map(doc),followupOptions());
      check(result&&!result.aborted,"Danno con tiro salvezza non confermato.");
    },
    "roll.health":async(a,ctx)=>{
      const targets=group(ctx,a.recipients),type=vitalType(a.type);
      if(!targets.length)return;
      const n=Math.max(0,await roll(ctx,a));
      for(const t of targets)await apply(ctx,t,type,n);
    },
    "target.each":async(a,ctx,child)=>{
      const results=[];
      for(const t of ctx.targets)results.push(await child({},{...ctx,targets:[t]}));
      return results;
    },
    "target.choose":(a,ctx)=>chooseTargets(ctx,a),
    "target.clear":(_,ctx)=>{ctx.targets=[];},
    "target.identifiers":(_,ctx)=>targetIds(ctx),
    "target.confirm":(a,ctx)=>confirm(ctx,{label:one(ctx).actor.name||ctx.item.name,prompt:a.prompt}),
    "target.distance":(a,ctx)=>{
      const d=toolkit().utils.tokenUtils.getDistance(doc(ctx.self),doc(one(ctx)),{wallsBlock:(a.wallsBlock??a.walls)===true});
      check(Number.isFinite(d),"Distanza non misurabile o percorso bloccato.");
      return d;
    },
    "target.resolve":(a,ctx)=>{
      check(a.fallback==null||isSelf(a.fallback),"Selezione dei bersagli non valida.");
      if(!ctx.targets.length&&isSelf(a.fallback))ctx.targets=[ctx.self];
      return ctx.targets.length>=integer(a.minimum??0,0,64)?ctx.targets.length:0;
    }
  };
}
const sameTarget=(set,t)=>values(set).some(other=>other===t||doc(other)?.uuid&&doc(other).uuid===doc(t)?.uuid);
const receipts=(w,t)=>values(w.damageList).filter(d=>d.applied===true&&d.isHit!==false&&
  (d.actorUuid?d.actorUuid===t.actor.uuid:d.actorId===t.actor.id));
const loss=d=>Math.max(0,d.hpDamage??0)+Math.max(0,d.tempDamage??0);
const restored=d=>Math.max(0,-d.hpDamage||0);
function eventTargets(on,w){
  const all=uniqueActors(values(w.targets));
  switch(on){
    case "attack.hit":return all.filter(t=>sameTarget(w.hitTargets,t));
    case "attack.critical":return w.isCritical?all.filter(t=>sameTarget(w.hitTargets,t)):[];
    case "attack.miss":return all.filter(t=>!sameTarget(w.hitTargets,t));
    case "save.failed":return all.filter(t=>sameTarget(w.failedSaves,t));
    case "save.success":return all.filter(t=>sameTarget(w.saves,t));
    case "damage.applied":return all.filter(t=>receipts(w,t).some(loss));
    case "heal.after":return all.filter(t=>receipts(w,t).some(restored));
    default:return all;
  }
}
function facts(ctx,paths){
  const {w,activity:a,item,actor,targets}=ctx;
  const sys=actor.system;
  const data=targets.flatMap(t=>receipts(w,t));
  const damage=data.reduce((n,d)=>n+loss(d),0);
  const healing=data.reduce((n,d)=>n+restored(d),0);
  const hp=sys.attributes?.hp,stockNow=stock(item);
  const input={hit:ctx.hit,critical:ctx.critical,damage,healing,amount:damage||healing,
    hp:Number(hp?.value),maxHp:Number(hp?.effectiveMax??hp?.max),tempHp:Number(hp?.temp??0),
    missingHp:Math.max(0,Number(hp?.effectiveMax??hp?.max)-Number(hp?.value)),
    uses:stockNow.amount,maxUses:stockNow.max,targetCount:targets.length,
    online:!!values(game.users).find(u=>u.active&&!u.isGM&&actor.testUserPermission?.(u,"OWNER")),
    level:Number(w.castData?.castLevel??item.system.level??0),proficiency:Number(sys.attributes?.prof??0),
    dc:Number(w.castData?.saveDC??a?.save?.dc?.value??sys.attributes?.spell?.dc??sys.attributes?.spelldc),
    abilityMod:Number(a?.abilityMod??sys.attributes?.spell?.mod??0)};
  if(paths.includes("input.talents"))input.talents=[...activeTalents(actor).keys()];
  if(paths.includes("input.casterLevel"))input.casterLevel=Number(sys.cantripLevel?.(item)??sys.details?.level??sys.details?.cr??0);
  if(paths.includes("input.range"))input.range=dist(ctx);
  for(const key of Object.keys(abilities))input[key]=Number(sys.abilities?.[key]?.mod??0);
  for(const key of Object.keys(input))if(typeof input[key]==="number"&&!Number.isFinite(input[key])){
    check(!paths.includes("input."+key),"Il valore richiesto manca sulla scheda · "+key);
    delete input[key];
  }
  return input;
}

const completed=new WeakSet(),recent=new Set();
function first(key){
  if(recent.has(key))return false;
  recent.add(key);
  if(recent.size>1024)recent.delete(recent.values().next().value);
  return true;
}
const current=item=>item?.flags?.[scope]?.program;
function owned(w){
  const actor=w.actor??w.item?.actor;
  return actor?.items?.get(w.item?.id);
}
function available(item){
  return item?.actor?.type==="npc"&&item.actor.isOwner!==false&&!item.pack&&
    !item.flags?.[scope]?.manualOnly&&!item.disabled&&!item.isSuppressed&&
    !item.areEffectsSuppressed&&item.system?.equipped!==false&&
    !(item.system?.attunement==="required"&&!item.system?.attuned);
}
async function resolve(w,item,program,phase){
  const engine=compileBinding(program,item.system.activities,{item});
  const {on,inputs,ports:required}=engine.describe(program.entry);
  if(phase&&on!==phase)return;
  const targets=eventTargets(on,w);
  const rolled=w.activity?.type==="attack"&&!!w.attackRoll;
  if((on.startsWith("attack.")||required.includes("attack.roll")||required.includes("counter.streak"))&&!rolled)return;
  if(!targets.length&&/^(attack|damage|heal|save)\./.test(on))return;
  check(targets.length<=64,"Troppi bersagli per una singola esecuzione.");
  const hit=rolled&&targets.some(t=>sameTarget(w.hitTargets,t));
  const actor=item.actor,c=game.combat;
  const turn=c?.started?[c.id,c.round,c.turn,c.current?.combatantId].join("/"):null;
  let previous=item,snapshot=program,writes=600;
  const guard=(commit=true)=>{
    if(commit)check(--writes>=0,"Troppe richieste nella stessa attivazione.");
    const live=owned(w);
    check(!w.aborted&&available(live)&&live.uuid===item.uuid,"Uso interrotto o capacità cambiata.");
    // Foundry may reinitialize an embedded item while updating HP or adding
    // concentration. A different object does not itself mean a changed rule.
    if(live!==previous||current(live)!==snapshot){
      check(JSON.stringify(current(live))===JSON.stringify(program),"Programma modificato durante l’uso.");
      previous=live;snapshot=current(live);
    }
  };
  const ctx={actor,item,w,activity:w.activity,self:w.token??actorToken(actor)??{actor},
    targets,hit,critical:hit&&!!w.isCritical,rolled,turn,combat:c,event:w.id,guard};
  const marker={},cancelled=Symbol("sequence cancelled");
  let left=600;
  const input=facts(ctx,inputs);
  ctx.sequence=required.includes("activity.use");
  ctx.primary=targets[0]?.actor.uuid;
  ctx.dc=input.dc;
  await engine.run(program.entry,input,ports(engine,marker),{
    context:ctx,beforeCall:data=>{marker.current=data;},
    signal:{throwIfAborted(){
      if(ctx.sequenceCancelled)throw cancelled;
      check(--left>=0,"Troppe operazioni nella stessa attivazione.");
      guard(false);
    }}
  }).catch(e=>{if(e!==cancelled)throw e;});
}
function report(w,item,error){
  const message="Automazione wiki · "+item.name+" · "+error.message;
  w.errors?.push(message);
  khuzoeLog.warn(message);
  globalThis.ui?.notifications?.warn?.(escape(message));
}
async function finish(w,isManaged){
  if(!w?.item||w.aborted||w.done||completed.has(w)||w.userId!==game.user.id||
    w.workflowOptions?.khuzoeInternalActivity||w.workflowOptions?.isOverTime)return;
  const item=owned(w),p=current(item);
  if(!p?.activity||p.activity!==(w.activity?.id??w.activity?._id)||!available(item))return;
  if(!current(w.item)||w.item.actor?.uuid!==item.actor.uuid||item.actor!==w.actor)return;
  completed.add(w);
  if(!w.id||!first("use/"+item.uuid+"/"+w.id))return;
  try{
    check(!isManaged(item,w.activity),"Capacità già gestita da un altro profilo.");
    check(JSON.stringify(current(w.item))===JSON.stringify(p),"Programma modificato durante l’uso.");
    await resolve(w,item,p);
  }catch(e){report(w,item,e);}
}
async function turn(c,prior,currentState,isManaged){
  if(!primary()||!c?.started||!c.isActive||!currentState||
    !(currentState.round>(prior?.round??0)||currentState.round===prior?.round&&currentState.turn>prior.turn))return;
  for(const [state,phase] of [[prior,"turn.end"],[currentState,"turn.start"]]){
    if(!state?.combatantId||!(state.round>0))continue;
    const token=c.combatants.get(state.combatantId)?.token;
    if(token?.actor?.type!=="npc")continue;
    const key=[c.id,state.round,state.turn,state.combatantId,phase,token.actor.uuid].join("/");
    if(!first(key))continue;
    for(const item of values(token.actor.items)){
      const p=current(item);
      if(p?.activity!==""||!available(item))continue;
      const t=token.object??token;
      const w={actor:token.actor,token:t,item,targets:[t],id:key};
      try{
        check(!isManaged(item),"Capacità già gestita da un altro profilo.");
        await resolve(w,item,p,phase);
      }catch(e){report(w,item,e);}
    }
  }
}
let installed=false;
export function installWikiPrograms({isManaged}){
  if(installed||!nativeCombat()||game.modules.get("midi-qol")?.active)return;
  installed=true;
  listen("midi-qol.RollComplete",w=>finish(w,isManaged));
  Hooks.on("combatTurnChange",(c,previous,next)=>turn(c,previous,next,isManaged).catch(e=>khuzoeLog.warn(e.message)));
}
