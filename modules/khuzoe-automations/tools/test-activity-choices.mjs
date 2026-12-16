import assert from "node:assert/strict";
import {readFile, readdir} from "node:fs/promises";
import {scope, useRuntime} from "../scripts/runtime/provider.mjs";

const wrappers = new Map(), hooks = new Map(), models = new Map();
globalThis.libWrapper = {register(module, path, callback) {
  assert.equal(module, scope);
  assert.ok(!wrappers.has(path));
  wrappers.set(path, callback);
}};
globalThis.Hooks = {once() {}, on: (key, fn) => hooks.set(key, fn)};
globalThis.game = {system: {id: "dnd5e"}, modules: new Map(), actors: [], user: {isGM: false},
  time: {worldTime: 50}, settings: {get: () => false}};
globalThis.fromUuid = async uuid => models.get(uuid.split(".").at(-1));
const {getSupportedAutomation} = await import("../scripts/main.mjs");
const {actionChoices, playerActivities, registerActivityChoices} = await import("../scripts/activity-choices.mjs");
const {FOLLOW_UP_ACTIVITIES} = await import("../scripts/activity-keys.mjs");
const directory = new URL("../packData/", import.meta.url);
for (const pack of await readdir(directory)) {
  if (!/^khuzoe-(spells|npc-features|class-features)-/.test(pack)) continue;
  for (const file of await readdir(new URL(pack + "/", directory))) {
    if (!file.endsWith(".json")) continue;
    const data = JSON.parse(await readFile(new URL(pack + "/" + file, directory), "utf8"));
    models.set(data._id, data);
  }
}
assert.ok(models.size >= 177);
const model = identifier => [...models.values()].find(i => i.system.identifier === identifier);
class Collection extends Map {
  filter(predicate) { return [...this.values()].filter(predicate); }
}
const original = {id: "dnd5eactivity000", type: "save", name: "Saving Throw", canUse: true};
function embedded(source, extras = []) {
  const item = structuredClone(typeof source === "string" ? model(source) : source);
  item.actor = {uuid: "Actor.caster", effects: [], system: {}};
  item.uuid = item.actor.uuid + ".Item." + item._id;
  const all = [...structuredClone(extras), ...Object.values(item.system.activities ?? {})];
  item.system.activities = new Collection(all.map(a => {
    a.id ??= a._id;
    a.canUse ??= !item.flags.dnd5e?.riders?.activity?.includes(a.id);
    delete a.midiProperties; // Same fields as an actor imported without Midi.
    return [a.id, a];
  }));
  return item;
}
const choices = async item => (await playerActivities(item, item.system.activities.filter(a => a.canUse),
  getSupportedAutomation)).map(a => a.id);
const heat = embedded("heat-metal", [original]);
const {heatMetal: cast, heatMetalPulse: pulse, heatMetalDamage: damage} = heat.flags[scope].activityIdentifiers;
const heatEffect = {origin: heat.uuid + ".Activity." + cast,
  flags: {[scope]: {visible: ["heatMetalPulse"], specialSpell: {concentrationUuid: "Actor.caster.ActiveEffect.focus"}}}};
const focus = {uuid: heatEffect.flags[scope].specialSpell.concentrationUuid};

// Midi prunes a shared array in place. Keep metadata from the other hooks.
game.modules.set("midi-qol", {active: true});
registerActivityChoices(getSupportedAutomation);
const midiRows = heat.system.activities.filter(a => a.canUse).map(({id}) => ({id, icon: "intact"}));
await hooks.get("midi-qol.itemUseActivitySelect")({item: heat, activities: midiRows});
assert.deepEqual(midiRows, [{id: cast, icon: "intact"}]);
heat.system.activities.get(pulse).flags.cat.hidden = false;
assert.deepEqual(await choices(heat), [cast, pulse]);
heat.system.activities.get(pulse).flags.cat.hidden = true;

useRuntime({});
game.modules.clear();
registerActivityChoices(getSupportedAutomation);
for (const source of models.values()) {
  const item = embedded(source);
  const offered = await choices(item);
  const actions = Object.values(source.system.activities ?? {});
  const main = actions.filter(a => !a.flags?.cat?.hidden && !a.midiProperties?.automationOnly);
  assert.equal(Boolean(offered.length), Boolean(main.length), source.name);
  assert.ok(offered.every(id => main.some(a => a._id === id)), source.name);
  for (const [key, id] of Object.entries(item.flags[scope]?.activityIdentifiers ?? {})) {
    if (!FOLLOW_UP_ACTIVITIES.has(key) || key === "crownOfStarsMote") continue;
    item.actor.effects = [{origin: item.uuid, flags: {[scope]: {visible: [key]}}}];
    assert.ok((await choices(item)).includes(id), key);
    item.actor.effects[0].disabled = true;
    assert.deepEqual(await choices(item), offered, key);
  }
  if (!offered.length) continue;
  const extra = "dnd5eactivity999";
  const imported = embedded(source, [{...original, id: extra}]);
  assert.deepEqual(await choices(imported), offered, source.name + " + imported default");
}

