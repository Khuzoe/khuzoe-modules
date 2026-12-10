import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { iconEtag, siteIconPath } from "../scripts/services/site-item-icons.mjs";
import { createOverrideSummary, formatOverrideSummary, planSiteOverrideState, recordOverrideOutcome } from "../scripts/services/site-override-state.js";

const MODULE = "cripta-wiki-sync";
const WORKER = "https://sigillo-api.khuzoe.workers.dev";
const source = fs.readFileSync(new URL("../scripts/main.js", import.meta.url), "utf8");
const copy = value => JSON.parse(JSON.stringify(value));
function definition(name) {
    const result = source.match(new RegExp(`^(?:async )?function ${name}\\([^\\n]*\\) \\{[\\s\\S]*?^\\}`, "m"));
    assert.ok(result, `Installed function ${name}`);
    return result[0];
}
const loaded = [
    "stableAssetStringify", "hashAssetValue", "extractWorkerMediaPath", "normalizeManagedRemotePath", "normalizeFoundryLocalMediaPath",
    "normalizeOverrideCompareValue", "normalizeOverrideImageValue", "hashOverrideFieldValue", "hashOverrideImageValue", "hashOverrideDescriptionValue",
    "resolveAbilityOverrideImageUrl", "renderAbilityOverrideDescription", "getSiteOverrideState", "getManagedMediaState",
    "canAutoApplyItemImageOverride", "canAutoApplyItemDescriptionOverride", "updateSiteOverrideState",
    "applyAutomaticOverrideCandidates", "applyAbilityOverridesFromWiki", "applyItemOverridesFromWiki"
].map(definition).join("\n");

function harness(kind, count = 1) {
    const calls = [], logs = [], optionsSeen = new WeakSet();
    const items = Array.from({length: count}, (_, index) => ({
        id: String(index), name: `Item ${index}`, img: `${WORKER}/media/current-${index}.webp`,
        system: {description: {value: "<p>Current text.</p>"}, uses: {spent: 3}},
        effects: [{name: "Custom automation"}], flags: {cat: {automation: {source: "khuzoe-automations"}}, [MODULE]: {skillTree: {nodeId: "active-node"}}},
        getFlag(module, key) { return this.flags[module]?.[key]; },
        async update(changes, options) {
            assert.equal(options.criptaWikiSyncCommand, true);
            assert.ok(!optionsSeen.has(options), "Every Foundry update receives fresh options");
            optionsSeen.add(options); options.parentUuid = "Actor.test";
            if (this.fail) throw new Error("Database unavailable");
            if (this.cancel) return null;
            calls.push({id: this.id, changes: copy(changes)});
            for (const [path, value] of Object.entries(changes)) {
                const parts = path.split("."), key = parts.pop();
                parts.reduce((target, part) => target[part] ??= {}, this)[key] = copy(value);
            }
            return this;
        }
    }));
    const overrides = items.map(item => ({id: item.id, image: item.img, description: item.system.description.value}));
    const control = {selection: "all", resolveFailed: false, registerMedia: false, mediaCalls: 0};
    let clock = Date.parse("2026-09-12T12:00:00Z");
    class ControlledDate extends Date { constructor() { super(clock); clock += 1000; } }
    const ctx = vm.createContext({
        MODULE_ID: MODULE, DISCORD_WORKER_URL: WORKER, SITE_OVERRIDE_STATE_FLAG: "siteOverrideState", MANAGED_MEDIA_FLAG: "managedMedia",
        Date: ControlledDate, URL, createOverrideSummary, formatOverrideSummary, planSiteOverrideState, recordOverrideOutcome,
        console: {info: (...args) => logs.push(copy(args)), warn: (...args) => logs.push(copy(args))},
        game: {user: {isGM: true}}, ui: {notifications: {info() {}, warn() {}}},
        foundry: {utils: {deepClone: copy}}, escapeHtml: text => text,
        requestNotesApi: async path => { assert.equal(path, `api/data/${kind === "ability" ? "ability" : "item"}-overrides`); return {data: overrides}; },
        findActorForAbilityOverride: override => items.some(item => item.id === override.id) ? {id: "actor", name: "Test Actor"} : null,
        findActorAbilityItem: (_actor, override) => items.find(item => item.id === override.id),
        findActorInventoryItem: (_actor, override) => items.find(item => item.id === override.id),
        getAbilityOverrideIdentityForItem: () => ({key: "test-ability"}), getItemOverrideIdentityForItem: () => ({key: "test-item"}),
        withCharacterSyncSuppressed: async task => task(),
        selectWikiOverridesToApply: async ({entries}) => control.selection === "all" ? entries
            : control.selection === "first" ? entries.slice(0, 1) : null,
        resolveAndRegisterManagedMedia: async (item, slot, options) => {
            control.mediaCalls++;
            if (control.resolveFailed) return "";
            if (control.registerMedia) await item.update({[`flags.${MODULE}.managedMedia.${slot}`]: {remote: ctx.normalizeManagedRemotePath(options.remote)}}, {criptaWikiSyncCommand: true});
            return ctx.resolveAbilityOverrideImageUrl(options.remote);
        }
    });
    vm.runInContext(loaded, ctx);
    function baseline(item) {
        item.flags[MODULE].siteOverrideState = {
            image: {siteHash: ctx.hashOverrideImageValue(item.img), appliedHash: ctx.hashOverrideImageValue(item.img), appliedAt: "2026-09-01T00:00:00Z"},
            description: {siteHash: ctx.hashOverrideDescriptionValue(item.system.description.value), appliedHash: ctx.hashOverrideDescriptionValue(item.system.description.value), appliedAt: "2026-09-01T00:00:00Z"}
        };
        item.flags[MODULE].managedMedia = {image: {remote: ctx.normalizeManagedRemotePath(item.img)}};
    }
    items.forEach(baseline);
    return {ctx, items, overrides, calls, logs, control, baseline,
        run: options => ctx[kind === "ability" ? "applyAbilityOverridesFromWiki" : "applyItemOverridesFromWiki"]({autoSafe: true, ...options}),
        summary: () => logs.filter(entry => entry[0].includes("Override") && entry[1]?.updated !== undefined).at(-1)?.[1]
    };
}

