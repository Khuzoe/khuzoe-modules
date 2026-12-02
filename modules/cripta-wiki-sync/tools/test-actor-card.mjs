import test from "node:test";
import assert from "node:assert/strict";
import { getActorCardUrl } from "../scripts/services/actor-card.js";
import { DISCORD_WORKER_URL, SETTINGS } from "../scripts/constants.js";

const worldId = "test-world";
const accessPath = "/api/campaign/access";
const indexPath = "/api/managed-actors";
const form = { id: "FormId", type: "npc" };
const formPath = "/api/managed-actors/test-world/formid";
const ownerPath = "/api/managed-actors/test-world/baseid";
const card = { path: "media/test/card.webp", revision: 2 };
const expected = DISCORD_WORKER_URL + "/media/test/card.webp?rev=2";
const empty = { data: { media: {} } };

function group(ownerCard, canReadStats = true) {
    return { group: { owner: { worldId, actorId: "baseid" }, forms: [
        { worldId, actorId: "formid", canReadStats: true, current: true, media: {} },
        { worldId, actorId: "baseid", canReadStats, media: { card: ownerCard } }
    ] } };
}

function listed(actorId, canReadStats = true, canReadProfile = true) {
    return { worldId, actorId, permissions: { canReadStats, canReadProfile } };
}

function setup(t, routes, entries = [listed("formid"), listed("baseid")]) {
    const settings = { [SETTINGS.DISCORD_TOKEN]: t.name, [SETTINGS.CAMPAIGN_ID]: "test-campaign" };
    globalThis.game = { user: { id: "test-user" }, world: { id: worldId }, settings: { get: (_, key) => settings[key] } };
    const replies = {
        [accessPath]: { permissions: { isEditor: false } },
        [indexPath]: { data: entries },
        ...routes
    };
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, options) => {
        assert.equal(url.origin, DISCORD_WORKER_URL);
        assert.equal(url.searchParams.get("campaign"), settings[SETTINGS.CAMPAIGN_ID]);
        assert.deepEqual(options.headers, { Accept: "application/json", Authorization: `Bearer ${settings[SETTINGS.DISCORD_TOKEN]}` });
        if (url.pathname === indexPath) assert.equal(url.searchParams.has("view"), false);
        calls.push(url.pathname);
        assert.ok(Object.hasOwn(replies, url.pathname), "Unexpected request: " + url.pathname);
        const reply = typeof replies[url.pathname] === "function" ? await replies[url.pathname]() : replies[url.pathname];
        return typeof reply === "number" ? new Response(null, { status: reply }) : Response.json(reply);
    });
    return { calls, settings, replies };
}

test("a synthetic token uses its placed form's own card first", async t => {
    const { calls } = setup(t, { [formPath]: { data: { media: { card } } } });
    assert.equal(await getActorCardUrl({ ...form, id: "Synthetic", token: { actorId: form.id } }), expected);
    assert.deepEqual(calls, [accessPath, indexPath, formPath]);
});

test("a linked form can use the dossier owner's card", async t => {
    setup(t, { [formPath]: empty, [formPath + "/forms"]: group(card) });
    assert.equal(await getActorCardUrl(form), expected);
});

test("an older forms index can omit the card already saved in the owner's dossier", async t => {
    setup(t, { [formPath]: empty, [formPath + "/forms"]: group(null), [ownerPath]: { data: { media: { card } } } });
    assert.equal(await getActorCardUrl(form), expected);
});

test("a dossier without its own card can show its wiki-selected current form", async t => {
    const list = group(null);
    list.group.forms[0].media.card = card;
    setup(t, { [ownerPath]: empty, [ownerPath + "/forms"]: list });
    assert.equal(await getActorCardUrl({ type: "npc", id: "BaseId" }), expected);
});

test("a portrait-only link grants no access to the owner's card", async t => {
    const { calls } = setup(t, { [formPath + "/profile"]: empty, [formPath + "/forms"]: group(card, false) },
        [listed("formid", false, true)]);
    assert.equal(await getActorCardUrl(form), null);
    assert.deepEqual(calls, [accessPath, indexPath, formPath + "/profile", formPath + "/forms"]);
});

