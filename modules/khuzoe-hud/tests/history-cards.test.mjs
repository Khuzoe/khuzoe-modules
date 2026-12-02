import test from "node:test";
import assert from "node:assert/strict";
import { historyCards, readHistoryRows } from "../scripts/history-cards.mjs";

function element() {
  const attrs = new Set();
  return {
    dataset: {}, textContent: "", children: [],
    classList: { contains: name => name === "khhud-message" },
    append(...nodes) { for (const node of nodes) node.parentElement = this; this.children.push(...nodes); },
    prepend(node) { node.parentElement = this; this.children.unshift(node); },
    remove() { this.parentElement.children.splice(this.parentElement.children.indexOf(this), 1); this.parentElement = null; },
    matches: selector => [...attrs].some(name => selector.includes(`[${name}]`) || selector.split(", ").includes(`.${name}`)),
    querySelector: () => null, contains: () => false,
    closest(selector) { return selector === ".khhud-history-toggle" && this.className === "khhud-history-toggle" ? this : null; },
    hasAttribute: name => attrs.has(name), setAttribute: name => attrs.add(name), removeAttribute: name => attrs.delete(name),
    toggleAttribute(name, value) { if (value) attrs.add(name); else attrs.delete(name); }
  };
}

function fixture() {
  globalThis.document = { createElement: element };
  globalThis.game = { user: { isGM: true }, i18n: { localize: key => key.split(".").at(-1) }, messages: new Map() };
  const members = new Map(), slots = new Map(), receipts = new Map();
  const log = Object.assign(element(), { ownerDocument: {}, addEventListener(name, listener) { this[name] = listener; } });
  Object.defineProperty(log, "lastElementChild", { get: () => log.children.at(-1) });
  const inspected = [];
  const update = historyCards(log, members, slots, head => { inspected.push(head); return receipts.get(head); });
  function add(id, type = "skill") {
    const row = element();
    row.dataset.messageId = id;
    Object.defineProperty(row, "previousElementSibling", { get: () => log.children[log.children.indexOf(row) - 1] });
    game.messages.set(id, { id, isContentVisible: true, flags: { dnd5e: { roll: { type } } } });
    log.append(row);
    update(row);
    return row;
  }
  return { log, members, receipts, slots, add, update, inspected };
}

test("400 old cards keep their summaries without revisiting unrelated heads on append, reorder or delete", async () => {
  const { add, slots, update, inspected } = fixture();
  const rows = Array.from({ length: 400 }, (_, i) => add(String(i)));
  await Promise.resolve();
  assert.equal(rows.filter(row => row.hasAttribute("data-khhud-folded")).length, 394);
  const untouched = rows[25].children[0];
  rows[25].querySelector = () => assert.fail("Rebuilt an unrelated historical card");
  inspected.length = 0;
  const tail = add("400");
  await Promise.resolve();
  assert.deepEqual(inspected, [rows[394]]);
  assert.equal(rows[394].hasAttribute("data-khhud-folded"), true);
  assert.equal(rows[395].hasAttribute("data-khhud-folded"), false);

  slots.set(rows[0], tail);
  slots.set(tail, rows[0]);
  update(rows[0]); update(tail);
  await Promise.resolve();
  assert.equal(rows[0].hasAttribute("data-khhud-folded"), false);
  assert.equal(tail.hasAttribute("data-khhud-folded"), true);
  slots.delete(rows[0]);
  game.messages.delete(tail.dataset.messageId);
  tail.remove(); update(tail); update(rows[0]);
  await Promise.resolve();
  assert.equal(rows[394].hasAttribute("data-khhud-folded"), false);
  assert.equal(rows[0].hasAttribute("data-khhud-folded"), true);
  assert.equal(rows[25].children[0], untouched);
});

test("folded groups reconcile follow rows, obsolete attacks, receipts, manual expansion and new heads", async () => {
  const { log, add, members, receipts, update } = fixture();
  const head = add("head"), follow = add("second"), obsolete = add("retry", "attack"), receipt = add("hp");
  for (const row of [follow, obsolete]) row.setAttribute("data-khhud-roll-follow");
  obsolete.setAttribute("data-khhud-obsolete-attack");
  receipt.setAttribute("khhud-grouped-receipt");
  game.messages.get("hp").flags = { "midi-qol": { undoDamage: [] } };
  members.set(head, [head, follow, obsolete]);
  receipts.set(head, [receipt]);
  for (let i = 0; i < 6; i++) add(String(i));
  await Promise.resolve();
  const button = head.children[0];
  assert.match(button.ariaLabel, /2 CheckMany · 1 RecordOne/);
  assert.equal(follow.hasAttribute("data-khhud-fold-member"), true);
  assert.equal(receipt.hasAttribute("data-khhud-fold-member"), true);
  assert.equal(obsolete.hasAttribute("data-khhud-fold-member"), false);
  log.click({ target: button });
  assert.equal(head.hasAttribute("data-khhud-folded"), false);
  assert.equal(receipt.hasAttribute("data-khhud-fold-member"), false);

  members.delete(head); members.set(follow, [follow, head, obsolete]);
  head.setAttribute("data-khhud-roll-follow"); follow.removeAttribute("data-khhud-roll-follow");
  receipts.delete(head); receipts.set(follow, [receipt]);
  update(follow); update(head);
  await Promise.resolve();
  assert.equal(head.children.length, 0);
  assert.equal(follow.children[0].ariaExpanded, "true");
  log.click({ target: follow.children[0] });
  receipts.delete(follow);
  receipt.removeAttribute("khhud-grouped-receipt"); update(receipt); update(follow);
  await Promise.resolve();
  assert.equal(receipt.hasAttribute("data-khhud-fold-member"), false);
  assert.match(follow.children[0].ariaLabel, /2 CheckMany$/);
  assert.equal(head.hasAttribute("data-khhud-fold-member"), true);
});

test("batched visibility reads restore all folded rows after nested reads or an exception", () => {
  const a = element(), b = element(), c = element();
  a.setAttribute("data-khhud-folded"); b.setAttribute("data-khhud-fold-member");
  const inspecting = row => row.hasAttribute("data-khhud-fold-inspect");
  assert.throws(() => readHistoryRows([a, b, a, c], () => {
    assert.deepEqual([a, b, c].map(inspecting), [true, true, false]);
    assert.equal(readHistoryRows([b], () => 17), 17);
    assert.equal(inspecting(b), true);
    throw new Error("native lookup failed");
  }), /native lookup failed/);
  assert.deepEqual([a, b, c].map(inspecting), [false, false, false]);
});
