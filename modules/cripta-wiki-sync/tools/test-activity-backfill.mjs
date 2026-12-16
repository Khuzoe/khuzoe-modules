import assert from "node:assert/strict";
import {DISCORD_WORKER_URL, SETTINGS} from "../scripts/constants.js";
import {pullManagedActorVariants, syncManagedActorNow, registerManagedActorSync, resumeManagedActorSyncQueue} from "../scripts/services/managed-actor-sync.js";
import {hasNpcAnimation} from "../scripts/services/activity-animation-sync.mjs";

// Exercise the same pull -> automatic WebM check sequence as the active GM.
// Only in-memory settings and a fake Worker are used.
const stateKey = "managedActorSyncState";
const settings = new Map([
    [SETTINGS.SYNC_MODE, "bidirectional"], [SETTINGS.CAMPAIGN_ID, "cripta-di-sangue"],
    [SETTINGS.INVENTORY_SYNC_SECRET, "fixture"]
]);
const gm = {id:"gm", isGM:true};
const worldId = "fixture";
const actorId = "first";
const video = {enableCustom:true, customPath:"test/clip.webm", wikiSyncAudio:{hasTrack:false}};
const activity = {_id:"use", type:"utility", flags:{autoanimations:{primary:{video}}}};
const itemSource = {_id:"feat", name:"Spark", type:"feat", system:{activities:{use:activity}}};
const item = {...itemSource, id:"feat", _source:itemSource, toObject:()=>structuredClone(itemSource)};
item.system = {activities:new Map([["use",activity]])};
const folder="media/campaigns/cripta-di-sangue/managed-actors/fixture/first/variants/";
const variants = ["one","two"].map(id=>({id, name:id, source:"foundry", path:folder+id+".webp",
    width:1, height:1, revision:1, hash:"", presentation:null}));
const actor = {id:actorId, documentName:"Actor", type:"npc", name:"NPC", system:{}, items:[item],
    _source:{_id:actorId, type:"npc", items:[itemSource]},
    getFlag(scope,key){ if(scope==="khuzoe-tokenizer" && key==="tokenVariants")return this.variants; }};
globalThis.foundry = {utils:{deepClone:structuredClone, getRoute:path=>"/"+path,
    getProperty:(obj,key)=>key.split(".").reduce((v,k)=>v?.[k],obj)}};
