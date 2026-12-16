import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { MODULE_ID, clockSeconds, secondsClock, units, calendarConfig, eventsForDate, formatDate, formatTime } from "../scripts/calendar-math.mjs";
import { createCalendarClass, NativeCalendarBridge } from "../scripts/native-calendar.mjs";
import { CalendarController, POLL_MS, CLOCK_BATCH_MS } from "../scripts/controller.mjs";
import { renderCalendar, renderEventEditor } from "../scripts/view.mjs";
import { adaptSmallTime } from "../scripts/smalltime-compat.mjs";

const def = { revision: 1, name: "Mondo lungo", epochName: "ER", firstWeekdayIndex: 2,
  months: [{ id: "a", name: "Alba", days: 4 }, { id: "b", name: "Bruma", days: 3 }],
  weekdays: ["Uno", "Due", "Tre"].map(name => ({ name, short: name })), timeSystem: { hoursPerDay: 40, minutesPerHour: 60, quickSteps: [{ unit: "hour", amount: 1 }] } };
const initialClock = { revision: 1, date: { year: 124, monthId: "b", day: 3 }, time: { hour: 39, minute: 59, second: 57 } };

// Exercise the installed v14 calendar implementation without booting Foundry or
// loading any world. Only its data-model constructor/imports are replaced.
const corePath = new URL("../../../../App/resources/app/client/data/calendar.mjs", import.meta.url);
const source = (await readFile(corePath, "utf8"))
  .replace(/^import .*;\r?\n/gm, "")
  .replace("export default class CalendarData extends DataModel", "export default class CalendarData extends DataModel");
const prelude = `const iterateEntries=Object.entries; class DataModel { constructor(data) { Object.assign(this, structuredClone(data)); this.days.daysPerLeapYear=this.days.daysPerYear; } }\n`;
const { default: CoreCalendar } = await import("data:text/javascript;base64," + Buffer.from(prelude + source).toString("base64"));

test("custom 40-hour days, negative years and second rollovers round-trip", () => {
  const start = clockSeconds(def, initialClock);
  assert.deepEqual(secondsClock(def, start + 6), { date: { year: 125, monthId: "a", day: 1 }, time: { hour: 0, minute: 0, second: 3 } });
  for (let time = -units(def).year * 3; time < units(def).year * 3; time += 13771) assert.equal(clockSeconds(def, secondsClock(def, time)), time);
  assert.throws(() => clockSeconds(def, { date: initialClock.date, time: { hour: 40, minute: 0 } }));
});
test("all-day and midnight-ending events have correct overlap", () => {
  const date = { year: 1, monthId: "a", day: 2 };
  const entries = [
    { id: "all", title: "All day", allDay: true, start: { date, time: { hour: 23 } } },
    { id: "previous", title: "Ends at midnight", allDay: false, start: { date: { ...date, day: 1 }, time: { hour: 39 } }, end: { date, time: { hour: 0 } } },
    { id: "instant", title: "Midnight", allDay: false, start: { date, time: { hour: 0 } } }
  ];
  assert.deepEqual(eventsForDate(entries, def, date).map(e => e.id), ["all", "instant"]);
  assert.equal(eventsForDate(entries, def, { ...date, day: 3 }).length, 0);
});
test("native epoch mapping keeps absolute dates and duration calculations separate", () => {
  globalThis.game = { time: { worldTime: 700 } };
  const offset = clockSeconds(def, initialClock) - 700;
  const Native = createCalendarClass(CoreCalendar, offset), calendar = new Native(calendarConfig(def));
  const current = calendar.timeToComponents(700);
  assert.equal(current.year, 124); assert.equal(current.month, 1); assert.equal(current.dayOfMonth, 2);
  assert.equal(calendar.componentsToTime(current), 700);
  assert.equal(calendar.elapsedSeconds({ day: 1 }), 144000);
  assert.equal(calendar.componentsToUnit({ day: 1 }, "hour"), 40);
  assert.equal(calendar.componentsToUnit({ second: 0.5 }, "second"), 0.5);
  assert.equal(calendar.componentsToTime(calendar.add(current, { second: 6 })), 706);
  assert.equal(calendar.difference(706, 700).second, 6);
  assert.equal(calendar.difference(706, 700).year, 0);
  assert.equal(calendar.componentsToTime(calendar.difference(706, 700)), 6);
  assert.equal(calendar.componentsToTime({ hour: 1, minute: 2, second: 3 }), 3723);
  assert.equal(calendar.componentsToTime({ year: 1, day: 2 }), 1296000);
  const negative = createCalendarClass(CoreCalendar, -1);
  assert.ok(new negative(calendarConfig(def)).timeToComponents(0).dayOfWeek >= 0);
});

test("native effect durations do not inherit the campaign epoch, even during combat", async () => {
  const core = await readFile(new URL("../../../../App/resources/app/public/scripts/foundry.mjs", import.meta.url), "utf8");
  const block = core.slice(core.indexOf("  _prepareTimeBasedDuration(duration, context) {"), core.indexOf("  _prepareCombatBasedDuration(duration, context) {"));
  const method = block.slice(0, block.lastIndexOf("\n  }") + 4);
  const Effect = new Function("iterateEntries", `return class { ${method} };`)(Object.entries);
  for (const offset of [0, clockSeconds(def, initialClock) - 700, -900000]) {
    globalThis.game = { time: { worldTime: 700 }, combat: { started: true } };
    globalThis.foundry = { data: { CalendarData: CoreCalendar } };
    game.time.calendar = new (createCalendarClass(CoreCalendar, offset))(calendarConfig(def));
    game.time.calendar.format = () => "duration label"; // Only rendering/localization is stubbed.
    const effect = new Effect(); effect.start = { time: 700 };
    for (const [unit, seconds] of [['seconds', 1], ['minutes', 60], ['hours', 3600], ['days', 144000], ['months', 576000], ['years', 1008000]]) {
      game.time.worldTime = 700;
      const duration = effect._prepareTimeBasedDuration({ value: 1, units: unit });
      assert.equal(duration.seconds, seconds, `${unit}, epoch ${offset}`);
      assert.equal(duration.secondsRemaining, seconds);
      game.time.worldTime = 706;
      const nextTurn = effect._prepareTimeBasedDuration({ value: 1, units: unit });
      assert.equal(nextTurn.secondsRemaining, seconds - 6);
      if (seconds > 6) assert.equal(nextTurn.expired, false);
    }
  }
});