test("missing, unrelated and logged-out actors keep their existing artwork", async t => {
    const { calls, settings } = setup(t, { [formPath]: empty, [formPath + "/forms"]: { group: null } });
    assert.equal(await getActorCardUrl(form), null);
    settings[SETTINGS.DISCORD_TOKEN] = "";
    assert.equal(await getActorCardUrl(form), null);
    assert.deepEqual(calls, [accessPath, indexPath, formPath, formPath + "/forms"]);
});

test("private and unlisted actors share one access check and make no dossier or profile requests", async t => {
    const { calls } = setup(t, {}, [
        listed("formid", false, false),
        { ...listed("formid"), worldId: "another-world" },
        { ...listed("unlisted"), campaignId: "another-campaign" }
    ]);
    game.user.isGM = true; // Foundry ownership does not confer wiki access.
    const unlisted = { id: "Unlisted", type: "character" };
    assert.deepEqual(await Promise.all([getActorCardUrl(form), getActorCardUrl(unlisted)]), [null, null]);
    assert.equal(await getActorCardUrl(form), null);
    assert.deepEqual(calls, [accessPath, indexPath]);
});

test("a profile-only actor goes directly to its permitted profile", async t => {
    const { calls } = setup(t, { [formPath + "/profile"]: { data: { media: { card } } } }, [listed("formid", false, true)]);
    assert.equal(await getActorCardUrl(form), expected);
    assert.deepEqual(calls, [accessPath, indexPath, formPath + "/profile"]);
});

test("wiki editors retain direct access even to dossiers omitted from the active index", async t => {
    const { calls } = setup(t, {
        [accessPath]: { permissions: { isEditor: true } }, [formPath]: { data: { media: { card } } }
    }, []);
    assert.equal(await getActorCardUrl(form), expected);
    assert.deepEqual(calls, [accessPath, formPath]);
});

test("a denial after permissions change invalidates the hint without trying an unlisted profile", async t => {
    const { calls, replies } = setup(t, { [formPath]: 403 }, [listed("formid", true, false)]);
    assert.equal(await getActorCardUrl(form), null);
    replies[indexPath] = { data: [] };
    assert.equal(await getActorCardUrl(form), null);
    assert.deepEqual(calls, [accessPath, indexPath, formPath, accessPath, indexPath]);
});

test("a grant is picked up after the local permission hint expires", async t => {
    let now = Date.now();
    t.mock.method(Date, "now", () => now);
    const { calls, replies } = setup(t, { [formPath]: { data: { media: { card } } } }, []);
    assert.equal(await getActorCardUrl(form), null);
    now += 60_001;
    replies[indexPath] = { data: [listed("formid")] };
    assert.equal(await getActorCardUrl(form), expected);
    assert.deepEqual(calls, [accessPath, indexPath, accessPath, indexPath, formPath]);
});

test("a failing index can be retried without guessing a dossier URL", async t => {
    const { calls, replies } = setup(t, { [indexPath]: 503, [formPath]: { data: { media: { card } } } });
    await assert.rejects(getActorCardUrl(form), /503/);
    replies[indexPath] = { data: [listed("formid")] };
    assert.equal(await getActorCardUrl(form), expected);
    assert.deepEqual(calls, [accessPath, indexPath, accessPath, indexPath, formPath]);
});

test("switching campaigns discards an editor hint for the same actor ID", async t => {
    const { calls, settings, replies } = setup(t, {
        [accessPath]: { permissions: { isEditor: true } }, [formPath]: { data: { media: { card } } }
    }, []);
    assert.equal(await getActorCardUrl(form), expected);
    settings[SETTINGS.CAMPAIGN_ID] = "second-campaign";
    replies[accessPath] = { permissions: { isEditor: false } };
    assert.equal(await getActorCardUrl(form), null);
    assert.deepEqual(calls, [accessPath, formPath, accessPath, indexPath]);
});

test("an account switch while the index is in flight discards the old permissions", async t => {
    const entered = Promise.withResolvers();
    const release = Promise.withResolvers();
    const { calls, settings, replies } = setup(t, {
        [indexPath]: async () => { entered.resolve(); await release.promise; return { data: [listed("formid")] }; }
    });
    const old = getActorCardUrl(form);
    await entered.promise;
    settings[SETTINGS.DISCORD_TOKEN] = "second-account";
    replies[indexPath] = { data: [] };
    assert.equal(await getActorCardUrl(form), null);
    release.resolve();
    assert.equal(await old, null);
    assert.deepEqual(calls, [accessPath, indexPath, accessPath, indexPath]);
});
