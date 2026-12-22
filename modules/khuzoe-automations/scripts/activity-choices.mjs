import {activityKey, FOLLOW_UP_ACTIVITIES, heatTurn} from "./activity-keys.mjs";
import {activeEffect} from "./automation-runtime.mjs";
import {crownFacts} from "./crown-of-stars.mjs";
import {plans as availability} from "./blocks/availability.mjs";
import {khuzoeLog} from "./diagnostics.mjs";
import {GINEVRA_ACTIVITIES} from "./ginevra.mjs";
import {ginevraEffect} from "./ginevra-charges.mjs";
import {NPC_IDS} from "./homebrew-npcs.mjs";
import {RAGE_ACTIVE_IDENTIFIER, RAGE_START_ACTIVITY_ID, RAGE_END_ACTIVITY_ID} from "./rage.mjs";
import {VERDICT_ACTIVITIES} from "./radiant-verdict.mjs";
import {spellPools} from "./resource-transactions.mjs";
import {nativeActive, scope, values} from "./runtime/provider.mjs";
import {runtimeActivity} from "./runtime/compat-cast.mjs";
import {hasMacro} from "./runtime/variants.mjs";
import {hasVitalitySource, SPELL_2014_ACTIVITY_IDS} from "./spells-2014.mjs";
import {ACTIONS, summonDefinition} from "./summon-profiles.mjs";
import {summonsOf, summonToken} from "./summon-service.mjs";
import {BLADESONG_EFFECT_ID, WIZARD_ACTIVITY_IDS} from "./wizard.mjs";

const idOf = activity => activity.id ?? activity._id;
const managed = item => item?.flags?.cat?.automation?.source === scope;
const applies = item => item?.actor && !item.pack && !item.flags?.[scope]?.manualOnly
  && (managed(item) || item.flags?.[scope]?.sheet || item.flags?.[scope]?.compatibility?.modelRules);
const originalId = (item, id) => /^dnd5eactivity\d{3}$/.test(id)
  || item.flags?.[scope]?.replacedActivities?.includes(id);
function belongsTo(effect, item) {
  // An Activity is a pseudo-document. Foundry can move its UUID from origin
  // to core.originText when the effect is saved.
  const origin = effect.origin ?? effect.flags?.[scope]?.specialSpell?.itemUuid
    ?? effect.flags?.cat?.activityUuid ?? effect.flags?.core?.originText;
  return item.uuid && (origin === item.uuid || origin?.startsWith(item.uuid + ".Activity."));
}

// Older imports can keep a D&D5e default alongside the replacement. Some
// Khuzoe sources themselves use that same default ID for the actual cast.
async function sourceIds(item, activities, supported) {
  const metadata = item.flags?.[scope];
  const ids = new Set(Object.values(metadata?.activityIdentifiers ?? {}));
  if (metadata?.activityIdentifiers?.[metadata.sourceIdentifier]
    || !activities.some(a => originalId(item, idOf(a)) && !ids.has(idOf(a)))) return ids;
  const uuid = supported?.(item)?.uuid;
  if (uuid?.startsWith("Compendium." + scope + ".")) {
    try {
      const model = await fromUuid(uuid);
      if (managed(model) && model.type === item.type) {
        for (const activity of values(model.system.activities)) ids.add(idOf(activity));
        return ids;
      }
    } catch (error) {
      console.warn("Khuzoe | Compendio non disponibile per la scelta delle attività.", error);
    }
  }
  // A player's pack access can differ from the GM's.
  for (const activity of activities) if (idOf(activity)?.startsWith("Khz")) ids.add(idOf(activity));
  return ids;
}

