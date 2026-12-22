import {plans as events,specialEvent} from "./blocks/spells.mjs";
import {plans as ongoing} from "./blocks/ongoing.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {activityKey, fixedSpellSlot, heatTurn} from "./activity-keys.mjs";
import {combat as combatService} from "./runtime/combat-provider.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {damageDealt, whenDamageApplied} from "./damage-adjustment.mjs";
export {damageDealt} from "./damage-adjustment.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {distanceInScene, sceneCreatureChoices} from "./movement-compat.mjs";
import {SPECIAL_SPELL_CATALOG, SPECIAL_SPELL_VERSION, SPECIAL_EFFECT, specialActivity, specialDamage} from "./special-spell-catalog.mjs";

const MODULE = "khuzoe-automations";
const STATE = "specialSpell";
const locks = new Map();
const workflowState = new WeakMap();


export const SPECIAL_SPELL_AUTOMATIONS = Object.freeze(SPECIAL_SPELL_CATALOG.map(spell => Object.freeze({
  source: MODULE, rules: "2014", type: "spell", identifier: spell.identifier,
  version: SPECIAL_SPELL_VERSION,
  uuid: `Compendium.${MODULE}.KhuzoeSpells2014.Item.${spell.id}`,
  notes: `Automazione Khuzoe v14 per ${spell.name}: gestione indipendente, attività successive e concentrazione.`
})));

const utils = () => toolkit().utils;
const values = collection => collection ? Array.from(collection.contents ?? (collection instanceof Map ? collection.values() : collection[Symbol.iterator] ? collection : Object.values(collection))) : [];
const doc = token => token?.document ?? token;
const clone = data => globalThis.foundry?.utils?.deepClone?.(data) ?? structuredClone(data);
const effectState = effect => effect?.flags?.[MODULE]?.[STATE] ?? {};
const tokenUuid = token => doc(token)?.uuid;
const sameToken = (a, b) => Boolean(tokenUuid(a) && tokenUuid(a) === tokenUuid(b));
const warn = message => khuzoeLog.warn(`Khuzoe Automations: ${message}`);
const activeEffect = effect => !effect.disabled && !effect.isSuppressed && !effect.duration?.expired;

function state(workflow) {
  if (!workflowState.has(workflow)) workflowState.set(workflow, {});
  return workflowState.get(workflow);
}

async function locked(key, callback) {
  const previous = locks.get(key) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(callback);
  locks.set(key, current);
  try { return await current; }
  finally { if (locks.get(key) === current) locks.delete(key); }
}

function itemFrom(context) {
  return context.workflow?.item ?? context.item ?? context.activity?.item
    ?? (context.document?.documentName === "Item" ? context.document : null);
}

function activityFor(item, key) {
  const id = item?.flags?.[MODULE]?.activityIdentifiers?.[key];
  return item?.system?.activities?.get?.(id)
    ?? values(item?.system?.activities).find(activity => activityKey(item, activity) === key);
}

function tokens(workflow, key = "targets") {
  return values(workflow?.[key]).map(doc).filter(token => token?.actor);
}

function currentScene(token) {
  return Boolean(token?.parent?.id && token.parent.id === globalThis.canvas?.scene?.id);
}

function casterToken(workflow) {
  return doc(workflow?.token) ?? doc(utils().actorUtils.getFirstToken(workflow?.actor));
}

function level(workflow) {
  return Math.max(1, Number(workflow?.castData?.castLevel ?? workflow?.workflowOptions?.castData?.castLevel
    ?? workflow?.activity?.flags?.cat?.castData?.castLevel ?? workflow?.item?.system?.level ?? 1));
}

function saveDC(item) {
  return Number(utils().itemUtils.getSaveDC(item)) || 10;
}

function owner(actor) {
  // Keep the controlling owner when several users own this actor.
  const user = globalThis.game?.user;
  if (!user?.isGM && actor?.isOwner) return user?.id;
  return utils().queryUtils?.firstOwner?.(actor, true) ?? user?.id;
}

function rootEffect(item, kind = item?.system?.identifier) {
  return values(item?.actor?.effects).find(effect => activeEffect(effect)
    && effectState(effect).kind === kind && effectState(effect).itemUuid === item.uuid);
}

async function resolve(uuid) {
  return uuid ? globalThis.fromUuid(uuid) : null;
}

