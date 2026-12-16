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
