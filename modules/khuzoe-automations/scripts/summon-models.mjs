import {batchProfile,CANNON_SIZE,MODULE,cannonStats,feature,modes,moods,propImage,slug,summonState,thunderPool} from "./summon-profiles.mjs";
import {companion} from "./blocks/companions.mjs";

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
function activityPower(actor,key,mode,img,name,sourceItem) {
  const spec=companion("power",{
    kind:key,mode,charges:Number(thunderPool(actor)?.system.uses.max ?? 5),
    prof:proficiency(actor),modifier:mod(actor,"int"),dc:Number(actor.system.abilities?.int?.dc)||0,
    dice:mode==="detonate"||key==="hand"?null:cannonStats(actor).dice
  });
  const formula=spec.count+"d"+spec.sides;
  if(spec.kind==="attack")return attack(name,formula,spec.type,spec.linked?ballistaAttackFormula(sourceItem):spec.bonus,spec.melee,img,mode);
  if(spec.kind==="heal")return power(name,"heal",{healing:part(formula+" + "+spec.bonus,spec.type)},img,mode);
  return power(name,"save",{save:{ability:[spec.ability],dc:{calculation:"",formula:String(spec.dc)}},
    damage:{onSave:spec.onSave,parts:[part(formula,spec.type)]}},img,mode);
}
export function objectPower(item,key,mode,img) {
  return activityPower(item.actor,key,mode,img,key==="hand"?"Schiaffone Tonante":modes[mode],item);
}
export function detonation(actor,img) {
  return activityPower(actor,"cannon","detonate",img,"Detonazione");
}
function knows(actor, name) { return Boolean(feature(actor, name)); }
function blessing(formula) {
  const keys = ["mwak", "rwak", "msak", "rsak"].map(k => "system.bonuses." + k + ".attack");
  keys.push("system.bonuses.abilities.save");
  return {name: "Chiamata alle armi · Bless", type: "base", img: "icons/svg/holy-shield.svg", transfer: false,
    system: {changes: keys.map(key => ({key, value: formula, type: "add", priority: 20}))}};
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
  const powers=companion("spells",{level,fear:knows(actor,"Nythera! Scappiamo!")});
  for (const act of Object.values(fire.system.activities ?? {})) if (act.type === "attack" || act.type === "damage") {
    act.damage = {...act.damage, includeBase: false, parts: [part(powers.fire.count+"d"+powers.fire.sides,powers.fire.type)]};
  }
  if (!powers.fear) return items;
  const fears = items.filter(i => matches(i, ["cause-fear","incuti-paura","incutere-paura"]));
  let fear = fears[0];
  if (!fear) {
    const effect = "KhzFearEffect001";
    const {level,save,minutes,status}=powers.fear;
    fear = companionSpell("Cause Fear", "cause-fear", level, "icons/svg/terror.svg", {type: "save", save: {ability: [save], dc: {calculation: "spellcasting"}},
      effects: [{_id: effect}]}, {duration: {value:String(minutes), units:"minute"}, properties:["concentration","vocal"],
      description: {value: "<p>TS Saggezza. Il bersaglio spaventato può ripetere il tiro alla fine di ogni suo turno.</p>"}});
    fear.effects = [{_id: effect, name: "Cause Fear", type: "base", img: fear.img, statuses: [status], transfer: false, duration: {value:minutes,units:"minutes"}}];
    items.push(fear);
  }
  fear.system.level = powers.fear.level;
  fear.system.uses = {max:String(powers.fear.uses),spent:0,recovery:[{period:powers.fear.recovery,type:"recoverAll"}]};
  fear.system.method = "innate";
  for (const a of Object.values(fear.system.activities ?? {})) a.consumption = {
    spellSlot: false, targets: [{type: "itemUses", target: "", value: "1"}], scaling: {allowed: false}};
  return items.filter(i => !fears.slice(1).includes(i));
}

export function summonOptions(owner,item,def,source,plan,batch,level,policy=batchProfile(owner,def.key)) {
  const key = def.key, mode = plan.mode;
  const state = {key, mode, batch, level, owner: owner.uuid, item: item.uuid, scene: plan.sceneId};
  const opts = {sourceDocument: item, initiative:policy.initiative,
    dismissAtZero: false, updates: {flags: {[MODULE]: {campaignSummon: state}}}};
  const set = (path, value) => foundry.utils.setProperty(opts.updates, path, value);
  if (policy.duration) opts.duration = policy.duration;
  if (key === "cannon" || key === "hand") {
    const hand = key === "hand";
    const body=companion("body",{kind:key,charges:Number(thunderPool(owner)?.system.uses.max??5),stats:cannonStats(owner),
      explosive:knows(owner,"Explosive Cannon"),redundant:knows(owner,"Sistema Elettrico Ridondante")});
    const {hp}=body;
    opts.name = hand ? "Mano Tonante" : "Torretta · " + modes[mode];
    if (body.size) opts.size = body.size;
    else {
      set("prototypeToken.width", CANNON_SIZE);
      set("prototypeToken.height", CANNON_SIZE);
      state.tokenSize = CANNON_SIZE;
    }
    opts.avatarImg = opts.tokenImg = propImage(item, mode);
    set("system.attributes.ac", {calc: "flat", flat:body.ac});
    set("system.attributes.hp", {value: hp, max: hp, formula: String(hp)});
    set("system.attributes.movement",{walk:body.walk,climb:body.walk,fly:body.fly,hover:body.hover,units:"ft"});
    set("prototypeToken.bar1.attribute", "attributes.hp");
    const actions = [objectPower(item, key, mode, opts.tokenImg)];
    if (body.detonate) actions.push(detonation(owner, opts.tokenImg));
    set("items", actions);
    state.repairable = body.repairable;
    return opts;
  }
  const data = source.toObject();
  let items = clone(data.items ?? []);
  const wiz=owner.classes?.wizard ?? owner.classes?.mago ?? feature(owner,"wizard","mago");
  const spec=companion("creature",{kind:key,level:level??0,blessed:knows(owner,"Chiamata alle armi"),
    hp:Number(source.system.attributes.hp.max??1),ownerLevel:Number(owner.system.details?.level??0),
    wizard:Number(wiz?.system?.levels||owner.system.details?.level||1)});
  const {hp}=spec;
  if (key === "nythera") items = configureNythera(items,owner);
  if (spec.attack) {
    opts.name = source.name + " · " + moods[mode];
    set("system.attributes.ac", {calc:"flat",flat:spec.ac});
    const blade = items.find(i => ["shortsword","spada-corta","fey-shortsword"].includes(slug(i.name)));
    if (blade) for (const a of Object.values(blade.system.activities ?? {})) if (a.attack) {
      const {attack: bonus} = casting(owner, item.system.ability || owner.system.attributes.spellcasting || "cha");
      a.attack.flat = true; a.attack.bonus = String(bonus);
      a.damage = {includeBase:false,parts:spec.attack.map(p=>part(p.die+(p.bonus!=null?" + "+p.bonus:""),p.type))};
    }
  }
  if (spec.blessing) {
    if(spec.blessing.magic)magicalWeapons(items);
    set("effects", [...(data.effects ?? []), blessing(spec.blessing.formula)]);
  }
  set("items", items);
  set("system.attributes.hp", {value: hp, max: hp, formula: String(hp), temp: 0, tempmax: 0});
  return opts;
}
