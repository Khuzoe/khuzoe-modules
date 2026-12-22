import { featureGroups, inventoryGroups } from "./groups.mjs";
import { measureLabel, sheetLabel, spellSectionLabel } from "./labels.mjs";
import { physicalStats } from "./physical.mjs";
import { monsterData } from "./monster.mjs";
import { defenseModel } from "./defenses.mjs";
import { armorValue, combatRows, displayDC } from "./combat.mjs";

export const ID = "khuzoe-character-sheet";
export const CATEGORY_FLAG = "actionCategories";
export const CATEGORY_NAME_LIMIT = 48;
export const pages = [
  ["overview", "user-shield"], ["actions", "swords"], ["inventory", "backpack"],
  ["spells", "book-sparkles"], ["features", "award"], ["effects", "sparkles"], ["biography", "id-card"]
];

export const signed = n => Number.isFinite(Number(n)) ? (n < 0 ? "−" : "+") + Math.abs(n) : "—";

export function normalize(value) {
  return String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

export function makeMatcher(query, filter) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const tag = filter && " " + filter + " ";
  return (text, tags, category = "") => {
    if (tag && !(" " + tags + " ").includes(tag)) return false;
    for (const word of words) if (!text.includes(word) && !category.includes(word)) return false;
    return true;
  };
}

export function isUnknown(item, isGM) {
  return !isGM && item.system.identified === false;
}

export function canPrepare(item, config) {
  const s = item.system;
  return item.type === "spell" && config.spellcasting[s.method]?.prepares &&
    !s.linkedActivity?.item && s.prepared !== config.spellPreparationStates.always.value;
}

// Group and sort using a small index. Compute activities when needed by
// Actions, and resolve presentation fields only for visible or searched rows.
class ItemEntry {
  #item;
  #context;
  #options;
  #activities;
  #display;

  constructor(item, context, options, shortcut = null) {
    this.#item = item;
    this.#context = context;
    this.#options = options;
    this.shortcut = shortcut;
    if (shortcut) this.#activities = { acts:[shortcut.activity], timings:["legendary"] };
    this.id = item.id;
    this.type = item.type;
    this.unknown = isUnknown(item, options.isGM);
    this.name = this.unknown ? item.system.unidentified?.name || options.tr("Unknown") : item.name;
    this.featureType = !this.unknown && item.type === "feat" ? item.system.type?.value : "";
  }

  get activities() {
    return this.#activities ??= collectActivities(this.#item, this.unknown, this.#options.config);
  }

