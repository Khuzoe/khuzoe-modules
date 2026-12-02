import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {ACTIONS, MODULE, PROP_UUID, SUMMONS, prepareSummonUpdate, summonDefinition, summonState} from "../scripts/summon-profiles.mjs";
import {configureSummon, pickPoint, planSummon} from "../scripts/summon-dialog.mjs";
import {concentrationEnded, sendSummon, setupSummonSocket, summonsOf} from "../scripts/summon-service.mjs";
import {controlSummon} from "../scripts/summon-commands.mjs";
import {interceptSummon, registerSummonHooks} from "../scripts/campaign-summons.mjs";

const clone = structuredClone;
const docs = new Map(), summons = new Map(), plans = [], aimResults = [];
let serial = 0, failAt = null, spawnCount = 0, rolls = 0;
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
const scene = {id: "scene", grid: {size: 100}, tokens: new Map()};
let assignments = [], dialogResult;
globalThis.game = {user: gm, users, time: {worldTime: 1234}, world: {id: "test"}, actors: new Map(), combats: [],
  scenes: new Map([[scene.id, scene]]), settings: {get: () => assignments, set: async (_m,_k,list) => { assignments = list; }}};
globalThis.fromUuid = async uuid => docs.get(uuid);
globalThis.canvas = {scene, stage: {pivot: {x: 100, y: 100}}, dimensions: {distance: 5}};
globalThis.foundry = {utils: {setProperty: set, randomID: id, deepClone: clone}, applications: {api: {DialogV2: {
  wait: async config => { plans.push(config); return dialogResult; }
}}}};
globalThis.ui = {notifications: {info() {}, warn() {}}};
globalThis.cat = {utils: {
  crosshairUtils: {aimCrosshair: async options => {
    assert.equal(options.maxRange, 0); assert.equal(options.checkOverlap, false); assert.equal(options.trackDistance, false);
    assert.equal(options.crosshairsConfig.anchorTopLeft, false);
    return aimResults.shift();
  }},
  workflowUtils: {syntheticActivityDataRoll: async () => { rolls++; return {aborted: false}; }},
  queryUtils: {gmUser: () => gm}
}, lib: {constants: {summons: {
  async createSummon(owner, source, _created, opts) {
    const data = opts.updates, uid = id();
    const actor = document({id: uid, uuid: "Actor." + uid, flags: {...clone(data.flags), cat: {summon: true}},
      system: clone(data.system), prototypeToken: {width: opts.size === "lg" ? 2 : source.prototypeToken.width, height: opts.size === "lg" ? 2 : source.prototypeToken.height},
      ownership: {player: 3}, name: opts.name ?? source.name, items: [], getInitiativeRoll: () => ({evaluate: async () => ({total: 12})}),
      async getTokenDocument(_data, {parent}) {
        assert.equal(parent,scene);
        const {width,height} = this.prototypeToken;
        return {getCenterPoint: () => ({x: width * parent.grid.size / 2, y: height * parent.grid.size / 2})};
      }});
    for (const raw of data.items) {
      const item = document({...clone(raw), id: id(), actor});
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
    const token = document({id: id(), actorId: entry.actor.id, actor: entry.actor, name: entry.actor.name, ...point, elevation});
    sc.tokens.set(token.id, token);
    entry.token = token;
    return token;
  },
  getSummonData: actor => summons.get(actor.id),
  async deleteSummon(entry) {
    if (entry.token) scene.tokens.delete(entry.token.id);
    game.actors.delete(entry.actor.id); summons.delete(entry.actor.id);
  }
}}}};
globalThis.MidiQOL = {setBonusActionUsed: async () => {}};
const handlers = new Map();
globalThis.socketlib = {registerModule: () => ({
  register(name, fn) { handlers.set(name, fn); },
  async executeAsUser(name, _id, payload) {
    const sender = game.user; game.user = gm;
    try { return await handlers.get(name).call({socketdata: {userId: sender.id}}, payload); }
    finally { game.user = sender; }
  }
})};
setupSummonSocket(controlSummon);
const owner = document({id: "owner", uuid: "Actor.owner", name: "Evocatore", documentName: "Actor", isOwner: true, flags: {}, items: new Map(),
  classes: {artificer: {system: {levels: 20}}, wizard: {system: {levels: 8}}}, concentration: {effects: new Set()},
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
assert.equal(await planSummon(items.cannon, summonDefinition(items.cannon), 0), undefined);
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
assert.equal(ballista.system.attributes.hp.max, 120); assert.equal(ballista.system.attributes.ac.flat, 20);
assert.equal(lightning.system.attributes.movement.walk, 30);
assert.equal(lightning.items[0].system.activities.KhzSummonRoll001.damage.parts[0].custom.formula, "7d8");
await assert.rejects(cast("cannon", "ballista", "1", [point("ballista","1")]), /limite/);
await cmd("cannon", "switch", ballista, {mode: "protector"});
assert.equal(summonState(ballista).mode, "protector"); assert.equal(ballista.system.attributes.hp.value, 120);
await assert.rejects(cmd("cannon","switch",ballista,{mode:"ballista"}), /più recenti/);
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
assert.equal(rolls,2); game.combat = null;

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
const casterCombatant = {id:"caster", actor: owner, initiative:18, tokenId:"caster-token"};
const combat = {scene, started:true, combatants:new Map([[casterCombatant.id, casterCombatant]]),
  async createEmbeddedDocuments(_type, adds) { for (const c of adds) this.combatants.set(c.tokenId, {...c, id: c.tokenId}); },
  async updateEmbeddedDocuments(_type, rows) { for (const c of rows) Object.assign(this.combatants.get(c._id), c); }};
game.combats.push(combat);
const woods = await cast("woodland","woodland","4",[point("",null,fey.uuid), point("",null,fey.uuid)],{base:2});
assert.equal(woods.length,2); assert.equal(owner.system.spells.spell4.value,0);
assert.deepEqual([...combat.combatants.values()].slice(1).map(c=>c.initiative),[12,12]);
assert.equal((await fromUuid(woods[0])).system.attributes.hp.max,14);
const groupEffect = [...owner.concentration.effects][0];
await concentrationEnded({...groupEffect,parent:{uuid:"Actor.another"}});
assert.equal(summonsOf(owner,"woodland").length, 2);
const [spirit] = await cast("spirit","mirthful","pact",[point("",null,fey.uuid)]);
const creature = await fromUuid(spirit);
assert.equal(owner.system.spells.pact.value,0); assert.equal(creature.system.attributes.hp.max,60);
assert.equal(creature.system.attributes.ac.flat,16); assert.equal(summonsOf(owner,"woodland").length,0);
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
const hooks = new Map();
globalThis.Hooks = {on: (name, fn) => hooks.set(name, fn)};
registerSummonHooks();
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
console.log("Evocazioni 0.28.20: configurazione, piazzamento libero, risorse, concorrenza, comandi, iniziativa e concentrazione verificati.");