async function remove(document) {
  if (!document) return;
  return locked(`delete:${document.uuid}`, async () => {
    if (document.uuid && !await resolve(document.uuid)) return;
    try { await utils().documentUtils.deleteDocument(document); }
    catch (error) {
      if (!/does not exist/i.test(String(error?.message ?? error))) throw error;
    }
  });
}

function macroReference() { return {source: MODULE, rules: "2014", identifier: SPECIAL_EFFECT}; }

async function createEffect(actor, item, {kind, name = item.name, data = {}, seconds = 60,
  changes = [], statuses = [], parent, activity, unhide = [], groups = [], showIcon = 1, specialDuration = []} = {}) {
  const effect = (await utils().effectUtils.createEffects(actor, [{
    name, img: item.img, origin: activity?.uuid ?? item.uuid, type: "base", transfer: false,
    disabled: false, showIcon, statuses, system: {changes},
    duration: {value: seconds, units: "seconds", expiry: "turnStart", expired: false},
    flags: {
      [MODULE]: {[STATE]: {kind, itemUuid: item.uuid, ...data}},
      cat: {identifier: `${SPECIAL_EFFECT}-${kind}`, activityUuid: activity?.uuid,
        macros: Object.fromEntries(groups.map(group => [group, [macroReference()]]))},
      dae: {transfer: false, stackable: "multi", expiryMode: "delete", specialDuration},
      "midi-qol": {forceCEOff: true}
    }
  }], {rules: "2014", unhideActivities: unhide}))?.[0];
  if (!effect) throw new Error(`${item.name}: creazione dell'effetto non riuscita.`);
  if (parent) {
    try { await utils().documentUtils.makeDependent(parent, [effect]); }
    catch (error) { await remove(effect); throw error; }
  }
  return effect;
}

async function startEffect(workflow, options = {}) {
  const item = workflow.item;
  return locked(`cast:${item.uuid}`, async () => {
    const existing = rootEffect(item);
    if (existing) await remove(existing);
    const concentration = utils().effectUtils.getConcentrationEffect(item.actor, item);
    if (!concentration) {
      warn(`${item.name}: manca l'effetto di concentrazione. Controlla le impostazioni Midi-QOL.`);
      return null;
    }
    return createEffect(item.actor, item, {
      kind: item.system.identifier, activity: workflow.activity, parent: concentration,
      ...options, data: {castLevel: level(workflow), concentrationUuid: concentration.uuid, ...options.data}
    });
  });
}

async function buttons(item, prompt, entries, actor = item.actor) {
  return utils().dialogUtils.buttonDialog(item.name, prompt, entries.map(([label, value]) => [label, value]), {userId: owner(actor)});
}

async function selectTokens(item, prompt, candidates, multiple = false) {
  const selection = await utils().dialogUtils.selectTargetDialog(item.name, prompt, candidates, {
    userId: owner(item.actor), type: multiple ? "multiple" : "one", displayDistance: false,
    skipDeadAndUnconscious: false, maxAmount: multiple ? candidates.length : 1, allowEmpty: multiple
  });
  if (!selection?.result) return null;
  return (Array.isArray(selection.result) ? selection.result : [selection.result]).map(doc).filter(Boolean);
}

function canSee(source, target) {
  if (!source || !target) return false;
  return combatService()?.canSee?.(source.object ?? source, target.object ?? target) ?? true;
}

function within(source, target, range) {
  if (!currentScene(source) || !currentScene(target)) return false;
  return utils().tokenUtils.getDistance(source, target, {wallsBlock: false}) <= range + 0.001;
}

