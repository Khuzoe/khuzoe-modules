import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {ACTIONS, MODULE, PROP_UUID, SUMMONS, prepareSummonUpdate, summonDefinition, summonState} from "../scripts/summon-profiles.mjs";
import {configureSummon, pickPoint, planSummon} from "../scripts/summon-dialog.mjs";
import {concentrationEnded, groupInitiative, resizeExistingCannons, sendSummon, summonsOf} from "../scripts/summon-service.mjs";
import {interceptSummon, registerSummonHooks} from "../scripts/campaign-summons.mjs";
import {manageSummons} from "../scripts/summon-commands.mjs";

const clone = structuredClone;
const docs = new Map(), summons = new Map(), plans = [], aimResults = [];
const localRolls = [], remoteRolls = [];
let serial = 0, failAt = null, spawnCount = 0;
const id = () => String(++serial).padStart(16, "0");
function set(object, path, value) {
  const keys = path.split("."), last = keys.pop();
  for (const key of keys) object = object[key] ??= {};
  if (last.startsWith("-=")) delete object[last.slice(2)];
  else object[last] = value;
}
function document(data) {
  const doc = {...data, update: async function(changes) { for (const [k,v] of Object.entries(changes)) set(this, k, v); return this; }};
  if (doc.uuid) docs.set(doc.uuid, doc);
  return doc;
}
const gm = {id: "gm", isGM: true, active: true}, player = {id: "player", active: true}, guest = {id: "guest", active: true};
const users = new Map([gm,player,guest].map(u => [u.id, u]));
users.activeGM = gm;
const scene = {id: "scene", grid: {size: 100}, tokens: new Map(), async updateEmbeddedDocuments(type, updates) {
  assert.equal(type, "Token");
  for (const {_id, ...changes} of updates) await this.tokens.get(_id).update(changes);
}};
let assignments = [], dialogResult, initiativeScore = "npcs";
globalThis.game = {user: gm, get userId() { return this.user.id; }, users, time: {worldTime: 1234}, world: {id: "test"}, actors: new Map(), combats: [],
  scenes: new Map([[scene.id, scene]]), i18n: {localize: key => key}, settings: {
    get: (module, key) => module === "dnd5e" ? (key === "initiativeScore" ? initiativeScore : false) : assignments,
    set: async (_m,_k,list) => { assignments = list; }}};
globalThis.fromUuid = async uuid => docs.get(uuid);
globalThis.fromUuidSync = uuid => docs.get(uuid);
globalThis.canvas = {scene, stage: {pivot: {x: 100, y: 100}}, dimensions: {distance: 5}};
const property = (data, path) => path.split(".").reduce((o, key) => o?.[key], data);
globalThis.foundry = {utils: {setProperty: set, getProperty: property, getType: v => typeof v, isEmpty: v => !Object.keys(v).length,
  mergeObject: Object.assign, randomID: id, deepClone: clone}, applications: {api: {DialogV2: {
  wait: async config => { plans.push(config); return dialogResult; }
}}}};
// Run the installed system's attack, ability, bonus and exhaustion calculations on the test documents.
const systemMapPath = ["../../../", "../../../../"].map(base => new URL(base + "systems/dnd5e/dnd5e-compiled.mjs.map", import.meta.url)).find(existsSync);
assert.ok(systemMapPath, "Installa D&D5e nel Foundry di test per verificare i tiri delle evocazioni.");
const systemMap = JSON.parse(await readFile(systemMapPath, "utf8"));
function systemMethod(file, signature) {
  const source = systemMap.sourcesContent[systemMap.sources.findIndex(path => path.endsWith("/" + file + ".mjs"))];
  const start = source.indexOf("  " + signature);
  assert.notEqual(start, -1, signature);
  return source.slice(start, source.indexOf("\n  }", start) + 4).trimStart().replace(/^static /, "");
}
globalThis.Roll = class {
  static replaceFormulaData(formula, data, {missing, recursive = false} = {}) {
    return formula.replace(/@([\w.]+)/g, (term, key) => {
      const value = property(data, key) ?? missing ?? term;
      return recursive && typeof value === "string" && value.includes("@") && value !== term ? this.replaceFormulaData(value, data) : value;
    });
  }
};
class BasicRoll {
  static constructParts = new Function("BasicRoll", "return ({" + systemMethod("dice/basic-roll", "static constructParts(") + "}).constructParts")(Roll);
  constructor(formula) { this.formula = formula; }
  async evaluate() { this.total = Number(this.formula); return this; }
}
class AttackActivity {
  constructor(data, {parent}) { Object.assign(this, data); this.item = parent.parent; this.actor = this.item.actor; }
  getRollData() { return {...this.actor.system, mod: this.actor.system.abilities?.[this.ability]?.mod ?? 0}; }
}
const nativeAttack = new Function("return ({" + [
  systemMethod("data/activity/attack-data", "getAttackData("), systemMethod("data/activity/attack-data", "get ability()"),
  systemMethod("data/activity/attack-data", "get actionType()"), systemMethod("data/activity/base-activity", "getActionType(")
].join(",") + "})")();
Object.defineProperties(AttackActivity.prototype, Object.getOwnPropertyDescriptors(nativeAttack));
globalThis.CONFIG = {DND5E: {activityTypes: {attack: {documentClass: AttackActivity}}, abilities: {int: {}, wis: {}}, defaultAbilities: {initiative: "dex"},
  conditionTypes: {exhaustion: {reduction: {rolls: 2}}}}, Dice: {BasicRoll}};
globalThis.dnd5e = {settings: {rulesVersion: "legacy"}};
globalThis.ui = {notifications: {info() {}, warn() {}}, combat: {render() {}}};
const initiativeDice = [];
CONFIG.Dice.D20Roll = class {
  static constructParts = BasicRoll.constructParts;
  constructor(formula, data) { assert.equal(formula, "1d20 + @mod"); this.modifier = data.mod; }
  async evaluate() {
    assert.ok(initiativeDice.length, "Tiro di iniziativa inatteso");
    this.total = initiativeDice.shift() + this.modifier;
    return this;
  }
};
const nativeInitiative = new Function("return ({" + systemMethod("documents/actor/actor", "getInitiativeRoll(") + "}).getInitiativeRoll")();
const nativeInitiativeConfig = new Function("AdvantageModeField", "return ({" + systemMethod("documents/actor/actor", "getInitiativeRollConfig(")
  + "}).getInitiativeRollConfig")({combineFields: () => ({})});
