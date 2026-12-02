import {CANNON_SIZE, MODULE, cannonStats, feature, modes, moods, propImage, slug, summonState, thunderPool} from "./summon-profiles.mjs";

const clone = data => foundry.utils.deepClone(data);
const part = (formula, type) => ({custom: {enabled: true, formula}, types: [type], scaling: {mode: ""}});
const mod = (actor, ability) => Number(actor.system?.abilities?.[ability]?.mod ?? 0);
const proficiency = actor => Number(actor.system.attributes.prof ?? 2);
function casting(actor, ability) {
  const attack = proficiency(actor) + mod(actor, ability);
  return {attack, dc: Number(actor.system.abilities?.[ability]?.dc) || 8 + attack};
}

function power(name, type, data, img, key) {
  const id = "KhzSummonRoll001";
  return {name, type: "feat", img, system: {identifier: "khuzoe-summon-" + key, source: {rules: "2014"},
    activities: {[id]: {_id: id, type, name, activation: {type: "special", override: true},
      range: {units: "any", override: true}, duration: {units: "inst", override: true},
      target: {override: true, affects: {type: "creature", count: ""}, prompt: true},
      consumption: {spellSlot: false, targets: []}, midiProperties: {confirmTargets: "never"}, ...data}}},
    flags: {[MODULE]: {summonedPower: key}}};
}
function attack(name, dice, type, bonus, melee, img, key) {
  return power(name, "attack", {attack: {flat: true, bonus: String(bonus), type: {value: melee ? "melee" : "ranged", classification: "spell"}},
    damage: {includeBase: false, parts: [part(dice, type)]}}, img, key);
}
export function ballistaAttackFormula(sourceItem, options) {
  const classes = sourceItem.actor.classes;
  const artificer = classes?.artificer ?? classes?.artefice;
  const ability = artificer?.system?.spellcasting?.ability || "int";
  // Let D&D5e build a normal ranged spell attack on the artificer's own feature.
  // This includes prepared effects, formula bonuses, proficiency dice and exhaustion.
  const activity = new CONFIG.DND5E.activityTypes.attack.documentClass({
    _id: "KhzSummonRoll001", type: "attack", attack: {ability, type: {value: "ranged", classification: "spell"}}
  }, {parent: sourceItem.system});
  const {parts, data} = activity.getAttackData(options);
  return Roll.replaceFormulaData(parts.join(" + "), data, {missing: "0", recursive: true}) || "0";
}
export function linkedBallistaAttackData(wrapped, options) {
  if (this.item?.flags?.[MODULE]?.summonedPower !== "ballista") return wrapped(options);
  const state = summonState(this.actor);
  if (state?.key !== "cannon" || !state.item) return wrapped(options);
  const sourceItem = fromUuidSync(state.item, {strict: false});
  if (!sourceItem?.actor || sourceItem.actor.uuid !== state.owner) return wrapped(options);
  const toHit = ballistaAttackFormula(sourceItem, options);
  return CONFIG.Dice.BasicRoll.constructParts({toHit}, this.getRollData());
}
export function objectPower(item, key, mode, img) {
  const actor = item.actor;
  const {attack: bonus, dc} = casting(actor, "int");
  if (key === "hand") return attack("Schiaffone Tonante", Number(thunderPool(actor)?.system.uses.max ?? 5) + "d6", "thunder", bonus, true, img, key);
  const {dice} = cannonStats(actor);
  if (mode === "ballista") return attack(modes[mode], dice + "d8", "force", ballistaAttackFormula(item), false, img, mode);
  if (mode === "protector") return power(modes[mode], "heal", {healing: part("1d8 + " + mod(actor, "int"), "temphp")}, img, mode);
  return power(modes[mode], "save", {save: {ability: ["dex"], dc: {calculation: "", formula: String(dc)}},
    damage: {onSave: "half", parts: [part(dice + "d8", mode === "flame" ? "fire" : "lightning")]}}, img, mode);
}
export function detonation(actor, img) {
  return power("Detonazione", "save", {save: {ability: ["dex"], dc: {calculation: "", formula: String(casting(actor, "int").dc)}},
    damage: {onSave: "half", parts: [part("3d8", "force")]}}, img, "detonate");
}
function knows(actor, name) { return Boolean(feature(actor, name)); }
function blessing() {
  const keys = ["mwak", "rwak", "msak", "rsak"].map(k => "system.bonuses." + k + ".attack");
  keys.push("system.bonuses.abilities.save");
  return {name: "Chiamata alle armi · Bless", type: "base", img: "icons/svg/holy-shield.svg", transfer: false,
    system: {changes: keys.map(key => ({key, value: "+1d4", type: "add", priority: 20}))}};
}
function magicalWeapons(items) {
  for (const i of items) if (i.type === "weapon" || Object.values(i.system?.activities ?? {}).some(a => a.type === "attack")) {
    i.system.properties = [...new Set([...(i.system.properties ?? []), "mgc"])];
  }
}
function companionSpell(name, identifier, level, img, activity, extra = {}) {
  const id = "KhzCompanionCast";
  return {name, type: "spell", img, system: {identifier, level, method: "innate", prepared: 1,
    school: level ? "nec" : "evo", source: {rules: "2014"}, activation: {type: "action", value: 1},
    activities: {[id]: {_id: id, name, range: {override: true, units: "any"}, target: {override: true, affects: {type: "creature", count: "1"}},
      consumption: {spellSlot: false, targets: []}, ...activity}}, ...extra}};
}
function configureNythera(items, actor) {
  const matches = (i, names) => [slug(i.name), slug(i.system?.identifier)].some(n => names.includes(n));
  const fireNames = ["fire-bolt","firebolt","dardo-di-fuoco"];
  let fire = items.find(i => matches(i, fireNames));
  if (!fire) {
    const original = feature(actor, ...fireNames);
    fire = original?.toObject?.() ?? companionSpell("Fire Bolt", "fire-bolt", 0, "icons/svg/fire.svg",
      {type: "attack", attack: {type: {classification: "spell", value: "ranged"}}, damage: {}});
    delete fire._id;
    items.push(fire);
  }
  const level = Number(actor.system.details?.level || actor.classes?.wizard?.system?.levels || 1);
  for (const act of Object.values(fire.system.activities ?? {})) if (act.type === "attack" || act.type === "damage") {
    act.damage = {...act.damage, includeBase: false, parts: [part((1 + [5, 11, 17].filter(n => level >= n).length) + "d10", "fire")]};
  }
  if (!knows(actor, "Nythera! Scappiamo!")) return items;
  const fears = items.filter(i => matches(i, ["cause-fear","incuti-paura","incutere-paura"]));
  let fear = fears[0];
  if (!fear) {
    const effect = "KhzFearEffect001";
    fear = companionSpell("Cause Fear", "cause-fear", 1, "icons/svg/terror.svg", {type: "save", save: {ability: ["wis"], dc: {calculation: "spellcasting"}},
      effects: [{_id: effect}]}, {duration: {value: "1", units: "minute"}, properties: ["concentration", "vocal"],
      description: {value: "<p>TS Saggezza. Il bersaglio spaventato può ripetere il tiro alla fine di ogni suo turno.</p>"}});
    fear.effects = [{_id: effect, name: "Cause Fear", type: "base", img: fear.img, statuses: ["frightened"], transfer: false, duration: {value: 1, units: "minutes"}}];
    items.push(fear);
  }
  fear.system.level = 1;
  fear.system.uses = {max: "3", spent: 0, recovery: [{period: "lr", type: "recoverAll"}]};
  fear.system.method = "innate";
  for (const a of Object.values(fear.system.activities ?? {})) a.consumption = {
    spellSlot: false, targets: [{type: "itemUses", target: "", value: "1"}], scaling: {allowed: false}};
  return items.filter(i => !fears.slice(1).includes(i));
}