class FakeTimers {
  now = 0; next = 0; jobs = new Map();
  setTimeout(fn, delay) { const id = ++this.next; this.jobs.set(id, { fn, at: this.now + delay }); return id; }
  clearTimeout(id) { this.jobs.delete(id); }
  setInterval(fn, delay) { const id = this.setTimeout(fn, delay); this.jobs.get(id).interval = delay; return id; }
  clearInterval(id) { this.clearTimeout(id); }
  async advance(ms) {
    const until = this.now + ms;
    let steps = 0;
    for (;;) {
      const entry = [...this.jobs].filter(([, job]) => job.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!entry) break;
      assert.ok(++steps < 1000, "timers must not spin without a delay");
      const [id, job] = entry; this.now = job.at;
      if (job.interval) job.at += job.interval; else this.jobs.delete(id);
      await job.fn();
    }
    this.now = until;
  }
}

function fixture() {
  let binding = { enabled: false }, realtime = { running: false, speed: 1 }, showClock = false;
  let remote = { ok: true, campaignId: "test", source: "kv", version: 1, capabilities: { seconds: true, coordinatedWrites: true, idempotency: true },
    permissions: { canEdit: true, canCreateNote: true }, calendar: { definition: structuredClone(def), clock: structuredClone(initialClock), events: [] } };
  const receipts = new Map(), writes = [], timeWrites = [], reads = [], hints = [];
  const timers = new FakeTimers();
  const context = { campaignId: "test", authenticated: true, localPullWrites: true, remoteWrites: true, identityVersion: 1 };
  let failAfterSave = false, offline = false, readGate;
  let controller;
  globalThis.Hooks = { callAll() {} };
  globalThis.CONFIG = { time: { worldCalendarConfig: calendarConfig(def), worldCalendarClass: CoreCalendar, formatters: {} } };
  const gm = { id: "gm", isGM: true, active: true };
  globalThis.game = { ready: true, user: gm, users: Object.assign(new Map([["gm", gm]]), { activeGM: gm }),
    modules: new Map(), socket: { emit: (...args) => hints.push(args) }, settings: { get: (_scope, key) => structuredClone(key === "realtime" ? realtime : key === "showClock" ? showClock : binding), set: async (_scope, key, value) => { if (key === "realtime") realtime = structuredClone(value); else { assert.equal(key, "binding"); binding = structuredClone(value); } return value; } },
    time: { worldTime: 700, async sync() { return this; }, initializeCalendar() { this.calendar = new CONFIG.time.worldCalendarClass(CONFIG.time.worldCalendarConfig); },
      async set(value, options) { const old = this.worldTime; this.worldTime = typeof value === "number" ? value : this.calendar.componentsToTime(value); timeWrites.push({ value: this.worldTime, options }); controller?.onWorldTime(this.worldTime, this.worldTime - old, options); },
      async advance(delta, options) { return this.set(this.worldTime + (typeof delta === "number" ? delta : this.calendar.componentsToTime(delta)), options); } } };
  game.time.initializeCalendar();
  game.modules.set("cripta-wiki-sync", { api: { calendar: { getContext: () => context, request: async (path = "", body) => {
    if (!path) {
      reads.push(timers.now);
      if (offline) throw new Error("Offline");
      const identity = context.identityVersion;
      const result = structuredClone(remote);
      if (readGate) { const gate = readGate; readGate = null; await gate; }
      if (identity !== context.identityVersion) throw new Error("Account changed during request");
      return result;
    }
    writes.push({ path, body: structuredClone(body) });
    if (path === "events/upsert") { remote.calendar.events.push(structuredClone(body.event)); remote.version++; return structuredClone(remote); }
    assert.equal(path, "clock");
    if (receipts.has(body.operationId)) return { ...structuredClone(remote), replayed: true };
    if (body.expectedRevision !== remote.calendar.clock.revision) throw Object.assign(new Error("Conflict"), { status: 409 });
    remote.calendar.clock = { ...structuredClone(body.clock), revision: remote.calendar.clock.revision + 1 };
    remote.version++; receipts.set(body.operationId, true);
    if (failAfterSave) { failAfterSave = false; throw new Error("Connection lost after commit"); }
    return structuredClone(remote);
  } } } });
  controller = new CalendarController(timers, () => timers.now);
  return { controller, context, writes, timeWrites, remote, reads, hints, timers, get binding() { return binding; }, get realtime() { return realtime; }, showClock: value => { showClock = value; }, offline: value => { offline = value; }, gateRead: promise => { readGate = promise; }, loseResponse: () => { failAfterSave = true; }, moveRemote: (delta) => { remote.calendar.clock = { ...secondsClock(def, clockSeconds(def, remote.calendar.clock) + delta), revision: remote.calendar.clock.revision + 1 }; remote.version++; } };
}

test("first link and provider restore never write core time or effects", async () => {
  const f = fixture(); await f.controller.link();
  assert.equal(f.timeWrites.length, 0); assert.equal(f.writes.length, 0);
  assert.equal(game.time.calendar.timeToComponents(700).year, 124);
  await game.time.advance({ second: 6 });
  assert.equal(game.time.worldTime, 706);
  await f.controller.unlink();
  assert.equal(game.time.worldTime, 706); assert.equal(CONFIG.time.worldCalendarClass, CoreCalendar);
});

