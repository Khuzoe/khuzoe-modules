import assert from "node:assert/strict";
import {activateCombat} from "../scripts/runtime/combat-provider.mjs";
import {NPC_IDS} from "../scripts/homebrew-npcs.mjs";
import {registerSpiritTurns} from "../scripts/mf-spirit-turn.mjs";

const scope = "khuzoe-automations";
const hooks = {};
globalThis.Hooks = {on(name, fn) { assert.ok(!hooks[name]); hooks[name] = fn; }};
registerSpiritTurns();
registerSpiritTurns();
const collection = (...docs) => new Map(docs.map(d => [d.id,d]));
function actor(id, ...ids) {
  const uuid = "Actor." + id;
  const items = ids.map(identifier => ({id:identifier, uuid:uuid+".Item."+identifier, system:{identifier}}));
  return {id, uuid, items:collection(...items), type:"npc", flags:{}, system:{attributes:{hp:{value:102}}}};
}
function fixture(initiative = 15) {
  const scene = {id:"test"};
  const gm = {id:"gm", isGM:true};
  const naniss = actor("naniss", NPC_IDS.nanissAura, NPC_IDS.nanissSummon);
  const spirit = actor("spirit", NPC_IDS.spiritAura, NPC_IDS.spiritExplosion);
  const other = actor("other");
  const ownerUuid = naniss.uuid, source = naniss.items.get(NPC_IDS.nanissSummon).uuid;
  const flags = spirit.flags[scope] = {npcSummonerUuid:ownerUuid,
    summonedByKhuzoe:{ownerUuid, source, initiative:"follows"}};
  const token = actor => ({id:"token-"+actor.id, actor, actorId:actor.id, parent:scene, actorLink:true});
  const t = token(spirit);
  scene.tokens = collection(token(naniss),t,token(other));
  const writes = [];
  const combat = {id:"fight", scene, turn:1, round:2,
    async createEmbeddedDocuments(kind, data) {
      assert.equal(kind,"Combatant");
      assert.equal(data.length,1);
      assert.equal(data[0].actorId,spirit.id);
      assert.equal(data[0].tokenId,t.id);
      assert.equal(data[0].sceneId,scene.id);
      assert.ok(!this.combatants.has(spirit.id));
      writes.push(["add",data[0].initiative]);
      await Promise.resolve();
      const e = {...row(spirit),...data[0]};
      this.combatants.set(e.id,e);
      hooks.createCombatant(e);
      return [e];
    },
    async updateEmbeddedDocuments(kind, data, options) {
      assert.equal(kind,"Combatant");
      assert.deepEqual(data,[{_id:spirit.id, initiative:data[0].initiative}]);
      writes.push(["update",data[0].initiative]);
      const e = this.combatants.get(spirit.id);
      e.initiative = data[0].initiative;
      hooks.updateCombatant(e,data[0],options);
    }
  };
  function row(a,initiative = null) {
    return {parent:combat, id:a.id, actor:a, actorId:a.id, tokenId:"token-"+a.id, sceneId:scene.id, initiative};
  }
  const owner = row(naniss,initiative);
  combat.combatants = collection(owner,row(other,14));
  globalThis.game = {user:gm, users:{activeGM:gm}, actors:collection(naniss,spirit,other),
    scenes:collection(scene), combat, combats:collection(combat)};
  return {combat, scene, owner, spirit, t, flags, writes, row};
}

{
  const {owner,writes} = fixture();
  await hooks.createCombatant(owner);
  assert.deepEqual(writes,[],"Motore non nativo");
}
activateCombat({});
{
  const {owner,combat,writes} = fixture(null);
  await Promise.all([hooks.createCombatant(owner),hooks.combatStart(combat),hooks.createCombat(combat)]);
  assert.deepEqual(writes,[["add",null]]);
  const roll = initiative => hooks.updateCombatant(owner,{initiative:owner.initiative=initiative});
  await roll(17);
  await roll(17);
  await roll(0);
  await roll(null);
  assert.deepEqual(writes,[["add",null],["update",16.99],["update",-.01],["update",null]]);
  await roll(14.005);
  const follower = combat.combatants.get("spirit");
  assert.ok(follower.initiative > 14 && follower.initiative < 14.005);
  await roll(14);
  assert.equal(follower.initiative,13.99);
  follower.initiative = 20;
  await hooks.updateCombatant(follower,{initiative:20});
  assert.equal(follower.initiative,13.99,"Tiro collettivo");
  assert.equal(combat.combatants.get("other").initiative,14);
  assert.equal(combat.turn,1);
  assert.equal(combat.round,2);
}
{
  const {owner,combat,writes,t,spirit,row} = fixture();
  hooks.createToken(t,{cat:{summonCreate:true}});
  await hooks.updateCombatant(owner,{initiative:15});
  assert.deepEqual(writes,[]);
  const spawned = row(spirit,14.99);
  combat.combatants.set(spawned.id,spawned);
  await hooks.createCombatant(spawned);
  assert.deepEqual(writes,[],"Inserimento già gestito da spawnSummon");
  owner.initiative = 5;
  await hooks.updateCombatant(owner,{initiative:5});
  assert.deepEqual(writes,[["update",4.99]]);
}
for (const alter of [
  () => { game.user={id:"player",isGM:false}; },
  () => { game.users.activeGM={id:"other"}; },
  () => game.combats.clear(),
  () => game.scenes.clear(),
  ({t}) => { t.parent={}; },
  ({t}) => { t.actorLink=false; },
  ({owner}) => { owner.sceneId="elsewhere"; },
  ({owner}) => { owner.flags={[scope]:{extraRound:2}}; },
  ({flags}) => { delete flags.summonedByKhuzoe; },
  ({flags}) => { delete flags.npcSummonerUuid; },
  ({flags}) => { flags.npcSummonerUuid="Actor.other"; },
  ({flags}) => { flags.summonedByKhuzoe.source="Actor.other.Item.fake"; },
  ({spirit}) => { spirit.system.attributes.hp.value=0; },
  ({spirit}) => spirit.items.clear(),
  ({owner}) => { owner.actor.items.get(NPC_IDS.nanissSummon).flags={[scope]:{manualOnly:true}}; }
]) {
  const f=fixture();
  alter(f);
  await hooks.createCombatant(f.owner);
  await hooks.combatStart(f.combat);
  assert.deepEqual(f.writes,[],String(alter));
}
console.log("OK · Spirito, iniziativa nativa e inserimento unico");
