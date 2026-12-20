import assert from "node:assert/strict";
import {readFile, readdir} from "node:fs/promises";
import {spiritData, summonSpirit} from "../scripts/mf-npc-spirit.mjs";

const scope = "khuzoe-automations";
const folder = new URL("../packData/khuzoe-npc-features-2014/", import.meta.url);
const files = (await readdir(folder)).filter(f => /_KhzNpcFey\w+\.json$/.test(f)).sort();
assert.equal(files.length, 5, "Servono i cinque profili dello Spirito");
const profiles = await Promise.all(files.map(async file =>
  JSON.parse(await readFile(new URL(file, folder), "utf8"))));
const originals = structuredClone(profiles);
const itemById = (actor, id) => actor.items.find(i => i.system.identifier === id);
const explosion = "spirito-elementale-fatato-p-quando-lo-spirito-muo";

function checkSpirit(actor) {
  assert.equal(actor.type, "npc");
  assert.equal(actor.system.attributes.hp.max, 102);
  assert.equal(actor.system.attributes.hp.value, 102);
  assert.equal(actor.system.attributes.ac.flat, 13);
  assert.equal(actor.system.traits.size, "lg");
  assert.equal(actor.prototypeToken.width, 2);
  assert.equal(actor.prototypeToken.height, 2);
  assert.equal(actor.items.length, 6);

  // Protettore Spirituale uses both roll and aura. Count distinct managed
  // items and check every required hook, including both on this one item.
  const managed = actor.items.filter(i => Object.keys(i.flags?.cat?.macros ?? {}).length);
  assert.equal(managed.length, 5);
  for (const profile of originals) {
    const id = profile.system.identifier;
    const item = itemById(actor, id);
    assert.ok(item, "Manca " + profile.name);
    for (const family of Object.keys(profile.flags.cat.macros)) {
      const bindings = item.flags?.cat?.macros?.[family] ?? [];
      assert.equal(bindings.filter(ref => ref.source === scope && ref.identifier === id).length,
        1, profile.name + " · " + family);
    }
  }

  const weapon = itemById(actor, "colpo-energico");
  const attack = Object.values(weapon.system.activities).find(a => a.type === "attack");
  const base = weapon.system.damage.base;
  assert.equal(attack.attack.ability, "cha");
  assert.equal(attack.damage.includeBase, true);
  assert.equal(attack.damage.parts.length, 0, "Il dado base compare una sola volta");
  assert.equal(base.number, 1);
  assert.equal(base.denomination, 10);
  assert.deepEqual(base.types, ["force"]);
  assert.equal(Number(base.bonus ?? 0), 0, "D&D5e aggiunge già il modificatore di Carisma");
}

const fallback = spiritData(null, profiles);
checkSpirit(fallback);
assert.deepEqual(profiles, originals);

// Model an existing, defeated spirit with world-specific embedded item IDs.
const base = structuredClone(fallback);
base.name = "Luce di Brina";
base.img = "test/spirit-portrait.webp";
base.prototypeToken.texture = {src:"test/spirit-token.webp"};
Object.assign(base.system.attributes.hp, {value:0, temp:8, tempmax:20});
base.effects = [{_id:"testProneState01", name:"Prone", statuses:["prone"]}];
for (const [i, item] of base.items.entries()) {
  item._id = "testSpiritItem0" + i;
  item.flags = {};
}
itemById(base, explosion).flags[scope] = {
  radiantExplosion:{triggered:true, total:11, completed:["Actor.previous"]}
};
itemById(base, "colpo-energico").system.damage.base.bonus = "3";
const previous = structuredClone(base);
const fresh = spiritData(base, profiles);
checkSpirit(fresh);
assert.equal(fresh.name, previous.name);
assert.equal(fresh.img, previous.img);
assert.equal(fresh.prototypeToken.texture.src, previous.prototypeToken.texture.src);
for (const item of previous.items) {
  assert.equal(itemById(fresh, item.system.identifier)?._id, item._id, item.name);
}
assert.equal(fresh.system.attributes.hp.temp, 0);
assert.equal(fresh.system.attributes.hp.tempmax, 0);
assert.ok(!(fresh.effects ?? []).some(e => e.statuses?.includes("prone")));
assert.equal(itemById(fresh, explosion).flags?.[scope]?.radiantExplosion, undefined);
assert.deepEqual(base, previous, "Il modello deve restare invariato");
assert.deepEqual(profiles, originals, "I profili devono restare invariati");

// A player can request a summon even if the world has no spirit template.
// The GM must see the built-in name, and declining must incur no cost.
globalThis.game = {actors: []};
globalThis.fromUuid = async uuid => ({
  ...profiles.find(p => uuid.endsWith("." + p._id)),
  toObject() { return structuredClone(profiles.find(p => p._id === this._id)); }
});
globalThis.CONFIG = {Actor:{documentClass:class {
  constructor(data) { Object.assign(this, data); }
  async getTokenDocument() { return this.prototypeToken; }
}}};
const scene = {id:"scene", grid:{size:100,measurePath:()=>({distance:10})}, tokens:[],
  dimensions:{sceneX:0,sceneY:0,sceneWidth:1200,sceneHeight:800}};
let prompt;
const result = await summonSpirit({name:"Evoca", actor:{name:"Na’Niss"}},
  {parent:scene,x:0,y:0,elevation:0}, {x:400,y:400}, {isGM:false,name:"Test"},
  (_title, text) => { prompt = text; return false; }, () => true);
assert.match(prompt, /Spirito Elementale Fatato per Na’Niss/);
assert.equal(result, false);
console.log("Spirito Elementale Fatato · modello predefinito e personalizzato, attacchi, profili e ripristino OK");
