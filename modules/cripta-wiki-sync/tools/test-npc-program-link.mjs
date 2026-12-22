import test from "node:test";
import assert from "node:assert/strict";
import {existsSync} from "node:fs";
import {SETTINGS} from "../scripts/constants.js";
import {pullManagedActorCommandsNow, syncManagedActorNow} from "../scripts/services/managed-actor-sync.js";
import {nativeEditablePath,nativeValidateChanges} from "../scripts/services/npc-native-model.mjs";

// Use the public queue reader, real serialization and acknowledgement code.
// The fake exchange never forwards a request to Foundry or the wiki.
const name = "khuzoe-automations", path = "flags.khuzoe-automations.program";
const activity = "use";
const value = {version:1,sdk:"0.56.2",entry:"npc.attack",activity,manifest:{version:1,rules:[
    {id:"npc.attack",on:"activity.use",steps:[{op:"damage.apply",args:{amount:4,type:"fire"}}]}
]}};
const request = () => ({id:"link",kind:"item.update",worldId:"test",campaignId:"local-test",actorId:"boss",foundryActorId:"Boss",
    target:{itemId:"ability",transferId:"original"},patches:[{path,value:structuredClone(value),baseValue:null}]});
class Collection extends Map { [Symbol.iterator]() { return this.values(); } }
function fixture(t) {
    const itemSource={_id:"ability",name:"Soffio",type:"feat",system:{activities:{use:{_id:"use",type:"utility"}}},
        flags:{"cripta-wiki-sync":{transferId:"original"},[name]:{marker:"untouched"}}};
    const item={...itemSource,id:"ability",_source:itemSource,toObject:()=>structuredClone(itemSource)};
    item.system={activities:new Collection([["use",itemSource.system.activities.use]])};
    const flags=item.flags[name], writes=[], sent=[], receipts=[], checked=[];
    const owner = {id:"Boss",documentName:"Actor",type:"npc",name:"Guardiano",system:{},
        items:new Collection([[item.id,item]]),_source:{_id:"Boss",type:"npc",items:[itemSource]},
        async updateEmbeddedDocuments(type,updates,options) {
            writes.push({type,updates,options});
            Object.assign(flags,updates[0].flags[name]);
        }};
    const engine = {version:1,sdk:value.sdk,validate(program,activities,options) {
        checked.push({item:options.item,activities});
        if (program.activity && !Object.hasOwn(activities,program.activity)) throw Error("Attività mancante");
        return program;
    }};
    const settings=new Map([[SETTINGS.SYNC_MODE,"bidirectional"],[SETTINGS.CAMPAIGN_ID,"local-test"],[SETTINGS.INVENTORY_SYNC_SECRET,"fixture"]]);
    const gm = {id:"gm",isGM:true};
    const modules=new Map([[name,{active:true,api:{program:engine}}]]);
    globalThis.game={user:gm,users:{activeGM:gm},actors:new Collection([[owner.id,owner]]),scenes:[],system:{id:"dnd5e",version:"5.3.3"},
        version:"14.367",world:{id:"test"},modules,settings:{get:(_m,key)=>settings.get(key),set:async(_m,key,v)=>settings.set(key,v)}};
    globalThis.foundry={utils:{deepClone:structuredClone,getProperty:(o,p)=>p.split(".").reduce((v,k)=>v?.[k],o)}};
    let command;
    t.mock.method(globalThis,"fetch",async (url,options={})=>{
        const {pathname}=new URL(url);
        const json=data=>Response.json({ok:true,...data});
        if (pathname==="/api/managed-actor-commands/test") return json({commands:[command]});
        if (pathname==="/api/managed-actor-commands/test/ack") {
            receipts.push(...JSON.parse(options.body).results);
            return json({});
        }
        assert.equal(pathname,"/api/managed-actors/test/boss");
        sent.push(JSON.parse(options.body).definition);
        return json({saved:true,revision:sent.length});
    });
    t.mock.method(console,"info",()=>{});
    async function run(next=request()) {
        command=next;
        const before=receipts.length;
        await pullManagedActorCommandsNow();
        assert.equal(receipts.length,before+1);
        return receipts.at(-1);
    }
    return {owner,item,flags,writes,checked,engine,sent,modules,run};
}

