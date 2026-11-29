import assert from "node:assert/strict";
import test from "node:test";
import { concentrationLink, registerConcentration } from "../scripts/concentration.mjs";

test("a concentration save follows the committed damage and its own Midi request across a roll dialog", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const hooks = new Map(), documents = new Map(), scope = "khuzoe-hud";
  globalThis.Hooks = { on: (name, callback) => hooks.set(name, [...(hooks.get(name) ?? []), callback]) };
  const emit = (name, ...args) => hooks.get(name)?.forEach(cb => cb(...args));
  globalThis.game = { user: { id: "gm" }, users: { activeGM: { id: "gm" } }, messages: documents };
  globalThis.foundry = { utils: { setProperty(obj, path, value) {
    const parts = path.split("."), key = parts.pop();
    for (const part of parts) obj = obj[part] ??= {};
    obj[key] = value;
  } } };
  class Actor {
    uuid = "Actor.target";
    update(_changes, options) { return options; }
    challengeConcentration({ request, data }) {
      return data ? Messages.create(data) : Promise.resolve(request);
    }
    rollConcentration(config, dialog, message) {
      // Midi temporarily disables D&D5e's own message during its roll.
      message.create = false;
      emit("dnd5e.preRollConcentration", { ...config, subject: this }, dialog, message);
      return message;
    }
  }
  class Messages {
    static async create(data) { return { ...data }; }
  }
  globalThis.CONFIG = { Actor: { documentClass: Actor }, ChatMessage: { documentClass: Messages } };
  const actor = new Actor();
  const owner = { id: "owner", active: true };
  globalThis.MidiQOL = { playerForActor: () => owner };
  registerConcentration();
  emit("ready");
  function prompt(id) {
    const doc = { id, flags: {}, isContentVisible: true, getAssociatedActor: () => actor,
      content: '<div data-action="concentration" data-type="midi-concentration" data-dc="11"></div>',
      async setFlag(mod, key, value) { (this.flags[mod] ??= {})[key] = value; }
    };
    documents.set(id, doc);
    return doc;
  }
  const first = prompt("first"), second = prompt("second");
  const damages = [ ["attack", first], ["ability", second] ].map(([source, request]) => {
    const delta = {};
    emit("dnd5e.preApplyDamage", actor, 23, delta, { originatingMessage: { id: source } });
    emit("updateActor", actor, delta, actor.update(delta), "gm");
    return { delta, request };
  });
  for (const { delta, request } of damages.reverse()) {
    actor.challengeConcentration({ request });
    emit("dnd5e.damageActor", actor, { total: -23 }, delta, "gm");
  }
  await Promise.resolve();
  assert.equal(concentrationLink(first), undefined);
  const dispatch = doc => emit("updateChatMessage", doc, { flags: { "midi-qol": { concentrationRolled: true } } }, {}, "gm");
  dispatch(first); dispatch(second);
  assert.equal(concentrationLink(first), "attack");
  assert.equal(concentrationLink(second), "ability");
  const delta = {};
  emit("updateActor", actor, delta, { khuzoeConcentrationSource: "third" }, "gm");
  const automaticPrompt = actor.challengeConcentration({ data: { content: first.content } });
  emit("dnd5e.damageActor", actor, { total: -23 }, delta, "gm");
  assert.equal(concentrationLink(await automaticPrompt), "third");
  const unrelated = await actor.challengeConcentration({ data: { content: first.content } });
  assert.equal(concentrationLink(unrelated), undefined);

  game.user = owner;
  const automatic = () => actor.rollConcentration({ legacy: false, target: 11 }, {}, { create: true, rollMode: "gm" });
  dispatch(first);
  const manual = actor.rollConcentration({ target: 11, event: {} }, {}, { create: true, rollMode: "gm" });
  assert.equal(manual.data, undefined);
  const a = automatic();
  dispatch(second);
  const b = automatic();
  assert.deepEqual(a.data.flags[scope], { concentrationRequest: "first", concentrationSource: "attack" });
  assert.equal(b.data.flags[scope].concentrationSource, "ability");
  assert.equal(automatic().data, undefined);
  // Indistinguishable simultaneous requests must not overwrite another attack.
  dispatch(first); dispatch(second);
  assert.equal(automatic().data, undefined);
  const clicked = actor.rollConcentration({ event: { target: { closest: () => ({ dataset: { messageId: "first" } }) } } }, {}, {});
  assert.equal(clicked.data.flags[scope].concentrationSource, "attack");
});