const untouched = JSON.stringify([...heat.system.activities]);
assert.deepEqual(await choices(heat), [cast]);
heat.actor.effects = [heatEffect, focus];
assert.deepEqual(await choices(heat), [cast, pulse]);
assert.deepEqual((await actionChoices(heat,getSupportedAutomation)).map(x => [x.activity.id,x.followUp]), [[cast,false],[pulse,true]]);
game.combat = {id:"bar",round:2,turn:0,started:true,combatant:{actor:heat.actor}};
heatEffect.flags[scope].specialSpell.lastPulseTurn = "bar:2:0";
assert.deepEqual(await choices(heat), [cast], "The cast already applied this turn's pulse");
game.combat.turn = 1;
game.combat.combatant.actor = {uuid:"Actor.other"};
assert.deepEqual(await choices(heat), [cast], "No pulse on another actor's turn");
game.combat.round = 3;
game.combat.turn = 0;
game.combat.combatant.actor = heat.actor;
assert.deepEqual(await choices(heat), [cast,pulse]);
delete game.combat;
delete heatEffect.flags[scope].specialSpell.lastPulseTurn;
for (const state of [{disabled: true}, {isSuppressed: true}, {duration: {expired: true}}, {origin: heat.uuid + "2"}]) {
  heat.actor.effects = [{...heatEffect, ...state}, focus];
  assert.deepEqual(await choices(heat), [cast]);
}
heat.actor.effects = [heatEffect];
assert.deepEqual(await choices(heat), [cast], "No pulse without concentration");
const persisted = structuredClone(heatEffect);
persisted.flags[scope].specialSpell.itemUuid = heat.uuid;
persisted.flags.core = {originText: persisted.origin};
persisted.origin = null;
heat.actor.effects = [persisted, focus];
assert.deepEqual(await choices(heat), [cast, pulse], "Foundry can clear a pseudo-document origin");
persisted.flags[scope].specialSpell.itemUuid += "Other";
assert.deepEqual(await choices(heat), [cast], "A different copy cannot grant actions");
heat.actor.effects = [];
heat.system.activities.get(cast).canUse = false;
assert.deepEqual(await choices(heat), [], "No fallback to a manual save when the actual cast is unavailable");
heat.system.activities.get(cast).canUse = true;
assert.equal(JSON.stringify([...heat.system.activities]), untouched);
assert.ok(heat.system.activities.has(damage));
assert.ok(heat.system.activities.has(original.id));
const custom = embedded("heat-metal", [original, {...original, id: "customAction0001", name: "Special"}]);
assert.deepEqual(await choices(custom), ["customAction0001", cast]);
custom.flags[scope].manualOnly = true;
assert.deepEqual(await choices(custom), custom.system.activities.filter(a => a.canUse).map(a => a.id));
const shield = embedded("shield", [original]);
assert.deepEqual(await choices(shield), ["KhzShieldCast001"]);
delete shield.flags.cat;
assert.deepEqual(await choices(shield), [original.id, "KhzShieldCast001"]);
const fire = embedded("fire-shield");
const fireIds = fire.flags[scope].activityIdentifiers;
assert.deepEqual(await choices(fire), [fireIds.fireShieldWarm, fireIds.fireShieldChill]);
fire.actor.effects.push({origin: fire.uuid, flags: {[scope]: {visible: [fireIds.fireShieldDismiss]}}});
assert.deepEqual(await choices(fire), [fireIds.fireShieldWarm, fireIds.fireShieldChill, fireIds.fireShieldDismiss]);
assert.equal((await choices(embedded("lay-on-hands"))).length, 3);
assert.equal((await choices(embedded("cunning-action"))).length, 3);
const summon = embedded("summon-fey");
assert.deepEqual(await choices(summon), ["KhzSummonCast001", "KhzSummonEdit001"]);
game.actors.push({id: "spirit", flags: {[scope]: {campaignSummon: {owner: summon.actor.uuid, key: "spirit"}}}});
globalThis.canvas = {scene: {tokens: [{actorId: "spirit"}]}};
assert.ok((await choices(summon)).includes("KhzSummonCtrl001"));
const ginevra = embedded("abbraccio-di-ginevra");
assert.deepEqual(await choices(ginevra), ["KhzGinActivate01"]);
ginevra.actor.effects.push({origin: ginevra.uuid,
  flags: {cat: {identifier: "khuzoe-ginevra-embrace"}, [scope]: {charges: 3}}});
