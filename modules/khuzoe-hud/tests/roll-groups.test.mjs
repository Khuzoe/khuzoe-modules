import test from "node:test";
import assert from "node:assert/strict";
import { actorGroupKey, actorSignature, attackGroupKey, reducedAttackGroup, rollGroups } from "../scripts/roll-groups.mjs";

const element = { classList: { contains: () => false }, matches: () => false, querySelector: () => null, querySelectorAll: () => [] };
const actor = { scene: "scene", actor: "actor", token: "source" };
const message = (type, targets = []) => ({
  author: { id: "player" }, isContentVisible: true, speaker: actor, whisper: [],
  flags: { dnd5e: { roll: { type } }, "midi-qol": { targets: targets.map(token => ({ uuid: `Scene.scene.Token.${token}` })) } }
});

test("different actions share a banner by character and audience, including linked tokens and public summaries", () => {
  globalThis.game = { user: { isGM: true }, scenes: new Map() };
  game.scenes.set("scene", { tokens: new Map(["source", "second"].map(id => [id, { actorLink: true }])) });
  const skill = message("skill"), tool = message("tool");
  tool.speaker = { ...actor, token: "second" };
  tool.author = { id: "second-player" };
  const key = actorGroupKey(skill, element);
  assert.ok(key);
  assert.equal(actorGroupKey(tool, element), key);
  assert.notEqual(actorGroupKey({ ...skill, whisper: ["gm"] }, element), key);
  assert.notEqual(actorGroupKey({ ...skill, blind: true }, element), key);
  for (const type of ["save", "concentration", "attack", "damage", "initiative"])
    assert.equal(actorGroupKey(message(type), element), key);
  assert.equal(actorGroupKey({ ...tool, flags: { dnd5e: { activity: { type: "utility" } } } }, element), key);
  assert.equal(actorGroupKey({ ...tool, flags: {} }, element), undefined);
  assert.equal(actorGroupKey({ ...tool, isContentVisible: false }, element), undefined);
  const summary = { speaker: {}, author: { isGM: true }, isContentVisible: true,
    flags: { "khuzoe-hud": { reduced: { saves: true, actorGroup: actorSignature(skill) } } } };
  assert.equal(actorGroupKey(summary, element), key);
  assert.equal(actorGroupKey({ ...summary, author: { isGM: false } }, element), undefined);
  game.scenes.set("scene", { tokens: new Map([["second", { actorLink: false }]]) });
  assert.notEqual(actorGroupKey(tool, element), key);
});

test("attacks require the complete unordered target set and keep public summaries separate", () => {
  globalThis.game = { user: { isGM: true } };
  const a = message("attack", ["one", "two"]), b = message("attack", ["two", "one"]);
  assert.equal(attackGroupKey(a, element), attackGroupKey(b, element));
  assert.notEqual(attackGroupKey(a, element), attackGroupKey(message("attack", ["two"]), element));
  assert.equal(attackGroupKey(message("attack"), element), undefined);
  const signature = reducedAttackGroup(a);
  assert.equal(signature, reducedAttackGroup(b));
  assert.ok(signature && !signature.includes("scene"));
  assert.notEqual(signature, reducedAttackGroup({ ...a, speaker: { ...actor, token: "other" } }));
  const publicCopy = { ...a, author: { isGM: true }, flags: { "khuzoe-hud": { reduced: { attack: { total: 17 }, attackGroup: signature } } } };
  assert.notEqual(attackGroupKey(publicCopy, element), attackGroupKey(a, element));
  game.user.isGM = false;
  assert.equal(attackGroupKey(a, element), undefined);
  const row = id => ({ dataset: { id }, closest: () => null });
  const visible = rows => ({ ...element, querySelectorAll: () => rows });
  assert.ok(attackGroupKey(a, visible([row("one"), row("two")])));
  assert.equal(attackGroupKey(a, visible([row("one")])), undefined);
  assert.equal(attackGroupKey(a, visible([row("one"), { ...row("two"), closest: () => ({}) }])), undefined);
});

