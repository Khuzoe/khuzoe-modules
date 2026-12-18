import assert from "node:assert/strict";
import {all, engineApi, reg} from "./regression/catalogo.mjs";
import {setup, state} from "./regression/ambiente.mjs";
import {registerEngineSettings} from "../scripts/engine/index.mjs";
import {compileCatalog, CANCEL} from "../scripts/engine/core.mjs";
import {createCatAdapter} from "../scripts/engine/cat.mjs";
import {services} from "../scripts/engine/services.mjs";

const pilots = [26, 56, 64, 66, 75, 78, 80, 85, 89, 97, 110, 122, 132, 134, 159];
const items = all.filter(a => pilots.includes(a.n));
const sorted = rows => rows.map(a => [a.identifier, a.rules, a.type].join("|")).sort();
assert.deepEqual(sorted(engineApi.status()), sorted(all.map(a => a.d)));
assert.deepEqual(sorted(engineApi.status().filter(row => row.mode === "steps")), sorted(items.map(a => a.d)));
assert.equal(all.length, 177);
assert.equal(reg.length, 182);
assert.ok(engineApi.status().every(row => row.registered && row.enabled));
// The compiler accepts step definitions. The public catalog additionally
// exposes UI metadata and event/native rules handled by other adapters.
const rules = engineApi.rules().filter(row => row.mode === "steps")
  .map(({uuid, notes, mode, ...definition}) => definition);
assert.deepEqual(sorted(rules), sorted(items.map(a => a.d)));
const copy = rules.find(r => r.identifier === "fly");
copy.events.finish[0].params.seconds = 5;
assert.equal(engineApi.rules().find(r => r.identifier === "fly").events.finish[0].params.seconds, 600);
const invalid = step => compileCatalog([{...copy, events: {finish: [step]}}], services);
assert.throws(() => compileCatalog([...rules, copy], services), /duplicata/);
assert.throws(() => compileCatalog([{...copy, events: {unknown: []}}], services), /sconosciuto/);
assert.throws(() => invalid({action: "eval"}), /sconosciuto/);
assert.throws(() => invalid({action: "spendReaction", targets: "cast"}), /incompatibile/);
assert.throws(() => invalid({action: "healOrCleanse", targets: "chosen"}), /costo/);
assert.throws(() => invalid({action: "push", targets: "failedSaves", params: {feet: -1}}), /Distanza/);
assert.throws(() => invalid({action: "effect", targets: "targets",
  params: {kind: "fly", seconds: 20, changes: [{field: "__proto__", value: "2"}]}}), /DAE/);

const settings = new Map(), storage = new Map();
game.settings = {
  register(_id, k, def) { settings.set(k, def); },
  get(_id, k) { return storage.get(k) ?? settings.get(k).default; },
  async set(_id, k, value) { storage.set(k, value); settings.get(k).onChange(value); }
};
registerEngineSettings();
const active = value => settings.get("automationEngine").onChange(value);
const status = id => engineApi.status().find(row => row.identifier === id);
game.user.isGM = false;
await assert.rejects(engineApi.setEnabled("fly", false), /GM/);
game.user.isGM = true;
await assert.rejects(engineApi.setEnabled("not-a-rule", false), /non valido/);

