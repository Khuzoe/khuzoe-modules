import test from "node:test";
import assert from "node:assert/strict";
import { registerCheckSpeakers } from "../scripts/check-speaker.mjs";
import { actorGroupKey } from "../scripts/roll-groups.mjs";

test("simultaneous checks retain their own speakers when Midi posts them with one shared speaker", () => {
  const hooks = new Map();
  globalThis.Hooks = { on: (name, hook) => hooks.set(name, hook) };
  registerCheckSpeakers();
  const speakers = ["a", "b", "c"].map(id => ({ actor: id, scene: "map", token: id + "-token", alias: id }));
  globalThis.game = { user: { isGM: true }, scenes: new Map([["map", {
    tokens: new Map(speakers.map(s => [s.token, { actorId: s.actor, actorLink: true }]))
  }]]) };
  globalThis.ChatMessage = { getSpeaker: ({ actor }) => speakers.find(s => s.actor === actor.id) };
  const config = hooks.get("dnd5e.postAbilityCheckRollConfiguration");
  const checks = speakers.map((s, i) => {
    const roll = { options: { rollType: "skill" }, formula: ["1d20 + 1", "1d20adv + 0", "1d20 + 3"][i], total: [8, 8, 15][i] };
    config([roll], { subject: { documentName: "Actor", id: s.actor } }, {}, { create: false, data: { speaker: s } });
    return roll;
  });
  const element = { matches: () => false };
  function post(rolls, speaker = speakers[0]) {
    const message = {
      speaker, flags: { dnd5e: { roll: { type: "skill" } } }, whisper: ["gm"], isContentVisible: true,
      rolls: structuredClone(rolls).map(data => ({ ...data, toJSON: () => data })),
      updateSource(changes) { Object.assign(this, changes); }
    };
    hooks.get("preCreateChatMessage")(message);
    return message;
  }
  const results = [2, 0, 1].map(i => {
    const result = post([checks[i]]);
    assert.deepEqual(result.speaker, speakers[i]);
    assert.deepEqual(result.whisper, ["gm"]);
    assert.deepEqual(result.rolls, [{ formula: checks[i].formula, total: checks[i].total, options: { rollType: "skill" } }]);
    return actorGroupKey(result, element);
  });
  assert.equal(new Set(results).size, 3);
  assert.equal(actorGroupKey(post([checks[1]]), element), results[2]);
  assert.deepEqual(post(checks).speaker, speakers[0]); // A deliberately combined message has no single roller.
  assert.equal(post([checks[0]], { ...speakers[0], alias: "Mask" }).speaker.alias, "Mask");
  assert.deepEqual(post([checks[1]], { alias: "Anonymous" }).speaker, { alias: "Anonymous" });
  const synthetic = { documentName: "Actor", id: "b", isToken: true, token: { id: speakers[1].token, parent: { id: "map" } } };
  config([checks[1]], { subject: synthetic }, {}, { create: false, data: { speaker: { ...speakers[1], token: "another-token" } } });
  assert.deepEqual(post([checks[1]]).speaker, speakers[1]);
  const immediate = { data: { speaker: speakers[0] } };
  const directRoll = { options: {} };
  config([directRoll], { subject: synthetic }, {}, immediate);
  assert.deepEqual(immediate.data.speaker, speakers[1]);
  assert.deepEqual(directRoll.options, {});
});