function rollLog() {
  const messages = new Map();
  globalThis.game = { user: { isGM: true }, messages };
  const log = {};
  const target = { dataset: { id: "target" }, textContent: "12", closest: () => null };
  const texture = { dataset: { khhudFoot: "#210d19" }, hasAttribute: () => true };
  function attack(id, activity) {
    const doc = message("attack", ["target"]);
    doc.flags.dnd5e.activity = { uuid: activity };
    messages.set(id, doc);
    const props = new Map();
    const attrs = new Set();
    return {
      ...element, nodeType: 1, parentElement: log, dataset: { messageId: id },
      rolled: true, dealt: true, hasDamage: true, targets: [target],
      style: { getPropertyValue: k => props.get(k) ?? "", setProperty: (k, v) => props.set(k, v), removeProperty: k => props.delete(k) },
      querySelector(selector) {
        if (selector.includes("khhud-banner-texture")) return texture;
        if (selector.endsWith(".khhud-banner")) return this.hasBanner === false ? null : target;
        if (selector.includes(".dice-total")) return this.rolled && (!selector.startsWith(":is(.midi-qol-damage") || this.dealt) ? target : null;
        if (selector.includes("rollAttack") || (selector.includes("rollDamage") && this.hasDamage)) return target;
        return null;
      },
      querySelectorAll() { return this.targets; },
      hasAttribute: name => attrs.has(name),
      toggleAttribute(name, enabled) { if (enabled) attrs.add(name); else attrs.delete(name); },
      removeAttribute(name) {
        attrs.delete(name);
        if (name === "data-khhud-superseded") delete this.dataset.khhudSuperseded;
        if (name === "data-khhud-roll-follow") delete this.dataset.khhudRollFollow;
      }
    };
  }
  return { messages, log, attack };
}

function checkLog(moveCheckTail) {
  const { messages, log, attack } = rollLog();
  const rows = [], positions = new Map();
  const update = rollGroups(log, new Map(), (el, tail, slot, members) => positions.set(el, { slot, members }),
    undefined, undefined, moveCheckTail);
  function row(id, actorId, type = "skill", whisper = []) {
    const el = attack(id, null);
    const doc = message(type);
    Object.assign(doc, { speaker: { actor: actorId }, whisper });
    messages.set(id, doc);
    return el;
  }
  function link() {
    rows.forEach((el, i) => { el.previousElementSibling = rows[i - 1]; el.nextElementSibling = rows[i + 1]; });
  }
  function append(el) {
    rows.push(el);
    link();
    update([el], el);
  }
  function cards() {
    const cards = [];
    for (const el of [...rows].sort((a, b) => rows.indexOf(positions.get(a).slot) - rows.indexOf(positions.get(b).slot))) {
      if (!el.hasAttribute("data-khhud-roll-follow")) cards.push([]);
      cards.at(-1).push(el.dataset.messageId);
    }
    return cards;
  }
  return { rows, positions, update, row, link, append, cards, messages };
}

test("consecutive checks move the actor's whole card to the latest use and keep its original rows in order", () => {
  const { rows, positions, update, row, append, cards, messages } = checkLog();
  const a = row("Acrobatics A", "A"), b = row("Acrobatics B", "B"), c = row("Acrobatics C", "C");
  const a2 = row("Animal Handling A", "A");
  for (const el of [a, b, c, a2]) append(el);
  assert.deepEqual(cards(), [["Acrobatics B"], ["Acrobatics C"], ["Acrobatics A", "Animal Handling A"]]);
  assert.deepEqual(positions.get(a).members, [a, a2]);
  assert.equal(positions.get(b).members, undefined);
  assert.equal(a.hasAttribute("data-khhud-roll-next"), true);
  assert.equal(c.hasAttribute("data-khhud-roll-next"), false);
  append(row("Dexterity B", "B", "check"));
  append(row("Tools B", "B", "tool"));
  const expected = [["Acrobatics C"], ["Acrobatics A", "Animal Handling A"], ["Acrobatics B", "Dexterity B", "Tools B"]];
  assert.deepEqual(cards(), expected);
  update(rows);
  update([a]);
  assert.deepEqual(cards(), expected);
  messages.get(b.dataset.messageId).whisper = ["gm"];
  update([b]);
  assert.deepEqual(cards(), [["Acrobatics A"], ["Acrobatics B"], ["Acrobatics C"], ["Animal Handling A"], ["Dexterity B", "Tools B"]]);
});

