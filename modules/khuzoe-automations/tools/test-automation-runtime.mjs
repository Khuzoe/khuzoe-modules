import assert from "node:assert/strict";
import {executionId, observeTrigger, diagnostics, registerDiagnostics, trace, writeBalances, effectiveMaximum}
  from "../scripts/automation-runtime.mjs";
import {rememberDamagePhase, whenDamageApplied, confirmManualDamage, damageDealt, damageForTarget}
  from "../scripts/damage-adjustment.mjs";
import {reserveResources, refundResources, commitResources} from "../scripts/resource-transactions.mjs";
import {prepareTemporaryHPUpdate} from "../scripts/temporary-hp.mjs";

let toggle, menu, saved;
globalThis.game = {user: {id: "gm", isGM: true}, settings: {
  register(_module, _key, setting) { toggle = setting.onChange; },
  get: () => false, registerMenu(_, __, data) { menu = data; }
}};
globalThis.foundry = {applications: {api: {ApplicationV2: class {}}}, utils: {saveDataToFile(data) { saved = data; }}};
registerDiagnostics();
assert.equal(menu.restricted, true);
assert.equal(effectiveMaximum({max: 40, tempmax: 5}), 45);
assert.equal(effectiveMaximum({max: 40, tempmax: 5, effectiveMax: 39}), 39);
const activity = {uuid: "Actor.source.Item.spell.Activity.a"};
const workflow = {id: activity.uuid, activity};
const key = executionId(workflow);
assert.equal(executionId(workflow), key);
assert.notEqual(key, executionId({...workflow}));
const sync = observeTrigger(() => 17, "aid", "itemRollFinished");
assert.equal(sync({workflow}), 17);
assert.deepEqual(diagnostics.read(), []);
toggle(true);
assert.equal(sync({workflow}), 17);
const rejected = observeTrigger(async () => { throw Error("Actor.secret"); }, "aid", "itemDamage");
await assert.rejects(rejected({workflow}), /Actor.secret/);
assert.equal(diagnostics.read()[0].events.length, 2);
trace(key, "Aid", "applicato", {target: 1, before: 12, after: 17, name: "private-name"});
assert.equal(diagnostics.export(), saved);
assert.ok(!saved.includes(key) && !saved.includes("private-name") && !saved.includes("Actor.secret"));
for (let i = 1; i < 80; i++) trace("Actor." + i, "Aid", "ok");
assert.equal(diagnostics.read().length, 50);
game.user.isGM = false;
assert.deepEqual(diagnostics.read(), []);
toggle(false);
game.user.isGM = true;
assert.deepEqual(diagnostics.read(), []);

const actor = {uuid: "Actor.local", type: "character", system: {spells: {spell2: {value: 2, max: 3}},
  attributes: {hp: {value: 22, temp: 0}}}, flags: {"khuzoe-automations": {temporaryHPSource: "a"}},
  async update(data) { this.system.spells.spell2.value = data["system.spells.spell2.value"]; return this; }};
const item = {uuid: actor.uuid + ".Item.a", actor, system: {uses: {spent: 1, max: 3}}, async update() {return this;}};
globalThis.fromUuid = async uuid => uuid === actor.uuid ? actor : item;
globalThis.cat = {utils: {actorUtils: {hasUsedReaction: () => false}}};
assert.equal(await reserveResources(actor, {item, slot: "2"}), null);
assert.equal(actor.system.spells.spell2.value, 2);
assert.equal(item.system.uses.spent, 1);
const paid = await reserveResources(actor, {slot: "2"});
await commitResources(paid);
await refundResources(paid);
assert.equal(actor.system.spells.spell2.value, 1, "Closed receipts cannot be refunded");
const second = await reserveResources(actor, {slot: "2"});
await Promise.all([refundResources(second), refundResources(second)]);
assert.equal(actor.system.spells.spell2.value, 1);
assert.equal(await writeBalances(item, {"system.uses.spent": 2}, {local: true}), false);
for (const source of ["a", null]) {
  const update = {system: {attributes: {hp: {temp: 3}}}, flags: {"khuzoe-automations": {temporaryHPSource: source}}};
  prepareTemporaryHPUpdate(actor, update);
  assert.equal(Object.hasOwn(update, "flags.khuzoe-automations.temporaryHPSource"), false);
}

globalThis.MidiQOL = {configSettings: () => ({autoApplyDamage: "yesCardNPC"})};
const target = {uuid: "Scene.test.Token.a", actor};
const entry = {tokenUuid: target.uuid, oldHP: 22, newHP: 15, newTempHP: 0, hpDamage: 7, isHit: true,
  damageDetail: [{type: "radiant", value: 7}], calcDamageOptions: {}, damageSelector: "combinedDamage"};
const roll = {damageList: [entry], targets: [target]};
rememberDamagePhase(target, {workflow: roll, damageItem: entry});
assert.equal(damageDealt(roll, target), 0);
let effect = 0;
const onApplied = applied => { effect += damageDealt(applied, target); };
await whenDamageApplied(roll, target, "Test", onApplied);
await whenDamageApplied(roll, target, "Test", onApplied);
const options = structuredClone(entry.calcDamageOptions);
const changes = {system: {attributes: {hp: {value: 15}}}};
await confirmManualDamage(actor, changes, options);
actor.system.attributes.hp.value = 15;
await confirmManualDamage({...actor, uuid: "Actor.other"}, changes, options);
await confirmManualDamage(actor, changes, {});
assert.equal(effect, 0);
await Promise.all([confirmManualDamage(actor, changes, options), confirmManualDamage(actor, changes, options)]);
assert.equal(effect, 7);
const aborted = {damageList: [{...entry, calcDamageOptions: {}}], targets: [target]};
rememberDamagePhase(target, {workflow: aborted, damageItem: aborted.damageList[0]});
await whenDamageApplied(aborted, target, "Test", onApplied);
aborted.aborted = true;
await confirmManualDamage(actor, changes, aborted.damageList[0].calcDamageOptions);
assert.equal(effect, 7);
actor.type = "npc";
assert.equal(damageDealt(roll, target), 7);
actor.system.attributes.hp.value = 22;
assert.deepEqual(damageForTarget(roll, target), [], "Rejected automatic damage must not grant a benefit");
console.log("Khuzoe | Identità, cronologia GM, addebiti, rimborsi e conferma delle carte OK");