test("unchanged fingerprints preserve timestamps and do not even read the clock", () => {
    const previous = {image: {siteHash: "same", appliedHash: "same", appliedAt: "original", extra: "preserved"}, other: {keep: true}};
    const options = {hashImage: value => value, hashDescription: value => value, now: () => { throw new Error("No timestamp needed"); }};
    const result = planSiteOverrideState(previous, {image: {siteValue: "same", appliedValue: "same"}}, options);
    assert.equal(result.changed, false); assert.equal(result.state, previous);
});

test("changed or missing fields get one timestamp, unchanged fields and extra metadata survive", () => {
    const previous = {image: {siteHash: "old", appliedHash: "old", appliedAt: "old-time", extra: "keep"}, other: {preserved: true}};
    const before = copy(previous); let dates = 0;
    const options = {hashImage: value => value, hashDescription: value => value, now: () => { dates++; return "new-time"; }};
    const result = planSiteOverrideState(previous, {image: {siteValue: "new", appliedValue: "new"}, description: {siteValue: "text", appliedValue: "text"}}, options);
    assert.equal(result.changed, true); assert.equal(dates, 1); assert.deepEqual(previous, before);
    assert.equal(result.state.image.extra, "keep"); assert.equal(result.state.description.appliedAt, "new-time");
    const second = planSiteOverrideState(result.state, {description: {siteValue: "changed", appliedValue: "changed"}}, {...options, now: () => "later"});
    assert.deepEqual(second.state.image, result.state.image);
    assert.equal(second.state.description.appliedAt, "later");
});

