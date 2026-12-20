import assert from "node:assert/strict";
import {readFile, readdir} from "node:fs/promises";
import {scope} from "../scripts/runtime/provider.mjs";
import {automationService} from "../scripts/runtime/documents.mjs";
import {createRegistry} from "../scripts/runtime/registry.mjs";
import {appliedRules, spellPacks} from "../scripts/editions.mjs";
import {paintFallbackNotices} from "../scripts/automation-toolbar.mjs";

const hooks = new Map(), models = new Map();
globalThis.Hooks = {once() {}, on: (key, fn) => hooks.set(key, fn)};
globalThis.game = {system: {id: "dnd5e"}, modules: new Map(), actors: [], user: {isGM: false},
  time: {worldTime: 50}, settings: {get: () => false}, packs: new Map()};
globalThis.foundry = {utils: {deepClone: structuredClone, isNewerVersion: (a, b) => a !== b,
  getProperty: (obj, path) => path.split(".").reduce((o, k) => o?.[k], obj),
  setProperty(obj, path, value) {
    const keys = path.split("."), last = keys.pop();
    keys.reduce((o, k) => o[k] ??= {}, obj)[last] = value;
  }},
  applications: {api: {DialogV2: {}}}};
globalThis.document = {createElement: () => ({set textContent(text) {this.innerHTML = text;}})};
globalThis.fromUuid = async uuid => models.get(uuid.split(".").at(-1));
const {getSupportedAutomation: supported, fallbackNotice: notice, applyAllKhuzoeAutomations: applyAll}
  = await import("../scripts/main.mjs");
const {standardRule} = await import("../scripts/engine/standard.mjs");
const {additions, sheetPlan} = await import("../scripts/engine/sheet.mjs");
const {playerActivities} = await import("../scripts/activity-choices.mjs");
const {reviewed} = await import("../scripts/runtime/migration-signatures.mjs");
const {fingerprint, inspect} = await import("../scripts/runtime/migration.mjs");
const {planWandProfiles} = await import("../scripts/runtime/wand-profiles.mjs");

const directory = new URL("../packData/", import.meta.url);
for (const pack of await readdir(directory)) {
  if (!/^khuzoe-(spells|npc-features|class-features)-/.test(pack)) continue;
  for (const file of await readdir(new URL(pack + "/", directory))) {
    if (!file.endsWith(".json")) continue;
    const data = JSON.parse(await readFile(new URL(pack + "/" + file, directory), "utf8"));
    models.set(data._id, {...data, toObject: () => structuredClone(data)});
  }
}
function imported(identifier, type = "spell", rules = "2024") {
  return {id: identifier, name: identifier, type, flags: {}, effects: [], isOwner: true,
    system: {identifier, source: {rules, book: "PHB"}, activities: {}, uses: {spent: 1}}};
}
const heat = imported("heat-metal");
assert.equal(spellPacks(heat)[0], "dnd5e.spells24");
assert.equal(spellPacks(imported("heat-metal", "spell", "2014"))[0], "dnd5e.spells");
assert.equal(supported(heat).rules, "2014");
assert.match(notice(heat), /2024.*2014.*bacchetta/);
assert.equal(notice(imported("heat-metal", "spell", "2014")), "");
assert.equal(supported(imported("armor-of-agathys")).rules, "2024");
assert.equal(supported(imported("armor-of-agathys", "spell", 2024)).rules, "2024");
assert.equal(supported(imported("armor-of-agathys", "spell", "2014")).rules, "2014");
assert.equal(notice(imported("armor-of-agathys")), "");
assert.equal(supported(imported("arcane-recovery", "feat")).rules, "2014");
assert.equal(supported(imported("conjure-fey")).rules, "2014");
for (const item of [imported("heat-metal", "feat"), imported("unknown"), imported("heat-metal", "spell", ""),
  imported("heat-metal", "spell", "2034"), imported("regeneration", "feat")]) {
  assert.equal(supported(item), null);
  assert.equal(notice(item), "");
}
for (const flags of [{[scope]: {manualOnly: true}}, {[scope]: {compatibility: {}}},
  {cat: {automation: {source: "other"}}}, {"midi-qol": {onUseMacroName: "custom"}}]) {
  assert.equal(notice({...heat, flags}), "");
}
for (const item of [imported("bless"), imported("shield"), imported("arcane-ward", "feat")]) {
  assert.equal(supported(item), null, "A native 2024 rule overrides the legacy compendium source");
  assert.equal(Number(standardRule(item).edition), 2024);
  assert.equal(notice(item), "");
}
for (const item of [imported("counterspell"), imported("ki", "feat"), imported("polymorph")]) {
  assert.equal(Number(standardRule(item).edition), 2014);
  assert.match(notice(item), /2024.*2014/);
  assert.equal(item.system.source.rules, "2024");
}
const augury = imported("augury");
assert.deepEqual(sheetPlan(augury), sheetPlan(imported("augury", "spell", "2014")));
assert.equal(notice(augury), "", "A sheet-only recipe has not been applied yet");
const generated = additions(augury);
augury.flags[scope] = {sheet: generated["flags." + scope + ".sheet"]};
assert.match(notice(augury), /2024.*2014/);