test("paging, deleting and replacing checks repair the order at both ends of the run", () => {
  const { rows, positions, update, row, link, cards, messages } = checkLog();
  const a = row("a1", "A"), b = row("b", "B"), a2 = row("a2", "A"), c = row("c", "C"), b2 = row("b2", "B");
  rows.push(a2, c, b2);
  link();
  update(rows);
  rows.unshift(a, b);
  link();
  update([a, b]);
  assert.deepEqual(cards(), [["a1", "a2"], ["c"], ["b", "b2"]]);
  b2.parentElement = null;
  rows.pop();
  link();
  update([c]); // Foundry supplies the removed row's chronological neighbor.
  assert.deepEqual(cards(), [["b"], ["a1", "a2"], ["c"]]);
  assert.deepEqual(positions.get(a).members, [a, a2]);
  const save = row("b", "B", "save");
  b.parentElement = null;
  rows[1] = save;
  link();
  update([save]);
  assert.deepEqual(cards(), [["a1"], ["b"], ["a2"], ["c"]]);
  messages.get("b").flags.dnd5e.roll.type = "skill";
  update([save]);
  assert.deepEqual(cards(), [["b"], ["a1", "a2"], ["c"]]);
});

test("checks respect non-check and audience boundaries and still join a visually adjacent action by the same actor", () => {
  const { rows, update, row, link, cards } = checkLog();
  rows.push(row("attack B", "B", "attack"), row("a1", "A"), row("b", "B"), row("a2", "A"),
    row("save", "C", "save"), row("a3", "A"), row("private", "B", "skill", ["gm"]), row("a4", "A"));
  link();
  update(rows);
  assert.deepEqual(cards(), [["attack B", "b"], ["a1", "a2"], ["save"], ["a3"], ["private"], ["a4"]]);
});

test("appending mixed checks moves existing cards without inspecting or repainting their other rows", () => {
  const { rows, update, row, link, append, cards, messages } = checkLog();
  for (let i = 0; i < 300; i++) {
    const actor = ["A", "B", "C"][i % 3];
    const el = row(actor + i, actor);
    messages.get(el.dataset.messageId).flags.dnd5e.activity = { uuid: i % 2 ? "tool-1" : "tool-2" };
    rows.push(el);
  }
  link();
  update(rows);
  let inspected = 0, painted = 0;
  for (const el of rows) {
    const matches = el.matches, toggle = el.toggleAttribute;
    el.matches = function(...args) { inspected++; return matches.apply(this, args); };
    el.toggleAttribute = function(...args) { painted++; return toggle.apply(this, args); };
  }
  append(row("A300", "A"));
  assert.ok(inspected < 5, `inspected ${inspected} old rows`);
  assert.ok(painted < 10, `changed presentation attributes ${painted} times`);
  assert.deepEqual(cards().map(card => [card[0][0], card.length]), [["B", 100], ["C", 100], ["A", 101]]);
  const otherAbility = row("C301", "C");
  messages.get("C301").flags.dnd5e.activity = { uuid: "tool-2" };
  append(otherAbility);
  const incremental = cards();
  assert.deepEqual(incremental.map(card => [card[0], card.at(-1)]), [["B1", "B298"], ["A0", "A300"], ["C5", "C301"]]);
  update(rows);
  assert.deepEqual(cards(), incremental);
  // A late edit changes the audience in the middle of the cached suffix.
  messages.get("A150").whisper = ["gm"];
  update([rows[150]]);
  append(row("B302", "B"));
  const repaired = cards();
  update(rows);
  assert.deepEqual(cards(), repaired);
  assert.ok(repaired.some(card => card.length === 1 && card[0] === "A150"));
});

test("an animated check joins its proper audience when Dice So Nice reveals it", () => {
  const { rows, update, row, link, append, cards } = checkLog();
  for (let i = 0; i < 8; i++) rows.push(row(String(i), i % 2 ? "B" : "A"));
  link();
  update(rows);
  const delayed = row("delayed", "A", "tool", ["gm"]);
  delayed.matches = selector => selector.includes(".dsn-hide");
  append(delayed);
  append(row("public", "A"));
  assert.equal(delayed.hasAttribute("data-khhud-roll-follow"), false);
  delayed.matches = () => false;
  update([delayed]);
  append(row("last", "B"));
  const visual = cards();
  update(rows);
  assert.deepEqual(cards(), visual);
  assert.deepEqual(visual, [["0", "2", "4", "6"], ["1", "3", "5", "7"], ["delayed"], ["public"], ["last"]]);
});

test("rank rotation receives only the physically contiguous suffix before appending a check", () => {
  const rotations = [];
  const { rows, update, row, link, append } = checkLog((slots, index, count) => {
    rotations.push({ ids: slots.map(el => el.dataset.messageId), index, count });
  });
  const delayed = row("delayed", "A");
  delayed.matches = selector => selector.includes(".dsn-hide");
  rows.push(row("a1", "A"), delayed, row("b1", "B"), row("c1", "C"), row("a2", "A"), row("b2", "B"), row("c2", "C"));
  link();
  update(rows);
  // Moving the first actor would span the unrevealed native message.
  append(row("a3", "A"));
  assert.deepEqual(rotations, []);
  append(row("c3", "C"));
  assert.deepEqual(rotations, [{ ids: ["a1", "b1", "c1", "a2", "b2", "c2", "a3"], index: 2, count: 2 }]);
  append(row("c4", "C"));
  assert.equal(rotations.length, 1);
});

