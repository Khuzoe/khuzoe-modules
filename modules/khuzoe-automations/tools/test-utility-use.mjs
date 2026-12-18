import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {EventEmitter} from "node:events";
import {portable} from "../scripts/runtime/migration-portable.mjs";
import {portableStamp} from "../scripts/runtime/migration.mjs";
import {setModelResolver} from "../scripts/runtime/compat-cast.mjs";
import {useCatalogFocus, spellWithFocus} from "../scripts/catalog-spell-focus.mjs";
import {scope, toolkit} from "../scripts/runtime/provider.mjs";
import {installRuntime} from "../scripts/runtime/index.mjs";
import {registerExpandedSpells2014} from "../scripts/expanded-spells-2014.mjs";

const registrations = new Map(), events = {}, notices = [], uses = [], moves = [];
let serial = 0;
globalThis.Hooks = {
  events,
  on(name, fn) { (events[name] ??= []).push({id: ++serial, fn}); return serial; },
  once(name, fn) { const id = this.on(name, fn); events[name].at(-1).once = true; return id; },
  off(name, id) { events[name] = events[name].filter(h => h.id !== id); },
  callAll(name, ...args) {
    for (const entry of events[name] ?? []) {
      if (entry.once) this.off(name, entry.id);
      entry.fn(...args);
    }
  }
};
globalThis.libWrapper = {register(id, path, fn) {
  const handlers = registrations.get(path) ?? [];
  handlers.unshift({id, fn});
  registrations.set(path, handlers);
}};
const wiki = "cripta-wiki-sync";
const path = "CONFIG.DND5E.activityTypes.utility.documentClass.prototype.use";
globalThis.game = {system: {id: "dnd5e"}, modules: new Map([[scope, {active: true}]]),
  user: {id: "gm", isGM: true, targets: new Set()}, i18n: {lang: "it"}, settings: {register() {}, get: () => false}};
globalThis.ui = {notifications: {info: s => notices.push(s), warn: s => notices.push(s)}};
globalThis.foundry = {utils: {deepClone: structuredClone, randomID: () => "flow" + ++serial, mergeObject: (a, b) => ({...a,...b})}};
globalThis.window = new EventTarget();
const scene = {id: "scene", tokens: new Map(), grid: {units: "m",
  measurePath: ([a,b]) => ({distance: Math.hypot(a.x - b.x, a.y - b.y) * 1.5 / 100})}};
globalThis.canvas = {scene, stage: new EventEmitter()};
const actor = {id: "actor", uuid: "Actor.actor", system: {spells: {}}, effects: [], items: new Map()};
const token = {id: "t", actor, parent: scene, x: 0, y: 0, getCenterPoint({x = 0, y = 0} = {}) {return {x: x+50, y: y+50};},
  getSnappedPosition({x, y}) {return {x: Math.round(x/100)*100, y: Math.round(y/100)*100};},
  async move(point) {moves.push(point);}};
actor.token = token;
scene.tokens.set(token.id, token);
class Utility {
  async use(...args) {
    const native = config => {
      uses.push(this.id);
      if (config.cancelCast) return;
      const result = {};
      Hooks.callAll("dnd5e.postUseActivity", this, config, result);
      return result;
    };
    return registrations.get(path).reduceRight((next, h) => h.fn.bind(this, next), native)(...args);
  }
}
class Item {
  constructor(raw, {parent}) {
    this.raw = structuredClone(raw);
    Object.assign(this, structuredClone(raw), {actor: parent, id: raw._id, isOwner: true});
    this.system.activities = new Map(Object.entries(raw.system.activities).map(([id, a]) =>
      [id, Object.assign(new Utility(), a, {item: this, actor: parent, id, canUse: true, toObject: () => structuredClone(a)})]));
  }
  prepareData() {}
  clone(updates = {}) {
    const raw = this.toObject();
    for (const [k,v] of Object.entries(updates)) {
      const keys = k.split("."), prop = keys.pop();
      const obj = keys.reduce((o, key) => o[key] ??= {}, raw);
      obj[prop] = v;
    }
    return new Item(raw, {parent: this.actor});
  }
  toObject() {return structuredClone(this.raw);}
}
globalThis.CONFIG = {DND5E: {activityTypes: {utility: {documentClass: Utility}, attack: {documentClass: class {}}}},
  Item: {documentClass: Item}, ActiveEffect: {documentClass: class {}}, ChatMessage: {documentClass: class {}}};