const nativeCombatants = new Function("return class extends (class { static async _onUpdateOperation() {} }) { static "
  + systemMethod("documents/combatant", "static async _onUpdateOperation(") + " }")();
globalThis.cat = {utils: {
  crosshairUtils: {aimCrosshair: async options => {
    assert.equal(options.maxRange, 0); assert.equal(options.checkOverlap, false); assert.equal(options.trackDistance, false);
    assert.equal(options.crosshairsConfig.anchorTopLeft, false);
    return aimResults.shift();
  }},
  workflowUtils: {syntheticActivityDataRoll: async (activity, item, targets) => { localRolls.push({activity, item, targets}); return {aborted: false}; }},
  queryUtils: {gmUser: () => gm}
}, lib: {constants: {summons: {
  async createSummon(owner, source, _created, opts) {
    const data = opts.updates, uid = id();
    const actor = document({id: uid, uuid: "Actor." + uid, flags: {...clone(data.flags), cat: {summon: true}},
      system: clone(data.system), prototypeToken: {...clone(source.prototypeToken),
        ...(opts.size === "lg" ? {width: 2, height: 2} : {}), ...clone(data.prototypeToken)},
      ownership: {player: 3}, name: opts.name ?? source.name, items: [], getInitiativeRoll: nativeInitiative,
      getInitiativeRollConfig: nativeInitiativeConfig, getRollData: () => ({}), addRollExhaustion: owner.addRollExhaustion,
      async getTokenDocument(_data, {parent}) {
        assert.equal(parent,scene);
        const {width,height} = this.prototypeToken;
        return {getCenterPoint: () => ({x: width * parent.grid.size / 2, y: height * parent.grid.size / 2})};
      }});
    actor.system.isNPC = true;
    actor.system.attributes.init = {mod: source.system.attributes.init?.mod ?? 0, score: 12, prof: {hasProficiency: false}, roll: {}};
    for (const raw of data.items) {
      const item = document({...clone(raw), id: id(), actor, toObject: () => clone(raw)});
      for (const a of Object.values(item.system.activities ?? {})) a.toObject = () => clone(raw.system.activities[a._id]);
      actor.items.push(item);
    }
    game.actors.set(uid, actor);
    const entry = {actor, opts};
    summons.set(uid, entry);
    return entry;
  },
  async spawnSummon(entry, sc, point, {elevation}) {
    if (++spawnCount === failAt) throw Error("spawn-failure");
    const tokenId = id();
    const token = document({id: tokenId, uuid: "Scene.scene.Token." + tokenId, parent: sc, actorId: entry.actor.id, actor: entry.actor, name: entry.actor.name,
      ...clone(entry.actor.prototypeToken), ...point, elevation, getCenterPoint(data = {}) {
        return {x: (data.x ?? this.x) + (data.width ?? this.width) * sc.grid.size / 2,
          y: (data.y ?? this.y) + (data.height ?? this.height) * sc.grid.size / 2};
      }});
    sc.tokens.set(token.id, token);
    entry.token = token;
    hooks.get("drawToken")?.({actor: entry.actor, document: token});
    return token;
  },
  getSummonData: actor => summons.get(actor.id),
  async deleteSummon(entry) {
    if (entry.token) {
      scene.tokens.delete(entry.token.id);
      for (const combat of game.combats) {
        for (const c of combat.combatants.values()) if (c.tokenId === entry.token.id) combat.combatants.delete(c.id);
      }
    }
    game.actors.delete(entry.actor.id); summons.delete(entry.actor.id);
  }
}}}};
globalThis.MidiQOL = {setBonusActionUsed: async () => {}, socket: () => ({
  executeAsUser: async (command, userId, payload) => { remoteRolls.push({command, userId, payload}); return {workflowOptions: {}}; }
})};
const handlers = new Map();
globalThis.socketlib = {registerModule: () => ({
  register(name, fn) { handlers.set(name, fn); },
  async executeAsUser(name, _id, payload) {
    const sender = game.user; game.user = gm;
    try { return await handlers.get(name).call({socketdata: {userId: sender.id}}, payload); }
    finally { game.user = sender; }
  }
})};
const hooks = new Map();
globalThis.Hooks = {on: (name, fn) => { hooks.set(name, fn); return fn; }, off: (name, fn) => { if (hooks.get(name) === fn) hooks.delete(name); },
  callAll: (name, ...args) => hooks.get(name)?.(...args)};
CONFIG.Actor = {documentClass: {async updateDocuments(updates) {
  for (const {_id, ...changes} of updates) await game.actors.get(_id).update(changes);
}}};
globalThis.libWrapper = {register(module, path, wrapper, type) {
  assert.equal(module, MODULE); assert.equal(path, "CONFIG.DND5E.activityTypes.attack.documentClass.prototype.getAttackData");
  assert.equal(type, "MIXED");
  const original = AttackActivity.prototype.getAttackData;
  AttackActivity.prototype.getAttackData = function(options) { return wrapper.call(this, original.bind(this), options); };
}};
registerSummonHooks();
const owner = document({id: "owner", uuid: "Actor.owner", name: "Evocatore", documentName: "Actor", isOwner: true, flags: {}, items: new Map(),
  classes: {artificer: {system: {levels: 20, spellcasting: {ability: "int"}}}, wizard: {system: {levels: 8}}}, concentration: {effects: new Set()},
  addRollExhaustion: new Function("return ({" + systemMethod("documents/actor/actor", "addRollExhaustion(") + "}).addRollExhaustion")(),
  statuses: new Set(), getActiveTokens: () => [],
  system: {details: {level: 20}, attributes: {prof: 7, concentration: {limit: 1}, spellcasting: "int", hp: {max: 100}},
    abilities: {int: {mod: 5}}, spells: {spell1: {value: 1, max: 1}, spell4: {value: 1, max: 1}, spell6: {value: 1, max: 1}, pact: {value: 1, max: 1, level: 4}}},
  testUserPermission: u => u.id !== guest.id,
  async beginConcentrating(activity, data) {
    assert.equal(activity.duration.concentration, true);
    const effect = {...data, id: id(), parent: owner}; this.concentration.effects.add(effect); return effect;
  },
  async endConcentration(effect) { this.concentration.effects.delete(effect); await concentrationEnded(effect); }
});
game.actors.set(owner.id, owner);
function addItem(raw) {
  const uid = raw._id ?? id(), data = clone(raw);
  const item = document({...data, id: uid, uuid: owner.uuid + ".Item." + uid, actor: owner, documentName: "Item", isOwner: true,
    setFlag: async function(m,k,v) { set(this, "flags." + m + "." + k, v); }});
  Object.defineProperties(item.system, {
    parent: {value: item}, prof: {get: () => ({term: owner.proficiencyTerm ?? String(owner.system.attributes.prof)})}
  });
  if (item.system.activities) item.system.activities = new Map(Object.entries(item.system.activities));
  owner.items.set(uid, item);
  return item;
}
for (const name of ["Sistema Elettrico Ridondante", "Fortified Position", "Explosive Cannon", "Accelleratore di Protoni", "Modulo Celerità",
  "Corazza Rinforzata", "Switch Rapido", "Chiamata alle armi", "Muovere le Pedine", "Nythera! Scappiamo!"]) addItem({name, type: "feat", system: {}});
