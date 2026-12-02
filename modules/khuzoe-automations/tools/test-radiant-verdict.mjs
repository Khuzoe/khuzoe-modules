import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {registerDocuments} from "./fixtures-documents.mjs";
import {applyCampaignAlias, getCampaignAutomation, registerCampaignFeatures} from "../scripts/campaign-features.mjs";
import {registerPaladin} from "../scripts/paladin.mjs";
import {drainVerdictSlots, reserveResources} from "../scripts/resource-transactions.mjs";
import {VERDICT_ACTIVITIES, VERDICT_ID, abortVerdictSmite, prepareVerdictCritical} from "../scripts/radiant-verdict.mjs";

const source = JSON.parse(await readFile(new URL("../packData/khuzoe-class-features-2014/Boon_del_Verdetto_Radiante_KhzRadVerdict001.json", import.meta.url)));
assert.deepEqual(source.flags.dnd5e.riders.activity, [VERDICT_ACTIVITIES.damage]);
const macros = new Map();
const api = {registerAutomation: data => data, registerFnMacro: data => macros.set(data.identifier, data)};
registerPaladin(api);
registerCampaignFeatures(api);
const pass = (identifier, name) => macros.get(identifier).roll.find(entry => entry.pass === name).macro;
const offer = pass(VERDICT_ID, "actorDamageRollBonuses");
const ordinaryOffer = pass("divine-smite", "actorDamageRollBonuses");
const finish = pass(VERDICT_ID, "actorRollFinished");
const manual = pass(VERDICT_ID, "itemRollFinished");

globalThis.game = {user: {id: "gm", isGM: true}, users: []};
globalThis.ui = {notifications: {warn() {}}};
globalThis.ChatMessage = {getSpeaker: ({actor}) => ({actor: actor.uuid})};
let prompts = 0, selection = 4, saveTotal = 1, saves = 0, d4 = 3, manualChoice, dialogs = 0, damageResult;
const extra = [], separate = [], drains = [];
globalThis.Roll = class {
  constructor(formula) { assert.equal(formula, "1d4"); }
  async evaluate() { this.total = d4; return this; }
  async toMessage(message) { drains.push(message); }
};
globalThis.cat = {utils: {
  queryUtils: {firstOwner: () => "gm"},
  actorUtils: {hasSpellSlots: actor => Object.values(actor.system.spells).some(pool => pool.value > 0),
    typeOrRace: actor => actor.creatureType},
  dialogUtils: {selectSpellSlot: async () => { prompts++; return selection; }},
  rollUtils: {getCriticalFormula: formula => `${2 * parseInt(formula)}d8`},
  workflowUtils: {
    bonusDamage: async (workflow, formula, options) => { extra.push({workflow, formula, options}); },
    syntheticActivityDataRoll: async (data, item, targets, options) => {
      separate.push({data, item, targets, options});
      return damageResult;
    }
  }
}};
globalThis.foundry = {applications: {api: {DialogV2: {wait: async config => {
  dialogs++;
  if (!manualChoice) return config.buttons.find(button => button.action === "cancel").callback();
  assert.ok(config.content.includes(`value="${manualChoice.slot}"`));
  if (manualChoice.pactOnly) assert.doesNotMatch(config.content, /value="[1-9]"/);
  return config.buttons[0].callback(null, {form: {elements: {
    slot: {value: manualChoice.slot}, critical: {checked: manualChoice.critical ?? false}
  }}});
}}}}};

const pool = (level, value) => ({level, value, max: value});
const actor = {uuid: "Actor.Elric", name: "Elric", items: [], system: {
  attributes: {prof: 6}, abilities: {cha: {mod: 5}}, spells: {}
}};
const boon = {...structuredClone(source), actor};
boon.system.activities = new Map(Object.entries(source.system.activities).map(([id, data]) =>
  [id, {id, toObject: () => structuredClone(data)}]));
actor.items.push(boon);
const smite = {actor, name: "Divine Smite"};
const defender = {uuid: "Actor.Target", creatureType: "undead", system: {spells: {}},
  rollSavingThrow: async ({ability, midiOptions}) => {
    assert.equal(ability, "con"); assert.equal(midiOptions.target, 19);
    assert.equal(midiOptions.isMagicSave, true); assert.equal(midiOptions.saveItemUuid, boon.uuid);
    saves++;
    return saveTotal == null ? [] : [{total: saveTotal}];
  }};