for (const kind of ["ability", "item"]) {
    test(`${kind}: 120 already aligned records, repeated syncs produce zero writes`, async () => {
        const h = harness(kind, 120); const before = copy(h.items.map(item => item.flags));
        assert.equal(await h.run(), false); assert.equal(await h.run(), false);
        assert.equal(h.calls.length, 0); assert.equal(h.control.mediaCalls, 0);
        assert.deepEqual(h.items.map(item => item.flags), before);
        assert.deepEqual(h.summary(), {updated: 0, metadataUpdated: 0, unchanged: 120, skipped: 0});
    });

    test(`${kind}: first baseline writes once, the next sync writes nothing`, async () => {
        const h = harness(kind); delete h.items[0].flags[MODULE].siteOverrideState;
        assert.equal(await h.run(), true); assert.equal(h.calls.length, 1);
        assert.deepEqual(h.summary(), {updated: 0, metadataUpdated: 1, unchanged: 0, skipped: 0});
        const state = copy(h.items[0].flags[MODULE].siteOverrideState);
        h.calls.length = 0; assert.equal(await h.run(), false);
        assert.equal(h.calls.length, 0); assert.deepEqual(h.items[0].flags[MODULE].siteOverrideState, state);
    });

    test(`${kind}: a real description change applies, preserves automation, and settles on the next sync`, async () => {
        const h = harness(kind); const item = h.items[0];
        const oldImageState = copy(item.flags[MODULE].siteOverrideState.image);
        h.overrides[0].description = "<p>Changed at the site.</p>";
        assert.equal(await h.run(), true); assert.equal(item.system.description.value, h.overrides[0].description);
        assert.equal(h.calls.length, 2); assert.equal(h.control.mediaCalls, 0);
        assert.deepEqual(h.summary(), {updated: 1, metadataUpdated: 0, unchanged: 0, skipped: 0});
        assert.deepEqual(item.flags[MODULE].siteOverrideState.image, oldImageState);
        assert.equal(item.flags.cat.automation.source, "khuzoe-automations");
        assert.equal(item.flags[MODULE].skillTree.nodeId, "active-node");
        assert.equal(item.system.uses.spent, 3); assert.equal(item.effects.length, 1);
        h.calls.length = 0; await h.run(); assert.equal(h.calls.length, 0);
    });

    test(`${kind}: equivalent URLs and whitespace do not rewrite content or baseline`, async () => {
        const h = harness(kind); h.overrides[0].image = "media/current-0.webp";
        h.items[0].system.description.value = "<p>Current\r\ntext.</p>";
        await h.run(); assert.equal(h.calls.length, 0);
        assert.equal(h.summary().unchanged, 1);
    });

    test(`${kind}: local image and description changes remain protected`, async () => {
        const h = harness(kind); h.items[0].img = "worlds/test/custom.webp";
        h.items[0].system.description.value = "<p>Local custom text.</p>";
        h.overrides[0].image = "media/remote-changed.webp";
        h.overrides[0].description = "<p>Remote change.</p>";
        await h.run(); assert.equal(h.calls.length, 0); assert.equal(h.control.mediaCalls, 0);
        assert.equal(h.items[0].img, "worlds/test/custom.webp");
        assert.deepEqual(h.summary(), {updated: 0, metadataUpdated: 0, unchanged: 0, skipped: 1});
    });

    test(`${kind}: a protected image is not registered while applying an allowed description change`, async () => {
        const h = harness(kind); h.items[0].img = "worlds/test/custom.webp";
        h.overrides[0].image = "media/remote-changed.webp";
        h.overrides[0].description = "<p>Allowed description.</p>";
        await h.run(); assert.equal(h.items[0].img, "worlds/test/custom.webp");
        assert.equal(h.items[0].system.description.value, h.overrides[0].description);
        assert.equal(h.control.mediaCalls, 0); assert.equal(h.summary().updated, 1);
    });

    test(`${kind}: real image edits and media registration count as one content update`, async () => {
        const h = harness(kind); h.overrides[0].image = "media/new-image.webp"; h.control.registerMedia = true;
        await h.run(); assert.equal(h.items[0].img, `${WORKER}/media/new-image.webp`);
        assert.deepEqual(h.summary(), {updated: 1, metadataUpdated: 0, unchanged: 0, skipped: 0});
        h.calls.length = 0; await h.run(); assert.equal(h.calls.length, 0);
    });

    test(`${kind}: unresolved image is skipped, not reported as updated`, async () => {
        const h = harness(kind); h.overrides[0].image = "media/unavailable.webp"; h.control.resolveFailed = true;
        await h.run(); assert.equal(h.calls.length, 0);
        assert.deepEqual(h.summary(), {updated: 0, metadataUpdated: 0, unchanged: 0, skipped: 1});
    });

    test(`${kind}: canceling manual selection writes nothing`, async () => {
        const h = harness(kind); h.control.selection = null; h.overrides[0].description = "<p>Changed.</p>";
        assert.equal(await h.run({autoSafe: false}), false); assert.equal(h.calls.length, 0);
    });

    test(`${kind}: manual selection counts unselected entries separately`, async () => {
        const h = harness(kind, 3); h.control.selection = "first";
        h.overrides.forEach(entry => entry.description = "<p>Changed.</p>");
        await h.run({autoSafe: false, notify: true});
        assert.deepEqual(h.summary(), {updated: 1, metadataUpdated: 0, unchanged: 0, skipped: 2});
        assert.equal(h.calls.filter(call => call.changes["system.description.value"]).length, 1);
    });

    test(`${kind}: canceled document update never records remote content as applied`, async () => {
        const h = harness(kind); h.items[0].cancel = true; const old = copy(h.items[0].flags[MODULE].siteOverrideState);
        h.overrides[0].description = "<p>Changed.</p>";
        await h.run(); assert.equal(h.calls.length, 0); assert.deepEqual(h.items[0].flags[MODULE].siteOverrideState, old);
        assert.equal(h.summary().skipped, 1); assert.equal(h.summary().updated, 0);
    });

    test(`${kind}: missing actor/item is counted as skipped`, async () => {
        const h = harness(kind); h.overrides[0].id = "missing";
        await h.run(); assert.equal(h.calls.length, 0); assert.equal(h.summary().skipped, 1);
    });

    test(`${kind}: database failures propagate without a success report or changed baseline`, async () => {
        const h = harness(kind); h.items[0].fail = true; h.overrides[0].description = "<p>Changed.</p>";
        const previous = copy(h.items[0].flags[MODULE]);
        await assert.rejects(h.run(), /Database unavailable/); assert.deepEqual(h.items[0].flags[MODULE], previous);
        assert.equal(h.summary(), undefined);
    });
}

