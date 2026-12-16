import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {automationStatus} from "../scripts/automation-toolbar.mjs";
import {portable} from "../scripts/runtime/migration-portable.mjs";
import {portableStamp, withoutProfile} from "../scripts/runtime/migration.mjs";
import {stamp} from "../scripts/runtime/migration-world.mjs";
import {undo} from "../scripts/runtime/migration-store.mjs";
import {registerWandProfiles} from "../scripts/runtime/wand-profiles.mjs";
import {RELEASE_VERSION} from "../scripts/release.mjs";

const ns = "khuzoe-automations";
const gm = {id: "gm", active: true, isGM: true};
const owner = {id: "owner", active: true};
const stranger = {id: "other", active: true};
const actor = {id: "caster", uuid: "Actor.caster", type: "character", isOwner: true, name: "Caster", items: new Map(),
  testUserPermission: (user, level) => user === owner && level === "OWNER"};
globalThis.Hooks = {once() {}, on() {}};
globalThis.game = {user: gm, users: new Map([gm, owner, stranger].map(u => [u.id, u])), modules: new Map(),
  world: {id: "test"}, actors: new Map([[actor.id, actor]]), journal: new Map(), packs: new Map([[ns + ".KhuzoeSpells2014", {}]])};
globalThis.JournalEntry = {create: async data => {
  const doc = {...data, id: "batch" + game.journal.size, async update(p) {
    this.flags[ns].migrationArchive = p["flags." + ns + ".migrationArchive"];
  }};
  game.journal.set(doc.id, doc);
  return doc;
}};
const model = JSON.parse(readFileSync(new URL("../packData/khuzoe-spells-2014/Sanctuary_KhzSanctuary1401.json", import.meta.url)));
globalThis.fromUuid = async uuid => uuid.endsWith(model._id) ? {toObject: () => structuredClone(model)} : {};
const notices = [], confirmations = [], explanations = [], ordinary = [];
let accept = false;
globalThis.ui = {notifications: Object.fromEntries(["info", "warn", "error"].map(k => [k, m => notices.push(m)]))};
globalThis.document = {createElement: () => ({set textContent(text) {this.innerHTML = text;}})};
globalThis.foundry = {utils: {isNewerVersion: (a, b) => a !== b}, applications: {api: {DialogV2: {
  async confirm(options) {confirmations.push(options); return accept;},
  async wait(options) {explanations.push(options.content);}
}}}};
globalThis.cat = {utils: {automationUtils: {async updateItem(item) {
  ordinary.push(item.id);
  item.flags = {cat: {automation: {source: ns, version: RELEASE_VERSION}}};
}}}};
const {applyAllKhuzoeAutomations, getSupportedAutomation, fallbackNotice} = await import("../scripts/main.mjs");
const click = () => applyAllKhuzoeAutomations(actor, {render() {}}, {dataset: {khuzoeAction: "sheet-automations"}});
const status = () => automationStatus(actor, {getSupportedAutomation, isCurrent: i => i.flags?.cat?.automation?.source === ns});

const light = {id: "light", type: "spell", system: {source: {rules: "2014"}, identifier: "light"},
  flags: {"midi-qol": {rollAttackPerTarget: "default", removeAttackDamageButtons: "default", forceCEOff: false}}};
actor.items.set(light.id, light);
assert.equal(status().state, "empty", "A native rule with default Midi settings needs no link");
light.flags["midi-qol"].forceCEOff = true;
assert.equal(status().state, "preserved", "A customized rule still needs a check");
light.flags["midi-qol"].forceCEOff = false;

const original = {_id: "spell", name: "Sanctuary", type: "spell", effects: [],
  flags: {"chris-premades": {info: {identifier: "sanctuary"}}},
  system: {source: {rules: "2024"}, identifier: "sanctuary", level: 1, school: "abj",
    activities: {dnd5eactivity000: {_id: "dnd5eactivity000", type: "utility", consumption: {spellSlot: true, targets: []}}}}};