const token = {uuid: "Scene.test.Token.target", actor: defender, name: "Bersaglio"};
registerDocuments(actor, boon, smite, defender);
const attack = (hit = true) => ({item: {name: "Weapon", system: {identifier: "sword"}}, activity: {actionType: "mwak"},
  hitTargets: new Set(hit ? [{document: token}] : [])});
const direct = (id = VERDICT_ACTIVITIES.use) => ({activity: {id}, targets: new Set([{document: token}])});

// Upgrading an existing homebrew feat succeeds even with Foundry's default rules/identifier.
const legacy = {type: "feat", name: source.name, img: "old.webp", system: {identifier: "new-item", source: {rules: "2024"}}, flags: {}};
registerDocuments(legacy);
const def = getCampaignAutomation(legacy);
assert.equal(def.version, source.flags.cat.automation.version);
assert.equal(getCampaignAutomation({...legacy, type: "spell"}), null);
assert.equal(getCampaignAutomation({...legacy, name: "Altro talento"}), null);
await assert.rejects(applyCampaignAlias(legacy, def, () => { throw Error("cancel"); }));
assert.deepEqual(legacy.system, {identifier: "new-item", source: {rules: "2024"}});
await applyCampaignAlias(legacy, def, () => { legacy.flags = structuredClone(source.flags); });
assert.equal(legacy.system.identifier, VERDICT_ID);
assert.equal(legacy.system.source.rules, "2014");

for (const [initial, expected] of [[20, 19], [19, 18], [2, 2]]) {
  const config = {subject: {item: {actor}}, rolls: [{options: {criticalSuccess: initial}}]};
  prepareVerdictCritical(config); prepareVerdictCritical(config);
  assert.equal(config.rolls[0].options.criticalSuccess, expected);
}
boon.disabled = true;
const unaffected = {subject: {actor}, rolls: [{options: {criticalSuccess: 19}}]};
prepareVerdictCritical(unaffected);
assert.equal(unaffected.rolls[0].options.criticalSuccess, 19);
boon.disabled = false;

// Both sheet features and duplicate completion events resolve just one expenditure, save and d4.
actor.system.spells = {spell4: pool(4, 1)};
defender.system.spells = {spell5: pool(5, 1), pact: pool(2, 2), spell2: pool(2, 1), spell1: pool(1, 1)};
const hit = attack();
await Promise.all([ordinaryOffer({workflow: hit, document: smite}), offer({workflow: hit, document: boon})]);
assert.equal(prompts, 1); assert.equal(actor.system.spells.spell4.value, 0); assert.equal(saves, 0);
assert.equal(extra.at(-1).formula, "6d8"); assert.equal(extra.at(-1).options.damageType, "radiant");
await Promise.all([finish({workflow: hit}), finish({workflow: hit})]);
assert.equal(saves, 1); assert.equal(drains.length, 1);
assert.deepEqual(Object.values(defender.system.spells).map(s => s.value), [1, 1, 0, 0]);

saveTotal = 19;
for (const [level, type, dice] of [[1,"humanoid",2],[3,"fiend",5],[5,"humanoid",6],[6,"humanoid",7],[7,"fiend",7],[8,"undead",8],[9,"humanoid",7]]) {
  actor.system.spells = {[`spell${level}`]: pool(level, 1)};
  defender.creatureType = type;
  selection = level;
  const workflow = attack(); const before = saves;
  await offer({document: boon, workflow});
  await finish({workflow});
  assert.equal(extra.at(-1).formula, `${dice}d8`);
  assert.equal(saves - before, Number(level >= 4)); assert.equal(drains.length, 1);
}
actor.items.length = 0;
actor.system.spells.spell9.value = 1; defender.creatureType = "fiend";
const plain = attack(), beforePlain = saves;
await ordinaryOffer({workflow: plain, document: smite}); await finish({workflow: plain});
assert.equal(extra.at(-1).formula, "6d8"); assert.equal(saves, beforePlain);
actor.items.push(boon);
actor.system.spells = {pact: pool(5, 2)}; selection = "pact"; defender.creatureType = "undead";
const abort = attack(); await offer({workflow: abort, document: boon});
assert.equal(extra.at(-1).formula, "7d8"); assert.equal(actor.system.spells.pact.value, 1);
await abortVerdictSmite(abort); await finish({workflow: abort});
assert.equal(actor.system.spells.pact.value, 2); assert.equal(saves, beforePlain);
let beforePrompts = prompts;
await offer({workflow: attack(false), document: boon});
await offer({workflow: {...attack(), activity: {actionType: "rwak"}}, document: boon});
assert.equal(prompts, beforePrompts);
selection = false;
const decline = attack(); await offer({workflow: decline, document: boon}); await ordinaryOffer({workflow: decline, document: smite});
assert.equal(prompts, beforePrompts + 1); assert.equal(actor.system.spells.pact.value, 2);