assert.equal((await choices(ginevra)).length, 3);
const verdict = embedded("boon-del-verdetto-radiante");
assert.deepEqual(await choices(verdict), ["KhzVerdictUse001"]);
verdict.actor.system.spells = {pact: {level: 2, value: 1}};
assert.equal((await choices(verdict)).length, 2);
const generated = embedded("shield");
generated.flags = {[scope]: {sheet: {version: 33}}};
generated.system.activities.set("later", {id: "later", canUse: true, flags: {[scope]: {saveOnly: true}}});
assert.deepEqual(await choices(generated), ["KhzShieldCast001"]);
generated.actor.effects.push({origin: generated.uuid});
assert.deepEqual(await choices(generated), ["KhzShieldCast001", "later"]);
const rage = embedded("rage");
assert.deepEqual(await choices(rage), ["KhzRageUse000001"]);
rage.actor.effects.push({flags: {cat: {identifier: "khuzoe-rage-active"}}});
assert.deepEqual(await choices(rage), ["KhzRageEnd000001"]);
const aura = embedded("aura-of-vitality");
aura.actor.effects.push({origin: aura.uuid, flags: {cat: {identifier: "khuzoe-aura-vitality"}}});
assert.ok((await choices(aura)).includes("KhzVitalHeal0001"));
const crown = embedded("crown-of-stars");
const mote = crown.flags[scope].activityIdentifiers.crownOfStarsMote;
crown.actor.effects.push({flags: {[scope]: {crownOfStars: {itemUuid: crown.uuid, expiresAt: 60}}}});
crown.system.activities.get(mote).uses = {spent: 0, max: 1};
assert.ok((await choices(crown)).includes(mote));
crown.system.activities.get(mote).uses.spent = 1;
assert.ok(!(await choices(crown)).includes(mote));

// Exercise the installed D&D5e picker and Item.use with only rendering stubbed.
const system = await readFile(new URL("../../../systems/dnd5e/dnd5e.mjs", import.meta.url), "utf8");
const pickerSource = system.match(/class ActivityChoiceDialog extends Application5e \{[\s\S]*?\n\}/)[0];
const useSource = system.match(/async use\(config=\{\}, dialog=\{\}, message=\{\}\) \{\s*if \( this.pack \) return;[\s\S]*?\n  \}/)[0];
class Base { async _prepareContext() { return {}; } }
const Picker = new Function("Application5e", "return " + pickerSource)(Base);
const nativeUse = new Function("ActivityChoiceDialog", "return ({" + useSource + "}).use")(Picker);
const prepare = wrappers.get("dnd5e.applications.activity.ActivityChoiceDialog.prototype._prepareContext");
const use = wrappers.get("CONFIG.Item.documentClass.prototype.use");
const dialogs = [], casts = [];
Picker.create = async item => {
  const dialog = new Picker(item);
  const context = await prepare.call(dialog, dialog._prepareContext.bind(dialog), {});
  dialogs.push(context.activities.map(a => a.id));
  return null; // cancel
};
for (const a of heat.system.activities.values()) a.use = (...args) => { casts.push([a.id, ...args]); return a.id; };
const trigger = (config = {}) => use.call(heat, nativeUse.bind(heat), config, {configure: true}, {create: true});
heat.actor.effects = [];
assert.equal(await trigger({consumeUsage: true}), cast);
assert.deepEqual(casts, [[cast, {consumeUsage: true}, {configure: true}, {create: true}]]);
assert.equal(dialogs.length, 0);
await trigger({chooseActivity: true});
assert.deepEqual(dialogs.pop(), [cast]);
heat.actor.effects = [heatEffect, focus];
await trigger();
assert.deepEqual(dialogs.pop(), [cast, pulse]);
assert.equal(casts.length, 1, "Dismissing the picker must not cast or spend a slot");
assert.equal(await trigger({event: {shiftKey: true}}), cast);
assert.equal(casts.length, 2);
assert.equal(dialogs.length, 0);
heat.actor.effects = [];
heat.system.activities.get(cast).canUse = false;
assert.equal(await trigger(), undefined);
assert.equal(casts.length, 2);
assert.equal(dialogs.length, 0);
console.log("Khuzoe | Activity choices OK · " + models.size + " sources, D&D5e picker, shortcuts and Midi hook.");
