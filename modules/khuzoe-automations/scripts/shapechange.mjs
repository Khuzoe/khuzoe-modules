import {khuzoeLog} from "./diagnostics.mjs";
import {plans,formId} from "./blocks/scenes.mjs";
import {decide} from "./blocks/form-events.mjs";
import {engineEdition} from "./editions.mjs";
import {listen as onCombat} from "./runtime/combat-provider.mjs";
import {toolkit,cancelChoice} from "./runtime/provider.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {setDocumentFlagSafely} from "./cat-compat.mjs";
import {snapshotItemUses, returnedItemUses} from "./transformation-resources.mjs";
import {calculateWildShapeOverflow} from "./wild-shape.mjs";

const MODULE = "khuzoe-automations";
const FLAG = "shapechange";
const TOKEN_FLAG = "shapechangeActor";
const DELTA_PENDING = "shapechangeDeltaPending";
const VERSION = "0.27.0";
const wrapped = Symbol("khuzoeShapechangeRevert");
const pending = new WeakMap();
const visualKeys = ["name", "width", "height", "alpha", "lockRotation", "texture", "ring", "sight", "detectionModes"];
let socket;
const values = collection => collection && !collection[Symbol.iterator] && !collection.values
  ? Object.values(collection) : Array.from(collection?.values?.() ?? collection ?? []);
const clone = value => foundry.utils.deepClone(value);
const stateOf = actor => actor?.flags?.[MODULE]?.[FLAG];
const tokenDocument = token => token?.document ?? token;
const activeGm = () => game.user?.isGM && game.users?.activeGM?.id === game.user.id;
const owns = (actor, user) => Boolean(user?.isGM || actor?.testUserPermission?.(user, "OWNER"));
const fail = message => { throw new Error(message); };
const report = error => {
  console.error("Khuzoe Automations | Shapechange", error);
  khuzoeLog.error(`Shapechange: ${error.message}`);
};

export const SHAPECHANGE_AUTOMATION = {
  source: MODULE, rules: "2014", type: "spell", identifier: "shapechange", version: VERSION,
  uuid: "Compendium.khuzoe-automations.KhuzoeSpells2014.Item.KhzShapechange01",
  notes: "Trasforma un bersaglio (oppure il lanciatore) in un actor visibile a chi lancia. Ritorno alla forma originale con fine concentrazione, durata o 0 PF."
};

export function canChooseShape(actor, user, same=false) {
  return Boolean(actor && (user?.isGM || actor.testUserPermission?.(user,"LIMITED")) &&
    decide("shape.source",{type:actor.type??null,transformed:!!actor.isPolymorphed,active:!!stateOf(actor),same}));
}