{
  const a = setup(89, {count: 2});
  await a.prep();
  await engineApi.setEnabled("fly", false);
  assert.equal(status("fly").enabled, false);
  assert.equal(status("heroism").enabled, true);
  await Promise.all([a.finish(), a.finish(), a.pass("itemRollFinished", {workflow: {...a.workflow}})]);
  assert.equal(a.of("ActiveEffect").length, 2, "Two recipients, one application each");
  assert.equal(a.of("link").length, 2);
  assert.equal(status("fly").executions, 1, "The original selection survives a mid-cast switch");
  assert.equal(status("fly").duplicates, 2);
  await a.pass("itemRollFinished", {workflow: {...a.workflow, itemCardUuid: undefined, itemCardId: "n1"}});
  assert.equal(a.of("ActiveEffect").length, 2, "A short card ID refers to the same message");
  await a.pass("itemRollFinished", {workflow: {...a.workflow, itemCardUuid: "ChatMessage.next"}});
  assert.equal(status("fly").legacy, 1);
  assert.equal(a.of("ActiveEffect").length, 4, "A new cast can refresh the effect");
  await engineApi.setEnabled("fly", true);
  assert.equal(status("fly").enabled, true);
}
{
  const a = setup(78);
  await Promise.all([a.pass("itemDamageRollBonuses"), a.pass("itemDamageRollBonuses")]);
  await a.finish();
  assert.equal(a.of("bonus").length, 1);
  assert.equal(a.of("condition").length, 1);
  assert.equal(status("destructive-wave").executions, 2, "Separate phases on the same message");
}
{
  const a = setup(122);
  delete a.workflow.itemCardUuid;
  a.workflow.id = a.activity.uuid;
  await Promise.all([a.finish(), a.finish()]);
  await a.pass("itemRollFinished", {workflow: {...a.workflow}});
  assert.equal(a.of("reaction").length, 2, "Without a card use workflow identity, never activity UUID");
}
{
  const a = setup(97, {count: 1});
  a.workflow.aborted = true;
  await a.finish();
  assert.equal(a.log.length, 0);
  const w = {...a.workflow, aborted: false, itemCardUuid: "ChatMessage.internal", workflowOptions: {khuzoeInternalActivity: true}};
  await a.pass("itemRollFinished", {workflow: w});
  assert.equal(a.log.length, 0);
  await a.pass("itemRollFinished", {workflow: {...w, itemCardUuid: "ChatMessage.heroism", workflowOptions: {}}});
  const effect = a.victim.effects[0];
  assert.equal(state(effect).amount, 4);
  assert.equal(effect.flags.dae.expiryMode, "delete");
  assert.equal(effect.flags.cat.identifier, "khuzoe-expanded-spell-effect");
  assert.equal(effect.duration.value, 60);
  await a.expanded.expandedEffectTurnStart({document: effect});
  assert.equal(a.victim.system.attributes.hp.temp, 4);
}
{
  const a = setup(159, {count: 1});
  game.khuzoeAuras = {getAuraSources: () => [{token: a.source, aura: {id: "a"}}], getEligibleTargets: () => [a.source]};
  a.workflow.workflowOptions.khuzoeInternalActivity = true;
  a.workflow.damageList = [{tokenUuid: a.target.uuid, isHit: true, hpDamage: 7}];
  await a.finish();
  assert.equal(a.actor.system.attributes.hp.temp, 7, "Multiattack still grants the selected ally temporary HP");
  delete game.khuzoeAuras;
}
{
  const a = setup(85);
  a.workflow.failedSaves.clear();
  await a.finish();
  assert.equal(a.concentration.removed, true);
  assert.equal(a.of("ActiveEffect").length, 0);
}
{
  const a = setup(26, {count: 1});
  a.item.system.uses = {max: 10, spent: 3};
  let dialogs = 0;
  cat.utils.dialogUtils.numberDialog = async () => { dialogs++; return 3; };
  await Promise.all([a.pass("itemPreItemRoll"), a.pass("itemPreItemRoll")]);
  assert.equal(dialogs, 1);
  await Promise.all([a.finish(), a.finish()]);
  assert.equal(a.item.system.uses.spent, 6);
  assert.equal(a.of("roll").length, 1);
}
{
  const a = setup(26, {count: 1});
  a.item.system.uses = {max: 10, spent: 3};
  cat.utils.dialogUtils.numberDialog = async () => 3;
  cat.utils.workflowUtils.syntheticActivityDataRoll = async () => { throw Error("roll failed"); };
  await a.pass("itemPreItemRoll");
  await assert.rejects(a.finish(), /roll failed/);
  await assert.rejects(a.finish(), /roll failed/);
  assert.equal(a.item.system.uses.spent, 3);
  assert.equal(status("lay-on-hands").errors, 1);
  assert.equal(status("lay-on-hands").legacy, 0, "Never retry a failed engine action via legacy");
}
{
  const a = setup(26, {count: 1});
  a.item.system.uses = {max: 10, spent: 3};
  cat.utils.dialogUtils.numberDialog = async () => false;
  assert.equal(await a.pass("itemPreItemRoll"), true, "CAT receives the cancellation");
  await a.finish();
  assert.equal(a.of("roll").length, 0);
}
{
  active(false);
  const a = setup(132);
  await a.prep();
  active(true);
  await a.finish();
  assert.equal(status("thunderwave").legacy, 2);
  assert.equal(status("thunderwave").executions, 0);
  const b = setup(132);
  await b.finish();
  assert.equal(status("thunderwave").executions, 1);
  assert.equal(b.of("move").length, 1);
  b.workflow.itemCardUuid = "ChatMessage.next";
  await b.finish();
  assert.equal(b.of("move").length, 2, "A new message can reuse the workflow");
}
{
  const a = setup(26, {count: 1});
  a.item.system.uses = {max: 10, spent: 3};
  cat.utils.dialogUtils.numberDialog = async () => 3;
  delete a.workflow.itemCardUuid;
  await a.pass("itemPreItemRoll");
  active(false);
  a.workflow.itemCardUuid = "ChatMessage.late";
  await a.finish();
  assert.equal(status("lay-on-hands").legacy, 0, "Adding the card later must preserve the initial selection");
  assert.equal(a.item.system.uses.spent, 6);
  active(true);
}

// The bridge must leave other sources and editions untouched.
const fake = {rules: "2014", type: "feat", identifier: "demo", events: {beforeUse: [{action: "stop"}]}};
const adapter = createCatAdapter(compileCatalog([fake], {
  targets: {cast: () => [null]}, actions: {stop: {run: () => CANCEL}}
}), () => true);
const outside = {source: "other", rules: "2014", identifier: "demo"};
assert.equal(adapter.route(outside), outside);
const otherEdition = {...outside, source: "khuzoe-automations", rules: "2024"};
assert.equal(adapter.route(otherEdition), otherEdition);
assert.throws(() => adapter.route({...otherEdition, rules: "2014", roll: []}), /incompatibile/);
console.log("Khuzoe Engine | 15 regole, scelta per lancio, deduplicazione, addebiti, rimborsi e compatibilità CAT OK");