test("Karla · dal comando approvato alla riserva leggendaria, una sola spesa e nessun doppione",async t=>{
    const {owner,item,flags,writes,run,modules,engine,sent}=fixture(t);
    const {validatePlan,templates}=await import("../../khuzoe-automations/scripts/composer/khuzoe-rules.mjs");
    const {legendary}=await import("../../khuzoe-automations/scripts/composer/runtime.mjs");
    const {finishSave,saveResolved}=await import("../../khuzoe-automations/scripts/composer/failures.mjs");
    modules.get(name).api.composition={version:1,catalog:4,native:true,validate:validatePlan};
    Object.assign(owner,{name:"Karla",isOwner:true,uuid:"Actor.Boss",effects:new Map()});
    item.actor=owner;
    const command={...request(),npcLink:1,patches:[{path:"flags.khuzoe-automations.composition",
        baseValue:{version:1,rules:[]},value:{version:1,rules:structuredClone(templates.legendary.rules)}}]};
    assert.equal((await run(command)).status,"conflict");
    const legres={max:3,spent:0};
    owner.system.resources={legres};
    engine.inspectProfile=()=>({state:"protected"});
    assert.equal((await run(command)).status,"conflict");
    delete engine.inspectProfile;
    assert.equal(writes.length,0);
    const result=await run(command);
    assert.equal(result.status,"applied",result.error);
    assert.equal((await run(command)).status,"applied");
    assert.equal(writes.length,1);
    assert.deepEqual(flags.composition,command.patches[0].value);
    assert.deepEqual(sent.at(-1).items[0].definition.flags[name].composition,flags.composition);
    assert.equal(legendary(owner),item);
    let payments=0;
    owner.update=async patch=>{legres.spent=patch["system.resources.legres.spent"];payments++;return true;};
    for(const [total,accept,expected,n] of [[15,true,true,0],[7,false,false,1],[9,true,true,1],[11,true,true,1],[4,true,true,1],[2,true,false,0]]){
      let asked=0;
      const choose=async()=>{asked++;return accept;},roll={total};
      const attempt=()=>finishSave(owner,roll,15,legendary(owner),{choose});
      await Promise.all([attempt(),attempt()]);
      assert.equal(saveResolved(roll,15),expected);
      assert.equal(asked,n);
    }
    assert.equal(payments,3);
    assert.equal(legres.spent,3);
});
test("TS autonomo con CD · esito in chat, nessuna doppia spesa sullo stesso tiro",async t=>{
    const {owner,item}=fixture(t);
    const {installFailures,saveResolved}=await import("../../khuzoe-automations/scripts/composer/failures.mjs");
    const old=globalThis.Hooks;
    t.after(()=>{globalThis.Hooks=old;});
    let callback,asked=0;
    globalThis.Hooks={on:(name,fn)=>{assert.equal(name,"dnd5e.rollSavingThrow");callback=fn;}};
    installFailures(a=>a===owner?item:null,{choose:async()=>{asked++;return true;}});
    owner.isOwner=true;
    const uses={max:3,spent:0};
    owner.system.resources={legres:uses};
    owner.update=async p=>{uses.spent=p["system.resources.legres.spent"];};
    const save=(opts={},flags={})=>({total:9,options:{targetValue:15,...opts},
      parent:{isAuthor:true,flags:{dnd5e:{roll:{type:"save"}},...flags},
        async setFlag(scope,path,value){assert.equal(scope,"dnd5e");assert.equal(path,"roll.forceSuccess");this.flags.dnd5e.roll.forceSuccess=value;}}});
    const roll=save(),already=save({},{dnd5e:{roll:{type:"save",forceSuccess:true}}});
    callback([roll,roll,already,save({targetValue:null}),save({},{[name]:{saveKey:"bridge"}})],{subject:owner});
    await new Promise(resolve=>setTimeout(resolve,12));
    assert.equal(asked,1);assert.equal(uses.spent,1);
    assert.equal(saveResolved(roll,15),true);assert.equal(saveResolved(already,15),true);
    assert.equal(roll.parent.flags.dnd5e.roll.forceSuccess,true);
});
test("capability e programma passano nella scheda prima della conferma, il replay non riscrive",async t=>{
    const {owner,item,flags,writes,checked,sent,run}=fixture(t);
    await syncManagedActorNow(owner,{forceContentSync:true});
    assert.equal(sent[0].editor.automation.program,1);
    assert.equal(sent[0].editor.automation.sdk,value.sdk);
    assert.ok(!Object.hasOwn(sent[0].items[0].definition.flags[name],"program"));
    assert.equal((await run()).status,"applied");
    assert.equal(checked[0].item,item);
    assert.equal(checked[0].activities.use.type,"utility");
    assert.deepEqual(writes,[{type:"Item",updates:[{_id:item.id,flags:{[name]:{program:value}}}],options:{criptaWikiSyncCommand:true}}]);
    assert.equal(flags.marker,"untouched");
    assert.deepEqual(sent.at(-1).items[0].definition.flags[name].program,value);
    assert.equal((await run()).status,"applied");
    assert.equal(writes.length,1);
    const other=request();
    other.patches[0].value.manifest.rules[0].steps[0].args.amount=6;
    assert.equal((await run(other)).status,"conflict");
    assert.equal(writes.length,1);
});

