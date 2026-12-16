import test from "node:test";
import assert from "node:assert/strict";
import { ClockWidget } from "../scripts/clock-widget.mjs";

function fixture(collapsed = false) {
  const advances = [], saves = [], errors = [];
  const controller = { isGM: true, linked: true, writable: true, context: { localPullWrites: true }, binding: {}, async advance(amount, unit) { advances.push({ amount, unit }); } };
  const widget = new ClockWidget(controller, {
    open() {}, collapsed, saveCollapsed: value => saves.push(value), report: error => errors.push(error), document: {}
  });
  widget.update = () => {};
  widget.root = { remove() {} };
  widget.content = {};
  widget.date = {};
  widget.indicator = {};
  widget.fold = { setAttribute(key, value) { this[key] = value; } };
  return { widget, controller, advances, saves, errors };
}

test("all four shortcuts use the existing native calendar command, including negative steps", async () => {
  const f = fixture();
  for (let i = 0; i < 4; i++) await f.widget.advance(i);
  assert.deepEqual(f.advances, [{ amount: -1, unit: "hour" }, { amount: -15, unit: "minute" }, { amount: 15, unit: "minute" }, { amount: 1, unit: "hour" }]);
});

test("custom minutes accept signed integers and reject malformed changes", async () => {
  const f = fixture();
  for (const text of ["+3", "+8", "-12", " −5 ", "42"]) assert.ok(await f.widget.advanceMinutes(text));
  for (const text of ["", "0", "+", "2.5", "1e2", "3h", "--9", "999999999999999999"]) {
    assert.equal(await f.widget.advanceMinutes(text), false);
  }
  assert.deepEqual(f.advances, [3, 8, -12, -5, 42].map(amount => ({amount, unit: "minute"})));
});

test("widget shortcuts follow the configured calendar steps", async () => {
  const f = fixture();
  f.controller.definition = { timeSystem: { quickSteps: [{ amount: -2, unit: "hour" }, { amount: 1, unit: "day" }] } };
  await f.widget.advance(0); await f.widget.advance(1); await f.widget.advance(2);
  assert.deepEqual(f.advances, [{ amount: -2, unit: "hour" }, { amount: 1, unit: "day" }]);
});

test("readers, unlinked clocks, pull-disabled accounts and unresolved writes cannot advance", async () => {
  for (const override of [{ isGM: false }, { linked: false }, { writable: false }, { context: { localPullWrites: false } }, { conflict: "Conflict" }, { binding: { pending: {} } }, { binding: { incoming: {} } }, { busy: true }]) {
    const f = fixture(); Object.assign(f.controller, override);
    await f.widget.advance(2); await f.widget.advanceMinutes("-12"); assert.equal(f.advances.length, 0);
  }
});

test("repeated clicks during a save do not queue unintended time steps", async () => {
  const f = fixture(); let release;
  f.controller.advance = async (...args) => { f.advances.push(args); await new Promise(resolve => { release = resolve; }); };
  const first = f.widget.advance(2);
  await f.widget.advance(2); await f.widget.advance(3);
  assert.equal(f.advances.length, 1);
  release(); await first; assert.equal(f.widget.advancing, false);
});

test("failed commands restore controls and expose the error", async () => {
  const f = fixture(); f.controller.advance = async () => { throw new Error("Permission changed"); };
  await f.widget.advance(2);
  assert.equal(f.errors[0].message, "Permission changed"); assert.equal(f.widget.advancing, false);
});

test("a minimized clock restores independently and keeps the campaign time untouched", async () => {
  const { widget, saves, advances } = fixture(true);
  widget.renderFold();
  assert.equal(widget.content.hidden, true);
  assert.equal(widget.date.hidden, true);
  assert.equal(widget.fold["aria-expanded"], "false");
  assert.equal(widget.indicator.textContent, "+");
  assert.deepEqual(saves, []);
  widget.toggleCollapsed();
  assert.equal(widget.content.hidden, false);
  assert.equal(widget.date.hidden, false);
  assert.equal(widget.fold["aria-expanded"], "true");
  assert.equal(widget.indicator.textContent, "−");
  widget.toggleCollapsed();
  await widget.saveQueue;
  assert.deepEqual(saves, [false, true]);
  assert.deepEqual(advances, []);
});

function column(slots) {
  return {
    slots, moves: 0,
    querySelector(selector) { return slots[selector] ?? null; },
    insertBefore(root, before) {
      this.moves++;
      root.parentElement = this;
      root.nextElementSibling = before;
    }
  };
}

test("the clock stays above settings or native controls when scenes and users mount at the top", () => {
  const { widget } = fixture();
  const party = {}, controls = {}, players = {};
  const cameras = column({ ":scope > .user-controls": controls });
  const left = column({ ":scope > #players": players });
  let active = cameras;
  widget.document = { querySelector: () => active, getElementById: () => left };
  widget.dock();
  assert.equal(widget.root.nextElementSibling, controls);
  cameras.slots[":scope > #khuzoe-token-stats-party"] = party;
  widget.dock();
  widget.dock();
  assert.equal(cameras.moves, 1);
  assert.equal(widget.root.nextElementSibling, controls);
  cameras.slots[":scope > #khuzoe-token-stats-users"] = {};
  widget.dock();
  assert.equal(widget.root.nextElementSibling, controls);
  const settings = {};
  cameras.slots[":scope > #khuzoe-token-stats-settings"] = settings;
  widget.dock();
  widget.dock();
  assert.equal(widget.root.nextElementSibling, settings);
  assert.equal(cameras.moves, 2);
  const scenes = {};
  cameras.slots[":scope > #khuzoe-token-stats-scenes"] = scenes;
  widget.dock();
  widget.dock();
  assert.equal(widget.root.nextElementSibling, settings);
  assert.equal(cameras.moves, 2);
  delete cameras.slots[":scope > #khuzoe-token-stats-scenes"];
  widget.dock();
  assert.equal(widget.root.nextElementSibling, settings);
  assert.equal(cameras.moves, 2);
  delete cameras.slots[":scope > #khuzoe-token-stats-settings"];
  widget.dock();
  assert.equal(widget.root.nextElementSibling, controls);
  active = null;
  widget.dock();
  assert.equal(widget.root.parentElement, left);
  assert.equal(widget.root.nextElementSibling, players);
  left.slots[":scope > #khuzoe-token-stats-party"] = party;
  widget.dock();
  assert.equal(widget.root.nextElementSibling, players);
  widget.destroy();
  widget.dock();
  assert.equal(left.moves, 1);
});

test("a failed preference write does not block the next toggle", async () => {
  const { widget, saves, errors } = fixture();
  widget.saveCollapsed = async value => {
    if (value) throw new Error("Read-only client");
    saves.push(value);
  };
  widget.toggleCollapsed();
  widget.toggleCollapsed();
  await widget.saveQueue;
  assert.equal(errors[0].message, "Read-only client");
  assert.deepEqual(saves, [false]);
  assert.equal(widget.content.hidden, false);
});