const charges = addItem({name: "Cariche Tonanti", type: "feat", system: {uses: {spent: 0, max: "5"}}});
const items = {};
for (const d of SUMMONS) {
  const dir = d.type === "spell" ? "khuzoe-spells-2014" : "khuzoe-class-features-2014";
  const raw = JSON.parse(await readFile(new URL("../packData/" + dir + "/" + d.identifier + "_" + d.id + ".json", import.meta.url)));
  items[d.key] = addItem(raw);
  assert.equal(summonDefinition(items[d.key]), d);
  assert.deepEqual(Object.keys(raw.system.activities).sort(), Object.values(ACTIONS).sort());
  assert.equal(raw.flags.cat.automation.version, "0.28.20");
}
function model(uuid, name, size, sourceItems = []) {
  return document({id: uuid.split(".").at(-1), uuid, documentName: "Actor", name, visible: true, flags: {}, prototypeToken: {width: size, height: size},
    system: {attributes: {hp: {max: 14}}}, testUserPermission: user => user.isGM,
    toObject: () => ({items: clone(sourceItems), effects: []})});
}
model(PROP_UUID, "Oggetto evocato", 1);
const fey = model("Compendium.example.fey.Actor.model", "Fata grande", 6,
  [{name: "Shortsword", type: "weapon", system: {activities: {blade: {_id: "blade", type: "attack", attack: {}}}}}]);
const dragon = model("Actor.nythera", "Nythera", 1);
const link = (item, model, mode = "") => item.setFlag(MODULE, "summonConfig", {actors: [{uuid: model.uuid, name: model.name, width: model.prototypeToken.width, mode}]});
for (const key of ["fey","woodland","spirit"]) await link(items[key], fey);
await link(items.nythera, dragon);
const point = (mode, payment, uuid) => ({x: 50000, y: 40000, elevation: 70, mode, payment, uuid});
const cast = (key, mode, payment, placements, extra = {}) => sendSummon(items[key], "cast", {plan: {sceneId: scene.id, mode, payment, placements, ...extra}});
const cmd = (key, action, actor, args = {}) => sendSummon(items[key], action, {sceneId: scene.id, summons: [actor.uuid], ...args});

// Placement and configuration can be cancelled before the GM ever sees a charge.
dialogResult = false;
assert.equal(await configureSummon(items.hand, SUMMONS.find(d => d.key === "hand")), false);
assert.equal(plans.at(-1).buttons[1].callback(), false);
assert.match(plans.at(-1).content, /data-image="hand"/);
dialogResult = new Map([["hand", "tokens/valdor.webp"]]);
await configureSummon(items.hand, summonDefinition(items.hand));
assert.equal(items.hand.flags[MODULE].summonConfig.images.hand, "tokens/valdor.webp");
dialogResult = new Map([["mode","ballista"],["payment","free"],["second","flame"],["secondPayment","free"]]);
aimResults.push({x: 99999, y: 99999}, {cancelled: true});
assert.equal(await planSummon(items.cannon, summonDefinition(items.cannon), 6), undefined);
assert.equal(items.cannon.system.uses.spent, 0);
aimResults.push({x: 99999, y: 99999});
assert.deepEqual(await pickPoint(owner, "", "Grande", 6), {x: 99999,y: 99999,elevation: 0});

