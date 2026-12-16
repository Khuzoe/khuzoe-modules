import test from "node:test";
import assert from "node:assert/strict";
import { registerChatStartup } from "../scripts/chat-startup.mjs";
import { isHiddenChatCopy } from "../scripts/reduced-cards.mjs";

function fixture(whispers = 0) {
  const frames = [], idle = [], calls = [], hooks = new Map();
  const messages = Array.from({ length: 180 }, (_, i) => ({ id: i, visible: i < 180 - whispers }));
  const view = { requestAnimationFrame: fn => frames.push(fn), requestIdleCallback: fn => idle.push(fn), setTimeout: fn => idle.push(fn) };
  const scroll = { clientHeight: 448, scrollHeight: 640, ownerDocument: { defaultView: view }, hasAttribute: () => true };
  const log = { parentElement: scroll, isConnected: true, childElementCount: 0, querySelector: () => null };
  let cursor = messages.length;
  class Chat {
    element = { querySelector: () => log };
    async renderBatch(size) {
      calls.push(size);
      if (this.hold) await this.hold;
      const start = Math.max(0, cursor - size);
      const visible = messages.slice(start, cursor).filter(m => m.visible);
      log.childElementCount += visible.length;
      if (visible.length) log.firstElementChild = { dataset: { messageId: visible[0].id } };
      cursor = start;
    }
  }
  globalThis.CONFIG = { ui: { chat: Chat } };
  globalThis.game = { user: { isGM: true }, messages: { contents: messages, values: () => messages.values(), get: id => messages[id] } };
  globalThis.Hooks = { on: (name, fn) => hooks.set(name, fn) };
  registerChatStartup();
  const app = new Chat();
  function hook(name) { hooks.get(name)(app, {}, {}, { isFirstRender: true }); }
  hooks.get("preRenderChatLog")(app, {}, { isFirstRender: true });
  function tick(deadline) { frames.shift()(); return idle.shift()(deadline); }
  return { app, calls, hook, tick, frames, log, scroll };
}

test("private roll placeholders are skipped for players, including when no public summary exists", async () => {
  const {app,calls}=fixture();
  game.user.isGM=false;
  const roll=Object.assign(game.messages.contents.at(-1),{isRoll:true,isContentVisible:false,author:{isGM:true}});
  assert.equal(isHiddenChatCopy(roll),true);
  assert.equal(isHiddenChatCopy({...roll,isRoll:false}),false);
  assert.equal(isHiddenChatCopy({...roll,isContentVisible:true}),false);
  await app.renderBatch(100);
  assert.deepEqual(calls,[9]);
  game.user.isGM=true;
  assert.equal(isHiddenChatCopy(roll),false);
});

test("small downward steps escape the native top-of-log paging threshold", () => {
  const {scroll,hook}=fixture();
  const events=new EventTarget();
  scroll.addEventListener=events.addEventListener.bind(events);
  scroll.removeEventListener=events.removeEventListener.bind(events);
  scroll.scrollTop=500;scroll.scrollHeight=20448;
  hook("renderChatLog");
  let pages=0;
  events.addEventListener("scroll",()=>{
    if (scroll.scrollTop<200) {pages++;scroll.scrollTop=0;}
  });
  const move=y=>{scroll.scrollTop=y;events.dispatchEvent(new Event("scroll"));};
  move(0);
  for(let i=0;i<8;i++) move(scroll.scrollTop+30);
  assert.equal(scroll.scrollTop,240);
  assert.equal(pages,1);
  move(180);
  assert.equal(pages,2);
  hook("closeChatLog");
});

test("opening the log renders a screen of visible rows first, then completes only the original page", async () => {
  const { app, calls, log, scroll, hook, tick, frames } = fixture(12);
  await app.renderBatch(100);
  assert.deepEqual(calls, [20]);
  assert.equal(log.childElementCount, 8);
  hook("renderChatLog");
  assert.equal(scroll.scrollTop, scroll.scrollHeight);
  assert.deepEqual(calls, [20]);
  while (frames.length) await tick();
  assert.equal(calls.reduce((sum, n) => sum + n), 100);
  assert.equal(log.childElementCount, 88);
  await app.renderBatch(30);
  assert.equal(calls.at(-1), 30);
});