test("rifiuta schede, destinazioni e meccaniche non più valide prima della prima scrittura",async t=>{
    const {flags,writes,run}=fixture(t);
    for (const change of [{target:{itemId:"deleted",transferId:"original"}},{target:{itemId:"ability",transferId:"changed"}},
        {worldId:"another"},{campaignId:"another"},{foundryActorId:"boss"}]) {
        assert.equal((await run({...request(),...change})).status,"conflict");
    }
    for (const extra of [{composition:{rules:[{}]}},{npcRules:{activities:{use:{}}}}]) {
        Object.assign(flags,extra);
        assert.equal((await run()).status,"conflict");
        delete flags[Object.keys(extra)[0]];
    }
    const missing=request();missing.patches[0].value.activity="removed";
    assert.match((await run(missing)).error,/Attività mancante/);
    const incompatible=request();incompatible.patches[0].value.sdk="other";
    assert.equal((await run(incompatible)).status,"failed");
    assert.equal(writes.length,0);
});

test("nessun collegamento parziale né tramite editor libero, neppure per l’admin",async t=>{
    const {writes,run,item}=fixture(t);
    for(const variant of [{baseValue:{}},{path:path+".entry"},{path:"flags.khuzoe-automations"},{op:"delete"}]){
        const change=request();Object.assign(change.patches[0],variant);
        assert.equal((await run(change)).status,"failed");
    }
    const mixed=request();mixed.patches.push({path:"name",value:"Rinominato",baseValue:"Soffio"});
    assert.equal((await run(mixed)).status,"failed");
    assert.equal((await run({...request(),nativeEditorVersion:1})).status,"failed");
    assert.equal(writes.length,0);
    for(const field of [path,path+".manifest.rules","flags.khuzoe-automations"]) {
        assert.equal(nativeEditablePath("Item",field,{isAdmin:true}),false);
        assert.throws(()=>nativeValidateChanges(item.toObject(),{type:"Item"},[{op:"set",path:field,baseExists:false,value}],{isAdmin:true}));
    }
});

test("non annuncia un motore disattivato, senza validatore o in conflitto con Midi",async t=>{
    const {owner,sent,modules,writes,run,engine}=fixture(t);
    for (const mutate of [()=>modules.set("midi-qol",{active:true}),()=>{modules.delete("midi-qol");delete engine.validate;},()=>modules.delete(name)]){
        mutate();
        await syncManagedActorNow(owner,{forceContentSync:true});
        assert.equal(sent.at(-1).editor.automation.program,undefined);
        assert.equal((await run()).status,"failed");
    }
    assert.equal(writes.length,0);
});

test("soltanto la voce già gestita riceve programManaged e il motore la ricontrolla alla ricezione",async t=>{
    const {owner,item,sent,engine,writes,run}=fixture(t);
    engine.isManaged=entry=>entry===item;
    engine.validate=(_value,_activities,{item})=>{
        if (engine.isManaged(item)) throw Error("Capacità già gestita");
    };
    const other={...item,id:"second",name:"Ruggito"};
    owner.items.set(other.id,other);
    await syncManagedActorNow(owner,{forceContentSync:true});
    assert.equal(sent[0].items[0].definition.programManaged,true);
    assert.ok(!Object.hasOwn(sent[0].items[1].definition,"programManaged"));
    assert.match((await run()).error,/già gestita/);
    assert.equal(writes.length,0);
});

test("la coda segnala il rifiuto di Foundry se il dato non persiste",async t=>{
    const {owner,sent,run}=fixture(t);
    owner.updateEmbeddedDocuments=async()=>{};
    const result=await run();
    assert.equal(result.status,"failed");
    assert.match(result.error,/conservato/);
    assert.equal(sent.length,0);
});

test("un collegamento attivo impedisce di aggiungere regole sovrapposte o rimuovere l’attività",async t=>{
    const {item,flags,writes,run}=fixture(t);
    flags.program=structuredClone(value);
    const changes=[
        {path:"flags.khuzoe-automations.composition",baseValue:{version:1,rules:[]},value:{version:1,rules:[{}]}},
        {path:"flags.khuzoe-automations.npcRules",baseValue:{version:1,activities:{}},value:{version:1,activities:{use:{}}}},
        {path:"system.activities",baseValue:item._source.system.activities,value:{}}
    ];
    for (const change of changes) {
        assert.notEqual((await run({...request(),patches:[change]})).status,"applied");
        assert.throws(()=>nativeValidateChanges(item.toObject(),{type:"Item"},[{op:"set",baseExists:true,...change}],{isAdmin:true}));
    }
    assert.equal(writes.length,0);
});

const runtime=new URL("../../khuzoe-automations/scripts/blocks/binding.mjs",import.meta.url);
test("la coda accetta la validazione del motore Khuzoe locale e blocca un’operazione inesistente",
    {skip:!existsSync(runtime)},async t=>{
    const {engine,run,writes}=fixture(t);
    const {SDK,validateBinding}=await import(runtime.href);
    engine.sdk=SDK;
    engine.validate=validateBinding;
    const invalid=request();
    invalid.patches[0].value.manifest.rules[0].steps[0].op="unsupported";
    assert.equal((await run(invalid)).status,"failed");
    assert.equal(writes.length,0);
    assert.equal((await run()).status,"applied");
    assert.equal(writes.length,1);
});