// Manual pact smite includes the actual pact level, critical dice and exactly one payment.
actor.system.spells.spell5 = pool(5, 1);
manualChoice = {slot: "pact", critical: true, pactOnly: true};
damageResult = {damageRolls: [{}]}; saveTotal = 1; d4 = 4;
defender.system.spells = {spell3: pool(3, 1), spell0: pool(0, 5)};
const pact = direct(VERDICT_ACTIVITIES.pact);
await Promise.all([manual({workflow: pact, document: boon}), manual({workflow: pact, document: boon})]);
assert.equal(dialogs, 1); assert.equal(separate.length, 1);
assert.deepEqual(separate[0].targets, [token]);
assert.equal(separate[0].data.damage.parts[0].custom.formula, "14d8");
assert.deepEqual(separate[0].data.damage.parts[0].types, ["radiant"]);
assert.equal(separate[0].options.consumeResources, false);
assert.equal(actor.system.spells.pact.value, 1); assert.equal(actor.system.spells.spell5.value, 1);
assert.equal(defender.system.spells.spell3.value, 0); assert.equal(defender.system.spells.spell3.max, 1);
assert.equal(defender.system.spells.spell0.value, 5);
assert.match(drains.at(-1).flavor, /1 di 3°/);
manualChoice = {slot: "9"}; actor.system.spells.spell9 = pool(9, 1);
defender.creatureType = "humanoid"; saveTotal = null;
await manual({workflow: direct(), document: boon});
assert.equal(separate.at(-1).data.damage.parts[0].custom.formula, "7d8");
assert.equal(actor.system.spells.spell9.value, 0); assert.equal(drains.length, 2);
manualChoice = null; await manual({workflow: direct(), document: boon});
assert.equal(actor.system.spells.pact.value, 1);
manualChoice = {slot: "pact"}; damageResult = {aborted: true};
const beforeAbort = saves; await manual({workflow: direct(), document: boon});
assert.equal(actor.system.spells.pact.value, 1); assert.equal(saves, beforeAbort);

const rollCount = separate.length;
actor.system.spells = {spell4: pool(4, 0)};
await manual({workflow: direct(), document: boon});
assert.equal(separate.length, rollCount);
defender.system.spells = {spell1: pool(1, 2), spell2: pool(2, 2)};
assert.equal(await drainVerdictSlots(defender, 3, "unpaid"), null);
actor.system.spells.spell4 = pool(4, 2);
const payment = () => reserveResources(actor, {slot: "4", verdictTargetUuid: defender.uuid});
const [first, second] = await Promise.all([payment(), payment()]);
assert.equal(actor.system.spells.spell4.value, 0);
assert.equal(await drainVerdictSlots(actor, 3, first), null);
const [a, replay, b] = await Promise.all([drainVerdictSlots(defender, 3, first), drainVerdictSlots(defender, 3, first), drainVerdictSlots(defender, 3, second)]);
assert.deepEqual(a, replay);
assert.equal([...a, ...b].reduce((sum, entry) => sum + entry.count, 0), 4);
assert.deepEqual(Object.values(defender.system.spells).map(s => s.value), [0, 0]);
console.log("Verdetto Radiante OK · riconoscimento, soglie di critico, Smite manuale/automatico, Patto, TS, annullamenti e perdita concorrente degli slot.");
