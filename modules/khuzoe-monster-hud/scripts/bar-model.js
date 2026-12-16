import {actionOption, activationTypeOf, activityArray, isMultiattackOption, isTraitPlaceholder, itemActionOption, resolveConfiguredActions} from "./action-service.js";
import {MAX_QUICK_ACTIONS} from "./constants.js";

export const STANDARD = [
  ["dodge", "person-running"], ["dash", "wind"], ["disengage", "person-walking-arrow-right"],
  ["help", "hand-holding-heart"], ["hide", "eye-slash"], ["search", "magnifying-glass"],
  ["ready", "hourglass-half"], ["interact", "hand-pointer"], ["initiative", "bolt"], ["skills", "dice-d20"]
];
const basic = new Set(STANDARD.slice(0, 8).map(([id]) => id));
const quantity = item => Number(item.system.quantity ?? 1);
export const automationApi = () => globalThis.game?.modules?.get("khuzoe-automations")?.api;

export function modifier(ability, save) {
  if (!ability) return null;
  if (save) return ability.save?.value ?? ability.mod;
  const proficiency = ability.checkProf;
  const flat = proficiency && Number.isFinite(Number(proficiency.term ?? proficiency.flat)) ? proficiency.flat : 0;
  return Number(ability.mod ?? 0) + Number(ability.checkBonus ?? 0) + Number(flat ?? 0);
}

function slotAvailable(item) {
  const pools = item.actor?.system?.spells;
  if (!pools) return true;
  const models = globalThis.CONFIG?.DND5E?.spellcasting ?? {};
  const method = item.system.method;
  return Object.values(pools).some(slot => {
    if (!slot?.value || slot.level < item.system.level) return false;
    if (method !== slot.type && (models[method]?.exclusive?.spells || models[slot.type]?.exclusive?.slots)) return false;
    return true;
  });
}

// Keep one entry per item. A granted follow-up is separately addressable
// because it can have a different cost from casting the original spell.
export async function inspectItem(item, api = automationApi()) {
  const all = activityArray(item);
  const choices = api?.actionChoices ? await api.actionChoices(item)
    : all.filter(a => !a.flags?.cat?.hidden).map(activity => ({activity}));
  const manual = choices.filter(({activity:a,followUp}) => a.canUse !== false && !a.isRider
    && (!a.flags?.cat?.hidden || followUp)
    && !a.midiProperties?.automationOnly && !a.flags?.["khuzoe-automations"]?.saveOnly);
  const primary = manual.filter(a => !a.followUp && !isTraitPlaceholder(item,a.activity)).map(a => a.activity);
  const granted = manual.filter(a => a.followUp).map(({activity}) => ({
    ...actionOption(item, activity), label:activity.name || item.name, followUp:true
  }));
  const option = itemActionOption(item, primary);
  const noSlot = primary.length && primary.every(a => a.requiresSpellSlot) && !slotAvailable(item);
  const empty = option.exhausted && primary.length <= 1
    && !(item.system.uses?.autoDestroy && quantity(item) > 1);
  const unavailable = !primary.length && all.length > 0;
  const blocked = unavailable ? "Unavailable" : noSlot ? "NoSlot" : empty ? "Spent" : "";
  const isolated = primary.length === 1 && all.some(a => a.canUse !== false && a !== primary[0]);
  return {
    ...option, activity: isolated ? primary[0] : null, blocked, granted, unavailable,
    activationTypes:[...new Set(primary.map(a=>activationTypeOf(item,a)))],
    quantity:quantity(item), hasActivities:all.length > 0
  };
}

function favorites(actor) {
  const ids = new Set();
  for (const f of [...(actor.system?.favorites ?? [])].sort((a,b) => a.sort - b.sort)) {
    if (f.type !== "item" && f.type !== "activity") continue;
    const id = /(?:^|\.)Item\.([^.]+)/.exec(f.id)?.[1];
    if (id) ids.add(id);
  }
  return ids;
}

export function inventoryItems(actor) {
  return Array.from(actor.items).filter(item => item.type === "consumable" && quantity(item) > 0)
    .sort((a,b) => a.name.localeCompare(b.name,game.i18n.lang));
}