test("setting partial absolute dates and restoring native setters remain independent of durations", async () => {
  const f = fixture(), originalSet = game.time.set, originalAdvance = game.time.advance;
  await f.controller.link();
  const components = game.time.calendar.timeToComponents(700);
  const { year, day, hour, minute, second } = components;
  await game.time.set({ year, day, hour, minute, second }, { test: true });
  assert.equal(game.time.worldTime, 700);
  assert.deepEqual(f.timeWrites.at(-1).options, { test: true });
  await game.time.advance({ minute: 1 });
  assert.equal(game.time.worldTime, 760);
  await game.time.set({ ...components, second: components.second + 6 });
  assert.equal(game.time.worldTime, 706);
  await f.controller.unlink();
  assert.equal(game.time.set, originalSet);
  assert.equal(game.time.advance, originalAdvance);
});
test("native rounds publish once and remote steps advance native time once", async () => {
  const f = fixture(); await f.controller.link();
  await game.time.advance(6); await f.controller.refresh();
  assert.equal(f.writes.length, 1); assert.equal(f.remote.calendar.clock.time.second, 3);
  await f.controller.refresh(); assert.equal(f.writes.length, 1);
  f.moveRemote(3600); await f.controller.refresh();
  assert.equal(game.time.worldTime, 4306); assert.equal(f.writes.length, 1);
  await f.controller.refresh(); assert.equal(game.time.worldTime, 4306);
});
test("lost POST response retries same id without duplicating elapsed time", async () => {
  const f = fixture(); await f.controller.link();
  await game.time.advance(6); f.loseResponse(); await f.controller.refresh();
  assert.ok(f.binding.pending); const id = f.binding.pending.body.operationId;
  await game.time.advance(6); await f.controller.refresh();
  assert.equal(f.writes[1].body.operationId, id);
  assert.equal(f.binding.pending, null); assert.equal(game.time.worldTime, 712);
  assert.equal(clockSeconds(def, f.remote.calendar.clock), clockSeconds(def, initialClock) + 12);
});
test("simultaneous changes pause; wiki correction preserves elapsed effect time", async () => {
  const f = fixture(); await f.controller.link();
  await game.time.advance(6); f.moveRemote(60); await f.controller.refresh();
  assert.ok(f.controller.conflict); assert.equal(f.writes.length, 0); assert.equal(game.time.worldTime, 706);
  await f.controller.resolve("wiki"); assert.equal(f.controller.conflict, ""); assert.equal(game.time.worldTime, 706);
  assert.equal(clockSeconds(def, f.controller.clock), clockSeconds(def, f.remote.calendar.clock));
});
test("keep Foundry publishes even when its clock equals the previous acknowledgement", async () => {
  const f = fixture(); await f.controller.link();
  f.moveRemote(60); f.controller.conflict = "test";
  await f.controller.resolve("foundry"); await f.controller.refresh();
  assert.equal(game.time.worldTime, 700); assert.equal(clockSeconds(def, f.remote.calendar.clock), clockSeconds(def, initialClock));
});
test("non-leader and wiki readers cannot coordinate writes", async () => {
  const f = fixture(); await f.controller.link();
  game.user = { id: "other", isGM: true };
  await game.time.advance(6); await f.controller.refresh(); assert.equal(f.writes.length, 0);
  game.user = game.users.get("gm"); f.remote.permissions.canEdit = false;
  await f.controller.refresh(); assert.equal(f.writes.length, 0);
  await assert.rejects(f.controller.advance(1, "hour"), /account wiki/);
});
test("changing calendar structure with unsent time stops instead of overwriting", async () => {
  const f = fixture(); await f.controller.link();
  await game.time.advance(6); f.remote.calendar.definition.months[0].days = 5;
  await f.controller.refresh(); assert.ok(f.controller.conflict); assert.equal(f.writes.length, 0);
});
test("older backend blocks native link, while public calendar remains readable", async () => {
  const f = fixture(); f.remote.capabilities = {};
  await f.controller.refresh(); assert.ok(f.controller.data);
  await assert.rejects(f.controller.link(), /Worker/); assert.equal(f.binding.enabled, false);
});
test("event titles/descriptions are escaped, and all-day editor renders", async () => {
  const f = fixture(); await f.controller.refresh();
  const entry = { id: "x", title: '<img src=x onerror="alert(1)">', description: "<script>bad()</script>", canEdit: true, revision: 1, kind: "note", visibility: "owner", allDay: true, start: { date: initialClock.date, time: null }, tags: [] };
  f.controller.data.calendar.events.push(entry);
  const html = renderCalendar(f.controller, { year: initialClock.date.year, monthId: "b", selected: initialClock.date });
  assert.ok(!html.includes("<img")); assert.match(html, /&lt;img/);
  assert.ok(!renderEventEditor(f.controller, entry).includes("<script>"));
});

test("one GM polls once every 15 minutes; players do not poll even with their calendar open", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  f.reads.length = 0;
  await f.timers.advance(4 * 60 * 60 * 1000);
  assert.equal(f.reads.length, 16); assert.equal(f.writes.length, 0);
  game.user = { id: "player", isGM: false, active: true }; game.users.set("player", game.user);
  f.controller.isOpen = () => true;
  f.reads.length = 0;
  await f.timers.advance(4 * 60 * 60 * 1000);
  assert.equal(f.reads.length, 0);
  f.controller.stop();
  const player = new CalendarController(f.timers, () => f.timers.now);
  await player.start(); assert.equal(f.reads.length, 0, "closed player window has no startup GET"); player.stop();
});

test("continuous native ticks batch every 15 minutes without losing second precision", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  for (let i = 0; i < 2 * CLOCK_BATCH_MS / 1000; i++) {
    await game.time.advance(6);
    await f.timers.advance(1000);
    if (i < CLOCK_BATCH_MS / 1000 - 1) assert.equal(f.writes.length, 0);
  }
  assert.equal(f.writes.length, 2);
  assert.equal(clockSeconds(def, f.remote.calendar.clock), clockSeconds(def, initialClock) + 6 * 2 * CLOCK_BATCH_MS / 1000);
  await f.timers.advance(5 * 60000);
  assert.equal(f.writes.length, 2, "idle time does not produce new writes");
  f.controller.stop();
});

test("poll intervals account for request latency without skipping the next interval", async () => {
  const f = fixture(); await f.controller.link();
  await f.timers.advance(POLL_MS);
  let release;
  f.gateRead(new Promise(resolve => { release = resolve; }));
  const reading = f.controller.poll();
  await Promise.resolve(); await Promise.resolve();
  await f.timers.advance(200); release(); await reading;
  await f.timers.advance(POLL_MS - 200); await f.controller.poll();
  assert.deepEqual(f.reads, [0, POLL_MS, POLL_MS * 2]);
});

