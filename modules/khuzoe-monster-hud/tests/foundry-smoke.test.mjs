import assert from "node:assert/strict";
import test from "node:test";

const onceHooks = new Map();
const recurringHooks = new Map();
const settings = [];
const bindings = new Map();
let randomId = 0;

class ApplicationV2 {
  constructor(options = {}) { this.options = options; }
  async _prepareContext() { return {}; }
  render() { return this; }
}

globalThis.foundry = {
  applications: {
    api: {
      ApplicationV2,
      HandlebarsApplicationMixin: Base => class extends Base {}
    }
  },
  utils: {
    randomID: () => `random-id-${++randomId}`
  }
};
globalThis.Hooks = {
  once: (name, callback) => onceHooks.set(name, callback),
  on: (name, callback) => recurringHooks.set(name, callback),
  callAll: () => undefined
};
globalThis.game = {
  keybindings: { register: (moduleId,key,binding) => bindings.set(key,binding) },
  i18n: {
    lang: "en",
    localize: key => key,
    format: key => key
  },
  settings: {
    register: (moduleId, key, definition) => settings.push({ moduleId, key, definition })
  }
};
globalThis.CONFIG = {
  DND5E: {
    activityActivationTypes: {
      action: { label: "Action", passive: false },
      legendary: { label: "Legendary", passive: false }
    },
    spellLevels: {}
  }
};

await import("../scripts/main.js");

test("module registers Foundry v14 and D&D5e lifecycle hooks", () => {
  assert.equal(typeof onceHooks.get("init"), "function");
  assert.equal(typeof onceHooks.get("ready"), "function");
  assert.equal(recurringHooks.has("renderTokenHUD"), false, "Action Bar adds no controls to the token HUD");
  assert.equal(typeof recurringHooks.get("dnd5e.postUseActivity"), "function");
});

test("init exposes the API and the docked mode preserves the legacy settings", () => {
  onceHooks.get("init")();
  assert.equal(typeof game.khuzoeMonsterHud.configure, "function");
  assert.equal(typeof game.khuzoeMonsterHud.render, "function");
  assert.equal(settings.length, 7);
  assert.equal(settings.find(s=>s.key==="docked").definition.default,true);
  assert.equal(bindings.size,10);
  for (let i=0;i<10;i++) {
    const binding = bindings.get(`slot${i}`);
    assert.deepEqual(binding.editable,[{key:`Digit${i}`}]);
    assert.equal(binding.onDown(),false,"native macros retain keyboard control while the HUD is hidden");
  }
  assert.equal(typeof recurringHooks.get("renderHotbar"),"function");
});