/** Copies a rider into a usable activity; hidden/automationOnly riders otherwise abort in D&D5e. */
async function runActivity(item, key, targets, {castLevel = item.system.level, chain, damageType} = {}) {
  const original = activityFor(item, key);
  if (!original) throw new Error(`${item.name}: attività ${key} mancante; riapplica l'automazione.`);
  const rider=events.runSync(specialEvent("activity.rider",key),{level:Number(castLevel),base:Number(item.system.level)});
  const data = original.toObject ? original.toObject() : clone(original);
  data.flags ??= {};
  data.flags.cat = {...data.flags.cat, hidden: false};
  data.midiProperties = {...data.midiProperties, automationOnly: false, confirmTargets: "none"};
  data.activation = {type: "special", value: null, override: true};
  data.consumption = {spellSlot: false, targets: [], scaling: {allowed: false}};
  data.duration = {units: "inst", concentration: false, override: true};
  // Bake scaling into this isolated copy. Works for NPC innate/pact casts too,
  // without selecting or consuming an unavailable slot on subsequent uses.
  for (const part of data.damage?.parts ?? []) {
    if (part.scaling?.mode === "whole") part.number += rider.slotGrowth * (Number(part.scaling.number) || 1);
    part.scaling = {mode: "", number: null, formula: ""};
    if (damageType) part.types = [damageType];
  }
  const itemData = item.toObject();
  itemData.system.activities = {[data._id]: data};
  itemData.flags ??= {};
  itemData.flags.dnd5e ??= {};
  itemData.flags.dnd5e.riders = {activity: [], effect: []};
  itemData.flags.dnd5e.scaling = 0;
  delete itemData.flags.dnd5e.spellLevel;
  const synthetic = utils().itemUtils.syntheticItem(itemData, item.actor);
  const runnable = synthetic.system.activities.get(data._id);
  // The slot and concentration belong to the initial cast. Suppress only the
  // usage dialog, independently of the damage roll and target's saving throw.
  // Chaos Bolt needs its own damage and completion hooks for the next bounce.
  return utils().workflowUtils.syntheticActivityRoll(runnable, targets.map(doc), {
    userId:globalThis.game.user.id,consumeUsage:false,consumeResources:rider.consume.resources,spellSlot:rider.consume.spellSlot,
    dialog:{configure:rider.configure},config:{scaling:rider.scaling,consume:{action:rider.consume.action}},
    options: {workflowOptions: {
      targetConfirmation: "none", khuzoeInternalActivity:rider.internal,
      ...(rider.autoRoll?{autoRollDamage:rider.autoRoll}:{}),
      khuzoeSpecial: {internal: key, castLevel, chain}
    }}
  });
}

function currentTurn(actor){
  const turn=heatTurn(),active=globalThis.game?.combat?.combatant?.actor;
  return {turn,otherTurn:!!(turn&&active&&active.uuid!==actor?.uuid)};
}

export async function prepareSpecialUse(context = {}) {
  const item=itemFrom(context),key=activityKey(item,context.activity);
  const program=specialEvent("activity.use",key);
  if(!program||!item)return;
  const source=rootEffect(item),st=effectState(source);
  const grant=await resolve(item.flags?.[MODULE]?.grantedBy);
  const concentration=await resolve(st.concentrationUuid);
  const result=events.runSync(program,{
    active:!!source,granted:!!grant&&activeEffect(grant),concentration:!!concentration&&activeEffect(concentration),
    level:Number(st.castLevel)||Number(item.system.level)||0,base:Number(item.system.level)||0,
    previous:st.lastPulseTurn??null,...currentTurn(item.actor)
  });
  if(result.reason){warn(item.name+": "+result.reason);return true;}
  if(result.granted)return;
  if(context.dialog)context.dialog.configure=result.configure;
  const config=context.config;
  if(!config)return;
  config.consume={...config.consume,...result.consume};
  config.consumeUsage=result.consumeUsage;
  config.scaling=result.scaling;
  config.spell={...config.spell,slot:fixedSpellSlot(item.actor,result.level)};
  config.midiOptions??={};
  config.midiOptions.workflowOptions??={};
  config.midiOptions.workflowOptions.khuzoeSpecial={castLevel:result.level};
}

export async function prepareSpecialSpell({workflow} = {}) {
  if(!workflow)return;
  const item=workflow.item,key=activityKey(item,workflow.activity),program=specialEvent("spell.prepare",key);
  if(!program)return;
  const targets=tokens(workflow);
  let entries=[];
  const choice=await events.run(program,{count:targets.length},{
    "choice.pick":({prompt,options})=>buttons(item,prompt,options.map(type=>[globalThis.CONFIG?.DND5E?.damageTypes?.[type]?.label??type,type])),
    "item.list":({type})=>{
      entries=values(targets[0].actor.items).filter(weapon=>weapon.type===type);
      return entries.map(x=>x.uuid);
    },
    "item.choose":async({single,prompt})=>{
      const selected=single&&entries.length===1?entries[0]:await utils().dialogUtils.selectDocumentDialog(
        item.name,prompt,entries,{userId:owner(item.actor)});
      return selected?.uuid??null;
    }
  });
  if(choice?.reason)warn(item.name+": "+choice.reason);
  if(!choice||choice.reason)return true;
  Object.assign(state(workflow),choice);
}