test("explicit clock commands and personal notes save immediately, with content-free hints", async () => {
  const f = fixture(); await f.controller.link();
  await f.controller.advance(1, "hour");
  assert.equal(f.writes.length, 1); assert.equal(f.timers.now, 0);
  const event = { id: "private", title: "Secret", visibility: "owner", description: "Hidden" };
  await f.controller.saveEvent(event);
  assert.equal(f.writes.length, 2);
  assert.deepEqual(f.hints[0], ["module.khuzoe-calendar", { type: "changed", campaignId: "test", senderId: "gm" }]);
  await f.timers.advance(60000); assert.equal(f.writes.length, 2);
});

test("secondary GM clock commands tell the leader to flush immediately", async () => {
  const f = fixture(); await f.controller.link();
  // This hook is what all clients receive after another GM's native time update.
  await game.time.advance(6, { khuzoeCalendarImmediate: true });
  await f.timers.advance(0);
  assert.equal(f.writes.length, 1);
});

test("closed windows ignore hint traffic; open windows coalesce it without losing an in-flight update", async () => {
  const f = fixture(); await f.controller.link();
  game.users.set("player", { id: "player", active: true });
  const hint = { type: "changed", campaignId: "test", senderId: "player" };
  f.controller.isOpen = () => false;
  for (let i = 0; i < 10; i++) f.controller.onRemoteChanged(hint);
  await f.timers.advance(60000); assert.equal(f.reads.length, 1);
  f.controller.isOpen = () => true;
  for (let i = 0; i < 10; i++) f.controller.onRemoteChanged(hint);
  await f.timers.advance(0); assert.equal(f.reads.length, 2);
  let release;
  f.gateRead(new Promise(resolve => { release = resolve; }));
  const refreshing = f.controller.refresh({ flushClock: false });
  await Promise.resolve(); await Promise.resolve();
  f.remote.calendar.events.push({ id: "later", title: "A later event" });
  f.controller.onRemoteChanged(hint);
  release(); await refreshing;
  assert.equal(f.controller.data.calendar.events.length, 0, "in-flight response was captured before the new event");
  await f.timers.advance(5000);
  assert.equal(f.controller.data.calendar.events.length, 1);
  assert.equal(f.reads.length, 4);
});

test("offline retries back off and preserve pending native progress", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  f.reads.length = 0; f.offline(true);
  await game.time.advance(6);
  await f.timers.advance(CLOCK_BATCH_MS - 1000); assert.equal(f.reads.length, 0);
  await f.timers.advance(271 * 1000);
  assert.deepEqual(f.reads, [CLOCK_BATCH_MS, CLOCK_BATCH_MS + 60000, CLOCK_BATCH_MS + 180000]);
  assert.equal(f.writes.length, 0);
  f.offline(false);
  await f.controller.refresh();
  assert.equal(f.writes.length, 1);
  assert.equal(clockSeconds(def, f.remote.calendar.clock), clockSeconds(def, initialClock) + 6);
  f.controller.stop();
});

test("permission loss and ordinary user updates cannot trigger polling storms", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  f.remote.permissions.canEdit = false;
  await game.time.advance(6);
  await f.timers.advance(CLOCK_BATCH_MS);
  const reads = f.reads.length;
  for (let i = 0; i < 20; i++) f.controller.onUsersChanged();
  await f.timers.advance(30000);
  assert.equal(f.reads.length, reads);
  assert.equal(f.writes.length, 0); f.controller.stop();
});

test("a player retries a failed change notification without enabling polling", async () => {
  const f = fixture(); await f.controller.link();
  game.user = { id: "player", active: true, isGM: false }; game.users.set("player", game.user);
  f.controller.isOpen = () => true;
  f.offline(true);
  f.controller.onRemoteChanged({ type: "changed", campaignId: "test", senderId: "gm" });
  await f.timers.advance(5000);
  assert.equal(f.controller.hintPending, true); assert.equal(f.reads.length, 2);
  f.offline(false); f.remote.calendar.events.push({ id: "reconnected" });
  await f.timers.advance(60000);
  assert.equal(f.controller.data.calendar.events[0].id, "reconnected");
  assert.equal(f.controller.hintPending, false); assert.equal(f.reads.length, 3);
  await f.timers.advance(600000); assert.equal(f.reads.length, 3);
});

test("changing account during a read discards the old response and loads the new one", async () => {
  const f = fixture();
  game.user = { id: "player", active: true, isGM: false }; game.users.set("player", game.user);
  f.controller.isOpen = () => true;
  let release;
  f.gateRead(new Promise(resolve => { release = resolve; }));
  const old = f.controller.refresh({ flushClock: false });
  await Promise.resolve(); await Promise.resolve();
  f.context.identityVersion++;
  f.remote.permissions.canEdit = false;
  const next = f.controller.onContextChanged();
  release(); await old; await next;
  assert.equal(f.reads.length, 2); assert.equal(f.controller.data.permissions.canEdit, false);
  assert.equal(f.controller.error, "");
});

test("a replacement GM can read the calendar while a previous GM's write is unresolved", async () => {
  const f = fixture(); await f.controller.link();
  await game.time.advance(6); f.loseResponse(); await f.controller.refresh();
  assert.ok(f.binding.pending);
  game.users.get("gm").active = false;
  game.user = { id: "replacement", active: true, isGM: true }; game.users.set("replacement", game.user); game.users.activeGM = game.user;
  const replacement = new CalendarController(f.timers, () => f.timers.now);
  await replacement.start();
  assert.ok(replacement.conflict); assert.ok(replacement.data);
  assert.equal(f.writes.length, 1, "a new GM does not silently claim an uncertain write");
  replacement.stop(); f.controller.stop();
});

test("opening from module settings or reopening the window loads once, even for a player", async () => {
  const f = fixture();
  game.user = { id: "player", active: true, isGM: false }; game.users.set("player", game.user);
  // Minimal application lifecycle; controller, view and all opening paths are real.
  class Application {
    rendered = false;
    async _onFirstRender() {}
    async render() { const first = !this.rendered; this.rendered = true; if (first) await this._onFirstRender({}, { isFirstRender: true }); return this; }
  }
  globalThis.foundry = { applications: { api: { ApplicationV2: Application, HandlebarsApplicationMixin: Base => Base } } };
  const apps = await import("../scripts/apps.mjs");
  apps.configureApps(f.controller);
  await f.controller.start(); assert.equal(f.reads.length, 0);
  const window = new apps.CalendarWindow();
  await window.render(); await f.controller.refreshing;
  assert.equal(f.reads.length, 1);
  await window.render(); assert.equal(f.reads.length, 1, "ordinary redraws do not read again");
  window.rendered = false;
  apps.openCalendar();
  for (let i = 0; i < 8; i++) await Promise.resolve();
  await f.controller.refreshing;
  assert.equal(f.reads.length, 2);
  f.controller.stop();
});