// The same action can create two turrets. A partial failure rolls back both tokens and payments.
const pair = [point("ballista","free"), point("lightning","free")];
failAt = spawnCount + 2;
await assert.rejects(cast("cannon", "ballista", "free", pair), /spawn-failure/);
assert.equal(summons.size, 0); assert.equal(scene.tokens.size, 0); assert.equal(items.cannon.system.uses.spent, 0);
failAt = null;
const [b,l] = await cast("cannon", "ballista", "free", pair);
assert.equal(items.cannon.system.uses.spent, 2); assert.equal(items.cannon.system.uses.max, "2");
const ballista = await fromUuid(b), lightning = await fromUuid(l);
const cannonToken = summons.get(ballista.id).token;
assert.deepEqual([cannonToken.width, cannonToken.height, cannonToken.x, cannonToken.y], [0.5, 0.5, 49975, 39975]);
assert.deepEqual([lightning.prototypeToken.width, lightning.prototypeToken.height], [0.5, 0.5]);
assert.equal(summons.get(ballista.id).opts.size, undefined);
assert.equal(summons.get(ballista.id).opts.updates.prototypeToken.texture, undefined);
assert.equal((await fromUuid(PROP_UUID)).prototypeToken.width, 1);
// A legacy token (including a hidden token on another scene) retains its center and artwork.
delete summonState(ballista).tokenSize;
Object.assign(ballista.prototypeToken, {width: 1, height: 1});
Object.assign(cannonToken, {width: 1, height: 1, texture: {scaleX: 0.8, scaleY: 1.4}});
const oldCenter = cannonToken.getCenterPoint();
const otherScene = {...scene, id: "other", tokens: new Map()};
const otherToken = document({...cannonToken, id: id(), uuid: "Scene.other.Token.legacy", parent: otherScene, x: 100, y: 200, width: 2, height: 1, hidden: true});
otherScene.tokens.set(otherToken.id, otherToken); game.scenes.set(otherScene.id, otherScene);
const otherCenter = otherToken.getCenterPoint();
await resizeExistingCannons();
assert.deepEqual(cannonToken.getCenterPoint(),oldCenter); assert.deepEqual(otherToken.getCenterPoint(), otherCenter);
assert.deepEqual([cannonToken.width,cannonToken.height,otherToken.width,otherToken.height,ballista.prototypeToken.width,ballista.prototypeToken.height], Array(6).fill(0.5));
assert.deepEqual(cannonToken.texture, {scaleX: 0.8, scaleY: 1.4}); assert.equal(cannonToken.elevation, 70);
await resizeExistingCannons();
assert.deepEqual(cannonToken.getCenterPoint(),oldCenter); game.scenes.delete(otherScene.id);
assert.equal(ballista.system.attributes.hp.max, 120); assert.equal(ballista.system.attributes.ac.flat, 20);
assert.equal(lightning.system.attributes.movement.walk, 30);
assert.equal(lightning.items[0].system.activities.KhzSummonRoll001.damage.parts[0].custom.formula, "7d8");
// Two live cannons already exist. A third cast spends one slot regardless of earlier clones.
owner.system.spells.spell2 = {value: 1, max: 1, level: 2};
await assert.rejects(cast("cannon","unknown","2",[point("unknown","2")]), /sconosciuto/);
const [thirdUuid] = await cast("cannon","flame","2",[point("flame","2")]);
const third = await fromUuid(thirdUuid), thirdEntry = summons.get(third.id);
assert.equal(owner.system.spells.spell2.value, 0); assert.equal(summonsOf(owner,"cannon").length, 3);
await assert.rejects(cast("cannon","flame","2",[point("flame","2")]), /Slot non disponibile/);
await assert.rejects(cast("cannon","flame","free",[point("flame","free")]), /esaurita/);
function removeCannonToken(actor, catRemoval = true) {
  const token = summons.get(actor.id).token;
  token.parent.tokens.delete(token.id);
  hooks.get("deleteToken")(token, catRemoval ? {cat: {summonRemove: true}} : {});
}
removeCannonToken(third);
third.system.attributes.hp.value = 11;
const expiry = summonState(third).endsAt;
const castCount = summons.size;
const cannonDef = summonDefinition(items.cannon);
game.user = player;
dialogResult = new Map([["action","redeploy"],["summon",thirdUuid]]);
aimResults.push({cancelled:true});
await manageSummons(items.cannon, cannonDef);
assert.equal(scene.tokens.has(thirdEntry.token.id), false);
aimResults.push({x:90000,y:80000});
await manageSummons(items.cannon, cannonDef);
assert.equal(summons.size, castCount); assert.equal(thirdEntry.token.actor, third);
assert.deepEqual([thirdEntry.token.x,thirdEntry.token.y,thirdEntry.token.width,thirdEntry.token.height],[89975,79975,0.5,0.5]);
assert.equal(third.system.attributes.hp.value,11); assert.equal(summonState(third).endsAt,expiry);
assert.equal(items.cannon.system.uses.spent,2); assert.equal(owner.system.spells.spell2.value,0);
await assert.rejects(cmd("cannon","redeploy",third,{point:point("flame","free")}), /già un token/);
removeCannonToken(third, false);
await new Promise(resolve => setTimeout(resolve,0));
assert.ok(game.actors.has(third.id));
await assert.rejects(cmd("cannon","command",third), /questa scena/);

// The GM checks every scene. A token on another map can be dismissed but cannot be cloned by redeploying.
game.scenes.set(otherScene.id,otherScene);
otherScene.tokens.set(thirdEntry.token.id,{...thirdEntry.token,parent:otherScene});
await assert.rejects(cmd("cannon","redeploy",third,{point:point("flame","free")}), /già un token/);
otherScene.tokens.delete(thirdEntry.token.id); game.scenes.delete(otherScene.id);
game.user = guest;
await assert.rejects(cmd("cannon","dismiss",third), /Non puoi gestire/);
game.user = player;
await assert.rejects(sendSummon(items.cannon,"dismiss",{summons:[thirdUuid,owner.uuid]}), /non appartiene/);
assert.equal(game.actors.has(third.id),true);
const savedScene = canvas.scene; canvas.scene = null;
dialogResult = new Map([["action","dismiss"],["summon",thirdUuid]]);
assert.equal(await manageSummons(items.cannon, cannonDef), true);
assert.match(plans.at(-1).content,/senza token/);
canvas.scene = savedScene;
assert.equal(game.actors.has(third.id),false);
assert.equal(await cmd("cannon","dismiss",third),true);
assert.equal(items.cannon.system.uses.spent,2); assert.equal(owner.system.spells.spell2.value,0);
delete owner.system.spells.spell2;
game.user = gm;

// A previously saved clone can lack both the current CAT index and its old CAT flag.
const legacyId = id();
const legacyCannon = document({id:legacyId, uuid:"Actor." + legacyId, name:"Torretta precedente",
  flags:{[MODULE]:{campaignSummon:clone(summonState(third))}}, prototypeToken:{width:0.5,height:0.5},
  getTokenDocument: async function(position,{parent}) {
    assert.equal(parent,legacyScene);
    return {toObject: () => ({...this.prototypeToken, ...position, actorId:this.id})};
  },
  async delete(options) { assert.equal(options.cat.summonDelete,true); game.actors.delete(this.id); }
});
const legacyScene = {...scene,id:"recovery",tokens:new Map(),
  async createEmbeddedDocuments(type,[data],options) {
    assert.equal(type,"Token"); assert.equal(options.cat.summonCreate,true);
    const token = {id:id(),actor:legacyCannon,parent:this,...data}; this.tokens.set(token.id,token); return [token];
  },
  async deleteEmbeddedDocuments(type,ids,options) {
    assert.equal(type,"Token"); assert.equal(options.cat.summonRemove,true); ids.forEach(id=>this.tokens.delete(id));
  }};