  get use() {
    return !this.unknown && (this.#item.system.quantity ?? 1) > 0 && this.activities.acts.length > 0;
  }

  get activation() {
    return this.unknown ? "" : this.#context.group || this.activities.timings[0];
  }

  legendaryShortcut() {
    if (this.unknown || (this.#item.system.quantity ?? 1) <= 0) return;
    const use = this.#options.legendaryUses.get(this.#item);
    if (!use || !this.activities.acts.includes(use.activity)) return;
    // Keep the source ID for tooltips and document actions, but describe only
    // the configured activity, not the item's other damage or save options.
    const { activity } = use;
    const modifier = Number.parseInt(activity.labels?.modifier, 10);
    const toHit = Number.isFinite(modifier) ? modifier : activity.type === "attack" ? this.#context.toHit : null;
    return new ItemEntry(this.#item, { group:"legendary", toHit }, this.#options, use);
  }

  get display() {
    return this.#display ??= itemRow(this, this.#item, this.#context, this.#options);
  }

  get search() { return this.display.search; }
  get tags() { return this.display.tags; }
}

function collectActivities({type, system:s}, unknown, config) {
  const acts = [], timings = [];
  if (!unknown && s.activities) for (const a of s.activities.values()) {
    if (a.canUse === false || a.isRider || a.flags?.cat?.hidden || a.midiProperties?.automationOnly
      || a.flags?.["khuzoe-automations"]?.saveOnly) continue;
    const key = a.activation?.type || (a.activation?.override ? "" : s.activation?.type);
    const rule = config.activityActivationTypes[key];
    if (key === "passive" || rule?.passive || (!key && type === "feat")) continue;
    acts.push(a);
    if (!key || timings.includes(key)) continue;
    timings.push(key);
  }
  return {acts, timings};
}

function legendaryCost(entry, system) {
  let value = entry.shortcut?.cost;
  if (!entry.shortcut) {
    const first = system.activities?.contents?.[0]?.activation;
    const activation = first?.type === "legendary" ? first
      : entry.activities.acts.find(a => a.activation?.type === "legendary")?.activation ?? system.activation;
    value = Number(activation?.value ?? 1);
  }
  if (!Number.isSafeInteger(value) || value < 1) return null;
  // Homebrew costs have no upper limit. Keep the indicator compact.
  return { value, pips:Array(value > 5 ? 1 : value).fill(1), compact:value > 5 };
}

function itemRow(entry, item, context, options) {
  const { config, tr, localize, typeLabels, favoriteIds } = options;
  const { id, type, unknown, name, shortcut, activities:{acts,timings} } = entry;
  const s = item.system;
  const img = (unknown ? s.unidentified?.img : item.img) || "icons/svg/mystery-man.svg";
  const quantity = Number(s.quantity ?? 1);
  const spell = type === "spell";
  const equippable = !shortcut && "equipped" in s;
  const timing = timings.map(key => sheetLabel("activation", key)
    ?? (config.activityActivationTypes[key]?.label && localize(config.activityActivationTypes[key].label))).filter(Boolean).join(" / ");
  const school = spell ? config.spellSchools[s.school]?.label : null;
  const prep = spell && !unknown && context.preparation?.applicable;
  const unprepared = prep && s.level > 0 && !s.prepared;
  const favorite = !unknown && favoriteIds.has(id);
  const use = !unprepared && entry.use;
  const uses = context.linkedUses ?? (s.uses?.max ? s.uses : acts.length === 1 ? acts[0].uses : null);
  const typeLabel = sheetLabel("item", type) ?? localize(typeLabels[type] ?? type);
  const sub = unknown ? tr("Unknown") : [
    school ? sheetLabel("school", s.school) ?? localize(school) : typeLabel, timing, spell ? item.labels?.range : null,
    s.levels ? tr("Level") + " " + s.levels : null
  ].filter(Boolean).join(" · ");
  const activation = options.npc && entry.activation;
  const tags = unknown ? "" : [
    type, ...timings, activation && !timings.includes(activation) && activation,
    favorite && "favorite", s.equipped && "equipped",
    !unprepared && spell && "ready", use ? "active" : "passive"
  ].filter(Boolean).join(" ");
  const concentration = !unknown && (s.duration?.concentration || s.properties?.has?.("concentration")
    || acts.some(a => a.requiresConcentration || a.duration?.concentration));
  const always = prep && s.prepared === config.spellPreparationStates.always.value;
  const attunable = !shortcut && !unknown && !!s.attunement;
  const hasRolls = !unknown && (acts.length || context.save?.dc || type === "weapon");
  let rolls;
  const editing = options.editing && item.isOwner && !unknown;
  return {
    id, name, img, sub, tags, type, favorite, canFavorite:!shortcut && options.canFavorite, use, unknown, equippable, equipped: !!s.equipped,
    shortcut:!!shortcut, cost:activation === "legendary" ? legendaryCost(entry, s) : null,
    configureLegendary:editing && options.npc && !spell && options.legendaryUses?.canConfigure(item),
    editing, quantityField: editing && !spell && "quantity" in s, amount: editing ? (item._source?.system?.quantity ?? quantity) : null,
    quantity: quantity !== 1 ? String(quantity) : "", prep, prepared: !!s.prepared,
    always, unprepared, prepLocked: prep && !canPrepare(item, config),
    prepTitle: prep ? tr(always ? "Always" : s.prepared ? "IsPrepared" : "Prepare") : "",
    attunable, attuned: attunable && !!s.attuned, required: attunable && s.attunement === "required",
    concentration, concentrating: concentration && context.concentration,
    modifier: !unknown && context.toHit != null ? signed(context.toHit) : "",
    ac: unknown ? "" : armorValue(item, options),
    // Damage labels may be expensive derived properties. Resolve them only
    // when a row is shown, once even if it is in multiple sections.
    get rolls() { return hasRolls ? rolls ??= combatRows(item, acts, context, options) : null; },
    charges: !unknown && uses?.max > 0 ? `${uses.value ?? 0}/${uses.max}` : "",
    search: normalize(name + " " + sub + (school && !unknown ? " " + typeLabel : "") + (concentration ? " " + tr("Concentration") : ""))
  };
}

// A sheet owns one ordered list. Keep assignments when an item temporarily
// runs out of uses or is hidden. Only the normal Actions rows are displayed.
export function readCategories(actor) {
  const saved = actor.flags?.[ID]?.[CATEGORY_FLAG];
  if (!Array.isArray(saved)) return [];
  const result = [], ids = new Set(), assigned = new Set();
  for (const entry of saved) {
    if (!entry || typeof entry.id !== "string" || !entry.id || ids.has(entry.id)) continue;
    const name = typeof entry.name === "string" && entry.name.trim();
    if (!name) continue;
    ids.add(entry.id);
    const items = [];
    for (const id of Array.isArray(entry.items) ? entry.items : []) {
      if (typeof id !== "string" || assigned.has(id)) continue;
      assigned.add(id);
      items.push(id);
    }
    result.push({ id: entry.id, name, items });
  }
  return result;
}

function actionGroups(actor, actions, options) {
  const categories = readCategories(actor);
  const npc = actor.type === "npc";
  if (!categories.length) return npc ? featureGroups(actions, true, options) : [{ rows: actions }];
  const assigned = new Map();
  const groups = categories.map(({ id, name, items }) => {
    const group = { category: id, label: name, rows: [] };
    for (const item of items) assigned.set(item, group);
    return group;
  });
  // Removing an assignment restores the native NPC section automatically.
  const other = { rows: [] };
  for (const row of actions) (row.shortcut ? other : assigned.get(row.id) ?? other).rows.push(row);
  if (npc) groups.push(...featureGroups(other.rows, true, options));
  else groups.push({ ...other, category:"", label:options.tr("Category.None") });
  return groups;
}

function itemLists(actor, context, options) {
  const { tr, lang } = options;
  // Most rows repeat the same handful of system type and activation labels.
  const labels = new Map();
  const localize = key => {
    if (!labels.has(key)) labels.set(key,options.localize(key));
    return labels.get(key);
  };
  const npc = actor.type === "npc";
  const rowOptions = { ...options, localize, npc };
  const categories = context.itemCategories;
  const byId = new Map();
  let compare;
  const sort = (a,b) => (npc && !!a.shortcut !== !!b.shortcut) ? (a.shortcut ? 1 : -1)
    : (compare ??= new Intl.Collator(lang).compare)(a.name, b.name);
  const rows = items => {
    rowOptions.favoriteIds ??= new Set(actor.system.favorites?.filter(f => f.type === "item").map(f => f.id.split(".").at(-1)));
    return items.map(item => {
      let row = byId.get(item.id);
      if (!row) {
        row = new ItemEntry(item, context.itemContext[item.id] ?? {}, rowOptions);
        byId.set(item.id, row);
      }
      return row;
    });
  };

  // Item data is shared across lists, but a character opened on Overview
  // needs neither the sorted lists nor any of their combat summaries.
  let inventory, features;
  const inventoryRows = () => inventory ??= rows([...new Set([...(categories.inventory ?? []), ...(categories.containers ?? [])])]);
  const featureRows = () => features ??= rows(["classes","subclasses","species","background","features"]
    .flatMap(key => categories[key] ?? []));
  const spellbook = Object.values(context.spellbook);
  const slots = spellbook.filter(section => section.pips?.length)
    .map(s => ({label:spellSectionLabel(s), key:s.slot, pips:s.pips}));
  const actions = () => {
    // NPCs have one list for traits and actions. Their weapons can be in
    // both source lists. Keep passive features, but skip ordinary inventory.
    const all = new Set(npc ? featureRows() : [...inventoryRows(), ...featureRows()]);
    if (npc) for (const row of inventoryRows()) {
      if (!all.has(row) && row.use) all.add(row);
    }
    const entries = [];
    const shortcuts = npc && actor.isOwner && !actor.limited && !actor.pack && options.legendaryUses;
    for (const row of all) {
      if (row.type === "spell" || (!npc && !row.use)) continue;
      entries.push(row);
      if (shortcuts) {
        const shortcut = row.legendaryShortcut();
        if (shortcut) entries.push(shortcut);
      }
    }
    return actionGroups(actor, entries, options);
  };
  const makeList = (id, build, filters) => {
    let groups, count, hasLegendary;
    return {
      id, inventory: id === "inventory", spells: id === "spells", actions:id === "actions", add: npc || id !== "actions",
      get groups() { return groups ??= build().filter(g => g.rows.length); },
      get hasLegendary() {
        return hasLegendary ??= npc && this.actions
          && this.groups.some(g => g.legendary || g.rows.some(r => r.activation === "legendary"));
      },
      get count() { return count ??= this.groups.reduce((n,g) => n + g.rows.length, 0); },
      filters: filters.filter(key => key !== "favorite" || options.canFavorite)
        .map(key => ({ key, label: tr("Filter." + key) }))
    };
  };
  const lists = [
    makeList("actions", actions, [npc ? "passive" : "favorite", "action", "bonus", "reaction"]),
    makeList("inventory", () => inventoryGroups(inventoryRows(), options), ["equipped", "weapon", "consumable", "container"]),
    makeList("spells", () => spellbook.map(s => ({ label: spellSectionLabel(s), rows: rows(s.items ?? []) })), ["ready", "favorite", "action", "bonus", "reaction"]),
  ];
  if (!npc) lists.push(makeList("features", () => featureGroups(featureRows(), false, options), ["active", "passive", "favorite"]));
  const coins = Object.entries(actor.system.currency ?? {}).filter(([,n]) => n > 0).map(([key,value]) => ({
    value, key, label: localize(options.config.currencies?.[key]?.abbreviation ?? key)
  }));
  return { lists, slots, coins, sort };
}

function proficiency(n) {
  return n >= 2 ? "expert" : n >= 1 ? "trained" : n > 0 ? "half" : "none";
}

export function healthModel(hp) {
  const max = hp.effectiveMax ?? hp.max ?? 0;
  return {
    value: hp.value ?? 0, max, temp: hp.temp, pct: max ? Math.min(100, Math.max(0, 100 * hp.value / max)) : 0
  };
}

export function biographyModel(biography, localize) {
  const label = f => sheetLabel("detail", f.name?.replace(/^system\.details\./, "")) ?? localize(f.label);
  const facts = (biography.characteristics ?? []).filter(f => f.value).map(f => ({ label: label(f), value: f.value }));
  const fields = (biography.characteristics ?? []).filter(f => f.name).map(f => ({
    label:label(f), path:f.name, value:f.source
  }));
  return { facts, fields, story: biography.enriched?.value, publicStory: biography.enriched?.public };
}

function editorModel(actor, source, options) {
  const { config, tr, localize } = options;
  const npc = actor.type === "npc";
  const sizes = Object.entries(config.actorSizes ?? {}).map(([key,entry]) => ({
    key, label:sheetLabel("size", key) ?? entry.label, selected:key === source.traits?.size
  }));
  const cr = source.details?.cr;
  const personality = (npc ? ["ideal","bond","flaw"] : ["trait","ideal","bond","flaw","appearance"])
    .map(key => ({ key, label:tr("Bio." + key), value:source.details?.[key] }));
  const traits = [["languages","Languages"],["weapon","Weapons"],["armor","Armors"],["tool","Tools"]];
  const configs = [["initiative","Init"],["senses","Senses"],["creatureType","Monster.Type"],["source","Source"]];
  if (npc) configs.push(["habitat","Monster.Habitat"]);
  if (!npc || actor.system.traits?.important || Object.keys(actor.classes ?? {}).length) configs.push(["death","Death"]);
  return {
    name:actor._source?.name ?? actor.name, uuid:actor.uuid, sizes, personality,
    hp:source.attributes?.hp, details:source.details, resources:source.resources,
    loyalty:source.attributes?.loyalty?.value, spellLevel:source.attributes?.spell?.level,
    abilities:Object.keys(actor.system.abilities).map(key => ({
      key, label:sheetLabel("ability", key) ?? config.abilities[key]?.label ?? key, selected:key === source.attributes?.spellcasting
    })),
    cr:({0.125:"1/8",0.25:"1/4",0.5:"1/2"})[cr] ?? cr,
    classes:Object.values(actor.classes ?? {}).map(cls => ({
      id:cls.id, name:cls.name, levels:Array.from({length:config.maxLevel || 20}, (_,i) =>
        ({ level:i+1, delta:i+1-cls.system.levels, selected:i+1 === cls.system.levels }))
    })),
    links:[...configs.map(([config,label]) => ({config,label:tr(label)})),
      ...traits.map(([trait,label]) => ({trait,label:tr(label)}))],
    currency:Object.entries(source.currency ?? {}).map(([key,value]) => ({
      key, value, label:localize(config.currencies?.[key]?.abbreviation ?? key)
    }))
  };
}

function spellDC(casting, attributes, tr) {
  // 5e orders classes by level. Prefer the selected spellcasting ability
  // and keep the class breakdown available without opening the spellbook.
  const primary = casting.find(c => c.primary && c.save) ?? casting.find(c => c.save);
  // Even non-casters have a derived DC of 8 + proficiency. Only use that
  // field without a class when an actual casting ability is configured.
  const value = primary?.save ?? (!casting.length && attributes.spellcasting && displayDC(attributes.spell?.dc));
  if (!value) return null;
  const hint = casting.filter(c => c.save && c.label)
    .map(c => c.label + " · " + tr("DC") + " " + c.save).join("\n");
  return { value, hint:hint || tr("SpellDC") + " " + value };
}

// Reuse the system's prepared context for modifiers, inventory visibility,
// spell methods, conditions and enriched text. Nothing here changes the Actor.
export function buildModel(actor, context, parts, options) {
  const { config, tr, localize, editable } = options;
  const editing = !!(options.editing && editable && actor.isOwner && !actor.limited);
  const source = editing ? (actor._source?.system ?? context.source ?? actor.system._source ?? actor.system) : null;
  const { attributes, details, abilities } = actor.system;
  const { hp, ac, init, movement, prof, hd, inspiration, death } = attributes;
  const { sidebar, header, effects, biography, spells } = parts;
  const npc = actor.type === "npc";
  const info = npc ? sidebar : parts.details;
  // Use 5e's configured movement factors (9 m = 30 ft), not a physical
  // metre conversion. Never relabel an unrecognized custom unit as feet.
  const unit = movement.units || "ft";
  const from = config.movementUnits[unit];
  const scale = from?.conversion ?? (unit === "m" ? 10 / 3 : unit === "ft" ? 1 : null);
  const speedText = value => {
    if (scale == null) return value + " " + localize(from?.abbreviation ?? unit);
    const feet = value * scale / (config.movementUnits.ft?.conversion ?? 1);
    return Number(feet.toFixed(2)) + " ft";
  };
  const monster = npc ? monsterData(actor, context, sidebar, options, speedText) : null;
  const max = hp.effectiveMax ?? hp.max ?? 0;
  const level = details.level ?? 0;
  const classes = Object.values(actor.classes ?? {}).sort((a,b) => b.system.levels - a.system.levels);
  const classLine = classes.map(c => classes.length > 1 ? `${c.name} ${c.system.levels}` : c.name).join(" / ");
  const profile = [
    ...(monster?.profile ?? []),
    {label: tr(classes.length > 1 ? "Classes" : "Class"), value: classLine, icon: "shield-halved"},
    {label: tr("Race"), value: info.species?.name, icon: "users"},
    {label: tr("Background"), value: info.background?.name, icon: "scroll"}
  ].filter(entry => entry.value);
  const scores = Object.entries(abilities).map(([key,a]) => ({
    key, label: sheetLabel("ability", key) ?? config.abilities[key]?.label ?? key, score: a.value, mod: signed(a.mod),
    base: source?.abilities?.[key]?.value, trained: source?.abilities?.[key]?.proficient,
    save: signed(a.save?.value ?? a.mod), prof: proficiency(a.proficient)
  }));
  const asSkill = (r, property) => ({
    key: r.key, label: property === "skills" ? sheetLabel("skill", r.key) ?? r.label ?? r.key : r.label,
    abbr: sheetLabel("abbr", r.ability ?? r.baseAbility) ?? r.abbreviation, mod: signed(r.total), passive: r.passive,
    property,
    training: editing && [0,0.5,1,2].map((n,i) => ({
      n, label:["—","½","×1","×2"][i], selected:n === (source[property]?.[r.key]?.value ?? 0)
    })),
    prof: proficiency(r.prof?.multiplier ?? actor.system.skills?.[r.key]?.value),
    hint: [sheetLabel("training", r.prof?.multiplier) ?? (r.hover && localize(r.hover)),
      r.passive != null && tr("Passive") + " " + r.passive].filter(Boolean).join(" · ")
  });
  const skills = (info.kcsSkills ?? info.skills).map(r => asSkill(r, "skills"))
    .sort((a,b) => a.label.localeCompare(b.label, "en"));
  const traits = Object.entries(info.traits ?? {}).map(([key,values]) => ({
    label: sheetLabel("trait", key) ?? localize(config.traits?.[key]?.labels?.title ?? key),
    value: values.map(v => {
      const label = key === "skills" ? sheetLabel("skill", v.key)
        : ["di","dr","dv","ci"].includes(key) ? sheetLabel("damage", v.key) ?? sheetLabel("condition", v.key) : null;
      return [label ?? v.label, v.value, ...(v.icons ?? []).map(i=>i.label)].filter(Boolean).join(" ");
    }).join(", ")
  }));
  const conditions = effects.conditions.map(c => ({
    id: c.id, label: sheetLabel("condition", c.id) ?? localize(c.name), img: c.img, active: !c.disabled
  }));
  const activeEffects = Object.values(effects.effects).flatMap(group => group.effects.map(effect => ({
    id: effect.id, parent: effect.parentId, name: effect.name, img: effect.img,
    enabled: !effect.disabled, suppressed: group.type === "suppressed",
    toggle: group.type !== "suppressed" && effect.toggleable,
    duration: effect.showDuration ? effect.duration?.label : ""
  })));
  const statuses = conditions.filter(c => c.active);
  const speedInfo = npc ? monster.speedInfo : sidebar.speed;
  const speed = speedText(speedInfo?.value ?? 0);
  const rests = header.showRests && editable ? Object.entries(config.restTypes).map(([key,rest]) =>
    ({ key, label: sheetLabel("rest", key) ?? localize(rest.label), icon: rest.icon })) : [];
  const personality = ["trait","ideal","bond","flaw","appearance"].filter(key => details[key])
    .map(key => ({ label: tr("Bio." + key), value: details[key] }));
  const spellcasting = spells.spellcasting.filter(c => !npc || c.ability?.ability || c.save || c.level || !c.noSpellcaster).map(c => ({
    label:c.noSpellcaster ? tr("Page.spells") : c.label?.replace(/ Spellcasting$/, ""), attack:signed(c.attack), save:displayDC(c.save),
    ability:!npc && c.ability?.ability, primary:!!c.primary,
    prep:c.preparation?.max ? `${c.preparation.value}/${c.preparation.max}` : "" }));
  return {
    ...monster,
    editing, editor:editing ? {
      ...editorModel(actor,source,options), modern:context.modernRules, loyaltyVisible:header.showLoyalty,
      spellFields:npc && spells.spellcasting.some(c => c.noSpellcaster),
      origins:[info.species,info.background].filter(item => item?.id).map(({id,name}) => ({id,name}))
    } : null,
    ...itemLists(actor, context, { ...options, editing, canFavorite:!!actor.system.favorites }),
    defenses: defenseModel(actor, info.traits, options),
    editable, level, profile, name: actor.name, longName: actor.name?.length > 32,
    portrait: npc ? header.portrait : sidebar.portrait, hp: healthModel(hp),
    dying: hp.value === 0 && max > 0 && (!npc || !!header.showDeathSaves), death, speed,
    speedLabel: speedInfo && measureLabel("movement", speedInfo, config.movementTypes) || tr("Speed"),
    ac: ac.value, init: signed(init.total), prof: prof == null ? "—" : signed(prof), hd, inspiration: !!inspiration, rests,
    xp: !npc && header.showExperience ? details.xp : null,
    scores, skills, tools: info.tools.map(r => asSkill(r, "tools")), traits,
    senses: info.senses?.map(s => ({...s, label:measureLabel("sense", s, config.senses)})), statuses, conditions, activeEffects,
    get physical() { return physicalStats(actor, options); },
    concentrating: !!info.saves?.concentration, exhaustion: attributes.exhaustion,
    spellcasting, spellDC:spellDC(spellcasting, attributes, tr),
    personality, ...(biography && biographyModel(biography, localize)),
    pages: pages.filter(([key]) => !npc || key !== "features").map(([key,icon]) => ({
      key, icon, label: tr(npc && key === "actions" ? "Monster.Actions" : "Page." + key)
    })),
    canOrganize: editable && actor.isOwner && !actor.limited,
    inventoryLink: editable && options.inventoryLink, barLink: editable && options.barLink
  };
}