const model = JSON.parse(readFileSync(new URL("../packData/khuzoe-spells-2014/Misty_Step_042f84d436ae2764.json", import.meta.url)));
const lookup = () => ({rules: "2014", uuid: "Compendium." + scope + ".KhuzoeSpells2014.Item." + model._id});
globalThis.fromUuid = async uuid => uuid === lookup().uuid ? {toObject: () => structuredClone(model)} : null;
setModelResolver(lookup);
await import("../scripts/main.mjs");
installRuntime(lookup);
Hooks.callAll("i18nInit");
Hooks.callAll("setup");
registerExpandedSpells2014(toolkit().api);
assert.deepEqual(registrations.get(path).map(h => h.id), [scope], "Only one utility.use dispatcher");
assert.ok(!game.modules.has(wiki), "No Wiki Sync runtime is needed");
const attackPath = "CONFIG.DND5E.activityTypes.attack.documentClass.prototype.prepareFinalData";
assert.equal(registrations.get(attackPath).length, 1, "Catalog and Armorer share one attack preparation");
const attack = {flags: {[wiki]: {catalogHitDice: [{index: 0, number: 1, denomination: 6, type: "fire"}]}},
  item: {actor, system: {attunement: "required", attuned: false}},
  damage: {parts: [{custom: {}, number: 1, denomination: 6, types: new Set(["fire"])}]}};
registrations.get(attackPath)[0].fn.call(attack, () => assert.equal(attack.damage.parts.length, 0));
const bolt = new Item({_id: "bolt", type: "spell", flags: {}, system: {activities: {cast: {attack: {bonus: "1"},
  damage: {parts: [{number: 1, types: ["fire"], bonus: ""}]}}}}}, {parent: actor});
const bonus = {spellId: bolt.id, spellBonus: 2, fireDC: 0};
for (const id of [scope, wiki]) {
  const chat = {flags: {[id]: {catalogFocusCast: bonus}}};
  const item = registrations.get("CONFIG.ChatMessage.documentClass.prototype.getAssociatedItem")[0].fn.call(chat, () => bolt);
  assert.equal(item.system.activities.get("cast").attack.bonus, "1 + 2");
  assert.equal(item.system.activities.get("cast").damage.parts[0].bonus, "2");
  assert.equal(spellWithFocus(item, bonus), item, "Chat buttons cannot add the bonus twice");
  assert.equal(bolt.system.activities.get("cast").attack.bonus, "1");
}
{
  const focus = Object.assign(new Utility(), {flags: {[wiki]: {catalogFocus: {fireDC: 1, spellBonus: 0}}},
    item: {actor: {items: []}, isOwner: true}, canUse: true});
  await focus.use();
  assert.match(notices.at(-1), /incantesimi utilizzabili/);
  assert.equal(uses.length, 0, "A catalog focus handles the choice without casting itself");
}

const imported = {_id: "linked", type: "spell", name: "Misty Step", effects: [],
  flags: {"chris-premades": {info: {identifier: "misty-step"}}},
  system: {identifier: "misty-step", level: 2, source: {rules: "2024"},
    activities: {ImportedCast0001: {_id: "ImportedCast0001", type: "utility", consumption: {spellSlot: true}}}}};
const key = "2024:spell:misty-step", stamp = await portableStamp(imported);
// Only the synthetic input is added in this test process. Check the real pack model.
portable[key].push(stamp);
imported.flags[scope] = {compatibility: {schema: 1, key, modelRules: "2014", stamp, hadNamespace: false}};
const activity = new Item(imported, {parent: actor}).system.activities.get("ImportedCast0001");
const tick = async () => {
  for (let n = 0; n < 100 && !canvas.stage.listenerCount("pointerdown"); n++) await new Promise(resolve => setTimeout(resolve, 2));
};
const pick = (x, shiftKey = false) => {
  assert.equal(canvas.stage.listenerCount("pointerdown"), 1);
  canvas.stage.emit("pointerdown", {button: 0, shiftKey, getLocalPosition: () => ({x, y: 55})});
};
try {
  const cast = activity.use();
  await tick();
  assert.equal(uses.length, 0);
  pick(750);
  await tick();
  assert.match(notices.at(-1), /Oltre 9/);
  pick(647);
  const completed = await cast;
  assert.equal(completed.khuzoeFlow.phase, "finished");
  assert.deepEqual(completed.khuzoeFlow.errors, []);
  assert.deepEqual(uses, ["dnd5eactivity000"]);
  assert.deepEqual(moves, [{x: 600, y: 0, action: "displace"}]);
  assert.deepEqual(activity.item.toObject(), imported);
  const cancelled = activity.use();
  await tick();
  window.dispatchEvent(Object.assign(new Event("keydown"), {key: "Escape"}));
  assert.equal(await cancelled, undefined);
  assert.equal(canvas.stage.listenerCount("pointerdown"), 0);
  assert.equal(uses.length, 1, "Esc cancels before D&D5e consumes anything");
  const direct = new Item(model, {parent: actor}).system.activities.get("dnd5eactivity000");
  const decline = direct.use({cancelCast: true});
  await tick();
  pick(350);
  await decline;
  assert.equal(moves.length, 1, "Closing the system cast dialog must not move the token");
  const manual = direct.use();
  await tick();
  pick(750, true);
  await manual;
  assert.deepEqual(moves[1], {x: 700, y: 0, action: "displace"});
  assert.equal(uses.length, 3);

  const focusItem = new Item({_id: "focus", type: "equipment", system: {activities: {
    use: {flags: {[wiki]: {catalogFocus: {spellBonus: 1, fireDC: 0}}}}
  }}}, {parent: actor});
  actor.items.set(focusItem.id, focusItem);
  actor.items.set(activity.item.id, activity.item);
  const fromFocus = useCatalogFocus(focusItem.system.activities.get("use"), [], async (_item, _rules, choices) => {
    assert.equal(choices.length, 1);
    return {index: 0};
  });
  await tick();
  pick(150);
  const focused = await fromFocus;
  assert.equal(focused.khuzoeFlow.item.flags[scope].catalogFocusCast.spellBonus, 1);
  assert.equal(uses.at(-1), "dnd5eactivity000", "Check the linked model before adding catalog bonuses");
  assert.equal(uses.length, 4);
  assert.equal(moves.length, 3);
  assert.deepEqual(activity.item.toObject(), imported);
} finally { portable[key].pop(); }