game.actors.set(legacyId,legacyCannon); game.scenes.set(legacyScene.id,legacyScene);
assert.equal(await cmd("cannon","redeploy",legacyCannon,{sceneId:legacyScene.id,point:point("flame",null)}),true);
const [recovered] = legacyScene.tokens.values();
assert.deepEqual([recovered.actorId,recovered.actorLink,recovered.x,recovered.y],[legacyId,true,49975,39975]);
assert.equal(await cmd("cannon","dismiss",legacyCannon),true);
assert.equal(legacyScene.tokens.size,0); assert.equal(game.actors.has(legacyId),false);
game.scenes.delete(legacyScene.id);

// A turret already in the scene follows its artificer's current ranged spell attack on both clients.
const power = ballista.items[0], savedAttack = power.system.activities.KhzSummonRoll001.toObject();
assert.equal(savedAttack.attack.bonus, "5 + 7");
const target = summons.get(lightning.id).token, targets = {targets: {[ballista.id]: [target.id]}};
owner.system.abilities.int.mod = 6;
owner.system.abilities.wis = {mod: 3};
owner.system.bonuses = {rsak: {attack: "2"}, msak: {attack: "80"}, rwak: {attack: "90"}};
ballista.system.bonuses = {rsak: {attack: "100"}};
assert.equal(await cmd("cannon", "command", ballista, targets), true);
const local = localRolls.at(-1);
assert.equal(local.activity.attack.bonus, "6 + 7 + 2");
assert.equal(local.item.actor, ballista); assert.deepEqual(local.targets, [target]);
assert.deepEqual(local.activity.damage, savedAttack.damage);

// The persisted flat +12 on a 0.28.20 turret is ignored even on a direct attack/reroll.
savedAttack.attack.bonus = "12";
const oldActivity = new AttackActivity(savedAttack, {parent: {parent: power}});
function resolveAttack(activity, options) {
  const {parts, data} = activity.getAttackData(options);
  return Roll.replaceFormulaData(parts.join(" + "), data, {recursive: true});
}
assert.equal(resolveAttack(oldActivity, {situational: "1"}), "6 + 7 + 2 + 1");
const direct = oldActivity.getAttackData();
assert.deepEqual(direct.parts, ["@toHit"]);
assert.equal(direct.data.bonuses, ballista.system.bonuses);
owner.classes.artificer.system.spellcasting.ability = "wis";
assert.equal(resolveAttack(oldActivity), "3 + 7 + 2");
owner.classes.artificer.system.spellcasting.ability = "int";
owner.system.bonuses.rsak.attack = "1d4 + @abilities.wis.mod";
owner.proficiencyTerm = "1d12";
dnd5e.settings.rulesVersion = "modern"; owner.system.attributes.exhaustion = 1;
assert.equal(resolveAttack(oldActivity), "6 + 1d12 + 1d4 + 3 + -2");
game.user = player;
const promptsBeforeAttack = plans.length;
player.targets = new Set([{document: target}]);
assert.equal(await manageSummons(items.cannon, cannonDef, {direct:ballista, directPower:"ballista"}), true);
assert.equal(plans.length, promptsBeforeAttack, "A marked target needs no additional dialog");
player.targets.clear();
foundry.utils.escapeHTML=String;
dialogResult=null;
const beforeCancel=remoteRolls.length;
assert.equal(await manageSummons(items.cannon,cannonDef,{direct:ballista,directPower:"ballista"}), undefined);
assert.equal(plans.at(-1).modal, false);
assert.doesNotMatch(plans.at(-1).content, /<select|<option|selezione multipla/);
assert.equal(remoteRolls.length,beforeCancel);
await assert.rejects(cmd("cannon","command",ballista,{targets:{[ballista.id]:[target.id,cannonToken.id]}}), /solo bersaglio/);
await assert.rejects(cmd("cannon","command",ballista,{targets:{[ballista.id]:["stale"]}}), /non disponibile/);
target.hidden = true;
await assert.rejects(cmd("cannon","command",ballista,targets), /non disponibile/);
target.hidden = false;
game.user = gm;
const remote = remoteRolls.at(-1);
assert.equal(remote.command, "completeItemUse"); assert.equal(remote.userId, player.id);
assert.equal(remote.payload.actorUuid, ballista.uuid);
assert.deepEqual(remote.payload.config.midiOptions.targetUuids, [target.uuid]);
const remoteAttack = remote.payload.itemData.system.activities.KhzSummonRoll001;
assert.equal(remoteAttack.attack.bonus, resolveAttack(oldActivity));
assert.deepEqual(remoteAttack.damage, savedAttack.damage);
// A receiving client without the original item still has the GM's resolved formula.
docs.delete(items.cannon.uuid);
assert.equal(resolveAttack(new AttackActivity(remoteAttack, {parent: {parent: power}})), remoteAttack.attack.bonus);
docs.set(items.cannon.uuid, items.cannon);
delete owner.proficiencyTerm; delete owner.system.attributes.exhaustion;
dnd5e.settings.rulesVersion = "legacy";
owner.system.bonuses.rsak.attack = "";
assert.equal(resolveAttack(oldActivity), "6 + 7");
assert.equal(items.cannon.system.uses.spent, 2);

await cmd("cannon", "switch", ballista, {mode: "protector"});
assert.equal(summonState(ballista).mode, "protector"); assert.equal(ballista.system.attributes.hp.value, 120);
assert.equal(power.system.activities.KhzSummonRoll001.type, "heal");
const beforeArea=plans.length;
// In Foundry an updated item rehydrates each activity as a document.
const protectorData=clone(power.system.activities.KhzSummonRoll001);
power.system.activities.KhzSummonRoll001.toObject=()=>clone(protectorData);
gm.targets=new Set([{document:target},{document:cannonToken}]);
assert.equal(await manageSummons(items.cannon,cannonDef,{direct:ballista,directPower:"protector"}),true);
assert.deepEqual(localRolls.at(-1).targets,[target,cannonToken]);
assert.equal(plans.length,beforeArea);
gm.targets.clear();
await assert.rejects(cmd("cannon","switch",ballista,{mode:"ballista"}), /più recenti/);
await cmd("cannon","switch",ballista,{mode:"flame"});
assert.equal(power.system.activities.KhzSummonRoll001.type, "save");
await cmd("cannon","switch",ballista,{mode:"ballista"});
assert.equal(power.system.activities.KhzSummonRoll001.attack.bonus, "6 + 7");
assert.deepEqual([cannonToken.width, cannonToken.height, ballista.prototypeToken.width, ballista.prototypeToken.height], Array(4).fill(0.5));
owner.system.abilities.int.mod = 5;
await cmd("cannon","dismiss",lightning);
await cast("cannon","flame","1",[point("flame","1")]); assert.equal(owner.system.spells.spell1.value, 0);