import {eachPersonal} from "./engine/selection.mjs";
export async function castMirrorImage(workflow) {
  const item = workflow.item;
  return eachPersonal(workflow,view=>{
    const recipient=view.actor??item.actor;
    return locked(`mirror:${recipient.uuid}`, async () => {
      await events.run("spell.proc.mirror-image.cast",{},{
        "effect.remove":async({kind})=>{
          for(const e of values(recipient.effects).filter(e=>effectState(e).kind===kind))await remove(e);
        },
        "effect.apply":({kind,duplicates,seconds})=>createEffect(recipient,item,{
          kind,seconds,name:item.name+" ("+duplicates+")",data:{duplicates,baseName:item.name},groups:["roll"]
        })
      });
    });
  });
}

export async function redirectMirrorAttack({document: effect, workflow} = {}) {
  if (!effect || !workflow || effectState(effect).kind !== "mirror-image" || !activeEffect(effect)) return;
  const target=tokens(workflow).find(token=>token.actor?.uuid===effect.parent?.uuid);
  const attacker=casterToken(workflow);
  if(!target||!attacker)return;
  const ranges=attacker.actor?.system?.attributes?.senses?.ranges??{};
  const eligible=events.runSync("spell.proc.mirror-image.check",{
    activity:workflow.activity?.type??null,attack:!!workflow.attackRoll,fumble:!!workflow.isFumble,
    trueSight:Number(ranges.truesight)||0,blindSight:Number(ranges.blindsight)||0
  },{
    "target.visible":()=>canSee(attacker,target),
    "target.sense":({modes})=>!!combatService()?.canSense?.(attacker.object??attacker,target.object??target,modes),
    "token.within":({feet})=>within(attacker,target,feet)
  });
  if(!eligible)return;
  await locked(`mirror:${effect.parent.uuid}`, async () => {
    const current = await resolve(effect.uuid);
    if (!current || !activeEffect(current)) return;
    const local = state(workflow);
    local.mirrors ??= new Set();
    if (local.mirrors.has(effect.uuid)) return;
    local.mirrors.add(effect.uuid);
    const duplicates=Number(effectState(current).duplicates);
    const attack=Number(workflow.attackTotal??workflow.attackRoll.total);
    await ongoing.run("ongoing.mirror",{
      duplicates,attack,critical:!!workflow.isCritical,dexterity:Number(target.actor.system?.abilities?.dex?.mod??0)
    },{
      "dice.roll":async ({formula})=>{
        const RollClass=globalThis.foundry?.dice?.Roll??globalThis.Roll;
        const roll=await new RollClass(formula).evaluate();
        await roll.toMessage({speaker:globalThis.ChatMessage.implementation.getSpeaker({actor:target.actor}),flavor:current.name});
        return roll.total;
      },
      "hit.remove":({groups})=>{
        for(const key of groups){
          for(const entry of values(workflow[key]))if(sameToken(entry,target))workflow[key].delete(entry);
        }
      },
      "effect.remove":()=>remove(current),
      "effect.update":({duplicates})=>updateDocumentSafely(current,{
        name:effectState(current).baseName+" ("+duplicates+")",
        [`flags.${MODULE}.${STATE}.duplicates`]:duplicates
      })
    });
  });
}

export async function castDragonBreath(workflow) {
  const item = workflow.item;
  const target = tokens(workflow)[0];
  if (!target) return;
  const concentration = utils().effectUtils.getConcentrationEffect(item.actor, item);
  if (!concentration) { warn(`${item.name}: manca la concentrazione.`); return; }
  const damageType = state(workflow).damageType;
  if (!damageType) return;
  let effect;
  await ongoing.run("ongoing.breath",{type:damageType,level:level(workflow),dc:saveDC(item)},{
    "effect.remove":async ({kind})=>{
      for(const old of values(target.actor.effects).filter(e=>effectState(e).kind===kind))await remove(old);
    },
    "effect.apply":async ({kind,level:castLevel,type:damageType})=>{
      effect=await createEffect(target.actor,item,{kind,parent:concentration,activity:workflow.activity,data:{castLevel,damageType}});
    },
    "action.grant":spec=>grantBreath(item,target,effect,spec)
  });
}