test("a repeated activity keeps the latest available controls and targets across attached receipts", () => {
  const { messages, log, attack } = rollLog();
  const first = attack("one", "Fist"), second = attack("two", "Fist"), third = attack("three", "Claw");
  const receipt = { ...element, nodeType: 1, parentElement: log, dataset: { messageId: "hp" } };
  const rows = [first, receipt, second, third];
  rows.forEach((row, i) => { row.previousElementSibling = rows[i - 1]; row.nextElementSibling = rows[i + 1]; });
  let applied = false;
  const cardMembers = new Map();
  const update = rollGroups(log, new Map([[receipt, first]]), (row, _tail, _slot, members) => {
    if (members) cardMembers.set(row, members);
    else cardMembers.delete(row);
  }, el => applied && el === first);
  second.matches = selector => selector.includes(".dsn-hide");
  update([first, second, third]);
  assert.equal(first.dataset.khhudSuperseded, undefined);
  assert.equal(second.hasAttribute("data-khhud-roll-follow"), false);
  second.matches = () => false;
  update([first, second, third]);
  assert.ok(first.hasAttribute("data-khhud-attack-series") && third.hasAttribute("data-khhud-attack-series"));
  assert.equal(first.dataset.khhudSuperseded, "attack damage targets");
  // A new unrolled card leaves the previous attack in view. A completed
  // retry supersedes it even on a different target. Late damage restores it.
  messages.get("two").flags["khuzoe-hud"] = { retryOf: "one" };
  first.dealt = false;
  second.rolled = false;
  update([first, second]);
  assert.equal(first.hasAttribute("data-khhud-obsolete-attack"), false);
  assert.ok(!first.dataset.khhudSuperseded?.includes("damage"));
  second.rolled = true;
  messages.get("two").flags["midi-qol"].targets = [{ uuid: "Scene.scene.Token.other" }];
  update([second]);
  assert.equal(first.hasAttribute("data-khhud-obsolete-attack"), true);
  assert.equal(second.hasAttribute("data-khhud-roll-follow"), false);
  assert.deepEqual([...cardMembers.keys()], [second]);
  assert.deepEqual(cardMembers.get(second), [first, second, third]);
  applied = true;
  update([receipt]);
  assert.equal(first.hasAttribute("data-khhud-obsolete-attack"), false);
  applied = false;
  const separateDamage = { ...message("damage"), id: "linked", rolls: [{ total: 0 }] };
  globalThis.dnd5e = { registry: { messages: { get: id => id === "one" ? [separateDamage] : [] } } };
  update([first]);
  assert.equal(first.hasAttribute("data-khhud-obsolete-attack"), false);
  separateDamage.isContentVisible = false;
  update([first]);
  assert.equal(first.hasAttribute("data-khhud-obsolete-attack"), true);
  delete globalThis.dnd5e;
  // A third roll of another ability does not supersede the second.
  second.dealt = false;
  update([second]);
  assert.equal(second.hasAttribute("data-khhud-obsolete-attack"), false);
  messages.get("one").flags["midi-qol"].damageRolls = [{ total: 0 }];
  update([first]);
  assert.equal(first.hasAttribute("data-khhud-obsolete-attack"), false);
  delete messages.get("one").flags["midi-qol"].damageRolls;
  first.dealt = second.dealt = true;
  messages.get("two").flags["midi-qol"].targets = messages.get("one").flags["midi-qol"].targets;
  first.rolled = false;
  update([first, second]);
  assert.equal(first.dataset.khhudSuperseded, "targets");
  first.rolled = true;
  update([first]);
  assert.equal(second.dataset.khhudSuperseded, undefined);
  assert.equal(third.style.getPropertyValue("--khhud-series-fill"), "#210d19");
  second.hasDamage = false;
  second.targets = [];
  update([second]);
  assert.equal(first.dataset.khhudSuperseded, "attack");
  messages.get("two").flags["midi-qol"].targets = [{ uuid: "Scene.scene.Token.other" }];
  update([second]);
  assert.equal(first.dataset.khhudSuperseded, undefined);
  assert.ok(first.hasAttribute("data-khhud-roll-next") && second.hasAttribute("data-khhud-roll-follow"));
  assert.equal(second.hasAttribute("data-khhud-repeat-ability"), true);
  messages.set("two", message("save"));
  update([second]);
  assert.ok(second.hasAttribute("data-khhud-roll-follow") && third.hasAttribute("data-khhud-roll-follow"));
  assert.equal(second.hasAttribute("data-khhud-attack-series"), false);
  messages.get("two").speaker = { actor: "other" };
  update([second]);
  assert.equal(first.style.getPropertyValue("--khhud-series-fill"), "");
  assert.equal(first.hasAttribute("data-khhud-attack-series"), false);

  // Player summaries can have identical public titles/icons for different
  // activities. Only a matching activity identity supersedes a roll.
  game.user.isGM = false;
  for (const [el, ability] of [[first, "strike"], [second, "other"], [third, "strike"]]) {
    el.dealt = false;
    messages.set(el.dataset.messageId, { isContentVisible: true, author: { isGM: true }, flags: {
      "khuzoe-hud": { reduced: { attack: { total: 14 }, rolledDamage: null, title: "Attack", targets: [],
        actorGroup: "actor", activityGroup: ability } }
    } });
  }
  messages.get("three").flags["khuzoe-hud"].reduced.retryOf = "one";
  update([first, second, third]);
  assert.equal(first.hasAttribute("data-khhud-obsolete-attack"), true);
  assert.equal(second.hasAttribute("data-khhud-obsolete-attack"), false);
  const reduced = messages.get("one").flags["khuzoe-hud"].reduced;
  for (const details of [{ rolledDamage: 0 }, { rolledDamage: null, targets: [{ hp: [20, 16] }] },
    { targets: [{ save: 0 }] }, { targets: [], activityGroup: "unknown" }]) {
    Object.assign(reduced, details);
    update([first]);
    assert.equal(first.hasAttribute("data-khhud-obsolete-attack"), false);
  }
});