test("automatic clock advances native seconds, changes speed and batches wiki writes", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  await f.controller.controlRealtime({ running: true });
  await f.timers.advance(60000);
  assert.equal(game.time.worldTime, 760);
  assert.equal(f.writes.length, 0, "automatic time is not sent during the first minute");
  await f.controller.controlRealtime({ speed: 10 });
  await f.timers.advance(3000); assert.equal(game.time.worldTime, 790);
  await f.controller.controlRealtime({ running: false });
  await f.timers.advance(5000); assert.equal(game.time.worldTime, 790);
  await f.controller.refresh();
  assert.equal(clockSeconds(def, f.remote.calendar.clock), clockSeconds(def, initialClock) + 90);
  f.controller.stop();
});

test("slow speed preserves fractions; pauses and combat do not add elapsed time", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  await f.controller.controlRealtime({ running: true, speed: 0.25 });
  await f.timers.advance(4000); assert.equal(game.time.worldTime, 701);
  game.paused = true;
  await f.timers.advance(10000); assert.equal(game.time.worldTime, 701);
  game.paused = false; game.combat = { started: true };
  await f.timers.advance(10000); assert.equal(game.time.worldTime, 701);
  await game.time.advance(6); assert.equal(game.time.worldTime, 707, "combat owns round advancement");
  game.combat = null;
  await f.timers.advance(4000); assert.equal(game.time.worldTime, 708);
  f.controller.stop();
});

test("sleeping tabs and slow network queues never catch up hours of automatic time", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  await f.controller.controlRealtime({ running: true, speed: 60 });
  f.timers.now += 3600000;
  await f.controller.realtime.tick(); assert.equal(game.time.worldTime, 700);
  f.timers.now += 1000; await f.controller.realtime.tick(); assert.equal(game.time.worldTime, 760);
  f.controller.busy = true;
  f.timers.now += 1000; await f.controller.realtime.tick(); assert.equal(game.time.worldTime, 760);
  f.controller.busy = false;
  f.timers.now += 1000; await f.controller.realtime.tick(); assert.equal(game.time.worldTime, 820);
  f.controller.stop();
});

test("one GM session owns automatic time; reloads, replacement GMs and account changes require restart", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  await f.controller.controlRealtime({ running: true });
  const other = { id: "other", isGM: true, active: true };
  game.users.set(other.id, other); game.user = other;
  const secondary = new CalendarController(f.timers, () => f.timers.now);
  secondary.applyBinding();
  await assert.rejects(secondary.controlRealtime({ running: true }), /coordina/);
  assert.equal(secondary.realtime.ownsTimer, false);
  game.user = game.users.get("gm");
  const reloaded = new CalendarController(f.timers, () => f.timers.now);
  await reloaded.start(); assert.equal(f.realtime.running, false);
  reloaded.stop();
  await f.controller.controlRealtime({ running: true });
  f.context.identityVersion++;
  await f.controller.onContextChanged();
  await f.timers.advance(5000); assert.equal(game.time.worldTime, 700);
  f.controller.stop();
});

test("known permission loss blocks automatic time while offline cold-start allows local GM steps", async () => {
  const f = fixture(); await f.controller.link();
  f.controller.data = null; f.offline(true);
  await f.controller.start(); assert.ok(f.controller.error);
  await f.controller.advance(1, "hour"); assert.equal(game.time.worldTime, 4300);
  assert.equal(f.writes.length, 0);
  await f.controller.controlRealtime({ running: true });
  await f.timers.advance(2000); assert.equal(game.time.worldTime, 4302);
  f.offline(false); f.remote.permissions.canEdit = false;
  await f.controller.refresh();
  await f.timers.advance(2000); assert.equal(game.time.worldTime, 4302);
  await assert.rejects(f.controller.advance(1, "hour"), /account wiki/);
  assert.equal(f.writes.length, 0); f.controller.stop();
});

test("conflicts suspend automatic time and players cannot start it", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  await f.controller.controlRealtime({ running: true });
  f.controller.conflict = "Both dates changed";
  await f.timers.advance(3000); assert.equal(game.time.worldTime, 700);
  await f.controller.controlRealtime({ running: false });
  game.user = { id: "player", isGM: false };
  await assert.rejects(f.controller.controlRealtime({ running: true }), /Solo il GM/);
  f.controller.stop();
});

test("a disconnected coordinator cannot silently resume the timer when returning", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  await f.controller.controlRealtime({ running: true });
  const gm = game.user, replacement = { id: "replacement", active: true, isGM: true };
  game.users.set(replacement.id, replacement); gm.active = false; game.users.activeGM = replacement;
  f.controller.onUsersChanged();
  await f.timers.advance(1000); assert.equal(game.time.worldTime, 700);
  gm.active = true; game.users.activeGM = gm; f.controller.onUsersChanged();
  await f.controller.refreshing;
  await f.timers.advance(1000); assert.equal(game.time.worldTime, 700);
  assert.equal(f.controller.realtime.requested, false);
  f.controller.stop();
});