export async function actionList(actor, config, api = automationApi()) {
  const preferred = favorites(actor);
  const items = Array.from(actor.items).filter(i => i.type !== "consumable" && quantity(i) > 0
    && (i.system?.activities?.size || activityArray(i).length));
  const entries = await Promise.all(items.map(item => inspectItem(item, api)));
  const spells = new Map(), quick = [], rest = [], granted = [], seen = new Set();
  // Imports sometimes contain both a feat and a weapon for the same action.
  // Collapse only automatic suggestions. Explicit pins always keep their IDs.
  const suggested = new Set();
  const identity = item => [item.system.identifier || item.id,item.name].join("|").toLowerCase();
  function push(entry) {
    if (!entry || seen.has(entry.item.id) || entry.unavailable || entry.passive) return;
    seen.add(entry.item.id);
    suggested.add(identity(entry.item));
    quick.push(entry);
  }
  const offered = entries.filter(entry => {
    const {item} = entry;
    granted.push(...entry.granted);
    if (entry.unavailable || entry.passive) return false;
    if (item.type === "spell") {
      if (actor.type === "character" && item.system.level && item.system.canPrepare && item.system.prepared === 0) return false;
      const level = Number(item.system.level ?? 0);
      if (!spells.has(level)) spells.set(level,[]);
      spells.get(level).push(entry);
    }
    return true;
  });
  const options = new Map(offered.map(entry => [entry.item.id,entry]));
  // Spells are opt-in here even when marked as favorites on the D&D5e sheet.
  for (const {item} of resolveConfiguredActions(actor, config.quick)) push(options.get(item.id));
  const suggest = !quick.length && config.autoQuick;
  if (suggest) {
    for (const id of preferred) {
      const option = options.get(id);
      if (option && option.itemType !== "spell" && !isMultiattackOption(option)) push(option);
    }
  }
  const rank = a => a.itemType === "weapon" ? 0 : a.legendary ? 2 : 1;
  // The floating HUD can have several groups containing the same action.
  const grouped = resolveConfiguredActions(actor, config.groups.flatMap(g => g.entries.map(e => e.ref)));
  const deferred = new Map(grouped.map(o => [o.item.id, null]));
  for (const entry of offered.sort((a,b) => rank(a)-rank(b))) {
    const {item} = entry;
    if (seen.has(item.id) || item.type === "spell" || isMultiattackOption(entry)
      || (item.type === "feat" && basic.has(item.system.identifier))) continue;
    if (deferred.has(item.id)) deferred.set(item.id,entry);
    else if (suggest && item.system.equipped !== false && !suggested.has(identity(item))) push(entry);
    else rest.push(entry);
  }
  const limit = MAX_QUICK_ACTIONS - Number(spells.size > 0);
  for (const entry of deferred.values()) {
    if (!entry) continue;
    if (suggest && quick.length < limit && !suggested.has(identity(entry.item))) push(entry);
    else rest.push(entry);
  }
  // Personal inventory pins have priority without changing the Actor's saved shortcuts.
  // Pinned consumables still open the existing confirmation panel.
  const pinned = [];
  for (const id of game.khuzoeInventory?.getPins?.(actor) ?? []) {
    const item = actor.items.get(id);
    if (!item || quantity(item)<=0 || item.type==="spell" || pinned.length>=limit) continue;
    if (item.type==="consumable") {
      const option = await inspectItem(item,api);
      if (simpleStack(option) || (option.hasActivities && !option.unavailable && !option.passive)) pinned.push(option);
    } else if (options.has(id)) pinned.push(options.get(id));
  }
  const keys = new Set(pinned.map(o=>o.item.id));
  const ordered = [...pinned,...quick.filter(o=>!keys.has(o.item.id))];
  const overflow = ordered.splice(limit);
  return {
    quick:ordered, granted, pinned, offered, overflow, more:[...overflow, ...rest.filter(o=>!keys.has(o.item.id))],
    spells:[...spells].sort(([a],[b]) => a-b).map(([level,entries]) => ({level,spells:entries}))
  };
}

export const timings=["action","bonus","reaction"];
export function hasTiming(entry,type){
  return !type||(entry.activationTypes??[entry.activationType]).some(key=>
    key===type||(type==="reaction"&&String(key).startsWith("reaction")));
}
export function filteredActions(data,type){
  if(!timings.includes(type))return data;
  const match=entry=>hasTiming(entry,type);
  const spells=data.spells.map(group=>({...group,spells:group.spells.filter(match)})).filter(g=>g.spells.length);
  const quick=[...data.quick,...(data.overflow??[])].filter(match).slice(0,MAX_QUICK_ACTIONS-Number(!!spells.length));
  return {...data,quick,spells,granted:data.granted.filter(match),more:data.more.filter(e=>match(e)&&!quick.includes(e))};
}

// Do not subtract a second unit after D&D5e, Midi or Khuzoe took payment.
// One-use auto-destroy items (e.g. rations) may lack an activity entirely.
function plainUnit(item) {
  const uses = item.system.uses;
  return !Number(uses?.max) || (Number(uses.max) === 1 && uses.autoDestroy && !Number(uses.spent));
}

export function simpleStack(option) {
  return option.item.type === "consumable" && !option.hasActivities && plainUnit(option.item)
    && Number.isInteger(option.quantity) && option.quantity > 0;
}

export async function consumeOne(item, expected) {
  if (!item.actor?.isOwner || item.actor.items.get(item.id) !== item
    || item.type !== "consumable" || !Number.isInteger(expected) || expected < 1
    || quantity(item) !== expected || activityArray(item).length || !plainUnit(item)) return false;
  return !!await item.update({"system.quantity":expected-1});
}

export function basicItem(actor, id) {
  return Array.from(actor.items).find(item => item.type === "feat"
    && (item.system.identifier ?? item.identifier) === id
    && activityArray(item).some(a => a.canUse !== false && !a.isRider && !a.midiProperties?.automationOnly));
}

export async function runStandard(token, id, event) {
  const actor = token.actor;
  if (!actor?.isOwner) return;
  if (id === "initiative") return actor.rollInitiativeDialog({event});
  if (!basic.has(id)) return;
  const item = basicItem(actor,id);
  if (item) return item.use({event});
  if (id === "hide" || id === "search") return actor.rollSkill({skill:id === "hide" ? "ste" : "prc",event});
  const applied = !token.actorOnly && await automationApi()?.useBasicAction?.(token,id);
  const title = game.i18n.localize(`KHMH.Bar.${id}`);
  const note = game.i18n.localize(applied ? "KHMH.Bar.Effect" : "KHMH.Bar.Declared");
  const speaker = ChatMessage.getSpeaker(token.actorOnly?{actor}:{actor,token});
  const content = `<strong>${foundry.utils.escapeHTML(title)}</strong> · ${foundry.utils.escapeHTML(note)}`;
  return ChatMessage.create({speaker,content},{messageMode:game.settings.get("core","messageMode")});
}
