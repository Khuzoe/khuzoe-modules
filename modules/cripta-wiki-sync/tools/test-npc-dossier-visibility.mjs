import test from "node:test";
import assert from "node:assert/strict";
import { NpcDossierVisibilitySync } from "../scripts/services/npc-dossier-visibility.mjs";

class Collection extends Map {
  [Symbol.iterator]() { return this.values(); }
}

const eye = { khuzoeMonsterHud: true };
const profile = (state, revision) => ({ visibility: { state }, revision });
const key = "campaign:world:NpcA";

function fixture(mode = 20) {
  const game = {
    world: { id: "world" }, users: new Map([["gm", { isGM: true }], ["player", { isGM: false }]]),
    actors: new Collection(), scenes: new Collection()
  };
  const timers = new Map(), posts = [], errors = [], writes = [];
  const data = { state: {}, remote: profile("dm", 1), push: true, pull: true, managed: true };
  const sync = new NpcDossierVisibilitySync({
    game, campaignId: () => "campaign", canPush: () => data.push, canPull: () => data.pull,
    isManaged: () => data.managed, readState: () => data.state, writeState: async state => { data.state = structuredClone(state); },
    report: error => errors.push(error),
    timers: { setTimeout(fn, delay) { timers.set(fn, delay); return fn; }, clearTimeout(fn) { timers.delete(fn); } },
    async request(job, body) {
      if (body) {
        posts.push(body);
        data.remote = profile(body.data.visibility.state, data.remote.revision + 1);
        await data.onPost?.();
      }
      return structuredClone(data.remote);
    }
  });
  const actor = {
    id: "NpcA", type: "npc", prototypeToken: { displayName: mode },
    async update(changes, options) {
      writes.push({ changes, options });
      this.prototypeToken.displayName = changes["prototypeToken.displayName"];
      sync.onActorUpdate(this, changes, options, "gm");
    }
  };
  game.actors.set(actor.id, actor);
  function place(id, actorLink) {
    const scene = {
      id, tokens: new Collection(),
      async updateEmbeddedDocuments(kind, changes, options) {
        writes.push({ changes, options });
        for (const change of changes) {
          const token = this.tokens.get(change._id);
          token.displayName = change.displayName;
          sync.onTokenUpdate(token, change, options, "gm");
        }
      }
    };
    game.scenes.set(id, scene);
    const token = { id: "token", actorId: actor.id, actorLink, parent: scene, displayName: mode, hidden: true };
    scene.tokens.set(token.id, token);
    return token;
  }
  const a = place("first", false), b = place("second", true);
  const modes = () => [actor.prototypeToken.displayName, a.displayName, b.displayName];
  const edit = (token, displayName, options = eye, user = "gm") => {
    token.displayName = displayName;
    return sync.onTokenUpdate(token, { displayName }, options, user);
  };
  const pull = (visibility, revision) => sync.pull(actor, data.remote = profile(visibility, revision));
  const flush = async () => {
    assert.equal(timers.size, 1);
    const fn = timers.keys().next().value;
    timers.delete(fn);
    await fn();
    await sync.queue;
  };
  return { actor, a, b, sync, data, timers, posts, errors, writes, modes, edit, pull, flush };
}

test("the GM eye changes only dossier visibility in both directions across scenes", async () => {
  const f = fixture();
  await f.pull("dm", 1);
  await f.edit(f.a, 30);
  await f.flush();
  assert.deepEqual(f.modes(), [30, 30, 30]);
  await f.edit(f.b, 20);
  await f.flush();
  assert.deepEqual(f.posts, [
    { expectedRevision: 1, data: { visibility: { state: "public" } } },
    { expectedRevision: 2, data: { visibility: { state: "dm" } } }
  ]);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.equal(f.a.hidden, true);
  assert.ok(f.writes.every(write => write.options.criptaWikiSyncCommand));
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.data.state.pending, {});
  assert.deepEqual(f.errors, []);
});

test("a private wiki profile wins over a stale visible name on first load, without widening restricted modes", async () => {
  const f = fixture(30);
  f.a.parent.tokens.set("other", { id: "other", actorId: "other", displayName: 30 });
  for (const mode of [0, 10, 40, 50]) f.a.parent.tokens.set(mode, { id: mode, actorId: f.actor.id, displayName: mode });
  await f.pull("dm", 3);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.deepEqual(["other", 0, 10, 40, 50].map(id => f.a.parent.tokens.get(id).displayName), [30, 0, 10, 40, 20]);
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.posts, []);
});

test("wiki-only changes apply once, including a DM revision read by an older module", async () => {
  const f = fixture(30);
  f.data.push = false;
  f.data.state = { initialHoverChecked: { [key]: true }, applied: { [key]: { revision: 1, visibility: "dm", applied: false } } };
  await f.pull("dm", 1);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  await f.pull("public", 2);
  assert.deepEqual(f.modes(), [30, 30, 30]);
  await f.pull("dm", 3);
  const count = f.writes.length;
  await f.pull("dm", 3);
  await f.pull("public", 2);
  assert.equal(f.writes.length, count);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.posts, []);
});

