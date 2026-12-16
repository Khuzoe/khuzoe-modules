import test from "node:test";
import assert from "node:assert/strict";
import {engine} from "../runtime.mjs";

test("Token selection preloads prepared spells and equipment without the deprecated getter", () => {
  const handlers = new Map(), warmed = [];
  globalThis.Hooks = {on: (name, fn) => handlers.set(name, fn)};
  globalThis.game = {modules: new Map(), settings: {settings: new Map(), storage: new Map()}, socket: {on() {}}};
  globalThis.canvas = {ready: false};
  globalThis.Sequencer = {Database: {flattenedEntries: []}};
  const runtime = engine();
  runtime.install();
  runtime.book.lookup = item => {warmed.push(item.id);};
  const item = (id, prepared, type = "spell") => ({id, type, system: {prepared,
    get preparation() {throw Error("Legacy SpellData.preparation read");}
  }});
  const t = {actor: {items: [item("ordinary", 1), item("always", 2), item("unused", 0), item("equipment", null, "weapon")]}};
  handlers.get("controlToken")(t, false);
  assert.deepEqual(warmed, []);
  handlers.get("controlToken")(t, true);
  assert.equal(runtime.stats().errors, 0);
  assert.deepEqual(warmed, ["ordinary", "always", "equipment"]);
});