// Replayed and concurrent calls cannot double-spend the five charges.
const fight = {id:"combat", started:true, round:1, turn:0, turns:[{actor:owner}], scene};
game.combat = fight;
const handPlan = {sceneId: scene.id, mode:"hand", placements:[point("hand",null)]};
const both = await Promise.all([0,1].map(() => sendSummon(items.hand,"cast",{plan: handPlan, requestId: "same-click"})));
assert.equal(both[0][0], both[1][0]); assert.equal(charges.system.uses.spent, 5);
const hand = await fromUuid(both[0][0]), handEntry = summons.get(hand.id);
assert.equal(handEntry.opts.tokenImg, "tokens/valdor.webp");
assert.equal(handEntry.token.x, 49900); assert.equal(handEntry.token.y, 39900);
assert.equal(hand.system.attributes.hp.max, 50); assert.equal(hand.system.attributes.ac.flat, 20);
assert.equal(hand.items[0].system.activities.KhzSummonRoll001.damage.parts[0].custom.formula,"5d6");
await assert.rejects(cast("hand","hand",null,[point("hand",null)]),/esaurita/);
const handTargets = {targets:{[hand.id]:[handEntry.token.id]}};
await assert.rejects(cmd("hand","command",hand,handTargets),/turno successivo/);
game.time.worldTime++; // An advancing game clock must not cancel the dialog on the player's turn.
assert.equal(await cmd("hand","firstStrike", hand, {...handTargets, castRequest:"same-click"}),true);
await assert.rejects(cmd("hand","firstStrike", hand, {...handTargets, castRequest:"same-click"}),/scaduto/);
fight.round = 2;
assert.equal(await cmd("hand","command",hand,handTargets),true);
await assert.rejects(cmd("hand","command",hand,handTargets),/bonus già/);
assert.equal(localRolls.filter(roll => roll.item.actor === hand).length, 2); game.combat = null;

// A hidden model must be explicitly associated by the GM. The request sender is the player.
game.user = guest;
await assert.rejects(cast("nythera","nythera",null,[point("",null,dragon.uuid)]),/Non puoi/);
game.user = player;
await assert.rejects(cast("nythera","nythera",null,[point("",null,dragon.uuid)]),/GM può autorizzare/);
assert.equal(items.nythera.system.uses.spent, 0);
game.user = gm; dialogResult = new Map();
await configureSummon(items.nythera, summonDefinition(items.nythera));
game.user = player;
const [n] = await cast("nythera","nythera",null,[point("",null,dragon.uuid)]);
const ny = await fromUuid(n);
assert.equal(ny.system.attributes.hp.max, 40); assert.equal(summons.get(ny.id).opts.initiative, "follows");
assert.equal(ny.items.find(i => i.name === "Fire Bolt").system.activities.KhzCompanionCast.damage.parts[0].custom.formula, "4d10");
assert.equal(ny.items.find(i => i.name === "Cause Fear").system.uses.max, "3");
await assert.rejects(cast("nythera","nythera",null,[point("",null,dragon.uuid)]),/esaurita/);
assert.equal(summonsOf(owner,"nythera").length, 1); game.user = gm;

// Every fey spell uses one eligible slot. Concentration only releases the batch owned by its caster.
const before = summons.size;
await assert.rejects(cast("woodland","woodland","4",[point("",null,fey.uuid), point("",null,fey.uuid)],{base:1}),/non valido/);
assert.equal(owner.system.spells.spell4.value, 1);
failAt = spawnCount + 2;
await assert.rejects(cast("woodland","woodland","4",[point("",null,fey.uuid), point("",null,fey.uuid)],{base:2}),/spawn-failure/);
assert.equal(summons.size, before); assert.equal(owner.system.spells.spell4.value,1); assert.equal(owner.concentration.effects.size,0);
failAt = null;
// A failed wave waits for outstanding CAT writes; later placements never start.
const manager = cat.lib.constants.summons, createSummon = manager.createSummon.bind(manager);
const stalled = Promise.withResolvers(), began = [];
manager.createSummon = async (...args) => {
  const index = args[3].updates.flags[MODULE].campaignSummon.placement.index;
  began.push(index);
  if (index === 0) await stalled.promise;
  if (index === 1) throw Error("parallel-failure");
  return createSummon(...args);
};
let castSettled = false;
const failedWave = assert.rejects(cast("woodland","woodland","4",Array.from({length: 8}, () => point("",null,fey.uuid)), {base:8}), /parallel-failure/)
  .finally(() => { castSettled = true; });