test("appending an attack only updates previous holders of its rolled controls and target tray", () => {
  const { log, attack } = rollLog();
  const rows = Array.from({ length: 100 }, (_, i) => attack(String(i), "Fist"));
  const update = rollGroups(log, new Map(), () => {});
  rows.forEach((el, i) => { el.previousElementSibling = rows[i - 1]; el.nextElementSibling = rows[i + 1]; });
  update(rows);
  let historicalReads = 0;
  for (const el of rows.slice(0, -2)) {
    const value = el.dataset.khhudSuperseded;
    Object.defineProperty(el.dataset, "khhudSuperseded", {
      configurable: true, get() { historicalReads++; return value; }
    });
  }
  function append(el) {
    el.previousElementSibling = rows.at(-1);
    rows.at(-1).nextElementSibling = el;
    rows.push(el);
    update([el], el);
  }
  const unrolled = attack("unrolled", "Fist");
  unrolled.rolled = false;
  append(unrolled);
  assert.equal(rows[99].dataset.khhudSuperseded, "targets");
  const rolled = attack("rolled", "Fist");
  rolled.hasDamage = false;
  append(rolled);
  assert.equal(rows[99].dataset.khhudSuperseded, "attack targets");
  assert.equal(unrolled.dataset.khhudSuperseded, "targets");
  append(attack("last", "Fist"));
  assert.equal(rows[99].dataset.khhudSuperseded, "attack damage targets");
  assert.equal(rolled.dataset.khhudSuperseded, "attack targets");
  assert.equal(historicalReads, 0);
});