async function grantBreath(item,target,effect,{key,dc,ability,number,faces,type,shape,feet}){
  let created=[];
  try {
    const activity=specialActivity(key,{name:"Soffio del drago",type:"save",activation:"action",
      range:"self",count:"",save:ability,dc,parts:[specialDamage(number,faces,type)]});
    activity.img=item.img;
    activity.target.template={...activity.target.template,type:shape,size:String(feet),count:"1"};
    const data={
      name:item.name+" — Soffio",img:item.img,type:"feat",effects:[],
      system:{
        identifier:"dragons-breath-exhale",type:{value:"monster"},
        source:{rules:"2014",custom:"Khuzoe Automations"},
        description:{value:"Capacità temporanea concessa da Dragon's Breath. Usa la CD e il livello dello slot dell'incantatore originale."},
        activities:{[activity._id]:activity},uses:{max:"",spent:0,recovery:[]}
      },
      flags:{[MODULE]:{grantedBy:effect.uuid,activityIdentifiers:{[key]:activity._id}},
        cat:{macros:{roll:[{source:MODULE,rules:"2014",identifier:"dragons-breath"}]}}}
    };
    created=await utils().documentUtils.createEmbeddedDocuments(target.actor,"Item",[data]);
    if(!created?.length)throw new Error("Il soffio temporaneo non è stato creato.");
    await utils().documentUtils.makeDependent(effect,created);
  }catch(error){
    for(const entry of created??[])await remove(entry);
    await remove(effect);
    throw error;
  }
}

async function heatContact(program,item,source,target,damage) {
  const level=effectState(source).castLevel??item.system.level;
  const contact=await ongoing.run(program,{level,damage},{
    "choice.pick":({prompt,labels,options})=>buttons(item,target.name+": "+prompt,
      options.map((v,j)=>[labels[j],v]),target.actor),
    "save.roll":async ({key,level})=>{
      const result=await runActivity(item,key,[target],{castLevel:level});
      if(!result||result.aborted)return null;
      return !tokens(result,"failedSaves").some(t=>sameToken(t,target));
    },
    "effect.remove":async ({kind,sameItem})=>{
      const prior=values(target.actor.effects).filter(e=>effectState(e).kind===kind&&(!sameItem||effectState(e).itemUuid===item.uuid));
      for(const effect of prior)await remove(effect);
    },
    "effect.apply":({kind,label,seconds,dependent,expiry,changes})=>createEffect(target.actor,item,{
      kind,name:item.name+" — "+label,seconds,parent:dependent?source:undefined,specialDuration:expiry,
      changes:changes.map(([,key])=>({key:"flags.midi-qol.disadvantage."+key,value:"1",type:"override",priority:20}))
    }),
    "notice.show":({text})=>khuzoeLog.info(target.name+" "+text)
  });
  return {uuid:target.uuid,contact};
}

export async function pulseHeatMetal(workflow, source, program="ongoing.heat",initial=false) {
  if (!source) return;
  await locked(`pulse:${source.uuid}`, async () => {
    const current=await resolve(source.uuid);
    if(!current||!activeEffect(current)||workflow.aborted)return;
    const sourceState=effectState(current),item=workflow.item;
    const known=new Map();
    let damage;
    await ongoing.run(program,{level:sourceState.castLevel??item.system.level,initial,
      previous:sourceState.lastPulseTurn??null,...currentTurn(item.actor)},{
      "target.resolve":async ({fallback})=>{
        const valid=t=>t?.actor&&currentScene(t);
        const prior=(sourceState.contacts??[]).filter(c=>c.contact);
        let contacts=(await Promise.all(prior.map(c=>resolve(c.uuid)))).map(doc).filter(valid);
        if(!contacts.length&&fallback==="selected")contacts=values(globalThis.game.user.targets).map(doc).filter(valid);
        if(!contacts.length)warn("nessuna creatura ancora a contatto. Per un nuovo contatto, bersaglia chi sta toccando lo stesso oggetto.");
        for(const t of contacts)known.set(t.uuid,t);
        return [...known.keys()];
      },
      "activity.roll":async ({key,targets,level})=>{
        damage=await runActivity(item,key,targets.map(id=>known.get(id)),{castLevel:level});
        return Boolean(damage&&!damage.aborted);
      },
      "target.each":async ({program,targets,damageType})=>{
        const outcomes=[];
        for(const id of targets){
          const t=known.get(id);
          outcomes.push(await heatContact(program,item,current,t,damageDealt(damage,t,damageType)));
        }
        return outcomes;
      },
      "effect.update":async ({contacts,lastPulseTurn})=>{
        if(await resolve(current.uuid))await updateDocumentSafely(current,{
          [`flags.${MODULE}.${STATE}.contacts`]:contacts,
          [`flags.${MODULE}.${STATE}.lastPulseTurn`]:lastPulseTurn
        });
      }
    });
  });
}