test("queued event saves and archives stay bound to their original campaign and identity", async () => {
  for (const action of ["save", "archive"]) for (const change of ["campaignId", "identityVersion"]) {
    const f = fixture(); await f.controller.refresh();
    let release; f.controller.queue = new Promise(resolve => { release = resolve; });
    const operation = action === "save" ? f.controller.saveEvent({ id: "draft", title: "Private" }) : f.controller.archiveEvent({ id: "draft", revision: 1 });
    const rejected = assert.rejects(operation, /campagna o l'account/);
    f.context[change] = change === "campaignId" ? "another" : 2;
    release(); await rejected; assert.equal(f.writes.length, 0);
  }
});

test("an actual event form keeps seconds and preserves its draft after campaign switches", async () => {
  const f = fixture(); await f.controller.refresh();
  globalThis.foundry = { applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: Base => Base } } };
  const apps = await import("../scripts/apps.mjs"); apps.configureApps(f.controller);
  const entry = { id: "event", revision: 1, canEdit: true, title: "Before", description: "", tags: [], kind: "event", visibility: "dm", status: "scheduled", allDay: false,
    start: { date: initialClock.date, time: { hour: 2, minute: 3, second: 37 } }, end: { date: initialClock.date, time: { hour: 2, minute: 3, second: 42 } } };
  const editor = new apps.EventWindow({ event: entry }); let error;
  editor.showError = value => { error = value; }; editor.close = async () => {};
  const values = { title: "After", description: "", tags: "", kind: "event", visibility: "dm", status: "scheduled", allDay: false, hasEnd: true };
  for (const prefix of ["start", "end"]) Object.assign(values, { [`${prefix}Year`]: initialClock.date.year, [`${prefix}Month`]: "b", [`${prefix}Day`]: 3, [`${prefix}Hour`]: 2, [`${prefix}Minute`]: 3 });
  const form = { querySelector: () => ({ disabled: false, isConnected: true }) };
  await apps.EventWindow.submit.call(editor, null, form, { object: values });
  assert.equal(error, undefined);
  assert.equal(f.writes[0].body.event.start.time.second, 37);
  assert.equal(f.writes[0].body.event.end.time.second, 42);
  f.context.campaignId = "another";
  await apps.EventWindow.submit.call(editor, null, form, { object: values });
  assert.match(error.message, /campagna o l'account/); assert.equal(f.writes.length, 1);
});

test("D&D5e approximate formatter falls back to a valid date without seasons", async () => {
  fixture();
  const system = await readFile(new URL("../../../systems/dnd5e/dnd5e.mjs", import.meta.url), "utf8");
  const method = system.slice(system.indexOf("  static formatApproximateDate("), system.indexOf("  static formatApproximateTime("));
  // Use the installed system method, stripping only the trailing next-method docs.
  const exactMethod = method.slice(0, method.lastIndexOf("\n  }") + 4);
  const Base = new Function("CoreCalendar", `return class extends CoreCalendar { ${exactMethod} };`)(CoreCalendar);
  const Native = createCalendarClass(Base, 0), calendar = new Native(calendarConfig(def));
  CONFIG.time.formatters.approximateDate = Base.formatApproximateDate;
  for (const formatter of ["approximateDate", "formatApproximateDate", Base.formatApproximateDate]) {
    assert.equal(calendar.format(clockSeconds(def, initialClock), formatter), "3 Bruma 124");
  }
});

test("SmallTime reads the native epoch for standard days and restores original semantics on unlink", () => {
  const f = fixture();
  const standard = structuredClone(def); standard.timeSystem.hoursPerDay = 24;
  const initial = { date: { year: 124, monthId: "a", day: 1 }, time: { hour: 14, minute: 12, second: 7 } };
  const Native = createCalendarClass(CoreCalendar, clockSeconds(standard, initial) - game.time.worldTime);
  game.time.calendar = new Native(calendarConfig(standard));
  const helper = { getWorldTimeSecondsOfDay: () => 700 };
  adaptSmallTime(helper); const wrapped = helper.getWorldTimeSecondsOfDay;
  adaptSmallTime(helper); assert.equal(helper.getWorldTimeSecondsOfDay, wrapped);
  assert.equal(helper.getWorldTimeSecondsOfDay(), 14 * 3600 + 12 * 60 + 7);
  game.time.calendar = new CoreCalendar(calendarConfig(standard));
  assert.equal(helper.getWorldTimeSecondsOfDay(), 700);
  f.controller.stop();
});


test("automatic time reaches the wiki after 15 real minutes, regardless of game speed", async () => {
  const f = fixture(); await f.controller.link(); await f.controller.start();
  await f.controller.controlRealtime({ running: true, speed: 60 });
  f.reads.length = 0;
  await f.timers.advance(CLOCK_BATCH_MS - 1000);
  assert.equal(f.writes.length, 0); assert.equal(f.reads.length, 0);
  await f.timers.advance(2000);
  assert.equal(f.writes.length, 1);
  assert.equal(clockSeconds(def, f.remote.calendar.clock), clockSeconds(def, initialClock) + 901 * 60);
  await f.controller.controlRealtime({ running: false }); f.controller.stop();
});

test("a visible unlinked widget loads its date at startup for GM and player, without starting or linking", async () => {
  for (const isGM of [true, false]) {
    const f = fixture(); f.showClock(true);
    if (!isGM) { game.user = { id: "player", isGM: false, active: true }; game.users.set("player", game.user); }
    await f.controller.start();
    assert.deepEqual(f.controller.clock, initialClock);
    assert.equal(f.reads.length, 1);
    assert.equal(f.binding.enabled, false); assert.equal(f.realtime.running, false);
    assert.equal(f.writes.length, 0); assert.equal(f.timeWrites.length, 0);
    f.moveRemote(60);
    await f.timers.advance(POLL_MS - 1); assert.equal(f.reads.length, 1);
    await f.timers.advance(1); assert.equal(f.reads.length, 2);
    assert.equal(clockSeconds(def, f.controller.clock), clockSeconds(def, initialClock) + 60);
    f.controller.stop();
  }
});

test("showing the widget loads once and a campaign switch reloads it with no calendar window open", async () => {
  const f = fixture(); await f.controller.start(); assert.equal(f.reads.length, 0);
  f.showClock(true);
  await Promise.all([f.controller.ensureVisibleData(), f.controller.ensureVisibleData()]);
  assert.equal(f.reads.length, 1);
  await f.controller.ensureVisibleData(); assert.equal(f.reads.length, 1);
  f.context.campaignId = "other"; f.remote.campaignId = "other"; f.moveRemote(120);
  await f.controller.onContextChanged();
  assert.equal(f.reads.length, 2); assert.equal(f.controller.data.campaignId, "other");
  assert.equal(clockSeconds(def, f.controller.clock), clockSeconds(def, initialClock) + 120);
  assert.equal(f.timeWrites.length, 0); assert.equal(f.writes.length, 0);
  f.controller.stop();
});

