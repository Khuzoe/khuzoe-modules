import assert from "node:assert/strict";
import test from "node:test";

import { canUserAccessHudActor, MonsterHudController } from "../scripts/hud.js";

test("render creates one HUD root, clears it without a token and restores a detached root", t => {
  const hud = new MonsterHudController();
  const roots = [];
  const original = {canvas: globalThis.canvas, document: globalThis.document};
  t.after(() => {
    hud.destroy();
    Object.assign(globalThis, original);
  });
  globalThis.canvas = {ready: false};
  globalThis.document = {body: {append(root) {root.isConnected = true; roots.push(root);}},
    createElement() {return {addEventListener() {}, querySelector() {return null;}, remove() {this.isConnected = false;}};}};
  hud.render();
  assert.equal(roots.length, 1);
  assert.equal(roots[0].id, "khuzoe-monster-hud");
  roots[0].hidden = false;
  roots[0].innerHTML = "<header>Old token</header>";
  hud.render();
  assert.equal(roots.length, 1);
  assert.equal(roots[0].hidden, true);
  assert.equal(roots[0].innerHTML, "");
  roots[0].remove();
  hud.render();
  assert.equal(roots.length, 2);
});

test("GMs can use the HUD for NPCs and player characters", () => {
  const gm = { isGM: true };
  assert.equal(canUserAccessHudActor({ type: "npc", isOwner: true }, gm), true);
  assert.equal(canUserAccessHudActor({ type: "character", isOwner: true }, gm), true);
});

test("the docked GM eye sends normal token edits that Wiki Sync can observe", async t => {
  const hud = new MonsterHudController();
  const original = {canvas: globalThis.canvas, document: globalThis.document};
  const user = game.user, utils = foundry.utils;
  t.after(() => {
    hud.destroy();
    Object.assign(globalThis, original);
    game.user = user;
    foundry.utils = utils;
  });
  const edits = [];
  const token = {
    actor: {type: "npc", isOwner: true, items: [], system: {}, getFlag() {}},
    displayName: 20,
    async update(changes, options) { edits.push({changes, options}); Object.assign(this, changes); }
  };
  const button = {dataset: {action: "toggleName"}};
  const root = {
    dataset: {}, querySelector: () => null, remove() {}, contains: node => node === button,
    addEventListener(name, listener) { if (name === "click") this.click = listener; }
  };
  const host = {
    style: {getPropertyValue: () => "1"},
    append(node) { node.parentElement = this; node.isConnected = true; }
  };
  game.user = {isGM: true};
  foundry.utils = {...utils, escapeHTML: value => value};
  globalThis.canvas = {ready: true, tokens: {controlled: [{document: token}]}};
  globalThis.document = {body: {}, getElementById: () => host, createElement: () => root};
  hud.requestRender = () => {};
  const click = () => root.click({stopPropagation() {}, target: {closest: () => button}});

  await hud.render();
  assert.match(root.innerHTML, /data-action="toggleName"\s+data-tooltip="KHMH\.HUD\.RevealName"/);
  click();
  await hud.render();
  assert.match(root.innerHTML, /data-action="toggleName"\s+data-tooltip="KHMH\.HUD\.HideName"/);
  click();
  assert.deepEqual(edits.map(edit => edit.changes), [{displayName: 30}, {displayName: 20}]);
  for (const {options} of edits) {
    assert.equal(options.khuzoeMonsterHud, true);
    assert.ok(!options.criptaWikiSyncCommand, "a GM click must not be marked as a wiki write");
  }
  game.user = {isGM: false};
  click();
  await hud.render();
  assert.equal(edits.length, 2, "a stale GM button cannot reveal a name after losing GM permissions");
  assert.doesNotMatch(root.innerHTML, /data-action="toggleName"/);
});

test("players always access every owned supported actor", () => {
  const player = { isGM: false };
  assert.equal(canUserAccessHudActor({ type: "character", isOwner: true }, player), true);
  assert.equal(canUserAccessHudActor({ type: "character", isOwner: false }, player), false);
  assert.equal(canUserAccessHudActor({ type: "npc", isOwner: true }, player), true);
  assert.equal(canUserAccessHudActor({ type: "npc", isOwner: false }, player), false);
});

test("unsupported Actor types never receive the HUD", () => {
  assert.equal(canUserAccessHudActor({ type: "vehicle", isOwner: true }, { isGM: true }), false);
});