export function visibleShapes(user = game.user, targets=[]) {
  return values(game.actors).filter(actor => canChooseShape(actor,user,targets.length>0&&targets.every(t=>t.actor.uuid===actor.uuid)))
    .map(actor => ({uuid: actor.uuid, name: actor.name, img: actor.img}))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function selectShapechangeTarget(workflow) {
  const targets = values(workflow?.targets).map(tokenDocument);
  const caster=tokenDocument(workflow?.token);
  const facts=t=>({present:!!t?.actor&&!!t.parent,transformed:!!t?.actor?.isPolymorphed||!!stateOf(t?.actor)});
  const mode=decide("shape.target",{count:targets.length,caster:facts(caster),target:facts(targets[0])});
  if(mode==="multiple")fail("Seleziona una sola creatura, oppure nessuna per trasformare il lanciatore.");
  if(mode==="missing")fail("Il destinatario deve avere un token nella scena.");
  if(mode==="transformed")fail("La creatura è già trasformata: torna prima alla forma originale.");
  return mode==="caster"?caster:targets[0];
}

const appApi = globalThis.foundry?.applications?.api;
const Base = appApi?.HandlebarsApplicationMixin?.(appApi.ApplicationV2) ?? class {};
export class ShapechangePicker extends Base {
  #forms;
  #target;
  #label;
  #resolve;
  constructor({forms, target, resolve,label="Shapechange"}, options = {}) {
    super(options);
    this.#forms = forms;
    this.#label=label;
    this.#target = target;
    this.#resolve = resolve;
  }
  static DEFAULT_OPTIONS = {
    id: "khuzoe-shapechange-picker", tag: "form", classes: ["khz-shapechange-picker"],
    position: {width: 660, height: 650}, window: {icon: "fa-solid fa-wand-magic-sparkles", resizable: true},
    form: {closeOnSubmit: false, handler: ShapechangePicker.submit},
    actions: {choose: ShapechangePicker.submit, cancel: function () { return this.close(); }}
  };
  static PARTS = {main: {template: `modules/${MODULE}/templates/shapechange-picker.hbs`}};
  get title() { return this.#label+" · Scegli la forma"; }
  async _prepareContext(options) {
    return {...await super._prepareContext(options), forms: this.#forms, target: this.#target};
  }
  async _onRender(context, options) {
    await super._onRender(context, options);
    const normalize = text => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
    this.element.querySelector("[data-search]").addEventListener("input", event => {
      const query = normalize(event.target.value.trim());
      let count = 0;
      for (const card of this.element.querySelectorAll("[data-form]")) {
        card.hidden = !normalize(card.dataset.name).includes(query);
        if (!card.hidden) count++;
      }
      this.element.querySelector("[data-empty]").hidden = count > 0;
    });
  }
  static async submit(event) {
    event?.preventDefault();
    const selected = new FormData(this.form).get("formUuid");
    if (!this.#forms.some(form => form.uuid === selected)) return khuzoeLog.warn("Scegli una forma.");
    this.#resolve?.(selected);
    this.#resolve = null;
    await this.close();
  }
  async close(options) {
    this.#resolve?.(null);
    this.#resolve = null;
    return super.close(options);
  }
}

async function request(action, data) {
  if (game.user.isGM) return action === "transform"
    ? transformShapechange(data, game.user.id) : revertShapechange(data.actorUuid, game.user.id);
  if (!socket || !game.users.activeGM) fail("Serve un GM connesso per gestire la trasformazione.");
  return socket.executeAsGM(`shapechange.${action}`, data);
}

export async function prepareShapechange({workflow}) {
  if (!workflow) return true;
  try {
    if (!game.user.isGM && (!socket || !game.users.activeGM)) fail("Serve un GM connesso per gestire la trasformazione.");
    const target = selectShapechangeTarget(workflow);
    if (!workflow.targets?.size) workflow.setTargets(new Set([workflow.token]));
    const forms = visibleShapes(game.user,[target]);
    if (!forms.length) fail("Nessun actor visibile disponibile come nuova forma.");
    const sourceUuid = await new Promise((resolve, reject) => {
      new ShapechangePicker({forms, target: target.name, resolve}).render({force: true}).catch(reject);
    });
    if (!sourceUuid) return cancelChoice(workflow);
    pending.set(workflow, {sourceUuid, targetUuid: target.uuid,
      casterTokenUuid: tokenDocument(workflow.token)?.uuid, itemUuid: workflow.item.uuid,
      operation: foundry.utils.randomID(24)});
  } catch (error) { report(error); return true; }
}

export async function finishShapechange({workflow}) {
  const data = pending.get(workflow);
  pending.delete(workflow);
  if (!data || workflow.aborted) return;
  try { await request("transform", data); }
  catch (error) { report(error); }
}

export async function resolveForms(input,choose){
  const w=input.instance;
  const profile=formId(input.rule?.id??input.item?.system?.identifier);
  if(!profile)throw Error("Forma non disponibile.");
  const {group:key}=plans.runSync("scene.form."+profile,{save:w.activity?.type==="save"});
  const group=w[key];
  const candidates=values(group).map(tokenDocument).filter(t=>t?.actor);
  const targets=Array.from(new Map(candidates.map(t=>[t.uuid,t])).values());
  const errors=[];
  if(!targets.length)return {errors};
  const forms=visibleShapes(game.user,targets);
  if(!forms.length)throw Error("Non ci sono forme visibili.");
  const selection=await plans.run("scene.form.select",{options:forms.map(f=>f.uuid)},{
    "choice.pick":async()=>{
      const uuid=await (choose?.(forms)??new Promise((resolve,reject)=>{
        new ShapechangePicker({forms,target:targets.map(t=>t.name).join(", "),resolve,label:input.item.name})
          .render({force:true}).catch(reject);
      }));
      if(uuid&&!forms.some(f=>f.uuid===uuid))throw Error("Forma non disponibile.");
      return uuid?{uuid}:null;
    }
  });
  const sourceUuid=selection?.uuid;
  if(!sourceUuid||input.cancelled())return {errors};
  if(!forms.some(f=>f.uuid===sourceUuid))throw Error("Forma non disponibile.");
  const caster=tokenDocument(w.token);
  // A synthetic caster changes its actor UUID on transformation. Transform
  // that token last so the remaining operations can still resolve the source.
  targets.sort((a,b)=>Number(a.uuid===caster.uuid)-Number(b.uuid===caster.uuid));
  for(const target of targets){
    if(input.cancelled())break;
    try{
      await request("transform",{itemUuid:input.item.uuid,casterTokenUuid:caster.uuid,
       targetUuid:target.uuid,sourceUuid,operation:foundry.utils.randomID(24)});
    }catch(error){errors.push(error);}
  }
  return {errors};
}
export function shapechangeSettings(polymorph=false,mental=false) {
  const profile=plans.runSync("scene.form.settings",{polymorph:!!polymorph,mental:!!mental});
  return new dnd5e.dataModels.settings.TransformationSetting({
    effects:new Set(profile.effects),keep:new Set(profile.keep),merge:new Set(profile.merge),
    other:new Set(),spellLists:new Set(),minimumAC:"",tempFormula:"",transformTokens:false
  });
}

export async function validateShapechange(data, userId) {
  if (!game.user.isGM) fail("La trasformazione deve essere eseguita dal GM.");
  const user = game.users.get(userId);
  if (!user?.active) fail("Utente non disponibile.");
  const [item, target, casterToken, source] = await Promise.all([
    fromUuid(data.itemUuid), fromUuid(data.targetUuid), fromUuid(data.casterTokenUuid), fromUuid(data.sourceUuid)
  ]);
  const profile=formId(item?.system?.identifier);
  const polymorph=!!profile&&plans.runSync("scene.form."+profile).polymorph&&engineEdition(item)==="2014";
  if (item?.type !== "spell" || (!polymorph&&item.system.identifier !== "shapechange") || !owns(item.actor, user)) fail("Incantesimo o permessi del lanciatore non validi.");
  if (target?.documentName !== "Token" || casterToken?.documentName !== "Token"
    || !target.actor || !casterToken.actor || casterToken.actor.uuid !== item.actor.uuid
    || target.parent?.id !== casterToken.parent?.id) fail("Lanciatore e destinatario devono essere nella stessa scena.");
  if(polymorph&&!owns(target.actor,user))fail("Serve il GM per trasformare una pedina non di proprietà.");
  if (!user.isGM && target.hidden) fail("Il destinatario non è visibile.");
  if (game.actors.get(source?.id) !== source || !canChooseShape(source, user)) fail("La forma scelta non è più disponibile o visibile al lanciatore.");
  if (!canChooseShape(source,user,source.uuid===target.actor.uuid)) fail("Scegli una forma diversa da quella attuale.");
  if (!data.operation || typeof data.operation !== "string" || data.operation.length > 64) fail("Richiesta non valida.");
  return {item, target, source, user, polymorph};
}

function resourceSnapshot(actor,types) {
  const retained = values(actor.items).filter(item => types.includes(item.type));
  const items = snapshotItemUses(retained);
  return {spells: Object.fromEntries(Object.entries(actor.system.spells ?? {}).map(([key, slot]) => [key, Number(slot.value ?? 0)])), items};
}

function snapshotToken(token) {
  const data = token.toObject();
  return Object.fromEntries([...visualKeys, "actorId", "actorLink", "delta"].filter(key => key in data).map(key => [key, clone(data[key])]));
}

function transformationAppearance(actor, token, sourceName) {
  const prototype = actor.prototypeToken.toObject();
  const update = Object.fromEntries(visualKeys.filter(key => key in prototype).map(key => [key, clone(prototype[key])]));
  update.name = `${token.name} (${sourceName})`;
  // Ownership of vision is a property of the placed token, not the form prototype.
  if (update.sight) update.sight.enabled = token.sight.enabled;
  return {...update, actorId: actor.id, actorLink: true};
}

async function concentrationFor(item) {
  return await toolkit()?.utils?.effectUtils?.getConcentrationEffect?.(item.actor, item) ?? null;
}

export async function transformShapechange(data, userId) {
  const prior = values(game.actors).find(actor => stateOf(actor)?.operation === data.operation);
  if (prior && game.user.isGM && game.users.get(userId)?.active && stateOf(prior).userId === userId
    && stateOf(prior).targetUuid === data.targetUuid && stateOf(prior).itemUuid === data.itemUuid) return prior.uuid;
  const validated = await validateShapechange(data, userId);
  return withDocumentLock(validated.target, "shapechange", async () => {
    const duplicate = values(game.actors).find(actor => stateOf(actor)?.operation === data.operation
      && stateOf(actor)?.userId === userId);
    if (duplicate) return duplicate.uuid;
    const {item, target, source, polymorph} = await validateShapechange(data, userId);
    const concentration = await concentrationFor(item);
    const status=decide("shape.start",{transformed:!!target.actor.isPolymorphed,active:!!stateOf(target.actor),
      concentration:!!concentration&&!concentration.disabled&&!concentration.duration?.expired});
    if(status==="transformed")fail("La creatura è già trasformata.");
    if(status==="missing")fail("La concentrazione della trasformazione non è attiva. Controlla la gestione della concentrazione del sistema e di Midi-QOL.");
    const original = target.actor;
    const hp=original.system.attributes.hp;
    const {mass,mental:animal,seconds,hp:formHP}=plans.runSync("scene.form."+formId(item.system.identifier),{
      hp:hp.value,max:hp.max??null,tempMax:hp.tempmax??0,formMax:source.system.attributes.hp.max
    });
    const resources=decide("shape.resources",{polymorph,mass,hp:hp.value,seconds,self:original.uuid===item.actor.uuid,
      now:Number(game.time.worldTime)});
    const state = {polymorph,mass,originalHP:resources.originalHP,operation: data.operation, userId, targetUuid: target.uuid, itemUuid: item.uuid,
      originalActorUuid: original.uuid, casterActorUuid: item.actor.uuid,
      concentrationUuid: concentration.uuid, concentrationId: concentration.id,
      self: original.uuid === item.actor.uuid, original: snapshotToken(target),
      resources: resources.retain?resourceSnapshot(original,resources.types):{items:{},spells:{}}, expiresAt: resources.expiresAt};
    let transformed;
    try {
      // A detached, in-memory host forces the native world-Actor path. The native
      // synthetic path edits embedded data and the linked path changes every active
      // token on the GM's canvas. Neither is suitable for a single targeted token.
      const host = new original.constructor(original.toObject());
      const hook = Hooks.on("dnd5e.transformActorV2", (actor, _source, created, _settings, options) => {
        if (actor !== host || options.khuzoeShapechange !== data.operation) return;
        created.flags ??= {};
        created.flags[MODULE] ??= {};
        created.flags[MODULE][FLAG] = clone(state);
        // The native transformation clones all flags, including Tokenizer's last
        // export event. Never let that receipt publish the runtime copy as an NPC.
        created.flags["cripta-wiki-sync"] ??= {};
        created.flags["cripta-wiki-sync"].excludeFromSync = true;
        if (created.flags["khuzoe-tokenizer"]) delete created.flags["khuzoe-tokenizer"].syncEvent;
        Object.assign(created.system.attributes.hp,formHP);
        if(resources.copyConcentration&&!values(created.effects).some(e=>(e._id??e.id)===concentration.id)){
          const data=concentration.toObject?.();
          if(data)(created.effects??=[]).push(data);
        }
      });
      try { await host.transformInto(source, shapechangeSettings(polymorph,animal), {renderSheet: false, khuzoeShapechange: data.operation}); }
      finally { Hooks.off("dnd5e.transformActorV2", hook); }
      transformed = values(game.actors).find(actor => stateOf(actor)?.operation === data.operation);
      if (!transformed) fail("Impossibile creare la nuova forma.");
      await transformed.update({[`flags.${MODULE}.${FLAG}.retainedEffects`]: values(original.effects)
        .filter(effect => transformed.effects.has(effect.id)).map(effect => effect.id)});
      if (state.self) {
        const copied = transformed.effects.get(state.concentrationId);
        const copiedItem = transformed.items.get(item.id);
        if (!copied || (!copiedItem&&!polymorph)) fail("Impossibile conservare l'incantesimo nella nuova forma.");
        if(copiedItem)await copied.update({origin: copiedItem.uuid});
      }
      await transformed.createEmbeddedDocuments("ActiveEffect", [{
        name: item.name+" · Forma attiva", img: item.img, origin: item.uuid,
        type: "base", showIcon: 1,
        duration: {value: seconds, units: "seconds", expiry: "updateWorldTime", expired: false},
        start: {time: game.time.worldTime},
        system: {changes: []}, flags: {[MODULE]: {shapechangeController: true}}
      }]);
      const currentConcentration = await fromUuid(state.concentrationUuid);
      if (!currentConcentration || currentConcentration.disabled) fail("La concentrazione è terminata durante la scelta della forma.");
      // A synthetic caster ceases to be addressable by its old Actor UUID after
      // the token swap; its copied concentration is the live authority instead.
      if (state.self && original.isToken) {
        const copied = transformed.effects.get(state.concentrationId);
        if (!copied) fail("Impossibile conservare la concentrazione nella nuova forma.");
        await transformed.update({[`flags.${MODULE}.${FLAG}.concentrationUuid`]: copied.uuid});
      }
      await target.update({...transformationAppearance(transformed, target, source.name),
        [`flags.${MODULE}.${TOKEN_FLAG}`]: transformed.uuid}, {khuzoeShapechange: true});
      installRevert(transformed);
      return transformed.uuid;
    } catch (error) {
      // A failed swap must never delete the actor to which a token now points.
      transformed ??= values(game.actors).find(actor => stateOf(actor)?.operation === data.operation);
      if (transformed && !tokensFor(transformed).length) await transformed.delete({khuzoeShapechangeCleanup: true});
      throw error;
    }
  });
}

function tokensFor(actor) {
  return values(game.scenes).flatMap(scene => values(scene.tokens)).filter(token => token.actorId === actor.id);
}

export function resourceReturnUpdates(original, transformed, state) {
  const updates = {};
  for (const [key, start] of Object.entries(state.resources.spells)) {
    const current = transformed.system.spells?.[key]?.value;
    const destination = original.system.spells?.[key];
    if (Number.isFinite(current) && destination) {
      const restored=decide("shape.slot",{start,current,destination:Number(destination.value??0),
        maximum:destination.max==null?null:Number(destination.max)});
      if(restored!==null)updates[`system.spells.${key}.value`]=restored;
    }
  }
  const retained = Object.keys(state.resources.items).map(id => transformed.items.get(id)).filter(Boolean);
  const items = returnedItemUses(original, state.resources.items, snapshotItemUses(retained));
  if (items.length) updates.items = items;
  const hp=original.system.attributes.hp,current=Number(transformed.system.attributes.hp.value);
  const overflow=Number(state.pendingOverflow?.amount??0);
  {
    const changed=plans.runSync("scene.form.return",{mass:!!state.mass,current,overflow,
      hp:Number(hp.value),max:Number(hp.effectiveMax??hp.max??0),temp:Math.max(0,Number(hp.temp??0)),
      start:Number(state.originalHP??0)});
    if(changed){
      updates["system.attributes.hp.temp"]=changed.temp;
      updates["system.attributes.hp.value"]=changed.value;
    }
  }
  return updates;
}

export async function revertShapechange(actorUuid, userId) {
  if (!game.user.isGM) fail("Il ritorno alla forma originale deve essere eseguito dal GM.");
  const actor = await fromUuid(actorUuid);
  if (!stateOf(actor)) return null;
  const state = stateOf(actor);
  const user = game.users.get(userId);
  const caster = await fromUuid(state.casterActorUuid);
  if (!user?.active || !(owns(actor, user) || owns(caster, user))) fail("Non puoi terminare questa trasformazione.");
  return withDocumentLock({uuid: state.targetUuid}, "shapechange", async () => {
    if (game.actors.get(actor.id) !== actor) return null;
    const token = await fromUuid(state.targetUuid);
    const base = game.actors.get(state.original.actorId);
    if (!token || !base) fail("Il token o l'actor originale non è disponibile. La copia di recupero è stata conservata.");
    const isForm = token.actorId === actor.id;
    const isRestored = token.actorId === state.original.actorId && token.flags?.[MODULE]?.[TOKEN_FLAG] === actor.uuid;
    if (!isForm && !isRestored) fail("Il token è stato modificato dopo Shapechange: la copia di recupero è stata conservata.");
    const replacement = foundry.data.operators.ForcedReplacement.create;
    const {delta, ...appearance} = state.original;
    const hasDelta = !appearance.actorLink && delta != null;
    if (isForm) {
      // v14 computes the diff against the previous, linked token. Its ActorDelta
      // does not exist until the update that detaches it has completed.
      const update = Object.fromEntries(Object.entries(clone(appearance)).map(([key, value]) =>
        [key, value && typeof value === "object" ? replacement(value) : value]));
      if (hasDelta) update[`flags.${MODULE}.${DELTA_PENDING}`] = actor.uuid;
      await token.update(update, {khuzoeShapechange: true});
    }
    if (token.actorId !== base.id || token.actorLink !== appearance.actorLink || !token.actor) {
      fail("Ritorno alla forma originale interrotto. La copia di recupero è stata conservata.");
    }
    // Clear the pending marker in the same write as the delta. A retry after
    // losing the response must never replay it over restored uses or HP.
    if (hasDelta && (isForm || token.flags?.[MODULE]?.[DELTA_PENDING] === actor.uuid)) {
      if (!token.delta) fail("Dati del token non pronti. La copia di recupero è stata conservata.");
      await token.update({delta: replacement(clone(delta)), [`flags.${MODULE}.${DELTA_PENDING}`]: foundry.data.operators.ForcedDeletion.create()},
        {khuzoeShapechange: true});
      if (token.flags?.[MODULE]?.[DELTA_PENDING] || !token.actor || token.actorId !== base.id || token.actorLink) {
        fail("Ripristino dei dati del token interrotto. La copia di recupero è stata conservata.");
      }
    }
    // ActorDelta mutations can replace the synthetic Actor and its effect maps.
    // Resolve each effect from its current parent, and deduplicate by full UUID
    // (the original and transformed actors intentionally share effect IDs).
    const removedEffects = new Set();
    const removeEffect = async uuid => {
      if (!uuid || removedEffects.has(uuid)) return;
      const separator = uuid.lastIndexOf(".ActiveEffect.");
      if (separator < 0) return;
      const parent = await fromUuid(uuid.slice(0, separator));
      const effect = parent?.effects?.get(uuid.slice(separator + ".ActiveEffect.".length));
      if (effect) await effect.delete();
      removedEffects.add(uuid);
    };
    // Effects which ended on the transformed creature must not reappear when its
    // original delta is restored, notably its own concentration on another spell.
    for (const id of state.retainedEffects ?? []) {
      const copy = actor.effects.get(id);
      const effect = token.actor.effects.get(id);
      if (effect && (!copy || copy.disabled || copy.duration?.expired)) await removeEffect(effect.uuid);
    }
    const original = token.actor;
    // One atomic update makes recovery retries idempotent, including retained uses
    // and already-resolved damage overflowing from the form's HP pool.
    if (original.getFlag(MODULE, "shapechangeRestored") !== state.operation) {
      await original.update({...resourceReturnUpdates(original, actor, state),
        [`flags.${MODULE}.shapechangeRestored`]: state.operation}, {
        khuzoeShapechange: true, ...(state.self ? {dnd5e: {concentrationCheck: false}} : {})
      });
    }
    const sharing=state.polymorph&&values(game.actors).some(other=>other!==actor&&
       stateOf(other)?.concentrationUuid===state.concentrationUuid&&tokensFor(other).length);
    const cleanup=decide("shape.finish",{polymorph:!!state.polymorph,shared:!!sharing,self:!!state.self});
    if(cleanup.removeConcentration)await removeEffect(state.concentrationUuid);
    if (cleanup.removeCopy) {
      await removeEffect(`${token.actor.uuid}.ActiveEffect.${state.concentrationId}`);
    }
    await token.unsetFlag(MODULE, TOKEN_FLAG);
    await actor.sheet?.close();
    if (!tokensFor(actor).length) await actor.delete({khuzoeShapechangeCleanup: true});
    return original.uuid;
  });
}

function installRevert(actor) {
  if (!stateOf(actor) || actor[wrapped]) return;
  // Native sheet/context-menu restore delegates here only for our temporary actor.
  // The native implementation restores all active tokens and assumes the GM scene.
  Object.defineProperty(actor, wrapped, {value: true});
  actor.revertOriginalForm = async () => {
    try { return await request("revert", {actorUuid: actor.uuid}); }
    catch (error) { report(error); return null; }
  };
}

const ending = new Set();
async function endOnGm(actor) {
  if (!activeGm() || ending.has(actor.uuid)) return;
  ending.add(actor.uuid);
  try {
    const token = await fromUuid(stateOf(actor)?.targetUuid);
    if (token?.actorId !== actor.id && token?.flags?.[MODULE]?.[TOKEN_FLAG] !== actor.uuid) return;
    await revertShapechange(actor.uuid, game.user.id);
  }
  catch (error) { report(error); }
  finally { ending.delete(actor.uuid); }
}

async function checkLifetimes() {
  if (!activeGm()) return;
  for (const actor of values(game.actors).filter(actor => stateOf(actor))) {
    const state = stateOf(actor);
    const token = await fromUuid(state.targetUuid);
    if (token?.actorId !== actor.id) {
      if (token?.actorId === state.original.actorId && token.flags?.[MODULE]?.[TOKEN_FLAG] === actor.uuid)
        await endOnGm(actor);
      continue;
    }
    const concentration = await fromUuid(state.concentrationUuid);
    if(decide("shape.end",{concentration:!!concentration&&!concentration.disabled&&!concentration.duration?.expired,
      now:Number(game.time.worldTime),expiresAt:state.expiresAt??null,hp:Number(actor.system.attributes.hp.value),
      mass:!!state.mass,temporary:Number(actor.system.attributes.hp.temp??0)}))await endOnGm(actor);
  }
}

function concentrationEnded(effect) {
  if (!activeGm()) return;
  for (const actor of values(game.actors)) {
    const state = stateOf(actor);
    if (!state) continue;
    if(decide("shape.effect",{source:effect.uuid===state.concentrationUuid,own:effect.parent?.uuid===actor.uuid,
      controller:!!effect.flags?.[MODULE]?.shapechangeController,self:!!state.self,copy:effect.id===state.concentrationId})){
      void endOnGm(actor);
    }
  }
}

export function registerShapechange(api) {
  return {automations: [api.registerAutomation(SHAPECHANGE_AUTOMATION)], macros: [api.registerFnMacro({
    source: MODULE, rules: "2014", identifier: "shapechange", roll: [
      {pass: "itemPreItemRoll", macro: prepareShapechange, priority: 10},
      {pass: "itemRollFinished", macro: finishShapechange, priority: 100}
    ]
  })]};
}

Hooks.once("socketlib.ready", () => {
  socket = socketlib.registerModule(MODULE);
  socket.register("shapechange.transform", function (data) { return transformShapechange(data, this.socketdata.userId); });
  socket.register("shapechange.revert", function (data) { return revertShapechange(data.actorUuid, this.socketdata.userId); });
});
Hooks.on("createActor", installRevert);
Hooks.on("preDeleteActor", (actor, options, userId) => {
  if (!stateOf(actor) || options.khuzoeShapechangeCleanup) return;
  if (userId === game.user.id) void actor.revertOriginalForm();
  return false;
});
Hooks.once("ready", () => {
  values(game.actors).forEach(installRevert);
  const module = game.modules.get(MODULE);
  module.api = {...module.api, revertShapechange: actor => request("revert", {actorUuid: actor?.uuid ?? actor})};
  void checkLifetimes().catch(report);
});
Hooks.on("updateWorldTime", () => { void checkLifetimes().catch(report); });
Hooks.on("updateUser", (_user, changes) => { if ("active" in changes) void checkLifetimes().catch(report); });
Hooks.on("deleteActiveEffect", concentrationEnded);
Hooks.on("updateActiveEffect", (effect, changes) => {
  if (changes.disabled === true || foundry.utils.getProperty(changes, "duration.expired") === true) concentrationEnded(effect);
});
Hooks.on("updateActor", (actor, changes) => {
  const state=stateOf(actor);
  if(!state)return;
  const changed=key=>foundry.utils.hasProperty(changes,"system.attributes.hp."+key)?Number(actor.system.attributes.hp[key]??0):null;
  if(decide("shape.end",{mass:!!state.mass,hp:changed("value"),temporary:changed("temp")}))void endOnGm(actor);
});
onCombat("midi-qol.preItemRoll", workflow => {
  if (!stateOf(workflow.actor)) return;
  const concentration = workflow.activity?.duration?.concentration ?? workflow.item?.system?.properties?.has?.("concentration");
  if (!decide("shape.prevent",{transformed:true,concentration:!!concentration})) return;
  // Starting a new concentration spell would delete the temporary caster midway
  // through its own workflow. Abort before resource consumption instead.
  khuzoeLog.warn("Torna alla forma originale prima di lanciare un nuovo incantesimo a concentrazione.");
  return false;
});
onCombat("midi-qol.preTargetDamageApplication", async (token, data) => {
  const actor = tokenDocument(token)?.actor;
  if (!stateOf(actor) || !data?.damageItem) return;
  const amount = calculateWildShapeOverflow(actor, data.damageItem);
  await setDocumentFlagSafely(actor, MODULE, `${FLAG}.pendingOverflow`, {amount});
});
Hooks.on("getHeaderControlsApplicationV2", (app, controls) => {
  const actor = app.actor ?? app.document;
  if (!stateOf(actor) || !actor.isOwner) return;
  app.options.actions.khuzoeShapechangeRevert = () => actor.revertOriginalForm();
  controls.push({action: "khuzoeShapechangeRevert", label: "Torna alla forma originale", icon: "fa-solid fa-person"});
});