test("only the GM eye can request privacy from Foundry", async () => {
  const f = fixture(30);
  await f.pull("public", 1);
  await f.edit(f.a, 20, {});
  await f.edit(f.a, 20, eye, "player");
  await f.edit(f.a, 20, { ...eye, criptaWikiSyncCommand: true });
  await f.edit(f.a, 20, { ...eye, khuzoeTokenizerSave: true });
  await f.edit(f.a, 0);
  f.data.managed = false;
  await f.edit(f.a, 20);
  f.data.managed = true;
  f.data.push = false;
  await f.edit(f.a, 20);
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.posts, []);
});

test("a second click before sending cancels publication and tolerates a stale pull", async () => {
  const f = fixture();
  await f.pull("dm", 1);
  await f.edit(f.a, 30);
  await f.edit(f.a, 20);
  await f.sync.pull(f.actor, profile("public", 0));
  await f.flush();
  assert.deepEqual(f.posts, []);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.deepEqual(f.errors, []);
});

test("a click while the opposite POST is in flight uses the confirmed revision", async () => {
  const f = fixture();
  await f.pull("dm", 1);
  f.data.onPost = () => { f.data.onPost = null; void f.edit(f.a, 20); };
  await f.edit(f.a, 30);
  await f.flush();
  await f.flush();
  assert.deepEqual(f.posts.map(p => [p.expectedRevision, p.data.visibility.state]), [[1, "public"], [2, "dm"]]);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.deepEqual(f.errors, []);
});

test("a lost response retries without duplicating the DM-only POST", async () => {
  const f = fixture();
  await f.pull("public", 4);
  f.data.onPost = () => { throw new Error("offline"); };
  await f.edit(f.a, 20);
  await f.flush();
  assert.equal(f.data.state.pending[key].visibility, "dm");
  assert.equal(f.data.state.pending[key].expectedRevision, 4);
  assert.deepEqual([...f.timers.values()], [60000]);
  await f.flush();
  assert.equal(f.posts.length, 1);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.deepEqual(f.data.state.pending, {});
  assert.equal(f.errors.length, 1);
});

test("after a lost response a newer private wiki revision immediately prevents republication", async () => {
  const f = fixture();
  await f.pull("dm", 1);
  f.data.onPost = () => { throw new Error("offline"); };
  await f.edit(f.a, 30);
  await f.flush();
  await f.pull("dm", 3);
  assert.equal(f.timers.size, 0);
  assert.equal(f.posts.length, 1);
  assert.equal(f.errors.at(-1).status, 409);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.equal(f.data.state.applied[key].revision, 3);
  assert.deepEqual(f.data.state.pending, {});
});

test("a live confirmation of a DM-only save limits every token before the scheduled retry", async () => {
  const f = fixture();
  await f.pull("public", 1);
  f.data.onPost = () => { throw new Error("offline"); };
  await f.edit(f.a, 20);
  await f.flush();
  assert.equal(f.timers.size, 1);
  await f.pull("dm", 2);
  assert.equal(f.timers.size, 0);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.deepEqual(f.data.state.pending, {});
  assert.equal(f.posts.length, 1);
});

test("a retry after a newer wiki edit respects the revision check without a live message", async () => {
  const f = fixture();
  await f.pull("dm", 1);
  f.data.onPost = () => { throw new Error("offline"); };
  await f.edit(f.a, 30);
  await f.flush();
  f.data.remote = profile("dm", 3);
  await f.flush();
  assert.equal(f.posts.length, 1);
  assert.equal(f.errors.at(-1).status, 409);
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.deepEqual(f.data.state.pending, {});
});

test("a 409 at save time restores the current wiki visibility without a second write", async () => {
  const f = fixture();
  await f.pull("public", 1);
  await f.edit(f.a, 20);
  f.data.onPost = () => {
    f.data.remote = profile("public", 2);
    throw Object.assign(new Error("conflict"), { status: 409 });
  };
  await f.flush();
  assert.equal(f.posts.length, 1);
  assert.equal(f.errors[0].status, 409);
  assert.deepEqual(f.modes(), [30, 30, 30]);
  assert.deepEqual(f.data.state.pending, {});
});

test("a pending private choice survives a restart and an older queued HOVER can still publish", async () => {
  const before = fixture();
  await before.pull("public", 2);
  await before.edit(before.a, 20);
  const f = fixture(30);
  f.a.displayName = 20;
  f.data.state = structuredClone(before.data.state);
  await f.pull("public", 2);
  assert.equal(f.a.displayName, 20);
  f.sync.resume();
  await f.flush();
  assert.deepEqual(f.modes(), [20, 20, 20]);
  assert.equal(f.posts[0].data.visibility.state, "dm");
  f.a.displayName = 30;
  f.data.state.pending[key] = { ...f.sync.identity(f.actor), id: "legacy", expectedRevision: 3,
    source: { kind: "token", sceneId: f.a.parent.id, tokenId: f.a.id } };
  f.sync.resume();
  await f.flush();
  assert.deepEqual(f.modes(), [30, 30, 30]);
  assert.equal(f.posts[1].data.visibility.state, "public");
  assert.deepEqual(f.errors, []);
});