globalThis.game = {
    user:gm, users:{activeGM:gm}, actors:new Map([[actorId,actor]]), scenes:[],
    version:"14.367", system:{id:"dnd5e", version:"5.3.3"}, world:{id:worldId},
    modules:new Map(), khuzoeTokenizer:{ replaceVariants(a,data){a.variants=data.variants;} },
    settings:{get:(_m,k)=>settings.get(k), set:async(_m,k,v)=>{settings.set(k,structuredClone(v));}}
};
const remote = {worldId, actorId, foundryActorId:actorId, revision:4, media:{variants}, updatedAt:"2026-01-01"};
const info = [], posts = [];
let lastByte = 0, details = 0;
const json = data=>Response.json({ok:true,...data});
globalThis.fetch = async (input, init={})=>{
    if(input==="/test/clip.webm")return new Response(Uint8Array.of(0x1a,0x45,0xdf,0xa3,lastByte));
    const {origin,pathname} = new URL(input);
    assert.equal(origin,DISCORD_WORKER_URL);
    if(init.method==="HEAD" && (pathname.includes("/animations/")||pathname.startsWith("/"+folder)))return new Response(null);
    const base="/api/managed-actors";
    if(pathname===base)return json({data:[remote]});
    const detail=base+"/"+worldId+"/"+actorId;
    if(pathname===detail+"/snapshot"||pathname===base+"/fixture/second/snapshot")return json(JSON.parse(init.body).snapshot);
    assert.equal(pathname,detail);
    if(init.method!=="POST"){details++;return json({data:remote});}
    const body=JSON.parse(init.body);
    posts.push(body);
    const writesContent=body.writeScopes.includes("content");
    const saved=(writesContent&&remote.contentHash!==body.contentHash) || remote.mediaHash!==body.mediaHash;
    if(saved){
        remote.revision++;
        if(writesContent)remote.contentHash=body.contentHash;
        remote.mediaHash=body.mediaHash;
        if(body.variantSyncMode==="merge")remote.media.variants=body.media.variants.map(v=>({...v,hash:"",presentation:null}));
    }
    return json({saved,revision:remote.revision});
};
const pull=()=>pullManagedActorVariants({forceIndex:true,pullCommands:false});
const backfill=()=>syncManagedActorNow(actor,{reason:"activity-animation-backfill",checkAnimations:true});
const state=()=>settings.get(stateKey)[actorId];
const originalInfo=console.info;
console.info=(...args)=>info.push(args);
try {
    assert.equal(hasNpcAnimation(actor),true);
    assert.equal(hasNpcAnimation({...actor,items:[]}),false);
    await pull();
    assert.equal(actor.variants.length,2);
    await backfill();
    assert.equal(posts.length,1);
    assert.ok(posts[0].definition.items[0].media.animations.use.path.endsWith(".webm"));
    assert.equal(posts[0].variantSyncMode,"preserve");
    assert.equal(posts[0].media.variants.length,2);
    assert.ok(!("presentation" in posts[0].media.variants[0]));
    assert.equal(info.length,1);
    info.length=0;
    // Force a new canonical media pull. Additional fields like presentation
    // are not part of the Foundry payload acknowledged by the Worker.
    remote.revision++;
    await pull();
    await backfill();
    assert.equal(posts.length,1,"Unchanged animations and canonical media must not repost the NPC");
    assert.equal(state().mediaHash,remote.mediaHash);
    assert.equal(info.length,0);
    // Replacing a clip without changing its filename still requires export.
    lastByte++;
    await backfill();
    assert.equal(posts.length,2);
    assert.notEqual(posts[0].contentHash,posts[1].contentHash);
    await pull();
    const previousDetails=details;
    info.length=0;
    await syncManagedActorNow(actor,{forceContentSync:true,reason:"item-update"});
    assert.equal(posts.length,3,"Explicit writes must still reach the Worker");
    assert.equal(info.length,0,"A Worker acknowledgment with saved=false is not a new save");
    await pull();
    assert.equal(details,previousDetails,"A no-op must not invalidate applied media");
    await backfill();
    assert.equal(posts.length,3);

    // A real Tokenizer edit must still be sent. It cannot replace the hash
    // of the WebM projection with the hash of an unexported definition.
    actor.variants[0].name="New look";
    await syncManagedActorNow(actor,{variantsChanged:true,reason:"variant-save"});
    assert.equal(posts.length,4);
    assert.deepEqual(posts.at(-1).writeScopes,["media"]);
    assert.deepEqual(posts.at(-1).variantUpsertIds,["one"]);
    assert.equal(state().contentHash,remote.contentHash);
    await pull();
    await backfill();
    assert.equal(posts.length,4);
    assert.equal(actor.variants[0].name,"New look");

    // A different actor ID is checked separately. Connecting between ticks
    // should not reinsert the completed actor into the startup scan.
    const listeners=new Map(), timers=[];
    globalThis.Hooks={on:(name,fn)=>listeners.set(name,fn)};
    globalThis.window={setTimeout(fn,delay){timers.push({fn,delay});return timers.length;},clearTimeout(){}};
    game.ready=true;
    game.actors[Symbol.iterator]=game.actors.values;
    game.settings.register=(_mod,k,v)=>{if(!settings.has(k))settings.set(k,v.default);};
    game.actors.set("second",{...actor,id:"second",_source:{...actor._source,_id:"second"}});
    settings.set(stateKey,{...settings.get(stateKey),second:{...state(),nativeSnapshotHash:""}});
    registerManagedActorSync();
    await resumeManagedActorSyncQueue();
    const runTick=async()=>{
        const index=timers.findIndex(t=>t.delay<=500);
        assert.ok(index>=0);
        await timers.splice(index,1)[0].fn();
    };
    await runTick();
    listeners.get("userConnected")();
    await runTick();
    assert.ok(!timers.some(t=>t.delay<=500),"Backfill restarted when another player connected");
    const pending=settings.get("managedActorPendingQueue");
    assert.deepEqual(Object.keys(pending).sort(),["first","second"]);
    assert.ok(Object.values(pending).every(event=>event.checkAnimations===true));
} finally { console.info=originalInfo; }
console.log("Wiki Sync: animation backfill, two variants, changed clip and forced no-op passed.");
