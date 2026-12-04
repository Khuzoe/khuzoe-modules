import assert from "node:assert/strict";
import test from "node:test";
import { registerChatComposer } from "../scripts/chat-composer.mjs";

test("the flush confirmation is centered and modal and keeps Foundry's callbacks", async () => {
  class DialogV2 {
    static confirm(config) {
      assert.equal(this, DialogV2);
      return config;
    }
  }
  globalThis.Hooks = { on() {} };
  globalThis.foundry = { applications: { api: { DialogV2 } } };
  registerChatComposer();

  const flush = { window: { title: "CHAT.FlushTitle" }, position: { left: 80, top: 600, width: 400 },
    yes: { callback: () => assert.fail("Opening the dialog must not clear the chat") } };
  assert.deepEqual(DialogV2.confirm(flush), {
    ...flush, modal: true, position: { left: null, top: null, width: 400 }
  });
  assert.equal(flush.position.top, 600);
  const other = { window: { title: "Confirm" }, position: { top: 12, left: 42 } };
  assert.equal(DialogV2.confirm(other), other);
  assert.equal(DialogV2.confirm(), undefined);
});