test("a linked player's visible widget uses the native saved date without extra startup reads", async () => {
  const f = fixture(); await f.controller.link(); f.reads.length = 0; f.showClock(true);
  game.user = { id: "player", isGM: false, active: true }; game.users.set("player", game.user);
  const player = new CalendarController(f.timers, () => f.timers.now);
  await player.start();
  assert.deepEqual(player.clock.date, initialClock.date);
  await f.timers.advance(2 * POLL_MS); assert.equal(f.reads.length, 0);
  player.stop(); f.controller.stop();
});

test("guests can browse the world clock and public agenda, including during Wiki Sync startup", async () => {
  const f = fixture();
  await f.controller.link();
  game.user = {id:"player", active:true, isGM:false};
  f.context.authenticated = false;
  f.showClock(true);
  const player = new CalendarController(f.timers, () => f.timers.now);
  const wiki = game.modules.get("cripta-wiki-sync");
  game.modules.delete("cripta-wiki-sync");
  await player.start();
  assert.deepEqual(player.clock.date, initialClock.date);
  const view = { ...initialClock.date, selected:initialClock.date };
  assert.match(renderCalendar(player, view), /class="kc-grid"/);
  await player.refresh();
  assert.equal(player.error,"");
  wiki.api.calendar.login = () => {};
  game.modules.set("cripta-wiki-sync",wiki);
  f.remote.calendar.events = ["public","players","dm","owner"].map(visibility => ({
    id:visibility, title:"Meeting-"+visibility, canEdit:true, visibility, allDay:true, start:initialClock
  }));
  await player.refresh();
  const html = renderCalendar(player, view);
  assert.match(html,/Accedi alla wiki/);
  assert.match(html,/Meeting-public/);
  assert.doesNotMatch(html,/Meeting-(players|dm|owner)|data-action="(advance|clock|new|link|unlink)"/);
  assert.equal(player.canNote,false);
  assert.equal(player.data.calendar.events[0].canEdit,false);
  assert.equal(f.writes.length,0);
  assert.equal(f.timeWrites.length,0);
  f.context.authenticated = true;
  player.isOpen = () => true;
  await player.onContextChanged();
  assert.match(renderCalendar(player, view),/Cambia account/);
  f.context.authenticated = false;
  await player.onContextChanged();
  assert.equal(player.data.calendar.events.length,1);
  f.context.campaignId = "other-world";
  assert.equal(player.hasWorldClock,false);
  player.stop(); f.controller.stop();
});

test("an unlinked widget retries failed startup reads without redraw storms", async () => {
  const f = fixture(); f.showClock(true); f.offline(true);
  await f.controller.start();
  assert.equal(f.reads.length, 1); assert.match(f.controller.error, /Offline/);
  for (let i = 0; i < 10; i++) await f.controller.ensureVisibleData();
  assert.equal(f.reads.length, 1);
  f.offline(false); await f.timers.advance(POLL_MS);
  assert.equal(f.reads.length, 2); assert.deepEqual(f.controller.clock, initialClock);
  assert.equal(f.controller.error, ""); f.controller.stop();
});

test("manual-only mode prevents old timer state from running and preserves manual advances", async () => {
  const f = fixture(); await f.controller.link();
  await f.controller.controlRealtime({ running: true });
  f.controller.realtime.enabled = false;
  await f.controller.start();
  await f.timers.advance(10000);
  assert.equal(game.time.worldTime, 700);
  assert.equal(f.controller.realtime.requested, false);
  await assert.rejects(f.controller.controlRealtime({ running: true }), /comandi manuali/);
  await f.controller.advance(15, 'minute');
  assert.equal(game.time.worldTime, 1600);
  assert.equal(f.writes.length, 1);
  f.controller.stop();
});

test("calendar navigation only selects the displayed month and never changes world time", async () => {
  const f = fixture(); await f.controller.refresh();
  globalThis.foundry = { applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: Base => Base } } };
  const apps = await import('../scripts/apps.mjs'); apps.configureApps(f.controller);
  const app = new apps.CalendarWindow(); app.render = () => {};
  app.browse('a', 125);
  assert.deepEqual(app.view.selected, { year: 125, monthId: 'a', day: 1 });
  await app.act({ action: 'next' });
  assert.deepEqual(app.view.selected, { year: 125, monthId: 'b', day: 1 });
  await app.act({ action: 'today' });
  assert.deepEqual(app.view.selected, initialClock.date);
  assert.equal(game.time.worldTime, 700);
  assert.equal(f.writes.length, 0);
});

test("a late native sync response cannot repaint an older time over a delivered GM advance", async () => {
  const f = fixture();
  let release, reads = 0, serverTime = game.time.worldTime;
  const delayed = new Promise(resolve => { release = resolve; });
  const nativeSync = game.time.sync = async function() {
    const sample = serverTime;
    if (++reads === 1) await delayed;
    this.worldTime = sample;
    return this;
  };
  await f.controller.link();
  const repainted = [];
  Hooks.callAll = (name, time) => { if (name === `${MODULE_ID}.clockSynchronized`) repainted.push(time); };
  const pending = game.time.sync();
  await game.time.advance(120);
  serverTime = game.time.worldTime;
  release(); await pending;
  assert.equal(reads, 2);
  assert.equal(game.time.worldTime, serverTime);
  assert.deepEqual(repainted, []);
  await f.controller.unlink();
  assert.equal(game.time.sync, nativeSync);
});