await until(() => began.length === 4 && summonsOf(owner, "woodland").length === 2);
assert.equal(castSettled,false); assert.equal(owner.system.spells.spell4.value, 0);
stalled.resolve(); await failedWave;
assert.deepEqual(began,[0,1,2,3]); assert.equal(summons.size,before); assert.equal(owner.system.spells.spell4.value,1);
manager.createSummon = createSummon;
function woodlandEncounter(started) {
  const encounter = {id: id(), scene, started, active: true, combatants: new Map(), groups: new Map(), rolls: [], setupTurns() {},
    async createEmbeddedDocuments(type, rows, options) {
      if (type === "CombatantGroup") return rows.map(row => {
        assert.equal(options.keepId, true); assert.ok(!this.groups.has(row._id));
        const group = {...row, id: row._id, delete: () => this.groups.delete(row._id)};
        this.groups.set(group.id, group); return group;
      });
      assert.equal(type, "Combatant");
      const created = rows.map(row => {
        const c = {id: id(), tokenId: row.tokenId, sceneId: row.sceneId, actor: game.actors.get(row.actorId), parent: this, _source: {...row}, flags: row.flags,
          get token() { return (game.scenes.get(this.sceneId) ?? this.parent.scene)?.tokens.get(this.tokenId); },
          get group() { return this.parent.groups.get(this._source.group); },
          get initiative() { return this.group?.initiative ?? this._source.initiative ?? null; }};
        this.combatants.set(c.id, c); return c;
      });
      for (const c of created) hooks.get("createCombatant")(c);
      return created;
    },
    async updateEmbeddedDocuments(type, updates) {
      if (type === "CombatantGroup") {
        for (const row of updates) {
          const group = this.groups.get(row._id);
          assert.ok(game.user.isGM || group.ownership[game.user.id] === 3);
          group.initiative = row.initiative;
        }
        return;
      }
      const docs = updates.map(row => this.combatants.get(row._id));
      updates.forEach((row, i) => Object.assign(docs[i]._source, row));
      await nativeCombatants._onUpdateOperation(docs, {updates, parent: this}, game.user);
    },
    async rollInitiative(ids, options = {}) {
      const updates = [];
      for (const id of ids) {
        const actor = this.combatants.get(id).actor;
        const roll = await actor.getInitiativeRoll().evaluate();
        this.rolls.push({actor, total: roll.total, flavor: options.messageOptions?.flavor});
        updates.push({_id: id, initiative: roll.total});
      }
      await this.updateEmbeddedDocuments("Combatant", updates);
      return this;
    }};
  game.combats.push(encounter);
  return encounter;
}
const combat = woodlandEncounter(true);
await combat.createEmbeddedDocuments("Combatant", [{tokenId: "caster-token", actorId: owner.id, initiative: 18}]);
const sprite = model("Actor.sprite", "Folletto", 1);
fey.system.attributes.init = {mod: 2}; sprite.system.attributes.init = {mod: -1};
await items.woodland.setFlag(MODULE, "summonConfig", {actors: [fey, sprite].map(a => ({uuid: a.uuid, name: a.name, width: a.prototypeToken.width}))});
const rollInitiative = combat.rollInitiative;
combat.rollInitiative = async () => { throw Error("initiative-failure"); };
await assert.rejects(cast("woodland","woodland","4",[point("",null,fey.uuid), point("",null,sprite.uuid)],{base:2}), /initiative-failure/);
assert.equal(combat.groups.size, 0); assert.equal(combat.combatants.size, 1);
assert.equal(owner.system.spells.spell4.value, 1); assert.equal(owner.concentration.effects.size, 0);
combat.rollInitiative = rollInitiative;
initiativeDice.push(5);
const firstPlacement = Promise.withResolvers();
manager.createSummon = async (...args) => {
  if (args[3].updates.flags[MODULE].campaignSummon.placement.index === 0) await firstPlacement.promise;
  return createSummon(...args);
};
const placing = cast("woodland","woodland","4",[point("",null,fey.uuid), point("",null,sprite.uuid)],{base:2});
await until(() => [...scene.tokens.values()].some(t => summonState(t.actor)?.key === "woodland"));
assert.equal(summonState([...scene.tokens.values()].find(t => summonState(t.actor)?.key === "woodland").actor).placement.index, 1);
firstPlacement.resolve();
const woods = await placing;
manager.createSummon = createSummon;
assert.equal(woods.length,2); assert.equal(owner.system.spells.spell4.value,0);
const firstFey = await fromUuid(woods[0]), secondFey = await fromUuid(woods[1]);
const batch = summonState(firstFey).batch;
const members = (c, key) => [...c.combatants.values()].filter(m => m._source.group === key);
const scores = (c, key) => members(c, key).map(m => m.initiative);
assert.deepEqual(scores(combat, batch), [7,7]);
assert.deepEqual(combat.rolls.map(r => [r.actor, r.flavor]), [[firstFey, "Conjure Woodland Beings · Iniziativa di gruppo"]]);
assert.equal(firstFey.system.attributes.hp.max,14);
const [extra] = await combat.createEmbeddedDocuments("Combatant", [{tokenId: summons.get(firstFey.id).token.id,
  actorId: firstFey.id, initiative: 17.5, flags: {[MODULE]: {extraRound: 1}}}]);
await Promise.all([groupInitiative(combat,batch), groupInitiative(combat,batch)]);
assert.equal(combat.rolls.length, 1); assert.equal(extra.initiative, 17.5); assert.equal(extra.group, undefined);
initiativeDice.push(14);
initiativeScore = "all";
game.user = player;
await combat.rollInitiative([members(combat, batch).find(c => c.actor === secondFey).id]);
game.user = gm;
assert.deepEqual(scores(combat, batch), [13,13]); assert.equal(extra.initiative, 17.5);

// Group a pre-existing tracker entry during encounter preparation, even before the caster joins it.
const nextCombat = woodlandEncounter(false);
nextCombat.scene = null;
initiativeDice.push(17);
await nextCombat.createEmbeddedDocuments("Combatant", [{sceneId: scene.id, tokenId: summons.get(secondFey.id).token.id, actorId: secondFey.id, initiative: 12}]);
await groupInitiative(nextCombat, batch);
assert.deepEqual(scores(nextCombat, batch), [19,19]); assert.equal(nextCombat.rolls.length, 1);
nextCombat.started = true;
hooks.get("combatStart")(nextCombat);
hooks.get("updateCombat")(nextCombat, {round: 2});
await groupInitiative(nextCombat, batch);
assert.equal(nextCombat.rolls.length, 1); assert.deepEqual(scores(combat, batch), [13,13]);

// Migrate old tracker rows in a running fight. Preserve a shared roll and replace a passive score.
for (const oldScore of [11, 12]) {
  const ongoing = woodlandEncounter(true);
  if (oldScore === 12) initiativeDice.push(2);
  await ongoing.createEmbeddedDocuments("Combatant", [firstFey, secondFey].map(a => ({
    sceneId: scene.id, tokenId: summons.get(a.id).token.id, actorId: a.id, initiative: oldScore
  })));
  await groupInitiative(ongoing, batch);
  assert.deepEqual(scores(ongoing, batch), oldScore === 12 ? [4,4] : [11,11]);
  assert.equal(ongoing.rolls.length, oldScore === 12 ? 1 : 0);
}