test("manual paging waits for an in-flight prepend and replaces the remaining prefetch", async () => {
  const { app, calls, hook, tick, frames } = fixture();
  await app.renderBatch(100);
  hook("renderChatLog");
  let release;
  app.hold = new Promise(resolve => { release = resolve; });
  const current = tick();
  const manual = app.renderBatch(100);
  const repeated = app.renderBatch(100);
  assert.deepEqual(calls, [8, 8]);
  release();
  await Promise.all([current, manual, repeated]);
  assert.deepEqual(calls, [8, 8, 100]);
  assert.equal(frames.length, 0);
});

test("upward paging shares one native cursor and stops subsequent slices when the view closes", async () => {
  for (const close of [false, true]) {
    const { app, log, scroll, hook, calls } = fixture();
    await app.renderBatch(5);
    hook("renderChatLog");
    scroll.scrollTop = 0;
    scroll.ownerDocument.defaultView.setTimeout = fn => setTimeout(fn, 0);
    let release;
    app.hold = new Promise(done => { release = done; });
    const first = app.renderBatch(31), overlapping = app.renderBatch(31);
    if (close) hook("closeChatLog");
    release();
    await Promise.all([first, overlapping]);
    assert.equal(calls.slice(1).reduce((sum, n) => sum + n, 0), close ? 6 : 31);
    assert.equal(log.childElementCount, close ? 11 : 36);
    assert.ok(calls.every(size => size <= 8));
  }
});

test("blind placeholders and GM duplicate summaries do not displace visible rolls on the first screen", async () => {
  const { app, calls } = fixture();
  const messages = game.messages.contents;
  messages[0].isContentVisible = true;
  Object.assign(messages.at(-1), { isContentVisible: false, flags: { "khuzoe-hud": { reducedId: "copy" } } });
  Object.assign(messages.at(-2), { author: { isGM: true }, isContentVisible: true,
    flags: { "khuzoe-hud": { reduced: {}, reducedFrom: 0 } } });
  await app.renderBatch(100);
  assert.deepEqual(calls, [10]);
});

test("upward paging stops slicing at the oldest row and consumes any leading whispers in one native call", async () => {
  for (const hidden of [0, 4]) {
    const { app, calls, log, scroll, hook } = fixture();
    for (let i = 0; i < hidden; i++) game.messages.contents[i].visible = false;
    // Initial render before the managed chat log opens; only seven documents remain.
    hook("closeChatLog");
    await app.renderBatch(173);
    hook("renderChatLog");
    scroll.scrollTop = 0;
    scroll.ownerDocument.defaultView.setTimeout = fn => setTimeout(fn, 0);
    await app.renderBatch(100);
    assert.equal(log.firstElementChild.dataset.messageId, hidden);
    assert.equal(log.childElementCount, 180 - hidden);
    assert.equal(calls.length, 3);
    assert.equal(calls[1], 6);
    if (hidden) assert.equal(calls[2], 94);
    else assert.ok(calls[2] <= 8);
  }
});

test("an exhausted idle deadline renders just one older document without losing the rest of the opening page", async () => {
  const { app, calls, hook, frames, tick } = fixture();
  await app.renderBatch(40);
  hook("renderChatLog");
  await tick({ timeRemaining: () => 0 });
  assert.deepEqual(calls, [8, 1]);
  while (frames.length) await tick();
  assert.equal(calls.reduce((sum, size) => sum + size), 40);
});

test("a short page, a reader leaving the bottom, and a closed view do no extra background work", async () => {
  const small = fixture();
  await small.app.renderBatch(5);
  small.hook("renderChatLog");
  assert.equal(small.frames.length, 0);
  for (const close of [false, true]) {
    const { app, calls, hook, frames, scroll, tick } = fixture();
    await app.renderBatch(100);
    hook("renderChatLog");
    if (close) {
      hook("closeChatLog");
      frames.shift()();
    } else {
      scroll.hasAttribute = () => false;
      await tick();
    }
    assert.deepEqual(calls, [8]);
    assert.equal(frames.length, 0);
  }
});