// Translate document identifiers into portable facts. Avoid reading scene
// documents, uses or effects for actions that never depend on them.
const toggles = new Map([
  [RAGE_START_ACTIVITY_ID, [RAGE_ACTIVE_IDENTIFIER, false]],
  [RAGE_END_ACTIVITY_ID, [RAGE_ACTIVE_IDENTIFIER, true]],
  [WIZARD_ACTIVITY_IDS.bladesongStart, [BLADESONG_EFFECT_ID, false]],
  [WIZARD_ACTIVITY_IDS.bladesongEnd, [BLADESONG_EFFECT_ID, true]]
]);
function facts(item,id,key,effects) {
  if (id === SPELL_2014_ACTIVITY_IDS.auraVitalityHeal) return {action:"source",active:hasVitalitySource(item)};
  if (key === "crownOfStarsMote") return {action:"mote",...crownFacts(item)};
  if (key === "heatMetalPulse") {
    const turn = heatTurn(), current = turn && game.combat.combatant.actor;
    const used = turn && effects.some(e => belongsTo(e,item) && e.flags?.[scope]?.specialSpell?.lastPulseTurn === turn);
    return {action:"pulse",turn,otherTurn:!!current && current.uuid !== item.actor.uuid,previous:used?turn:null};
  }
  if (toggles.has(id)) {
    const [identifier,stop] = toggles.get(id);
    return {action:"toggle",stop,active:effects.some(e => e.flags?.cat?.identifier === identifier),available:true};
  }
  switch (id) {
    case GINEVRA_ACTIVITIES.life:
    case GINEVRA_ACTIVITIES.death:
      return {action:"charge",charges:Number(ginevraEffect(item.actor,item)?.flags?.[scope]?.charges)||0};
    case VERDICT_ACTIVITIES.pact:
      return {action:"pact",pools:spellPools(item.actor).map(pool => pool.key)};
    case ACTIONS.command: {
      const kind = summonDefinition(item)?.key ?? null;
      const actors = kind ? summonsOf(item.actor,kind) : [];
      return {action:"command",kind,summons:actors.length,onScene:actors.some(actor=>!!summonToken(actor))};
    }
    case "aXTxnRGWhENdaOFu":
      return {action:item.system.identifier === NPC_IDS.nanissMultiattack ? "automatic" : "ordinary"};
    default: return {action:"ordinary"};
  }
}
function available(item,activity,effects,riders) {
  const id = idOf(activity), key = activityKey(item,activity), hidden = !!activity.flags?.cat?.hidden;
  const requiresGrant = !!nativeActive() && (FOLLOW_UP_ACTIVITIES.has(key) || hidden);
  const granted = requiresGrant && effects.some(effect => {
    const metadata = effect.flags?.[scope], grants = metadata?.visible;
    if (!Array.isArray(grants)) return false;
    const concentration = metadata.specialSpell?.concentrationUuid;
    return availability.runSync("policy.action-grant",{
      origin:!!belongsTo(effect,item),
      granted:grants.some(value => value && [key,id,activity.identifier].includes(value)),
      concentration:!!concentration,concentrating:!!concentration && effects.some(other=>other.uuid === concentration)
    });
  });
  return availability.runSync("policy.activity",{
    usable:activity.canUse !== false,rider:!!activity.isRider || riders.includes(id),
    internal:!!activity.midiProperties?.automationOnly,saveOnly:!!activity.flags?.[scope]?.saveOnly,
    requiresGrant,granted,hidden,...facts(item,id,key,effects)
  });
}