// A second casting in the same encounter gets its own roll and one slot.
owner.system.attributes.concentration.limit = 2; owner.system.spells.spell4.value = 1;
initiativeDice.push(4);
const [secondCast] = await cast("woodland","woodland","4",[point("",null,sprite.uuid), point("",null,fey.uuid)],{base:2});
const otherBatch = summonState(await fromUuid(secondCast)).batch;
assert.deepEqual(scores(combat, otherBatch), [3,3]); assert.deepEqual(scores(combat, batch), [13,13]);
assert.equal(owner.system.spells.spell4.value, 0); assert.deepEqual(initiativeDice, []);
await owner.endConcentration([...owner.concentration.effects].find(e => e.flags[MODULE].summonBatch === otherBatch));
assert.ok(!combat.groups.has(otherBatch)); assert.ok(combat.groups.has(batch));
owner.system.attributes.concentration.limit = 1;
assert.equal((await ny.getInitiativeRoll().evaluate()).total, 12);
const groupEffect = [...owner.concentration.effects][0];
await concentrationEnded({...groupEffect,parent:{uuid:"Actor.another"}});
assert.equal(summonsOf(owner,"woodland").length, 2);
const [spirit] = await cast("spirit","mirthful","pact",[point("",null,fey.uuid)]);
const creature = await fromUuid(spirit);
assert.equal(owner.system.spells.pact.value,0); assert.equal(creature.system.attributes.hp.max,60);
assert.equal(creature.system.attributes.ac.flat,16); assert.equal(summonsOf(owner,"woodland").length,0);
assert.ok(!combat.groups.has(batch)); assert.ok(!nextCombat.groups.has(batch));
assert.equal(creature.items[0].system.activities.blade.attack.bonus,"12");
assert.equal(creature.items[0].system.properties.includes("mgc"),true);
assert.equal(summons.get(creature.id).opts.updates.effects[0].system.changes.length,5);
const [cf] = await cast("fey","fey","6",[point("",null,fey.uuid)]);
assert.equal(summonsOf(owner,"spirit").length,0); assert.equal(summonsOf(owner,"fey").length,1);
await owner.endConcentration([...owner.concentration.effects][0]);
const hostile = await fromUuid(cf);
assert.equal(summonState(hostile).hostile,true); assert.equal(summons.get(hostile.id).token.disposition,-1);
assert.equal(summonsOf(owner,"fey").length,0); assert.equal(summonsOf(owner,"hand").length,1);

const original = {type:"feat", name:"Mano di Valdor", img:"personal.webp", system:{description:{value:"Testo del tavolo"}}, flags:{[MODULE]:{summonConfig:{images:{hand:"x.webp"}}}}};
const replacement = {system:{identifier:"mano-tonante"},flags:{cat:{automation:{source:MODULE}}}};
prepareSummonUpdate(original,replacement);
assert.deepEqual(replacement.flags[MODULE],original.flags[MODULE]); assert.deepEqual(replacement.system.description,original.system.description);
assert.equal(summonDefinition({type:"spell",name:"Conjure Fey", system:{source:{rules:"2024"}}}),undefined);
assert.equal(summonDefinition({type:"feat",name:"Eldritch Cannon", system:{}}).key,"cannon");
let examined = false;
const nested = {get item() {examined = true;}};
interceptSummon(nested, {workflow:{workflowOptions:{}}, midiOptions:{workflowOptions:{khuzoeInternalActivity:true}}});
assert.equal(examined,false);
// Foundry hooks process repair, destruction, death and expiry even after a reload.
async function until(predicate) {
  for (let i=0; i<50; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve,2)); }
  assert.ok(predicate());
}
ballista.system.attributes.hp.value = 0;
hooks.get("updateActor")(ballista, {system: {attributes: {hp: {value: 0}}}});
await until(() => summonState(ballista).disabledAtZero);
const damage = {};
hooks.get("dnd5e.preApplyDamage")(ballista, 3, damage);
assert.equal(damage["flags." + MODULE + ".campaignSummon.destroyed"],true);
const nestedChange = {}; for (const [k,v] of Object.entries(damage)) set(nestedChange,k,v);
hooks.get("updateActor")(ballista,nestedChange);
await until(() => !summons.has(ballista.id));
const oldPlanCount = plans.length;
owner.system.attributes.death = {failure: 0}; owner.system.attributes.hp.value = 0;
hooks.get("updateActor")(owner,{system:{attributes:{hp:{value:0}}}});
await new Promise(resolve => setTimeout(resolve,0));
assert.equal(plans.length,oldPlanCount);
owner.system.attributes.death.failure = 3; game.user = player; dialogResult = false;
hooks.get("updateActor")(owner,{system:{attributes:{death:owner.system.attributes.death}}});
await until(() => plans.length > oldPlanCount);
assert.match(plans.at(-1).content,/PF rimasti/); assert.equal(summons.has(ny.id),true); game.user = gm;
game.time.worldTime += 61;
hooks.get("updateWorldTime")();
await until(() => !summons.has(hand.id));
assert.equal(summons.has(ny.id), true); assert.equal(summons.has(hostile.id), true);
game.time.worldTime += 3600;
hooks.get("updateWorldTime")();
await until(() => !summons.has(hostile.id));
await items.cannon.update({"system.uses.spent": 0});
dialogResult = new Map([["mode","flame"], ["payment","free"]]);
aimResults.push({x: 40000, y: 45000});
const sourceActivity = {id:ACTIONS.cast, item:{actor:owner, id:items.cannon.id}};
assert.equal(hooks.get("midi-qol.preTargetingV2")({workflow:{activity:sourceActivity},usage:{}}),false);
assert.equal(hooks.get("dnd5e.preUseActivity")(sourceActivity,{}),false);
await until(() => summonsOf(owner,"cannon").some(a => summons.get(a.id)?.token));
assert.equal(summonsOf(owner,"cannon").length,1); assert.equal(items.cannon.system.uses.spent,1);
console.log("Evocazioni: verificati risorse, piazzamento, congedo e ripristino delle torrette, concentrazione, Ballista e iniziativa di Conjure Woodland Beings.");