test("the player's widget and SmallTime recover a missed midnight update from Foundry's native sync", async t => {
  const gm = fixture();
  gm.remote.calendar.definition.timeSystem.hoursPerDay = 24;
  gm.remote.calendar.clock.time.hour = 23;
  const before = 44_382_953_196;
  game.time.worldTime = before;
  await gm.controller.link();
  const binding = gm.binding, yesterday = gm.controller.clock;
  await game.time.advance(3665);
  const after = game.time.worldTime, today = gm.controller.clock;
  assert.notDeepEqual(today.date, yesterday.date);

  // Start an independent player client with the saved world binding and no wiki account/API.
  const player = fixture();
  game.user = { id: "player", active: true, isGM: false };
  await game.settings.set(MODULE_ID, "binding", structuredClone(binding));
  player.showClock(true);
  game.modules.delete("cripta-wiki-sync");
  game.modules.set(MODULE_ID, {});
  const getSetting = game.settings.get, bindingKey = `${MODULE_ID}.binding`;
  let local = { id: "binding", value: structuredClone(binding) }, saved = structuredClone(local);
  let holdBindingRead;
  const storage = {
    getSetting(key) { assert.equal(key, bindingKey); return local; },
    set(id, record) { assert.equal(id, record.id); local = record; },
    delete(id) { assert.equal(id, local.id); local = undefined; },
    documentClass: { database: { async get(_type, { query }, user) {
      assert.deepEqual(query, { key: bindingKey }); assert.equal(user, game.user);
      const result = structuredClone(saved);
      await holdBindingRead;
      return result ? [result] : [];
    } } }
  };
  game.settings.storage = new Map([["world", storage]]);
  game.settings.settings = new Map([["cripta-wiki-sync.campaignId", {}]]);
  game.settings.register = (namespace, key, config) => game.settings.settings.set(`${namespace}.${key}`, config);
  game.settings.registerMenu = () => {};
  game.keybindings = { register() {} };
  game.settings.get = (namespace, key) => {
    if (namespace === "cripta-wiki-sync" && key === "campaignId") return binding.campaignId;
    if (namespace === MODULE_ID && key === "binding") return local?.value ?? { enabled: false };
    if (namespace === "smalltime" && key === "date-format") return 7;
    return getSetting(namespace, key);
  };
  t.mock.method(game.settings, "set", () => assert.fail("display recovery wrote a setting"));
  const handlers = new Map();
  const on = (name, fn) => handlers.set(name, [...(handlers.get(name) || []), fn]);
  globalThis.Hooks = { on, once: on, callAll(name, ...args) { for (const fn of handlers.get(name) || []) fn(...args); } };
  let serverTime = before;
  game.socket = { connected: true, on, emit(event, reply) {
    assert.equal(event, "time");
    reply({ serverTime: Date.now(), worldTime: serverTime });
  } };
  for (const name of ["setTimeout", "clearTimeout", "setInterval", "clearInterval"]) {
    t.mock.method(globalThis, name, player.timers[name].bind(player.timers));
  }
  globalThis.ui = { notifications: { error: message => assert.fail(message) } };
  globalThis.foundry = { utils: { deepClone: structuredClone }, applications: { api: { ApplicationV2: class {}, HandlebarsApplicationMixin: Base => Base } } };
  CONFIG.debug = {};
  Object.assign(CONFIG.time, { earthCalendarClass: CoreCalendar, earthCalendarConfig: calendarConfig(def) });
  const timeSource = await readFile(new URL("../../../../App/resources/app/client/helpers/time.mjs", import.meta.url), "utf8");
  const gameTimeSource = timeSource.replace(/^import .*;\r?\n/gm, "");
  const { default: GameTime } = await import("data:text/javascript;base64," + Buffer.from(gameTimeSource).toString("base64"));
  game.time = new GameTime();
  await game.time.sync();
  game.i18n = { localize: value => value };

  function element() {
    const nodes = new Map(), attributes = new Map();
    return { style: {}, addEventListener() {}, querySelectorAll: () => [],
      getAttribute(key) { return attributes.get(key) ?? null; },
      setAttribute(key, value) { attributes.set(key, String(value)); },
      getBoundingClientRect: () => ({ width: 200, height: 80 }),
      querySelector(selector) { if (!nodes.has(selector)) nodes.set(selector, element()); return nodes.get(selector); } };
  }
  const widget = element(), smallTime = element();
  const column = {
    querySelector: () => null,
    insertBefore(node, anchor) { node.parentElement = this; node.nextElementSibling = anchor; }
  };
  globalThis.document = {
    hidden: false, addEventListener: on, createElement: () => widget,
    querySelector: () => null, getElementById: id => id === "ui-left-column-1" ? column : null
  };
  globalThis.window = { innerWidth: 1000, innerHeight: 700, addEventListener() {}, removeEventListener() {} };
  class SmallTimeApp {
    rendered = true; element = smallTime;
    static convertTimeIntegerToDisplay(minutes) { return { hours: Math.floor(minutes / 60), minutes: String(minutes % 60).padStart(2, "0") }; }
  }
  game.modules.set("smalltime", { active: true, myApp: new SmallTimeApp() });
  await import("../scripts/main.mjs");
  Hooks.callAll("init");
  Hooks.callAll("ready");
  await player.timers.advance(0);

  const assertClocks = expected => {
    const { date, time } = expected;
    assert.equal(widget.parentElement, column);
    assert.deepEqual(game.modules.get(MODULE_ID).api.getClock(), expected);
    assert.equal(widget.querySelector(".kc-hud-date").textContent, formatDate(binding.definition, date));
    assert.equal(widget.querySelector(".kc-hud-time").textContent, formatTime(time));
    assert.equal(smallTime.querySelector("#hourString").textContent, time.hour);
    assert.equal(smallTime.querySelector("#minuteString").textContent, String(time.minute).padStart(2, "0"));
    assert.equal(smallTime.querySelector("#secondString").textContent, String(time.second).padStart(2, "0"));
    const month = binding.definition.months.find(m => m.id === date.monthId);
    assert.equal(smallTime.querySelector("#dateDisplay").textContent, `${date.day} ${month.name}, ${date.year}`);
  };
  assertClocks(yesterday);
  serverTime = after;
  // Only the server knows the new time. No updateWorldTime or wiki notifications arrive.
  assert.equal(await game.time.sync(), game.time);
  assertClocks(today);
  serverTime = before;
  await handlers.get("visibilitychange")[0]();
  assertClocks(yesterday);

  // The GM also corrected the epoch while the player was disconnected.
  serverTime = after;
  saved.value.offset += 86400;
  await handlers.get("connect")[0]();
  assertClocks(secondsClock(binding.definition, after + saved.value.offset));

  // The response to a reconnect must not overwrite a newer setting notification.
  let release;
  holdBindingRead = new Promise(resolve => { release = resolve; });
  const reconnect = handlers.get("connect")[0]();
  local.value.offset += 120;
  game.settings.settings.get(bindingKey).onChange();
  release(); await reconnect;
  assertClocks(secondsClock(binding.definition, after + saved.value.offset + 120));
  assert.equal(player.reads.length, 0);
  assert.equal(player.writes.length, 0);
});