// Only prune the choices already offered by the system. Never change canUse,
// embedded activities, the editor, or direct calls made by an automation.
export async function playerActivities(item, candidates, supported) {
  if (!applies(item)) return candidates;
  if (item.flags?.[scope]?.compatibility?.modelRules) {
    // The original Premades document still contains save and damage helpers.
    // Keep its actual cast button only if the verified projection agrees.
    if (candidates.length < 2) return candidates;
    const casts = candidates.filter(a => a.consumption?.spellSlot && a.type === "utility");
    if (casts.length !== 1) return candidates;
    try {
      const cast = await runtimeActivity(casts[0]);
      if (cast && values(cast.item.system.activities).every(a => a.id === cast.id || a.flags?.cat?.hidden)) return casts;
    } catch (error) {
      console.warn("Khuzoe | Profilo non verificato, mantengo le attività originali.", error);
    }
    return candidates;
  }
  const effects = values(item.actor.effects).filter(activeEffect);
  if (!managed(item)) {
    // The generated save belongs to the later effect. Keep genuine alternatives
    // (e.g. willing creatures) and independent resource expenditure buttons.
    return candidates.filter(a => !a.flags?.[scope]?.saveOnly || effects.some(e => belongsTo(e, item)));
  }
  const riders = item.flags?.dnd5e?.riders?.activity ?? [];
  const offered = candidates.filter(a => available(item,a,effects,riders));
  if (!offered.some(a => originalId(item, idOf(a)))) return offered;
  const all = values(item.system.activities);
  if (all.length < 2) return offered;
  const ids = await sourceIds(item, all, supported);
  if (!all.some(a => ids.has(idOf(a)))) return offered;
  return offered.filter(a => !originalId(item, idOf(a)) || ids.has(idOf(a)) || a.flags?.[scope]?.manualOnly || hasMacro(a));
}

// Read-only advice for other player UIs. Keep the same filtering as Item.use.
export async function actionChoices(item, supported) {
  const usable = values(item.system?.activities).filter(a => a.canUse !== false);
  const choices = await playerActivities(item, usable, supported);
  return choices.map(activity => ({
    activity, followUp: managed(item) && FOLLOW_UP_ACTIVITIES.has(activityKey(item, activity))
  }));
}

async function prune({item, activities}, supported) {
  if (!applies(item) || !activities?.length) return;
  const candidates = activities.map(entry => item.system.activities.get(entry.id)).filter(Boolean);
  const allowed = new Set((await playerActivities(item, candidates, supported)).map(idOf));
  for (let i = activities.length - 1; i >= 0; i--) {
    if (item.system.activities.has(activities[i].id) && !allowed.has(activities[i].id)) activities.splice(i, 1);
  }
}

import {mfEmpty} from "./mf-dispatch.mjs";
export function registerActivityChoices(supported) {
  if (game.system?.id !== "dnd5e") return;
  if (game.modules.get("midi-qol")?.active) {
    // Midi's picker prunes in place before deciding whether to show the dialog.
    Hooks.on("midi-qol.itemUseActivitySelect", data => prune(data, supported));
    return;
  }
  libWrapper.register(scope, "dnd5e.applications.activity.ActivityChoiceDialog.prototype._prepareContext",
    async function(wrapped, ...args) {
      const context = await wrapped(...args);
      await prune({item: this.item, activities: context.activities}, supported);
      return context;
    }, "WRAPPER");

  // D&D5e picks the first usable activity directly on Shift-click. A single
  // remaining option also follows the native shortcut unless explicitly forced.
  libWrapper.register(scope, "CONFIG.Item.documentClass.prototype.use",
    async function(wrapped, ...args) {
      const [config = {}, dialog = {}, message = {}] = args;
      if(!this.system?.activities?.size){
        const result=await mfEmpty(this,...args);
        if(result!==undefined)return result;
      }
      if (!applies(this) || config.khuzoeManual || config.khuzoeInternalActivity
        || config.midiOptions?.workflowOptions?.khuzoeInternalActivity) return wrapped(...args);
      const usable = values(this.system.activities).filter(a => a.canUse);
      const choices = await playerActivities(this, usable, supported);
      if (choices.length === usable.length) return wrapped(...args);
      if (!choices.length) {
        khuzoeLog.info(this.name + " · Nessuna azione manuale disponibile.");
        return;
      }
      const {chooseActivity, ...usage} = config;
      if (config.event?.shiftKey || (choices.length === 1 && !chooseActivity)) {
        return choices[0].use(usage, dialog, message);
      }
      return wrapped(...args);
    }, "MIXED");
}