export function summonOptions(owner, item, def, source, plan, batch, level) {
  const key = def.key, mode = plan.mode;
  const state = {key, mode, batch, level, owner: owner.uuid, item: item.uuid, scene: plan.sceneId};
  const opts = {sourceDocument: item, initiative: {nythera: "follows", spirit: "follows", fey: "standard"}[key] ?? "none",
    dismissAtZero: false, updates: {flags: {[MODULE]: {campaignSummon: state}}}};
  const set = (path, value) => foundry.utils.setProperty(opts.updates, path, value);
  if (key !== "nythera") opts.duration = key === "hand" ? 60 : 3600;
  if (key === "cannon" || key === "hand") {
    const stats = cannonStats(owner), hand = key === "hand";
    const hp = hand ? Number(thunderPool(owner).system.uses.max) * 10 : stats.hp;
    opts.name = hand ? "Mano Tonante" : "Torretta · " + modes[mode];
    if (hand) opts.size = "lg";
    else {
      set("prototypeToken.width", CANNON_SIZE);
      set("prototypeToken.height", CANNON_SIZE);
      state.tokenSize = CANNON_SIZE;
    }
    opts.avatarImg = opts.tokenImg = propImage(item, mode);
    set("system.attributes.ac", {calc: "flat", flat: hand ? 20 : stats.ac});
    set("system.attributes.hp", {value: hp, max: hp, formula: String(hp)});
    set("system.attributes.movement", {walk: hand ? 0 : stats.speed, climb: hand ? 0 : stats.speed, fly: hand ? 60 : 0, hover: hand, units: "ft"});
    set("prototypeToken.bar1.attribute", "attributes.hp");
    const actions = [objectPower(item, key, mode, opts.tokenImg)];
    if (!hand && knows(owner, "Explosive Cannon")) actions.push(detonation(owner, opts.tokenImg));
    set("items", actions);
    state.repairable = !hand && knows(owner, "Sistema Elettrico Ridondante");
    return opts;
  }
  const data = source.toObject();
  let items = clone(data.items ?? []);
  const extras = ["spirit","fey"].includes(key) && knows(owner, "Chiamata alle armi");
  let hp = Number(source.system.attributes.hp.max ?? 1);
  if (key === "nythera") {
    const wiz = owner.classes?.wizard ?? owner.classes?.mago ?? feature(owner, "wizard","mago");
    hp = 5 * Number(wiz?.system?.levels || owner.system.details?.level || 1);
    items = configureNythera(items, owner);
  }
  if (key === "spirit") {
    hp = 30 + 10 * (level - 3);
    opts.name = source.name + " · " + moods[mode];
    set("system.attributes.ac", {calc: "flat", flat: 12 + level});
    const blade = items.find(i => ["shortsword","spada-corta","fey-shortsword"].includes(slug(i.name)));
    if (blade) for (const a of Object.values(blade.system.activities ?? {})) if (a.attack) {
      const {attack: bonus} = casting(owner, item.system.ability || owner.system.attributes.spellcasting || "cha");
      a.attack.flat = true; a.attack.bonus = String(bonus);
      a.damage = {includeBase: false, parts: [part("1d6 + " + (3 + level), "piercing"), part("1d6", "force")]};
    }
  }
  if (extras) {
    hp += Number(owner.system.details?.level ?? 0);
    magicalWeapons(items);
    set("effects", [...(data.effects ?? []), blessing()]);
  }
  set("items", items);
  set("system.attributes.hp", {value: hp, max: hp, formula: String(hp), temp: 0, tempmax: 0});
  return opts;
}
