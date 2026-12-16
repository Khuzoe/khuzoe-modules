import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { trackInlineVisibility } from "../scripts/inline-visibility.mjs";

const marker = "data-khhud-inline-hidden";
let callback;
const observed = new Map();
globalThis.MutationObserver = class {
  constructor(fn) { callback = fn; }
  observe(el, options) { observed.set(el, options); }
};

function element(display = "", descendants = []) {
  const attrs = new Set();
  return {
    nodeType:1, style:{display}, writes:0,
    hasAttribute: key => attrs.has(key),
    toggleAttribute(key, set) {
      this.writes++;
      if (set) attrs.add(key);
      else attrs.delete(key);
    },
    querySelectorAll: () => descendants
  };
}

test("initial display state and cloned stale markers are synchronized on rendered rows only", () => {
  const hidden = element("none"), shown = element("grid"), stale = element();
  stale.toggleAttribute(marker, true);
  const card = element("", [hidden, shown, stale]);
  trackInlineVisibility(card);
  assert.deepEqual(observed.get(card), {childList:true, subtree:true, attributeFilter:["style"]});
  assert.equal(card.hasAttribute(marker), false);
  assert.equal(hidden.hasAttribute(marker), true);
  assert.equal(shown.hasAttribute(marker), false);
  assert.equal(stale.hasAttribute(marker), false);
  trackInlineVisibility(card);
  assert.equal(hidden.writes, 1);
  assert.equal(shown.writes, 0);
});

test("handles added subtrees and inline visibility changes without writing on unrelated mutations", () => {
  const card = element();
  trackInlineVisibility(card);
  const image = element("none"), description = element("none", [image]);
  callback([{type:"childList",addedNodes:[{nodeType:3}, description]}]);
  assert.ok(image.hasAttribute(marker));
  assert.ok(description.hasAttribute(marker));
  const changed = () => callback([{type:"attributes", target:image}]);
  image.style.color = "red";
  changed();
  assert.equal(image.writes, 1);
  image.style.display = "";
  changed();
  assert.equal(image.hasAttribute(marker), false);
  assert.equal(image.writes, 2);
  assert.ok(description.hasAttribute(marker));
  image.style.display = "none";
  changed();
  assert.ok(image.hasAttribute(marker));
});

test("relational selectors no longer depend on arbitrary inline style changes", () => {
  const css = readFileSync(new URL("../styles/chat-cards.css", import.meta.url), "utf8");
  assert.ok(css.includes("[data-khhud-inline-hidden]"));
  for (const match of css.matchAll(/:has\(/g)) {
    let n = 1, i = match.index + match[0].length;
    const start = i;
    for (; n && i < css.length; i++) {
      if (css[i] === "(") n++;
      if (css[i] === ")") n--;
    }
    assert.doesNotMatch(css.slice(start, i), /\[style\b/i);
  }
});