test("inventory: registering an existing managed image is metadata-only, then becomes a no-op", async () => {
    const h = harness("item"); delete h.items[0].flags[MODULE].managedMedia; h.control.registerMedia = true;
    await h.run(); assert.equal(h.calls.length, 1);
    assert.deepEqual(h.summary(), {updated: 0, metadataUpdated: 1, unchanged: 0, skipped: 0});
    h.calls.length = 0; await h.run(); assert.equal(h.calls.length, 0);
});

test("a routed mirror in this world maps to its site icon behind a Foundry route prefix", () => {
    const ctx = vm.createContext({ URL, siteIconPath, DISCORD_WORKER_URL: WORKER, getCampaignId: () => "test",
        game: {world: {id: "test"}}, slugify: value => value, LOCAL_MEDIA_ROOT: MODULE,
        document: {baseURI: "https://vtt.test/table/game"}, location: {origin: "https://vtt.test"},
        foundry: {utils: {getRoute: root => "/table/" + root.replace(/\/$/, "")}} });
    const pathOf = vm.runInContext("(" + definition("siteIconPathForWorld") + ")", ctx);
    const key = "campaigns/test/items/a.webp", local = "worlds/test/" + MODULE + "/" + key;
    for (const path of [local, "/table/" + local, "https://vtt.test/table/" + local + "?v=one", WORKER + "/media/" + key]) {
        assert.equal(pathOf(path), "media/" + key);
    }
    assert.equal(pathOf("https://else.test/table/" + local), "");
    assert.equal(pathOf("worlds/test/my-icons/a.webp"), "");
});

test("the public metadata lookup associates a legacy URL with the ETag of its resolved campaign file", async () => {
    const alias = "media/items/a.webp", key = "campaigns/test/items/a.webp", path = "media/" + key;
    const ctx = vm.createContext({ MEDIA_CHECK_BATCH_LIMIT: 100, AbortSignal,
        normalizeManagedRemotePath: value => String(value || "").startsWith("media/") ? value : "",
        runManagedMediaNetworkTask: task => task(), requestWorkerJson: async (_route, {body}) => ({
            results: [{input: alias, key, path, exists: !body.exact, etag: body.exact ? null : '"new"'}]
        })
    });
    const lookup = vm.runInContext("(" + definition("checkWorkerMediaPathsBatch") + ")", ctx);
    assert.equal((await lookup([alias])).get(alias).exists, false);
    const records = await lookup([alias], {exact:false});
    assert.equal(records.get(alias).etag, '"new"'); assert.equal(records.get(path).exists, true);
});

