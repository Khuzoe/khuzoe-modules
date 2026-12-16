import assert from "node:assert/strict";
import test from "node:test";

test("a disabled client keeps compatibility hooks and hides private placeholders without HUD styling", async () => {
  const hooks = new Map();
  globalThis.Hooks = { once: (name, fn) => hooks.set(name, fn), on: (name, fn) => hooks.set(name, fn) };
  globalThis.CSS = { supports: () => true };
  globalThis.CSSRule = { IMPORT_RULE: 3 };
  globalThis.HTMLElement = class {};
  const hud = new URL("../styles/chat-cards.css", import.meta.url);
  const cssImport = href => ({ type: 3, href, media: { mediaText: "all" } });
  const hudImport = cssImport(hud.href + "?v=14");
  const otherImport = cssImport("other-module/chat-cards.css");
  const linked = { href: hud.href, disabled: false };
  globalThis.document = { baseURI: hud.href, styleSheets: [linked, { href: null, cssRules: [otherImport, hudImport] }] };
  const preferences = new Map();
  globalThis.game = { user: {isGM:false}, i18n: {lang:"it"}, settings: {
    register(id, key, options) { assert.equal(id, "khuzoe-hud"); preferences.set(key,options); },
    get: () => false
  } };

  // There are no observers, custom elements or socket on a disabled client.
  await import("../scripts/chat-cards.mjs");
  hooks.get("init")();
  assert.deepEqual([...hooks.keys()], ["init","setup","dnd5e.renderChatMessage","renderChatMessageHTML"]);
  assert.deepEqual([...preferences.keys()], ["enabled","virtualChat"]);
  const preference = preferences.get("enabled");
  const writes = [], html = { style: {setProperty: (...args) => writes.push(args)} };
  const render = hooks.get("renderChatMessageHTML");
  render({isRoll:true,isContentVisible:false},html);
  render({isRoll:true,isContentVisible:true},html);
  assert.deepEqual(writes,[["display","none","important"]]);
  assert.equal(preference.scope, "client");
  assert.equal(preference.default, true);
  assert.equal(preference.config, true);
  assert.equal(preference.requiresReload, true);
  assert.equal(linked.disabled, true);
  assert.equal(hudImport.media.mediaText, "not all");
  assert.equal(otherImport.media.mediaText, "all");
});
