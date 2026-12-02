import assert from "node:assert/strict";
import test from "node:test";
import { publishedCovers } from "../scripts/published-covers.mjs";

function summary(id, actor, image, timestamp = 0) {
  return { id, timestamp, author: { isGM: true }, visible: true, isContentVisible: true, flags: {
    "khuzoe-hud": { reduced: { speaker: { wikiActorId: actor } }, cover: { actorId: actor, image } }
  } };
}

test("only visible public GM covers matching the speaker supply player backgrounds", () => {
  const publicDoc = summary("public", "A", "published"), other = summary("other", "B", "other");
  const mismatched = summary("mismatch", "A", "wrong");
  mismatched.flags["khuzoe-hud"].cover.actorId = "B";
  const documents = [publicDoc, other, mismatched, summary("bad-url", "A", "invalid"),
    ...[{ author: { isGM: false } }, { blind: true }, { whisper: ["pc"] }, { visible: false }, { isContentVisible: false }]
      .map((fields, i) => Object.assign(summary(String(i), "A", "restricted"), fields))];
  let scans = 0;
  const index = publishedCovers(() => { scans++; return documents; }, ref => ref === "invalid" ? undefined : ref, () => {});
  index.update(publicDoc);
  assert.equal(scans, 0);
  assert.deepEqual(index.forActor("A"), ["published"]);
  assert.deepEqual(index.forActor("B"), ["other"]);
  assert.deepEqual(index.forActor("C"), []);
  assert.equal(scans, 1);
});

test("publications, revised covers and withdrawn messages update only the affected actors", () => {
  const changes = [], index = publishedCovers(() => [], ref => ref, actor => changes.push(actor));
  assert.deepEqual(index.forActor("A"), []);
  const one = summary("one", "A", "old", 1), two = summary("two", "A", "new", 2), three = summary("three", "A", "old", 3);
  index.update(one);
  index.update(two);
  assert.deepEqual(index.forActor("A"), ["new", "old"]);
  index.update(three);
  assert.deepEqual(index.forActor("A"), ["old", "new"]);
  two.whisper = ["gm"];
  index.update(two);
  assert.deepEqual(index.forActor("A"), ["old"]);
  index.update(three, true);
  assert.deepEqual(changes, ["A", "A", "A", "A"]);
  index.update(summary("one", "B", "moved", 4));
  assert.deepEqual(index.forActor("A"), []);
  assert.deepEqual(index.forActor("B"), ["moved"]);
  assert.deepEqual(changes.slice(4), ["A", "B"]);
  index.clear();
  assert.deepEqual(index.forActor("B"), []);
});