// Exercise the real sources, the transfer service and the pre-update hook
// using isolated item copies. No Foundry world or database is opened.
const service = automationService(supported);
function embedded(raw) {
  raw.toObject = () => structuredClone({system: raw.system, flags: raw.flags, effects: raw.effects});
  raw.update = async patch => {
    hooks.get("preUpdateItem")(raw, patch);
    if (patch.system.source) assert.deepEqual(patch.system.source, raw.system.source, raw.name);
    assert.ok(!patch["system.source.rules"]);
    Object.assign(raw.system, patch.system);
    raw.flags = patch.flags;
    raw.effects = patch.effects;
    return raw;
  };
  return raw;
}
assert.ok(models.size >= 177);
for (const spent of [0,2,3]) {
  const spell = embedded(imported("charm-person","spell","2014"));
  const uses = {max:"3",spent,recovery:[{period:"day",type:"recoverAll"}]};
  spell.system.method = "innate";
  spell.system.uses = structuredClone(uses);
  await service.updateItem(spell, {source:scope});
  assert.deepEqual(spell.system.uses,uses);
}
let fallbackCount = 0;
for (const model of models.values()) {
  const {identifier, source} = model.system;
  assert.equal(supported(model)?.rules, source.rules, model.name);
  const item = embedded(imported(identifier, model.type));
  item.name = model.name;
  item.system.description = model.system.description;
  const definition = supported(item);
  if (definition?.rules === "2024" || Number(standardRule(item)?.edition) === 2024) {
    assert.equal(notice(item), "", model.name);
    continue;
  }
  assert.equal(definition?.rules, "2014", model.name);
  assert.ok(definition.uuid.endsWith("." + model._id), model.name);
  await service.updateItem(item, {source: scope});
  assert.equal(item.system.source.rules, "2024", model.name);
  assert.equal(appliedRules(item), "2014", model.name);
  assert.match(notice(item), /2024.*2014/, model.name);
  fallbackCount++;
}
assert.ok(fallbackCount > 100);

// Check the model for each reviewed cross-edition profile. An arbitrary
// Premades spell with the same name must not authorize the link.
for (const [key, profile] of Object.entries(reviewed)) {
  if (!profile.modelRules) continue;
  const [edition, type, id] = key.split(":");
  const item = imported(id, type, edition);
  const def = supported(item);
  assert.equal(def.rules, profile.modelRules);
  const model = (await fromUuid(def.uuid)).toObject();
  assert.equal(await fingerprint(model), profile.model, id);
  item.flags["chris-premades"] = {info: {identifier: id}};
  item.system.level = model.system.level;
  item.system.uses.spent = 0;
  assert.equal((await inspect(item, model)).state, "review", id);
}

// The wand checks only the selected items, even when two actors share a name.
const copies = ["a", "b"].map(id => {
  const actor = {id, name: "Caster", uuid: "Actor." + id, type: "character", items: new Map()};
  for (const id of ["one", "two"]) {
    const raw = imported("sanctuary");
    raw.flags["chris-premades"] = {info: {identifier: "sanctuary"}};
    actor.items.set(id, {...raw, id, parent: actor, uuid: actor.uuid + ".Item." + id, toObject: () => structuredClone(raw)});
  }
  return actor;
});
game.user.isGM = true;
game.actors = new Map(copies.map(a => [a.id, a]));
const scoped = await planWandProfiles([{item: copies[0].items.get("one")}], supported);
assert.deepEqual(scoped.ready, []);
assert.deepEqual(scoped.skipped.map(r => r.item.uuid), ["Actor.a.Item.one"]);
game.user.isGM = false;
game.actors = [];