// The NPC editor and Wiki Sync share this data field. Activating its shortcut
// must leave the regular action intact and avoid charging the resource twice.
CONFIG.DND5E.activityActivationTypes = {action: {}};
const npc = {type: "npc", items: new Map()};
const original = {type: "utility", activation: {type: "action"}, consumption: {targets: [
  {type: "attribute", target: "resources.legact.value"}, {type: "itemUses", target: "charges"}
]}};
let rolls = 0;
const npcItem = {actor: npc, id: "ability", isOwner: true, flags: {[wiki]: {legendaryUse: {activityId: "base", cost: 2}}},
  system: {activities: {contents: [{...original, id: "base", canUse: true, toObject: () => structuredClone(original)}]}},
  clone(changes, options) {
    assert.equal(options.keepId, true);
    assert.equal(changes["system.activities.base.activation.type"], "legendary");
    assert.equal(changes["system.activities.base.activation.value"], 2);
    assert.deepEqual(changes["system.activities.base.consumption.targets"], [original.consumption.targets[1]]);
    return {system: {activities: new Map([["base", {async use() {rolls++;}}]])}};
  }};
npc.items.set(npcItem.id, npcItem);
const shortcuts = game.modules.get(scope).api.legendaryUses;
const source = npcItem.system.activities.contents[0];
assert.deepEqual(shortcuts.get(npcItem), {activity: source, cost: 2});
assert.ok(shortcuts.canConfigure(npcItem));
assert.equal(typeof shortcuts.configure, "function");
assert.equal(shortcuts.get({...npcItem, isOwner: false}), null);
assert.equal(shortcuts.get({...npcItem, pack: "monsters"}), null);
assert.equal(shortcuts.get({...npcItem, flags: {}}), null);
const flaggedItem = (activityId, cost) => ({...npcItem, flags: {[wiki]: {legendaryUse: {activityId, cost}}}});
assert.equal(shortcuts.get(flaggedItem("missing", 2)), null);
assert.equal(shortcuts.get(flaggedItem("base", 0)), null);
assert.equal(shortcuts.get(flaggedItem("base", 1.5)), null);
for (const patch of [{isRider:true}, {canUse:false}, {type:"cast"}, {type:"forward"},
    {activation:{type:"legendary"}}, {activation:{type:"mythic"}}]) {
  const activities = new Map([["base", {...source, ...patch}]]);
  assert.equal(shortcuts.get({...npcItem, system:{activities}}), null);
}
const menu = [];
Hooks.callAll("dnd5e.getItemContextOptions", npcItem, menu);
assert.equal(menu.length, 2);
assert.match(menu[0].name, /2 azioni leggendarie/);
await Promise.all([menu[0].callback(), menu[0].callback(), shortcuts.use(npcItem)]);
assert.equal(rolls, 1);
await shortcuts.use(npcItem);
assert.equal(rolls, 2);
assert.equal(original.activation.type, "action");
assert.equal(original.consumption.targets.length, 2);
console.log("Misty Step, catalog focus, chat bonuses and legendary actions without Wiki Sync OK");
