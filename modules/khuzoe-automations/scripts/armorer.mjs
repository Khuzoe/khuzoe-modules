import {featureValue as policy} from "./blocks/feature-events.mjs";
import {plans as fallbackTraits} from "./blocks/traits.mjs";
import {legacy,plans as legacyPlans} from "./blocks/legacy-classes.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {toolkit} from "./runtime/provider.mjs";
import {passive} from "./engine/programs.mjs";
import {executionId, writeBalances} from "./automation-runtime.mjs";
import {RELEASE_VERSION} from "./release.mjs";
import {withDocumentLock} from "./operation-locks.mjs";
import {updateDocumentSafely} from "./cat-compat.mjs";
import {removeOwnedTemporaryHP} from "./temporary-hp.mjs";

const modelOptions=policy("armor.options");
const MODULE = "khuzoe-automations";
const MODEL_EFFECT = "khuzoe-armorer-model";
const MARK = "khuzoe-thunder-gauntlets-mark";
const values = collection => Array.from(collection?.contents ?? collection?.values?.() ?? (Array.isArray(collection) ? collection : Object.values(collection ?? {})));
const slug = text => String(text ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const automated = item => item?.flags?.cat?.automation?.source === MODULE && !item.isSuppressed && !item.disabled;
const feature = (actor, identifier) => values(actor?.items).find(item => item.type === "feat" && item.system?.identifier === identifier && automated(item));
const state = actor => actor?.flags?.[MODULE]?.armorer ?? {};
const userId = actor => toolkit().utils.queryUtils?.firstOwner?.(actor, true) ?? game.user.id;
const inform = message => khuzoeLog.warn(message);
export const ARMORER_IDS = Object.freeze({armor: "arcane-armor", model: "armor-model", gauntlets: "thunder-gauntlets",
  field: "defensive-field", launcher: "lightning-launcher", steps: "powered-steps", dampening: "dampening-field"});
const definitions = [
  ["armor", "KhzArcaneArmor01", "Arcane Armor", "Configura Guardian/Infiltrator e la caratteristica delle armi. L'associazione a un'armatura è facoltativa e non richiede che sia indossata; togliere o cambiare armatura non disattiva i benefici né rimuove i PF temporanei."],
  ["model", "KhzArmorModel001", "Armor Model", "Scelta Guardian/Infiltrator; selezione Intelligenza o caratteristica ordinaria per le armi. Configurabile anche senza Arcane Armor o armatura associata."],
  ["gauntlets", "KhzThunderGaunt1", "Thunder Gauntlets", "1d8 tuono. Chi viene colpito ha svantaggio contro altre creature fino all'inizio del prossimo turno dell'Armorer. Utilizzabile anche senza armatura o modello configurato."],
  ["field", "KhzDefensField01", "Defensive Field", "Azione bonus: sostituisce i PF temporanei con il livello da artefice. Usi pari alla competenza, recuperati al riposo lungo. Utilizzabile anche senza armatura o modello configurato."],
  ["launcher", "KhzLightLaunch01", "Lightning Launcher", "1d6 fulmine, gittata 90/300 piedi; propone 1d6 extra dopo un colpo a segno una volta in ciascun proprio turno. Utilizzabile anche senza armatura o modello configurato."],
  ["steps", "KhzPoweredSteps1", "Powered Steps", "+5 piedi alla velocità sul terreno con il modello Infiltrator selezionato, anche senza armatura."],
  ["dampening", "KhzDampenField01", "Dampening Field", "Vantaggio a Furtività con il modello Infiltrator selezionato, anche senza armatura; si compensa normalmente con lo svantaggio."]
];
export const ARMORER_AUTOMATIONS = definitions.map(([key, id, name, notes]) => ({source: MODULE, type: "feat", key, identifier: ARMORER_IDS[key], name, notes,
  rules: "2014", version: RELEASE_VERSION, uuid: `Compendium.khuzoe-automations.KhuzoeClassFeatures2014.Item.${id}`}));
for (const [key, id] of [["gauntlets", "KhzThunderWeap01"], ["launcher", "KhzLaunchWeap001"]]) {
  const base = ARMORER_AUTOMATIONS.find(entry => entry.key === key);
  ARMORER_AUTOMATIONS.push({...base, type: "weapon", uuid: `Compendium.khuzoe-automations.KhuzoeClassFeatures2014.Item.${id}`});
}
export function getArmorerAutomation(item) {
  let identifier = item?.system?.identifier, rules = item?.system?.source?.rules;
  // This one audited import is tagged 2024 but has the complete 2014 rule text.
  // Never convert arbitrary 2024 class features or generic unidentified Items.
  if (item?.type === "feat" && !identifier && slug(item.name) === "defensive-field") {
    const text = String(item.system?.description?.value ?? "").replace(/<[^>]*>/g, " ");
    if (/temporary hit points equal to your level in this class/i.test(text) && /proficiency bonus/i.test(text) && /long rest/i.test(text)) {
      identifier = ARMORER_IDS.field; rules = "2014";
    }
  }
  return ARMORER_AUTOMATIONS.find(entry => entry.type === item?.type && entry.identifier === identifier && entry.rules === rules) ?? null;
}
export async function applyArmorerAlias(item, automation, apply) {
  if (!ARMORER_AUTOMATIONS.includes(automation)) return apply();
  const old = {"system.identifier": item.system.identifier ?? "", "system.source.rules": item.system.source?.rules ?? "2024"};
  if (old["system.identifier"] === automation.identifier && old["system.source.rules"] === automation.rules) return apply();
  await updateDocumentSafely(item, {"system.identifier": automation.identifier, "system.source.rules": automation.rules});
  try {
    const result = await apply();
    if (item.flags?.cat?.automation?.source !== MODULE || item.flags.cat.automation.version !== automation.version) throw new Error("Armorer · Automazione non applicata.");
    return result;
  } catch (error) { await updateDocumentSafely(item, old); throw error; }
}
export function prepareArmorerUpdate(item, changes) {
  if (changes.flags?.cat?.automation?.source !== MODULE || !Object.values(ARMORER_IDS).includes(changes.system?.identifier ?? item.system?.identifier)) return;
  if (item.img) changes.img = item.img;
  changes.flags[MODULE] = {...changes.flags[MODULE], ...(item.flags?.[MODULE] ?? {})};
  if ((changes.system.identifier ?? item.system.identifier) === ARMORER_IDS.field) {
    changes.system.uses = {...structuredClone(policy("field")),spent:Number(item.system?.uses?.spent??0)};
  }
  if (item.type === "weapon") {
    const source = item.toObject?.().system ?? item.system;
    const previousFlags = structuredClone(item.toObject?.().flags ?? item.flags ?? {});
    delete previousFlags["chris-premades"];
    delete previousFlags.cat;
    changes.flags = {...previousFlags, ...changes.flags, dnd5e: {...previousFlags.dnd5e, ...changes.flags.dnd5e}};
    const retained = values(item.effects).filter(effect => !effect.flags?.[MODULE]?.armorerFeature)
      .map(effect => effect.toObject?.() ?? structuredClone(effect));
    changes.effects = [...retained, ...(changes.effects ?? []).filter(effect => !retained.some(old => old._id === effect._id))];
    // Keep infusions, magic bonuses, custom base damage and physical item data.
    for (const key of ["damage", "magicalBonus", "properties", "quantity", "weight", "price", "container", "proficient", "attunement", "attuned"]) {
      if (source[key] !== undefined) changes.system[key] = structuredClone(source[key]);
    }
  }
}
export function artificerLevel(actor) {
  return Number(actor?.classes?.artificer?.system?.levels ?? values(actor?.items)
    .find(item => item.type === "class" && ["artificer", "artefice"].includes(item.system?.identifier))?.system?.levels ?? 0);
}
export function boundArmor(actor) {
  const data = state(actor);
  return values(actor?.items).find(item => item.uuid === data.armorUuid && item.type === "equipment");
}
export function activeArmorModel(actor) {
  const data = state(actor);
  return legacy("armor.active",{feature:!!(feature(actor,ARMORER_IDS.armor)||feature(actor,ARMORER_IDS.model)),
    dead:values(actor?.statuses).includes("dead"),model:data.model??null});
}
function combatFor(actor) {
  return [globalThis.game?.combat, ...values(globalThis.game?.combats)]
    .find(combat => combat?.started && values(combat.combatants).some(c => c.actor?.uuid === actor?.uuid));
}
export function launcherTurn(actor) {
  const combat = combatFor(actor);
  const window=policy("launcher.turn",{combat:!!combat,ownTurn:combat?.combatant?.actor?.uuid===actor.uuid,seconds:Number(game.time?.worldTime)||0});
  if (!combat) return "world:"+window;
  if (!window) return null;
  return `${combat.id}:${combat.round}:${combat.turn}`;
}
const canonicalField = actor => values(actor?.items).filter(item => item.type === "feat" && item.system?.identifier === ARMORER_IDS.field && automated(item));
const fieldSpent = actor => Math.max(0, ...canonicalField(actor).map(item => Number(item.system?.uses?.spent ?? 0)));
/** D&D5e's activity RangeField has no persisted long range for a feat.
 * Supply derived data just as a weapon activity inherits it from its Item. */
export function prepareArmorerActivity(activity) {
  const item = activity?.item;
  if (!automated(item) || item.type !== "feat" || item.system?.identifier !== ARMORER_IDS.launcher || activity.type !== "attack") return;
  activity.range.long = policy("launcher").long;
}
function armorChoices(actor) {
  return values(actor?.items).filter(item => item.type === "equipment"
    && modelOptions.types.includes(item.system?.type?.value ?? item.system?.armor?.type));
}
async function chooseModel(actor) {
  return toolkit().utils.dialogUtils.buttonDialog("Armor Model", "<p>Scegli il modello dell'armatura. Devi avere a disposizione gli strumenti da fabbro.</p>",
    [...modelOptions.models.map(key=>[key==="guardian"?"Guardian":"Infiltrator",key]),["Annulla",false]], {userId: userId(actor)});
}
async function chooseAbility(actor) {
  return toolkit().utils.dialogUtils.buttonDialog("Armi dell'armatura", "<p>Quale caratteristica vuoi usare per colpire e per i danni delle armi dell'armatura?</p>",
    [...modelOptions.abilities.map(key=>[key==="int"?"Intelligenza":"Forza / Destrezza",key]),["Annulla",false]], {userId: userId(actor)});
}
function defensiveField(actor,spent=fieldSpent(actor)){
  return legacy("field",{level:artificerLevel(actor),temp:Number(actor.system?.attributes?.hp?.temp??0),
    prof:Number(actor.system?.attributes?.prof??0),spent});
}
export async function prepareArmorerUse({workflow, document} = {}) {
  const item = workflow?.item ?? document, actor = workflow?.actor ?? item?.actor;
  if (!item || !actor || workflow?.aborted) return;
  const id = item.system?.identifier;
  if (id === ARMORER_IDS.armor) {
    const choices = armorChoices(actor);
    const selected = choices.length ? await toolkit().utils.dialogUtils.buttonDialog("Arcane Armor", "<p>Puoi associare un'armatura dell'inventario oppure continuare senza. Non è necessario indossarla.</p>",
      [["Continua senza armatura", "none"], ...choices.map(armor => [armor.name, armor.uuid]), ["Annulla", false]], {userId: userId(actor)}) : "none";
    if (!selected) return true;
    const armorUuid = selected === "none" ? null : selected;
    const model = state(actor).model ?? await chooseModel(actor);
    const ability = state(actor).ability ?? await chooseAbility(actor);
    if (!model || !ability) return true;
    workflow.khuzoeArmorerChoice = {action: "bind", armorUuid, model, ability};
  } else if (id === ARMORER_IDS.model) {
    const model = await chooseModel(actor);
    if (!model) return true;
    const ability = await chooseAbility(actor);
    if (!ability) return true;
    workflow.khuzoeArmorerChoice = {action: "model", model, ability};
  } else if ([ARMORER_IDS.field, ARMORER_IDS.gauntlets, ARMORER_IDS.launcher].includes(id)) {
    // Explicit uses are allowed independently of equipment and model setup.
    const field=id===ARMORER_IDS.field?defensiveField(actor):null;
    if (field && !field.ready) {
      inform("Defensive Field: non rimangono usi prima del prossimo riposo lungo."); return true;
    }
    if (field?.replacement) {
      const yes = await toolkit().utils.dialogUtils.buttonDialog("Defensive Field", `<p>Sostituire i ${Number(actor.system.attributes.hp.temp)} PF temporanei attuali con ${artificerLevel(actor)} PF temporanei, consumando un uso?</p>`,
        [["Sostituisci", true], ["Annulla", false]], {userId: userId(actor)});
      if (!yes) return true;
    }
    if (workflow.activity?.type === "attack") {
      if (!policy("armor.attack",{count:values(workflow.targets).length})) { inform(`${item.name}: scegli un solo bersaglio per questo attacco.`); return true; }
      const activity = workflow.activity.toObject?.() ?? structuredClone(workflow.activity);
      activity.attack.ability=legacy("armor.ability",{ordinary:state(actor).ability==="ordinary",gauntlets:id===ARMORER_IDS.gauntlets});
      toolkit().utils.workflowUtils.setActivity(workflow, activity);
    }
  }
}

let socket;
function setupSocket() {
  if (socket || !globalThis.socketlib) return;
  socket = socketlib.registerModule(MODULE);
  socket.register("khuzoeArmorer", executeArmorerCommand);
}
async function command(actor, data) {
  setupSocket();
  const gm = toolkit().utils.queryUtils?.gmUser?.() ?? game.users?.activeGM;
  const payload = {...data, actorUuid: actor.uuid};
  if (gm?.id && gm.id !== game.user.id) {
    if (!socket) throw new Error("Armorer: collegamento al GM non disponibile.");
    return socket.executeAsUser("khuzoeArmorer", gm.id, payload);
  }
  return executeArmorerCommand(payload);
}
export async function executeArmorerCommand({actorUuid, action, ...data}) {
  const actor = await fromUuid(actorUuid);
  if (!actor) return;
  return withDocumentLock(actor, "armorer", async () => {
    const previous = state(actor);
    if (action === "bind" || action === "model") {
      if (!feature(actor, action === "bind" ? ARMORER_IDS.armor : ARMORER_IDS.model)) return false;
      if (typeof data.model!=="string"||typeof data.ability!=="string"||!policy("armor.valid",{model:data.model,ability:data.ability,
        bind:action==="bind",previous:previous.model??null,previousAbility:previous.ability??null})) return false;
      const armor = action === "bind" ? armorChoices(actor).find(item => item.uuid === data.armorUuid) : boundArmor(actor);
      if (action === "bind" && data.armorUuid && !armor) return false;
      await actor.update({[`flags.${MODULE}.armorer`]: {...previous, armorUuid: action === "bind" ? armor?.uuid ?? null : previous.armorUuid ?? null,
        model: data.model, ability: data.ability}});
      await reconcileArmorer(actor);
      return true;
    }
    if (action === "field") {
      const items = canonicalField(actor), spent = fieldSpent(actor);
      const field=defensiveField(actor,spent);
      if (!items.length || !field.ready || (previous.fieldUses ?? []).includes(data.id)) return false;
      const uses = items.map(item => Number(item.system.uses.spent ?? 0));
      const updated = [];
      const rollback = async () => {
        for (const item of updated.splice(0)) {
          if (!await writeBalances(item, {"system.uses.spent": uses[items.indexOf(item)]},
            {local: true, key: data.id, event: "rimborso Defensive Field"})) {
            khuzoeLog.warn("Defensive Field · Verifica il rimborso degli usi.");
          }
        }
      };
      try {
        for (const item of items) {
          if (!await writeBalances(item, {"system.uses.spent": field.next}, {local: true, key: data.id, event: "Defensive Field"})) {
            await rollback();
            return false;
          }
          updated.push(item);
        }
        const applied = await actor.update({"system.attributes.hp.temp": field.temp, [`flags.${MODULE}.temporaryHPSource`]: items[0].uuid,
          [`flags.${MODULE}.armorer.fieldUses`]: [...(previous.fieldUses ?? []), data.id].slice(-64)});
        if (!applied || actor.system.attributes.hp.temp !== field.temp || !state(actor).fieldUses?.includes(data.id)) throw new Error("Defensive Field: applicazione dei PF temporanei annullata.");
      } catch (error) {
        await rollback();
        throw error;
      }
      return true;
    }
    if (action === "launcherReserve") {
      const turn = launcherTurn(actor);
      if (typeof data.turn!=="string"||!policy("launcher.reserve",{turn,previous:previous.launcher?.turn??null,requested:data.turn})) return false;
      await actor.update({[`flags.${MODULE}.armorer.launcher`]: {turn, id: data.id}});
      return true;
    }
    if (action === "launcherRefund" && previous.launcher?.id === data.id) {
      await actor.update({[`flags.${MODULE}.armorer.launcher`]: null});
      return true;
    }
  });
}
export async function finishArmorerUse({workflow} = {}) {
  if (!workflow || workflow.aborted || workflow.khuzoeArmorerFinished) return;
  workflow.khuzoeArmorerFinished = true;
  if (workflow.khuzoeArmorerChoice) {
    const applied = await command(workflow.actor, workflow.khuzoeArmorerChoice);
    if (!applied) inform("Armorer: la configurazione è cambiata; ripeti la scelta.");
  } else if (workflow.item?.system?.identifier === ARMORER_IDS.field) {
    await command(workflow.actor, {action: "field", id: executionId(workflow)});
  }
}
export async function launcherBonus({workflow} = {}) {
  const actor = workflow?.actor;
  if(!actor||workflow.aborted||workflow.khuzoeLauncherAsked||!workflow.attackRoll||!values(workflow.hitTargets).length)return;
  const turn=launcherTurn(actor);
  let id,reserved=false;
  try {
    await legacyPlans.run("legacy.launcher",{turn:!!turn,used:state(actor).launcher?.turn===turn},{
      "choice.confirm":async({formula})=>{
        workflow.khuzoeLauncherAsked=true;
        return !!await toolkit().utils.dialogUtils.buttonDialog("Lightning Launcher",
          "<p>Aggiungere "+formula+" da fulmine a questo colpo? Una volta in ciascun tuo turno.</p>",
          [["Aggiungi "+formula,true],["Non ora",false]],{userId:userId(actor)});
      },
      "turn.reserve":async()=>{
        if(workflow.aborted||turn!==launcherTurn(actor))return false;
        id=executionId(workflow);
        reserved=!!await command(actor,{action:"launcherReserve",id,turn});
        return reserved;
      },
      "damage.addDice":async({formula,type})=>{
        if(workflow.aborted){await command(actor,{action:"launcherRefund",id});reserved=false;return;}
        await toolkit().utils.workflowUtils.bonusDamage(workflow,formula,{damageType:type});
      }
    });
  }catch(error){
    if(reserved)await command(actor,{action:"launcherRefund",id});
    throw error;
  }
}
export function gauntletExpiry(actor) {
  const combat = combatFor(actor), combatant = values(combat?.combatants).find(c => c.actor?.uuid === actor.uuid);
  return {duration: {...policy("expiry",{combat:!!combatant}),expired:false},
    ...(combatant ? {start: {combat: combat.id, combatant: combatant.id, round: combat.round, turn: combat.turn, initiative: combatant.initiative}} : {})};
}
export function gauntletMark(actor, item) {
  return {name: `Thunder Gauntlets (${actor.name})`, img: item.img, origin: item.uuid, type: "base", transfer: false,
      showIcon: 1, system: {changes: []}, ...gauntletExpiry(actor),
      flags: {cat: {identifier: MARK, macros: {roll: [{source: MODULE, rules: "2014", identifier: MARK}]}},
        dae: {specialDuration: [], expiryMode: "delete"}, [MODULE]: {gauntletSource: actor.uuid}}};
}
export async function gauntletsHit({workflow} = {}) {
  const actor = workflow?.actor;
  if (!actor || workflow.aborted || workflow.khuzoeGauntletsMarked || !workflow.attackRoll) return;
  workflow.khuzoeGauntletsMarked = true;
  const seen = new Set();
  for (const token of values(workflow.hitTargets)) {
    const target = token.actor;
    if (!target || seen.has(target.uuid)) continue;
    seen.add(target.uuid);
    const existing = values(target.effects).find(effect => effect.flags?.cat?.identifier === MARK && effect.flags?.[MODULE]?.gauntletSource === actor.uuid);
    const effect = gauntletMark(actor, workflow.item);
    if (existing) await updateDocumentSafely(existing, effect);
    else await toolkit().utils.effectUtils.createEffects(target, [effect], {rules: "2014"});
  }
}
export function gauntletDisadvantage({workflow, document} = {}) {
  if (!workflow?.activity?.attack || document?.disabled || document?.duration?.expired) return;
  const source = document?.flags?.[MODULE]?.gauntletSource;
  const targets = values(workflow.targets);
  if(source&&legacy("mark.disadvantage",{source,targets:targets.map(t=>t.actor?.uuid??null)}))workflow.disadvantage=true;
}
export function dampeningStealth({document, actor, options, skillId, config} = {}) {
  actor ??= document?.actor;
  if (!options || !policy("stealth",{skill:skillId??config?.skill??null})) return;
  const model = activeArmorModel(actor);
  if (passive(ARMORER_IDS.dampening, {model}, ()=>fallbackTraits.runSync("trait."+ARMORER_IDS.dampening,{model}))) options.advantage = true;
}
async function clearDefensiveHP(actor) {
  const source = actor.flags?.[MODULE]?.temporaryHPSource;
  if (!source) return;
  const item = values(actor.items).find(item => item.uuid === source && item.system?.identifier === ARMORER_IDS.field);
  if (item) await removeOwnedTemporaryHP(actor, item);
}
export async function reconcileArmorer(actor) {
  if (!actor?.uuid || !(state(actor).model || state(actor).armorUuid)) return;
  return withDocumentLock(actor, "armorer-effects", async () => {
    const model = activeArmorModel(actor);
    const effects = values(actor.effects).filter(effect => effect.flags?.cat?.identifier === MODEL_EFFECT);
    if (!model) {
      for (const effect of effects) await toolkit().utils.documentUtils.deleteDocument(effect);
      if (values(actor.statuses).includes("dead")) {
        await clearDefensiveHP(actor);
        await actor.update({[`flags.${MODULE}.armorer.armorUuid`]: null, [`flags.${MODULE}.armorer.model`]: null});
      }
      return;
    }
    const planned=fallbackTraits.runSync("trait."+ARMORER_IDS.steps,{model,otherSteps:false});
    const otherSteps = values(actor.items).some(item => item.system?.identifier === ARMORER_IDS.steps && !automated(item)
      && values(item.effects).some(effect => !effect.disabled && !effect.isSuppressed && effect.transfer
        && (effect.system?.changes ?? []).some(change => change.key === "system.attributes.movement.walk" && Number(change.value) === planned)));
    const bonus = passive(ARMORER_IDS.steps, {model, otherSteps}, ()=>fallbackTraits.runSync("trait."+ARMORER_IDS.steps,{model,otherSteps}));
    const changes = bonus ? [{key: "system.attributes.movement.walk", type: "add", value: String(bonus), priority: 20}] : [];
    const origin = feature(actor, ARMORER_IDS.model) ?? feature(actor, ARMORER_IDS.armor);
    const name = `Arcane Armor — ${model === "guardian" ? "Guardian" : "Infiltrator"}`;
    if (effects[0]) {
      if (effects[0].name !== name || JSON.stringify(effects[0].system?.changes) !== JSON.stringify(changes)) {
        await updateDocumentSafely(effects[0], {name, "system.changes": changes});
      }
      for (const duplicate of effects.slice(1)) await toolkit().utils.documentUtils.deleteDocument(duplicate);
    } else await toolkit().utils.effectUtils.createEffects(actor, [{name, img: origin.img, origin: origin.uuid, type: "base", transfer: false,
      showIcon: 1, duration: {units: "seconds", value: null}, system: {changes}, flags: {cat: {identifier: MODEL_EFFECT}}}], {rules: "2014"});
  });
}
let hooksInstalled = false;
export function registerArmorerHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  setupSocket();
  // Actors prepared before ready need only this derived range; no document update.
  for (const actor of values(game.actors)) for (const item of values(actor.items)) {
    if (automated(item) && item.system?.identifier === ARMORER_IDS.launcher) for (const activity of values(item.system.activities)) prepareArmorerActivity(activity);
  }
  const authority = () => game.user?.id === (toolkit().utils.queryUtils?.gmUser?.() ?? game.users?.activeGM)?.id || (game.user?.isGM && !game.users?.activeGM);
  for (const hook of ["updateItem", "deleteItem", "createItem"]) Hooks.on(hook, item => {
    if (authority() && item.actor && (item.uuid === state(item.actor).armorUuid || Object.values(ARMORER_IDS).includes(item.system?.identifier))) void reconcileArmorer(item.actor);
  });
  for (const hook of ["createActiveEffect", "updateActiveEffect", "deleteActiveEffect"]) Hooks.on(hook, effect => {
    if (authority() && effect.parent?.documentName === "Actor" && values(effect.statuses).includes("dead")) void reconcileArmorer(effect.parent);
  });
  if (authority()) for (const actor of values(game.actors)) if (state(actor).model || state(actor).armorUuid) void reconcileArmorer(actor);
}
export function registerArmorer(api) {
  const macros = [];
  const add = (identifier, events) => macros.push(api.registerFnMacro({source: MODULE, rules: "2014", identifier, ...events}));
  for (const identifier of [ARMORER_IDS.armor, ARMORER_IDS.model, ARMORER_IDS.field]) add(identifier, {
    roll: [{pass: "itemPreItemRoll", macro: prepareArmorerUse, priority: 10}, {pass: "itemRollFinished", macro: finishArmorerUse, priority: 50}],
    ...(identifier === ARMORER_IDS.model ? {skill: [{pass: "actorSituational", macro: dampeningStealth, priority: 50}]} : {})
  });
  add(ARMORER_IDS.gauntlets, {roll: [{pass: "itemPreItemRoll", macro: prepareArmorerUse, priority: 10}, {pass: "itemAttackRollComplete", macro: gauntletsHit, priority: 70}]});
  add(ARMORER_IDS.launcher, {roll: [{pass: "itemPreItemRoll", macro: prepareArmorerUse, priority: 10}, {pass: "itemDamageRollBonuses", macro: launcherBonus, priority: 60}]});
  add(MARK, {roll: [{pass: "actorAttackRollConfig", macro: gauntletDisadvantage, priority: 100}]});
  return {macros, automations: ARMORER_AUTOMATIONS.map(({key, ...data}) => api.registerAutomation(data))};
}