// Applying through the sheet must preserve the identity, charge count and
// edition, and avoid re-proposing a current fallback on every click.
embedded(heat);
heat.name = "Metallo rovente";
heat.flags.myModule = {keep: true};
heat.system.activities.dnd5eactivity000 = {_id: "dnd5eactivity000", name: "Saving Throw", type: "save"};
const stock = imported("heat-metal");
stock._id = "originalSource";
stock.system.activities = {
  cast2024: {_id: "cast2024", name: "Cast and Heat", type: "damage"},
  reheat2024: {_id: "reheat2024", name: "Reheat", type: "damage"}
};
models.set(stock._id, {...stock, toObject: () => structuredClone(stock)});
game.packs.set("dnd5e.spells24", {getIndex: async () => [stock]});
Object.assign(heat.system.activities, structuredClone(stock.system.activities), {
  custom: {_id: "custom", name: "Reheat", type: "damage"}
});
const actor = {isOwner: true, uuid: "Actor.caster", name: "Caster", items: [heat], effects: []};
heat.actor = actor;
game.packs.set(scope + ".KhuzoeSpells2014", {});
const confirmations = [];
foundry.applications.api.DialogV2.confirm = async ({content}) => {confirmations.push(content); return true;};
const app = {render() {}}, button = {dataset: {}, innerHTML: "Khuzoe"};
await applyAll(actor, app, button);
await applyAll(actor, app, button);
assert.equal(confirmations.length, 1);
assert.match(confirmations[0], /Metallo rovente.*! Importata 2024.*2014/);
assert.deepEqual(heat.system.source, {book: "PHB", rules: "2024"});
assert.equal(heat.system.uses.spent, 1);
assert.equal(heat.flags.myModule.keep, true);
assert.equal(heat.flags.cat.macros.roll[0].rules, "2014");
assert.equal(appliedRules(heat), "2014");
assert.doesNotMatch(notice(heat), /bacchetta/);
const choices = await playerActivities(heat, Object.values(heat.system.activities).filter(Boolean), supported);
assert.deepEqual(choices.map(a => a._id), [heat.flags[scope].activityIdentifiers.heatMetal, "custom"]);
assert.ok(heat.system.activities.cast2024 && heat.system.activities.reheat2024);
models.delete(stock._id);

const native = embedded(imported("armor-of-agathys"));
native.flags = {cat: {automation: {source: scope}}, [scope]: {editionFallback: "2014"}};
await service.updateItem(native, {source: scope});
assert.equal(appliedRules(native), "2024");
assert.equal(native.flags.cat.macros.roll[0].rules, "2024");
assert.equal(notice(native), "");

// Never mix passes from two implementations of one automation.
const registry = createRegistry();
const register = (rules, pass) => {
  const def = {identifier: "example", type: "spell", source: scope, rules,
    uuid: "Compendium." + scope + ".Example.Item." + rules, roll: [{pass, macro() {}}]};
  registry.api.registerAutomation(def);
  registry.api.registerFnMacro(def);
};
register("2014", "itemOld");
assert.equal(registry.lookup("2024", "example", "spell").rules, "2014");
assert.equal(registry.lookup("2024", "example", "feat"), undefined);
assert.equal(registry.getFnMacros(scope, "2024", "example", "roll", "itemOld").rules, "2014");
register("2024", "itemNew");
assert.equal(registry.lookup("2024", "example", "spell").rules, "2024");
assert.equal(registry.getFnMacros(scope, "2024", "example", "roll", "itemOld"), undefined);
assert.equal(registry.getFnMacros(scope, "2024", "example", "roll", "itemNew").rules, "2024");
assert.equal(registry.getFnMacros(scope, "2014", "example", "roll", "itemOld").rules, "2014");

// Two imports can have the same localized title. Match only by embedded ID.
function row(id) {
  const name = {
    querySelector: key => key === ".khz-edition-warning" ? name.badge : null,
    insertBefore(badge) {assert.ok(!this.badge); this.badge = badge;},
    ownerDocument: {createElement: () => ({dataset: {}, setAttribute(k,v) {this[k]=v;},
      addEventListener(k,fn) {this[k]=fn;}, remove() {delete name.badge;}})}
  };
  return {dataset: {itemId: id}, name, querySelector: () => name};
}
const rows = [row(heat.id), row("other")];
const other = {...imported("heat-metal", "spell", "2014"), id: "other", name: heat.name};
const root = {querySelectorAll: () => rows};
actor.items = new Map([[heat.id, heat], [other.id, other]]);
paintFallbackNotices(root, actor, notice);
paintFallbackNotices(root, actor, notice);
assert.ok(!rows[1].name.badge);
const badge = rows[0].name.badge;
assert.equal(badge.textContent, "!");
assert.equal(badge["aria-label"], badge.dataset.tooltip);
assert.match(badge.title, /2024.*2014/);
let stopped = false;
badge.click({stopPropagation: () => {stopped = true;}});
assert.equal(stopped, true);
heat.system.source.rules = "2014";
paintFallbackNotices(root, actor, notice);
assert.ok(!rows[0].name.badge);
console.log("Edition selection, application, macro dispatch and item warnings OK", {sources: models.size, fallbackCount});