export async function castHolyWeapon(workflow) {
  const item=workflow.item,bearer=tokens(workflow)[0],weapon=await resolve(state(workflow).weaponUuid);
  let source,enchantments=[];
  try {
    await events.run("spell.proc.holy-weapon.cast",{weapon:!!weapon,bearer:!!bearer},{
      "effect.remove":async({kind,sameWeapon})=>{
        for(const old of values(bearer.actor.effects).filter(e=>effectState(e).kind===kind&&(!sameWeapon||effectState(e).weaponUuid===weapon.uuid)))
          await remove(await resolve(effectState(old).sourceUuid)??old);
      },
      "effect.start":async({seconds,unhide})=>{
        source=await startEffect(workflow,{seconds,unhide:[...unhide],data:{targetUuid:bearer.uuid,weaponUuid:weapon.uuid}});
        return !!source;
      },
      "item.enchant":async({seconds,property,kind})=>{
        enchantments=await utils().itemUtils.enchantItem(weapon,{
          name:item.name,img:item.img,origin:workflow.activity.uuid??item.uuid,
          duration:{value:seconds,units:"seconds",expiry:"turnStart",expired:false},
          system:{changes:[{key:"system.properties",value:property,type:"add",priority:20}]},
          flags:{[MODULE]:{[STATE]:{kind,itemUuid:item.uuid}}}
        });
        if(!enchantments?.length)throw Error("Holy Weapon: potenziamento dell'arma non riuscito.");
        await utils().documentUtils.makeDependent(source,enchantments);
      },
      "effect.apply":async({kind,seconds,bright:brightFeet,dim:dimFeet})=>{
        const bright=distanceInScene(brightFeet,bearer),dim=distanceInScene(dimFeet,bearer);
        const atl=globalThis.game.modules?.get?.("ATL")?.active;
        const changes=atl?[
          {key:"ATL.light.bright",value:String(bright),type:"upgrade",priority:20},
          {key:"ATL.light.dim",value:String(dim),type:"upgrade",priority:20}
        ]:[];
        const buff=await createEffect(bearer.actor,item,{
          kind,seconds,parent:source,groups:["roll","effect"],changes,
          data:{weaponUuid:weapon.uuid,sourceUuid:source.uuid,tokenUuid:bearer.uuid}
        });
        if(atl)return;
        const before={bright:Number(bearer.light?.bright??0),dim:Number(bearer.light?.dim??0)};
        const applied=events.runSync("spell.proc.holy-weapon.light",{bright,dim,currentBright:before.bright,currentDim:before.dim});
        await updateDocumentSafely(buff,{[`flags.${MODULE}.${STATE}.light`]:{before,applied}});
        await updateDocumentSafely(bearer,{"light.bright":applied.bright,"light.dim":applied.dim});
      }
    });
  } catch(error) {
    for(const effect of enchantments??[])await remove(effect);
    if(source)await remove(source);
    throw error;
  }
}

export async function holyWeaponDamage({document: effect, workflow} = {}) {
  if (!effect || !workflow || effectState(effect).kind !== "holy-weapon-target" || !activeEffect(effect)) return;
  const local=state(workflow),classification=workflow.activity?.attack?.type?.classification;
  await ongoing.run("ongoing.holy",{
    sameWeapon:workflow.item?.uuid===effectState(effect).weaponUuid,
    weaponAttack:workflow.activity?.type==="attack"&&(!classification||classification==="weapon")
  },{
    "event.claim":()=>{if(local.holyDamage)return false;local.holyDamage=true;return true;},
    "damage.addDice":({count,sides,type})=>utils().workflowUtils.bonusDamage(workflow,count+"d"+sides,{damageType:type})
  });
}

export async function restoreSpecialLight({document: effect} = {}) {
  const data = effectState(effect);
  if (data.kind !== "holy-weapon-target" || !data.light) return;
  const token = await resolve(data.tokenUuid);
  if (!token) return;
  const updates = {};
  for (const key of ["bright", "dim"]) {
    // A later manual change belongs to the user and must not be overwritten.
    if (Number(token.light?.[key]) === data.light.applied[key]) updates[`light.${key}`] = data.light.before[key];
  }
  if (Object.keys(updates).length) await updateDocumentSafely(token, updates);
}