test("the mirror adopts identical legacy bytes, validates replacements, and requires Foundry to confirm the upload", async () => {
    const remote = "media/campaigns/test/items/a.webp", directory = "worlds/test/" + MODULE + "/campaigns/test/items";
    const local = directory + "/a.webp", bytes = Uint8Array.of(3, 5, 8);
    const defaults = {status: 200, mime: "image/webp", etag: '"new"', size: bytes.length, body: bytes};
    let response = {...defaults}, prior = bytes, decodeError = false, uploadResult = {path:local}, targetPath = remote;
    const uploads = [], confirmed = [], ensured = new Set([directory]);
    const ctx = vm.createContext({
        URL, File, Uint8Array, AbortSignal, iconEtag, DISCORD_WORKER_URL: WORKER, getCampaignId: () => "test",
        normalizeManagedRemotePath: value => value, runManagedMediaNetworkTask: task => task(), foundryDataFileExists: async () => true,
        policyFetch: async (target, options) => {
            const url = new URL(target);
            assert.equal(url.pathname, "/" + targetPath); assert.equal(url.searchParams.get("v"), "new");
            assert.equal(url.searchParams.get("exact"), targetPath === remote ? "1" : null); assert.equal(options.cache, "no-store");
            return new Response(response.body, {status: response.status, headers: {
                "Content-Type": response.mime, ETag: response.etag, "X-Cripta-Media-Size": String(response.size)
            }});
        },
        fetch: async target => { assert.equal(target, "/" + local); return new Response(prior); },
        createImageBitmap: async () => {
            if (decodeError) throw new Error("Cannot decode image");
            return { close() {} };
        },
        markWorkerMediaPathExists() {}, markFoundryDataFileExists: path => confirmed.push(path), ensuredFoundryDirectories: ensured,
        getDirectoryPath: () => directory, getFilename: () => "a.webp", ensureFoundryDataDirectory: async () => {}, canApplyRemoteChanges: () => true,
        foundry: {utils: {getRoute: path => "/" + path}, applications: {apps: {FilePicker: {implementation: {
            upload: async (source, dir, file) => {
                assert.equal(source, "data"); assert.equal(dir, directory); assert.equal(file.name, "a.webp");
                uploads.push(new Uint8Array(await file.arrayBuffer())); return uploadResult;
            }
        }}}}}
    });
    const download = vm.runInContext("(" + definition("downloadRemoteMediaToLocal") + ")", ctx);
    const run = () => download(targetPath, local, {etag: "new", skipLocalCheck: true});
    assert.equal(await run(), local); assert.equal(uploads.length, 0);
    targetPath = "media/items/a.webp";
    assert.equal(await run(), local); assert.equal(uploads.length, 0);
    targetPath = remote;
    prior = Uint8Array.of(8, 5, 3);
    for (const invalid of [{status:503}, {etag:'"old"'}, {size:4}, {mime:"text/html"}, {body:new Uint8Array()}]) {
        response = {...defaults, ...invalid};
        await assert.rejects(run()); assert.equal(uploads.length, 0);
    }
    response = {...defaults}; decodeError = true;
    await assert.rejects(run(), /decode/); assert.equal(uploads.length, 0);
    decodeError = false; uploadResult = false;
    await assert.rejects(run(), /salvato/); assert.equal(ensured.has(directory), false); assert.deepEqual(confirmed, []);
    uploadResult = {path:local};
    assert.equal(await run(), local); assert.deepEqual(uploads.at(-1), bytes); assert.deepEqual(confirmed, [local]);
});

test("an interrupted site override keeps the sync cursor and is retried even when the change list is empty", async () => {
    const settings = new Map([["token", "v4:old"], ["applied", "before"]]);
    let failed = true, attempts = 0, inventoryChecks = 0, scheduled = 0;
    const ctx = vm.createContext({
        MODULE_ID: MODULE, SETTINGS: {LAST_LIGHT_SYNC_STATE_TOKEN: "token", LAST_REMOTE_SYNC_APPLIED_AT: "applied"},
        LIGHT_SYNC_SCHEMA_VERSION: 4, MANUAL_REMOTE_SYNC_COLLECTIONS: new Set(), console: {info() {}, warn() {}},
        game: {settings: {get: (_module, key) => settings.get(key), set: async (_module, key, value) => settings.set(key, value)}},
        window: {clearTimeout() {}}, canApplyRemoteChanges: () => true, getLastRemoteSyncAppliedAt: () => settings.get("applied"),
        loadWorkerSyncStatus: async () => ({stateToken: "new", updatedAt: "after"}),
        loadWorkerSyncChanges: async () => ({updatedAt: "after"}), getRemoteChangedCollectionSet: () => new Set(),
        ensureManagedRemotePathsActive: async () => true, retryIconOverrides: () => { ctx.iconOverrideRetryTimer = ++scheduled; },
        applyAbilityOverridesFromWiki: async () => { attempts++; if (failed) throw new Error("offline"); return true; },
        applyItemOverridesFromWiki: async () => { inventoryChecks++; return true; }
    });
    const run = vm.runInContext("(" + definition("applyAutomaticLightSync") + ")", ctx);
    assert.equal(await run({retryIcons:true}), false);
    assert.equal(settings.get("token"), "v4:old"); assert.equal(settings.get("applied"), "before");
    assert.equal(scheduled, 1); assert.equal(inventoryChecks, 1);
    failed = false;
    assert.equal(await run(), true); assert.equal(attempts, 2); assert.equal(inventoryChecks, 2);
    assert.equal(settings.get("token"), "v4:new"); assert.equal(settings.get("applied"), "after");
    assert.equal(await run(), false); assert.equal(attempts, 2);
});