const spell = {...structuredClone(original), actor, parent: actor, uuid: actor.uuid + ".Item.spell", id: original._id,
  toObject() {return structuredClone({...original, system: this.system, flags: this.flags});},
  async update(p) {
    assert.deepEqual(Object.keys(p), ["flags"]);
    assert.deepEqual(Object.keys(p.flags).map(k => k.replace(/^-=/, "")), [ns]);
    if (p.flags[ns]) this.flags[ns] = structuredClone(p.flags[ns]);
    else delete this.flags[ns];
  }};
actor.items.set(spell.id, spell);
assert.equal(status().state, "check");
await click();
assert.match(explanations.at(-1), /diversi dai modelli verificati/);
assert.equal(confirmations.length, 0);

// Approve only this synthetic input in the test process. The real pack model
// and all other checks remain unchanged. No world data is used.
const allowed = portable["2024:spell:sanctuary"];
allowed.push(await portableStamp(original));
try {
  game.modules.set("midi-qol", {active: true});
  await click();
  assert.match(explanations.at(-1), /Moduli ancora attivi/);
  game.modules.clear();
  actor.effects = [{origin: spell.uuid}];
  await click();
  assert.match(explanations.at(-1), /Effetto in corso/);
  actor.effects = [];
  const kept = JSON.stringify([[spell.uuid, await stamp(original)]]);
  globalThis.localStorage = {getItem: () => kept};
  await click();
  assert.match(explanations.at(-1), /Conserva/);
  delete globalThis.localStorage;
  game.user = owner;
  await click();
  assert.match(explanations.at(-1), /Serve un GM collegato/);
  assert.equal(confirmations.length, 0);

  game.user = gm;
  actor.items.set("plain", {id: "plain", name: "Bless", type: "spell", flags: {},
    system: {identifier: "bless", source: {rules: "2014"}}});
  const before = explanations.length;
  await click();
  assert.equal(confirmations.length, 1);
  assert.match(confirmations[0].content, /Bless.*Sanctuary.*2024.*2014.*collegamento/);
  assert.doesNotMatch(confirmations[0].content, /Migrazione schede/);
  assert.equal(game.journal.size, 0);
  assert.deepEqual(spell.toObject(), original);
  assert.deepEqual(ordinary, []);
  accept = true;
  await Promise.all([click(), click()]);
  assert.equal(confirmations.length, 2);
  assert.equal(explanations.length, before);
  assert.deepEqual(ordinary, ["plain"]);
  assert.match(notices.at(-1), /2 applicate/);
  assert.match(fallbackNotice(spell), /2024.*2014/);
  assert.deepEqual(withoutProfile(spell.toObject()), original);
  assert.equal(status().state, "current");
  await click();
  assert.equal(confirmations.length, 2);
  assert.equal(game.journal.size, 1);
  assert.equal((await undo("batch0", [spell.uuid]))[0].status, "restored");
  assert.deepEqual(spell.toObject(), original);

  // The primary GM checks the caller and reconstructs the proposal on its
  // own copy of the sheet. No document or update payload is accepted.
  actor.type = "npc";
  game.user = owner;
  game.users.activeGM = gm;
  let handler;
  globalThis.socketlib = {registerModule: () => ({
    register(key, fn) {handler = fn;},
    async executeAsUser(key, userId, actorId, selection) {
      assert.equal(userId, gm.id);
      assert.deepEqual(Object.keys(selection[0]).sort(), ["afterHash", "beforeHash", "id"]);
      game.user = gm;
      const request = (user, rows) => handler.call({socketdata: {userId: user.id}}, actorId, rows);
      try {
        await assert.rejects(request(stranger, selection));
        await assert.rejects(request({id: "unknown"}, selection));
        assert.deepEqual(await request(owner, [{...selection[0], beforeHash: "a".repeat(64)}]), []);
        assert.equal(game.journal.size, 1);
        return await request(owner, selection);
      } finally { game.user = owner; }
    }
  })};
  registerWandProfiles(getSupportedAutomation);
  await click();
  assert.equal(confirmations.length, 3);
  assert.equal(explanations.length, before);
  assert.equal(game.journal.size, 2);
  assert.equal(spell.flags[ns].compatibility.modelRules, "2014");
  assert.deepEqual(withoutProfile(spell.toObject()), original);
} finally {
  allowed.pop();
}
console.log("Wand profiles: single mixed confirmation, protection, undo, NPC owner and GM verification OK");
