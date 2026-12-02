import assert from "node:assert/strict";
import test from "node:test";

globalThis.HTMLElement = class {};

test("roll observers ignore only decorative row mutations, including mixed deliveries", async () => {
  const { rowMutationFilter } = await import("../scripts/roll-summary.mjs");
  const style = new Map([["border-color", "red"]]);
  const row = { classList: new Set(["chat-message"]), style: {
    [Symbol.iterator]: () => style.keys(), getPropertyValue: key => style.get(key), getPropertyPriority: () => ""
  } };
  const filter = rowMutationFilter(row);
  const change = attributeName => ({ target: row, attributeName });
  const child = { target: {}, attributeName: "hidden" };
  row.classList.add("khhud-joined-next");
  style.set("--khhud-log-order", "10");
  assert.deepEqual(filter([change("class"), child, change("style")]), [child]);
  row.classList.add("dsn-hide");
  style.set("--other-visibility", "0");
  assert.deepEqual(filter([change("class"), change("style")]), [change("class"), change("style")]);
  row.classList.delete("dsn-hide");
  assert.deepEqual(filter([change("class")]), [change("class")]);
});

test("late banners recheck range, group position and publication before painting", async () => {
  const classes = new Map(), hooks = new Map(), observed = [], unobserved = [];
  globalThis.customElements = { define: (name, cls) => classes.set(name, cls) };
  globalThis.IntersectionObserver = class {
    constructor(fn) { observed.push(fn); }
    observe() {}
    unobserve(node) { unobserved.push(node); }
  };
  globalThis.Hooks = { on: (event, fn) => hooks.set(event, fn), once() {} };
  const decodes = new Map();
  globalThis.Image = class {
    decode() {
      const deferred = Promise.withResolvers();
      decodes.set(this.src, deferred);
      return deferred.promise;
    }
  };
  const { registerWikiBanners } = await import("../scripts/wiki-banner.mjs");
  registerWikiBanners();
  const [compact, expanded] = observed;
  const activity = [], tick = () => new Promise(resolve => setImmediate(resolve));
  const markers = [];
  globalThis.document = { querySelectorAll: selector => selector === "khhud-wiki-banner" ? markers.filter(marker => marker.isConnected) : [] };
  function banner(id) {
    const marker = new (classes.get("khhud-wiki-banner"))();
    const chevron = new (classes.get("khhud-history-chevron"))();
    chevron.localName = "khhud-history-chevron";
    const row = {
      closest: () => row.folded ? row : null,
      querySelector: selector => selector.includes("history-toggle") ? chevron : marker,
      removeAttribute() {}
    };
    chevron.closest = () => row;
    marker.parentElement = row;
    marker.message = {};
    marker.sharedCover = id;
    marker.closest = () => row.suppressed;
    marker.isConnected = true;
    assert.ok(!marker.nearChat); // Foundry constructs and groups pages outside the log.
    marker.allowed = () => { activity.push("read-" + id); return row.published !== false; };
    marker.show = () => activity.push("show-" + id);
    marker.connectedCallback();
    markers.push(marker);
    return { row, chevron, marker };
  }
  const a = banner("a"), b = banner("b"), c = banner("c"), d = banner("d");
  const entry = (target, isIntersecting) => ({ target, isIntersecting });
  expanded([a, b, c, d].map(({row}) => entry(row, true)));
  d.row.published = false;
  c.row.suppressed = true;
  a.row.folded = true;
  compact([entry(a.chevron, true), entry(a.chevron, false)]);
  for (const request of decodes.values()) request.resolve();
  await tick();
  assert.deepEqual(activity.filter(action => action.startsWith("show-")), ["show-b"]);
  activity.length = 0;
  c.row.suppressed = false;
  c.row.querySelector("khhud-wiki-banner").refresh();
  compact([entry(a.chevron, true)]);
  await tick();
  const firstWrite = activity.findIndex(action => action.startsWith("show-"));
  assert.deepEqual(activity.slice(firstWrite), ["show-c", "show-a"]);

  // A sidebar and its native chat popout can contain separate copies of one
  // document. Closing the popout or logging out invalidates pending work.
  activity.length = 0;
  const sidebar = banner("sidebar"), popout = banner("popout");
  popout.marker.message = sidebar.marker.message;
  expanded([entry(sidebar.row, true), entry(popout.row, true)]);
  popout.marker.isConnected = false;
  popout.marker.disconnectedCallback();
  assert.ok(unobserved.includes(popout.row));
  hooks.get("khuzoeWikiSync.authChanged")();
  assert.ok(unobserved.includes(sidebar.row));
  decodes.get("sidebar").resolve();
  decodes.get("popout").resolve();
  await tick();
  assert.ok(!activity.some(action => action.startsWith("show-")));
  expanded([entry(sidebar.row, true)]);
  decodes.get("sidebar").resolve();
  await tick();
  assert.equal(activity.at(-1), "show-sidebar");

  activity.length = 0;
  const missing = banner("missing");
  expanded([entry(missing.row, true)]);
  decodes.get("missing").reject(Error("missing"));
  await tick();
  assert.deepEqual(activity, ["read-missing"]);

  // For a memory-cached image the synchronous paint can precede native load.
  // A new or changed texture still has to pass the publication check.
  let reads = 0, paints = 0, cleared = false;
  globalThis.Image = class extends EventTarget { naturalHeight = 10; };
  document.createElement = () => ({ append(image) { this.firstElementChild = image; } });
  const header = { querySelector: () => null, prepend() {} };
  const host = { closest: () => host, hasAttribute: () => false, setAttribute() {},
    querySelector: selector => selector.includes("message-header") ? header : null };
  const marker = new (classes.get("khhud-wiki-banner"))();
  marker.host = host;
  marker.nearHost = true;
  marker.closest = () => null;
  marker.allowed = () => { reads++; return false; };
  marker.reset = () => { cleared = true; };
  marker.paintTexture = image => {
    paints++;
    marker.texture = { firstElementChild: { getAttribute: () => image.src } };
  };
  marker.show("cached");
  const image = marker.cover.firstElementChild;
  image.dispatchEvent(new Event("load"));
  assert.deepEqual([reads, paints], [0, 1]);
  marker.texture = null;
  image.dispatchEvent(new Event("load"));
  assert.deepEqual([reads, paints, cleared], [1, 1, true]);
});