test("a new use moves the whole activity section to the end of the actor card", () => {
  const { log, attack } = rollLog();
  const rows = [];
  const slots = new Map();
  const anchors = new Map(), writes = [], previousTails = [];
  const update = rollGroups(log, new Map(), (el, _tail, slot, _members, anchor) => {
    slots.set(el, slot);
    anchors.set(el, anchor);
    writes.push(el);
  }, undefined, tail => previousTails.push(tail));
  function append(id, ability) {
    const el = attack(id, ability);
    el.previousElementSibling = rows.at(-1);
    if (el.previousElementSibling) el.previousElementSibling.nextElementSibling = el;
    rows.push(el);
    update([el], el);
    return el;
  }
  function displayOrder() {
    const ordered = [];
    for (const el of rows) ordered[rows.indexOf(slots.get(el))] = el.dataset.messageId;
    return ordered;
  }

  const a = append("a1", "A");
  const b = append("b1", "B");
  const c = append("c1", "C");
  assert.deepEqual(displayOrder(), ["a1", "b1", "c1"]);
  const a2 = append("a2", "A");
  assert.deepEqual(displayOrder(), ["b1", "c1", "a1", "a2"]);
  assert.equal(b.hasAttribute("data-khhud-roll-follow"), false);
  assert.equal(a.hasAttribute("data-khhud-repeat-ability"), false);
  assert.equal(a2.hasAttribute("data-khhud-repeat-ability"), true);

  append("b2", "B");
  update([a]); // A rerender of an older roll is not a new use.
  assert.deepEqual(displayOrder(), ["c1", "a1", "a2", "b1", "b2"]);
  assert.equal(c.hasAttribute("data-khhud-roll-follow"), false);
  writes.length = 0;
  const b3 = append("b3", "B");
  assert.deepEqual(displayOrder(), ["c1", "a1", "a2", "b1", "b2", "b3"]);
  assert.deepEqual(writes.map(el => el.dataset.messageId), ["b2", "b3"]);
  assert.equal(anchors.get(c).tail, b3);
  assert.equal(previousTails.at(-1).dataset.messageId, "b2");
  assert.equal(b3.hasAttribute("data-khhud-repeat-ability"), true);

  // Deleting a row inside the series rebuilds the index before the next append.
  rows.splice(rows.indexOf(a2), 1);
  a2.parentElement = null;
  rows.forEach((row, i) => { row.previousElementSibling = rows[i - 1]; row.nextElementSibling = rows[i + 1]; });
  update([c, b3.previousElementSibling]);
  append("a3", "A");
  assert.deepEqual(displayOrder(), ["c1", "b1", "b2", "b3", "a1", "a3"]);
});

for (const gm of [true, false]) {
  test(`interleaved activities have one heading each and preserve distinct attacks (${gm ? "GM" : "public summary"})`, () => {
    const { messages, log, attack } = rollLog();
    game.user.isGM = gm;
    const rows = [attack("one", "Fist"), attack("two", "Claw"), attack("three", "Fist"), attack("four", "Claw")];
    rows.forEach((el, i) => {
      el.previousElementSibling = rows[i - 1];
      el.nextElementSibling = rows[i + 1];
      el.dealt = false;
      const doc = messages.get(el.dataset.messageId);
      if (gm) {
        doc.flags["midi-qol"].targets = [{ uuid: `Scene.scene.Token.target${i}` }];
        if (i % 2) doc.flags.dnd5e.roll.type = "utility";
      } else {
        messages.set(el.dataset.messageId, { author: { isGM: true }, isContentVisible: true,
          flags: { "khuzoe-hud": { reduced: { title: "Same title", icon: "same.webp", actorGroup: "actor",
            activityGroup: doc.flags.dnd5e.activity.uuid, targets: [], ...(i % 2 ? { saves: true }
              : { attack: { total: 12 }, attackGroup: `target${i}` }) } } } });
      }
    });
    const positions = new Map();
    const update = rollGroups(log, new Map(), (el, tail, slot) => positions.set(el, { tail, slot }));
    update(rows);
    const order = () => rows.map(el => positions.get(el).slot);
    assert.deepEqual(order(), [rows[0], rows[2], rows[1], rows[3]]);
    assert.ok(rows.every(el => positions.get(el).tail === rows[3]));
    assert.deepEqual(rows.map(el => el.hasAttribute("data-khhud-repeat-ability")), [false, false, true, true]);
    assert.ok(rows.every(el => !el.hasAttribute("data-khhud-obsolete-attack") && !el.dataset.khhudSuperseded));

    if (gm) {
      // A separate native damage result may reference only its originating card.
      messages.get("three").flags.dnd5e = { roll: { type: "damage" }, originatingMessage: "one" };
      update([rows[2]]);
      assert.deepEqual(order(), [rows[0], rows[2], rows[1], rows[3]]);
    }
    rows[0].hasBanner = false;
    update([rows[0]]);
    assert.equal(rows[2].hasAttribute("data-khhud-repeat-ability"), false);
    // A whisper splits the actor run. Restore all chronological positions.
    messages.get("two").whisper = ["recipient"];
    update([rows[1]]);
    assert.deepEqual(order(), rows);
    assert.equal(rows[2].hasAttribute("data-khhud-roll-follow"), false);
    assert.equal(rows[3].hasAttribute("data-khhud-repeat-ability"), false);
  });
}