export async function detonateHolyWeapon(workflow) {
  const item = workflow.item;
  const source = rootEffect(item);
  if (!source) return;
  await locked(`detonate:${source.uuid}`, async () => {
    if (!await resolve(source.uuid)) return;
    const bearer = doc(await resolve(effectState(source).targetUuid));
    const caster = casterToken(workflow);
    if (!bearer || !currentScene(bearer) || !currentScene(caster)) { warn("l'arma sacra non è nella scena corrente."); return; }
    const candidates = sceneCreatureChoices(bearer);
    const indexed=new Map(candidates.map(t=>[tokenUuid(t),t]));
    let result;
    await ongoing.run("ongoing.holy.burst",{level:effectState(source).castLevel??item.system.level},{
      "target.choose":async ({prompt,multiple})=>{
        const chosen=candidates.length?await selectTokens(item,prompt,candidates,multiple):[];
        if(!chosen||chosen.some(t=>!indexed.has(tokenUuid(t))))return null;
        return [...new Set(chosen.map(tokenUuid))];
      },
      "activity.roll":async ({key,targets,level})=>{
        result=await runActivity(item,key,targets.map(id=>indexed.get(id)),{castLevel:level});
        return Boolean(result&&!result.aborted);
      },
      "effect.apply":async ({kind,group,label,statuses,seconds,repeat})=>{
        // Blindness is independent of the source and survives concentration.
        for(const target of tokens(result,group))await createEffect(target.actor,item,{
          kind,name:item.name+" — "+label,statuses,seconds,
          changes:[{key:"flags.midi-qol.OverTime",type:"add",priority:20,
            value:`turn=${repeat.turn},allowIncapacitated=true,label=Holy Weapon,saveAbility=${repeat.ability},saveDC=${saveDC(item)},saveMagic=${repeat.magic},saveCount=1-`}]
        });
      },
      "effect.remove":()=>remove(source),
      "concentration.end":async ()=>remove(await resolve(effectState(source).concentrationUuid))
    });
  });
}

export async function healVampiricTouch(workflow) {
  const targets = tokens(workflow, "hitTargets");
  if (!events.runSync("spell.proc.vampiric-touch.contact",{hits:targets.length,healed:!!state(workflow).healed})) return;
  return whenDamageApplied(workflow, targets[0], "Vampiric Touch", applied => healVampiricDamage(workflow, targets[0], applied));
}

async function healVampiricDamage(workflow, target, applied) {
  const caster=casterToken(workflow),local=state(workflow);
  if(!caster?.object||local.healed)return;
  await ongoing.run("ongoing.touch",{},{
    "damage.measure":({type})=>damageDealt(applied,target,type),
    "event.claim":()=>{if(local.healed)return false;local.healed=true;return true;},
    // Preserve native healing modifiers and immunities.
    "healing.grant":({amount,magic})=>combatService().applyTokenDamage([
      {value:amount,type:"healing",properties:new Set(magic?["mgc"]:[])}
    ],amount,new Set([caster.object]),workflow.item,new Set(),{forceApply:true,noConcentrationCheck:true})
  });
}

export function chaosDice(workflow) {
  const {faces,count}=events.runSync("spell.proc.chaos-bolt.dice",{});
  for (const roll of values(workflow?.damageRolls)) {
    const dice = values(roll.dice?.length ? roll.dice : roll.terms).filter(term => Number(term.faces) === faces);
    const results = dice.flatMap(die => values(die.results).filter(result => result.active !== false && !result.discarded).map(result => Number(result.result)));
    if (results.length >= count) return results.slice(0, count);
  }
  return [];
}

export async function changeChaosDamage({workflow} = {}) {
  if (!workflow || !["chaosBolt", "chaosBoltBounce"].includes(activityKey(workflow.item, workflow.activity))) return;
  const local = state(workflow);
  if (local.chaos) return;
  const [first, second] = chaosDice(workflow);
  if(!Number.isInteger(first)||!Number.isInteger(second))return;
  local.chaos=await ongoing.run("ongoing.chaos",{first,second},{
    "choice.pick":({prompt,options})=>buttons(workflow.item,prompt,
      options.map(type=>[globalThis.CONFIG?.DND5E?.damageTypes?.[type]?.label??type,type])),
    "damage.retype":async ({type})=>{
      for(const roll of values(workflow.damageRolls))roll.options.type=type;
      workflow.defaultDamageType=type;
      await workflow.setDamageRolls(workflow.damageRolls);
    }
  });
}

export async function bounceChaosBolt(workflow) {
  const local = state(workflow);
  if (!local.chaos?.bounce || local.bounced) return;
  const target = tokens(workflow, "hitTargets")[0];
  if (!target || !currentScene(target)) return;
  local.bounced = true;
  const inherited = workflow.workflowOptions?.khuzoeSpecial ?? {};
  const visited = new Set(inherited.chain?.visited ?? []);
  for (const token of tokens(workflow)) visited.add(token.uuid);
  const choices=new Map();
  await ongoing.run("ongoing.chaos.bounce",{level:inherited.castLevel??level(workflow),visited:[...visited]},{
    "target.choose":async ({excluded,prompt})=>{
      const skip=new Set(excluded);
      const candidates=sceneCreatureChoices(target).filter(token=>!skip.has(token.uuid));
      if(!candidates.length)return null;
      for(const t of candidates)choices.set(tokenUuid(t),t);
      const next=(await selectTokens(workflow.item,prompt,candidates))?.[0];
      return choices.has(tokenUuid(next))?tokenUuid(next):null;
    },
    "activity.roll":({key,targets,level,visited})=>runActivity(workflow.item,key,targets.map(id=>choices.get(id)),{
      castLevel:level,chain:{visited:[...visited]}
    })
  });
}

// A secondary activity only performs its own operation. It must not restart
// the parent effect or pay for a second cast.
async function startSpecial(workflow){
  const key=activityKey(workflow.item,workflow.activity),program=specialEvent("spell.cast",key);
  const targets=tokens(workflow).map(t=>t.uuid);
  let source;
  await events.run(program,{targets,level:level(workflow),turn:heatTurn()},{
    "effect.start":async({seconds,unhide,contacts})=>{
      const data=contacts?{contacts:contacts.map(uuid=>({uuid,contact:true}))}:{};
      source=await startEffect(workflow,{seconds,unhide:[...unhide],data});
      return !!source;
    },
    "program.run":({program,input})=>program==="ongoing.touch"?healVampiricTouch(workflow):
      pulseHeatMetal(workflow,source,program,input.initial)
  });
}
const activities=new Map([
  ["mirrorImage",castMirrorImage],["dragonsBreath",castDragonBreath],
  ["heatMetal",startSpecial],["heatMetalPulse",workflow=>pulseHeatMetal(workflow,rootEffect(workflow.item))],
  ["holyWeapon",castHolyWeapon],["holyWeaponDismiss",detonateHolyWeapon],
  ["vampiricTouch",startSpecial],["vampiricTouchAttack",healVampiricTouch],
  ["chaosBolt",bounceChaosBolt],["chaosBoltBounce",bounceChaosBolt]
]);
export async function finishSpecialSpell({workflow} = {}) {
  if (!workflow || workflow.aborted) return;
  const local = state(workflow);
  if (local.finished) return;
  local.finished = true;
  await activities.get(activityKey(workflow.item, workflow.activity))?.(workflow);
}

export function registerSpecialSpells2014(api) {
  const macros = SPECIAL_SPELL_CATALOG.map(spell => api.registerFnMacro({
    source: MODULE, rules: "2014", identifier: spell.identifier,
    roll: [
      {pass: "itemPreTargeting", macro: prepareSpecialUse, priority: 20},
      {pass: "itemPreambleComplete", macro: prepareSpecialSpell, priority: 20},
      {pass: "itemDamageRoll", macro: changeChaosDamage, priority: 30},
      {pass: "itemRollFinished", macro: finishSpecialSpell, priority: 100}
    ]
  }));
  macros.push(api.registerFnMacro({
    source: MODULE, rules: "2014", identifier: SPECIAL_EFFECT,
    roll: [
      {pass: "targetAttackRollComplete", macro: redirectMirrorAttack, priority: 80},
      {pass: "actorDamageRollBonuses", macro: holyWeaponDamage, priority: 50}
    ],
    effect: [{pass: "deleted", macro: restoreSpecialLight, priority: 50}]
  }));
  return {macros, automations: SPECIAL_SPELL_AUTOMATIONS.map(automation => api.registerAutomation(automation))};
}
