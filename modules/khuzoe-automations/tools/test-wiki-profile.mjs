// Isolated Foundry boundary tests. No ready hook, sockets, live documents or world.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {nativeEqual,nativeGet,nativeSet} from "../../cripta-wiki-sync/scripts/services/npc-native-model.mjs";

const scope="khuzoe-automations", sync="cripta-wiki-sync", profile="flags."+scope+".profileSetup";
const settings=new Map(), module={active:true,api:{}};
globalThis.Hooks={on(){},once(){}};
globalThis.foundry={utils:{deepClone:structuredClone,getProperty:nativeGet,setProperty:nativeSet},applications:{api:{}}};
globalThis.game={system:{id:"dnd5e"},world:{id:"local"},user:{isGM:true},time:{},actors:new Map(),packs:new Map(),
  modules:new Map([[scope,module],["midi-qol",{active:false}]]),
  settings:{register:(_s,k,def)=>settings.set(k,def),get:(_s,k)=>settings.get(k)?.default}};
const {getSupportedAutomation}=await import("../scripts/main.mjs");
const {standardRule,keyFor}=await import("../scripts/engine/standard.mjs");
const {registerSheetRules}=await import("../scripts/engine/sheet.mjs");
const {registerExtensions}=await import("../scripts/engine/extension.mjs");
const {bound:boundActivity}=await import("../scripts/engine/bindings.mjs");
const {SDK:programSDK,validateBinding}=await import("../scripts/blocks/binding.mjs");
const profiles=await import("../scripts/engine/wiki-profile.mjs");
let enabled=true;
registerSheetRules(()=>enabled);
registerExtensions(()=>enabled);

// Run the actual private API and command handlers without initializing either
// module's other services. Fail loudly if their integration points move.
function section(source,first,next) {
  source=source.replaceAll("\r\n","\n");
  const start=source.indexOf(first),end=source.indexOf(next,start+first.length);
  assert.ok(start>=0&&end>start,"Missing integration point: "+first);
  return source.slice(start,end);
}
const main=readFileSync(new URL("../scripts/main.mjs",import.meta.url),"utf8");
const service=readFileSync(new URL("../../cripta-wiki-sync/scripts/services/managed-actor-sync.js",import.meta.url),"utf8");
runInNewContext(section(main,"const isManaged = (item,activity)","\n  }\n  if (module && game.user?.isGM"),{
  ...profiles,module,game,programSDK,getSupportedAutomation,standardRule,boundActivity,validateBinding,installWikiPrograms(){}
});
const send=runInNewContext([
  section(service,"const PROGRAM_PATH =","const linkingPrograms ="),
  "const linkingPrograms = new WeakSet();",
  section(service,"function getItemTransferId(","function isCustomIconSource("),
  section(service,"function managedProgramApi(","    if (command.nativeSheetVersion) return applyNpcNativeSheet("),
  'throw Error("Unexpected route"); } applyManagedActorCommand'
].join("\n"),{game,foundry,structuredClone,nativeEqual,MODULE_ID:sync,sanitizeId:id=>id,
  getCampaignId:()=>"test",isTemporaryWikiActor:a=>!!a.isToken,readManagedCommandPath:nativeGet});
const api=module.api.program;
assert.equal(api.revision,2);
const setting=(key,value)=>settings.get(key).onChange(value);
function fixture(identifier="alert",type="feat",rules="2014"){
  const writes=[];
  const actor={id:"npc",type:"npc",system:{},items:new Map(),isOwner:true,async updateEmbeddedDocuments(kind,changes,options){
    assert.equal(kind,"Item");
    assert.equal(changes.length,1);
    assert.equal(options.criptaWikiSyncCommand,true);
    const [{_id,...patch}]=changes;
    assert.equal(_id,item.id);
    writes.push(structuredClone(patch));
    for(const [path,value] of Object.entries(patch)){
      if(path.startsWith("system.activities."))item.system.activities.set(value._id,{...value,id:value._id});
      else nativeSet(item,path,structuredClone(value));
    }
    return [item];
  }};
  const item={id:"feature",uuid:"Actor.npc.Item.feature",actor,parent:actor,name:identifier,type,isOwner:true,
    flags:{[scope]:{},[sync]:{transferId:"transfer"}},effects:[],
    system:{identifier,source:{rules},type:{value:type},activities:new Map()},
    get _source(){return {flags:this.flags,effects:this.effects,system:{...this.system,activities:Object.fromEntries(this.system.activities)}};}};
  actor.items.set(item.id,item);game.actors.set(actor.id,actor);
  return {actor,item,writes,flags:item.flags[scope],add(data={}){
    item.system.activities.set("act",{id:"act",type:"utility",...data});
  }};
}
function request(item){
  const info=api.inspectProfile(item);
  assert.equal(info?.state,"setup");
  assert.ok(!("patch" in info));
  return {kind:"item.update",foundryActorId:item.actor.id,actorId:item.actor.id,worldId:"local",campaignId:"test",
    target:{itemId:item.id,transferId:"transfer"},patches:[{op:"set",path:profile,baseValue:null,value:structuredClone(info.offer)}]};
}

// Selection, edition priority, competing automation and suppression.
{
  const {item,add}=fixture("bless","spell","2024");
  add();
  assert.equal(api.inspectProfile(item).state,"managed");
  assert.throws(()=>api.validate({activity:"act"},item.system.activities,{item}),/duplicato/);
  const rule=standardRule(item);
  assert.equal(String(rule.edition),"2024");
  setting("excludedExtensions",[keyFor(rule.edition,rule.type,rule.id)]);
  assert.equal(api.inspectProfile(item).state,"review");
  setting("excludedExtensions",[]);
  assert.equal(api.inspectProfile(fixture("heat-metal","spell","2024").item).state,"review");
  assert.equal(api.inspectProfile(fixture("custom-no-profile").item),undefined);
}
for(const id of ["elven-accuracy","remarkable-athlete","evasion"]){
  const {item,actor}=fixture(id);
  assert.equal(api.inspectProfile(item,new Map()).state,"managed",id);
  item.isSuppressed=true;
  assert.notEqual(api.inspectProfile(item,new Map())?.state,"managed",id);
  item.isSuppressed=false;
  const rule=standardRule(item);
  setting("excludedExtensions",[keyFor(rule.edition,rule.type,rule.id)]);
  assert.notEqual(api.inspectProfile(item,new Map())?.state,"managed",id);
  setting("excludedExtensions",[]);
  if(id==="evasion"){
    const duplicate={...item,id:"copy"};
    actor.items.set(duplicate.id,duplicate);
    const cache=new WeakMap();
    assert.equal([item,duplicate].filter(i=>api.inspectProfile(i,cache)?.state==="managed").length,1);
  }
}
{
  const {item,add}=fixture("custom-no-profile");
  add();
  assert.equal(api.isManaged(item,item.system.activities.get("act")),false);
  setting("activityBindings",[{key:item.uuid+"#act",group:"targets",ops:[["roll","1d6"]]}]);
  assert.equal(api.inspectProfile(item).state,"managed");
  assert.throws(()=>api.validate({activity:"act"},item.system.activities,{item}),/duplicato/);
  setting("activityBindings",[]);
}
for(const mutate of [
  x=>{x.flags.manualOnly=true;},x=>{x.flags.profileSetup={version:1};},
  x=>{x.item.flags.itemacro={macro:{command:"existing"}};},
  x=>x.add({flags:{"chris-premades":{info:{identifier:"test"}}}}),
  x=>x.add({midiProperties:{automationOnly:true}})
]){
  const x=fixture("custom-no-profile");x.add();mutate(x);
  assert.equal(api.isManaged(x.item),true);
  assert.throws(()=>api.validate({activity:"act"},x.item.system.activities,{item:x.item}),/duplicato/);
}
for(const flag of [{program:{}},{composition:{rules:[{}]}},{npcRules:{activities:{act:{}}}}]){
  const {item,flags}=fixture();Object.assign(flags,flag);
  assert.equal(api.inspectProfile(item),undefined);
}
for(const mutate of [
  x=>{x.item.effects=[{name:"Other"}];},x=>x.add({effects:[{}]}),x=>x.add({midiProperties:{automationOnly:true}}),
  x=>{x.flags.manualOnly=true;},x=>{x.item.flags.cat={automation:{source:"other"}};},
  x=>{x.item.flags.itemacro={macro:{command:"already automated"}};},x=>{x.flags.compatibility={};},
  x=>{x.flags.sheet={version:33};},x=>{x.flags.profileSetup={version:1};}
]){
  const x=fixture();mutate(x);assert.notEqual(api.inspectProfile(x.item)?.state,"setup");
}
for(const key of ["completeSheet","extendActivities"]){
  setting(key,false);
  assert.notEqual(api.inspectProfile(fixture().item)?.state,"setup");
  setting(key,true);
}
enabled=false;
assert.notEqual(api.inspectProfile(fixture().item)?.state,"setup");
enabled=true;

// A stale, non-GM, concurrent, malicious or misdirected approval cannot write.
for(const mutate of [
  (x,c)=>{c.foundryActorId="wrong";},(x,c)=>{c.actorId="wrong";},(x,c)=>{c.campaignId="wrong";},
  (x,c)=>{c.worldId="wrong";},(x,c)=>{c.target.transferId="wrong";},(x,c)=>{c.target.itemId="missing";},
  (x,c)=>{c.nativeSheetVersion=1;},(x,c)=>{c.nativeEditorVersion=1;},(x,c)=>{c.kind="actor.update";},
  (x,c)=>{c.patches.push({path:"system.level",value:20});},(x,c)=>{c.patches[0].baseValue={};},
  (x,c)=>{c.patches[0].path+=".changes";},(x,c)=>{c.patches[0].op="delete";},
  (x,c)=>{c.patches[0].value.sdk="different";},(x,c)=>{c.patches[0].value.changes=["+500"];},
  (x,c)=>{c.patches[0].value.patch={"system.uses.max":"500"};},
  x=>{x.item.system.identifier="tough";},x=>{x.flags.manualOnly=true;},x=>{x.flags.program={};},
  x=>{x.flags.composition={rules:[{}]};},x=>{x.flags.npcRules={activities:{act:{}}};},
  x=>{x.item.effects=[{name:"Added after approval"}];},x=>{x.flags.profileSetup={version:1};},
  x=>{x.actor.type="character";},x=>{x.actor.isToken=true;}
]){
  const x=fixture(),command=request(x.item);mutate(x,command);
  assert.notEqual((await send(command)).status,"applied",String(mutate));
  assert.equal(x.writes.length,0,String(mutate));
}
{
  const {item,writes,actor}=fixture(),command=request(item);
  game.user.isGM=false;
  assert.throws(()=>api.prepareProfile(item));
  assert.notEqual((await send(command)).status,"applied");
  game.user.isGM=true;
  assert.throws(()=>api.prepareProfile({...item}));
  for(const [object,key,value] of [[module,"active",false],[game.modules.get("midi-qol"),"active",true],
    [module.api,"program",{...api,revision:1}],[actor,"type","character"],[actor,"isToken",true]]){
    const previous=object[key];object[key]=value;
    assert.notEqual((await send(command)).status,"applied");
    object[key]=previous;
  }
  assert.equal(writes.length,0);
}
{
  const {actor,item,writes}=fixture(),command=request(item);
  const update=actor.updateEmbeddedDocuments;
  actor.updateEmbeddedDocuments=async()=>{};
  assert.equal((await send(command)).status,"failed");
  actor.updateEmbeddedDocuments=update;
  const first=send(command);
  assert.equal((await send(command)).status,"conflict");
  assert.equal((await first).status,"applied");
  assert.equal(writes.length,1);
  assert.equal(item.effects[0].system.changes[0].key,"system.attributes.init.bonus");
  assert.equal(Number(item.effects[0].system.changes[0].value),5);
  assert.deepEqual(Object.keys(writes[0]).sort(),["effects",profile,"flags."+scope+".sheet"].sort());
  assert.equal((await send(command)).status,"applied");
  assert.equal(writes.length,1);
}
for(const [id,type] of [["augury","spell"],["second-wind","feat"]]){
  const {item,writes}=fixture(id,type,"2024"),command=request(item);
  assert.equal(command.patches[0].value.edition,"2014");
  assert.equal((await send(command)).status,"applied",id);
  assert.equal(item.system.activities.size,1);
  assert.equal(item.system.source.rules,"2024");
  if(id==="second-wind"){
    assert.equal(Number(item.system.uses.max),1);
    item.system.uses.spent=1;
  }
  assert.equal((await send(command)).status,"applied",id);
  if(id==="second-wind")assert.equal(item.system.uses.spent,1);
  item.system.activities.clear();
  assert.equal(api.inspectProfile(item).state,"review");
  assert.equal((await send(command)).status,"conflict");
  assert.equal(writes.length,1);
}
{
  // A pre-update hook that retains flags but discards a field must not
  // cause either initial installation or retry to claim success.
  const {item,actor,writes}=fixture("second-wind"),command=request(item);
  const update=actor.updateEmbeddedDocuments;
  actor.updateEmbeddedDocuments=async(...args)=>{await update(...args);delete item.system.uses;};
  assert.equal((await send(command)).status,"failed");
  assert.equal((await send(command)).status,"conflict");
  assert.equal(writes.length,1);
}
for(const flags of [{itemacro:{macro:{command:"custom"}}},{itemacro:{macro:{data:{command:"legacy"}}}},{cat:{automation:{source:"other"}}},
  {"chris-premades":{info:{identifier:"test"}}}]){
  const {item,add}=fixture();
  add({flags});
  assert.equal(api.inspectProfile(item).state,"protected");
}
{
  const {item,writes}=fixture(),command=request(item);
  assert.equal((await send(command)).status,"applied");
  item.effects=[];
  assert.notEqual((await send(command)).status,"applied","A receipt alone cannot confirm a removed effect.");
  assert.equal(writes.length,1);
}
{
  const {item,actor,writes}=fixture("resilient");
  actor.system.abilities={dex:{value:14},wis:{value:20},str:{value:12}};
  const info=api.inspectProfile(item);
  assert.equal(info.state,"setup");
  assert.deepEqual(info.choices.map(c=>c.offer.choice),["str","dex"]);
  const value=info.choices[1].offer;
  const command={kind:"item.update",foundryActorId:actor.id,actorId:actor.id,worldId:"local",campaignId:"test",
    target:{itemId:item.id,transferId:"transfer"},patches:[{op:"set",path:profile,baseValue:null,value}]};
  actor.system.abilities.dex.value=20;
  assert.equal((await send(command)).status,"conflict");
  actor.system.abilities.dex.value=14;
  assert.equal((await send(command)).status,"applied");
  assert.equal((await send(command)).status,"applied");
  assert.equal(writes.length,1);
  assert.deepEqual(item.effects[0].system.changes.map(c=>c.key),["system.abilities.dex.value","system.abilities.dex.proficient"]);
  assert.equal(item.effects[0].flags[scope].sheetChoice,"dex");
}
{
  for(const id of ["athlete","observant"]){
    const {item,actor}=fixture(id);
    actor.system.abilities=Object.fromEntries(["str","dex","int","wis"].map(id=>[id,{value:14}]));
    const plans=api.inspectProfile(item).choices;
    assert.equal(plans.length,2);
    const value=plans[0].offer;
    const command={kind:"item.update",foundryActorId:actor.id,actorId:actor.id,worldId:"local",campaignId:"test",
      target:{itemId:item.id,transferId:"transfer"},patches:[{op:"set",path:profile,baseValue:null,value}]};
    assert.equal((await send(command)).status,"applied",id);
    assert.ok(item.effects.some(e=>e.flags[scope].sheetChoice===value.choice));
    if(id==="athlete")assert.ok(item.system.activities.size);
    else assert.ok(item.effects.some(e=>e.flags[scope].sheetTransfer));
  }
}
{
  const {item}=fixture("blessed-healer");
  assert.equal(api.inspectProfile(item).state,"managed");
  item.isSuppressed=true;
  assert.notEqual(api.inspectProfile(item).state,"managed");
}
{
  const {activateCombat}=await import("../scripts/runtime/combat-provider.mjs");
  const {installDispatch}=await import("../scripts/mf-dispatch.mjs");
  const {NPC_IDS}=await import("../scripts/homebrew-npcs.mjs");
  activateCombat({source:"khuzoe"});
  installDispatch(()=>{throw Error("La verifica non deve eseguire un comando");});
  for(const [id,required] of [[NPC_IDS.nanissSummon,[NPC_IDS.nanissAura]],[NPC_IDS.nanissMultiattack,[NPC_IDS.purifyingStrike]],
     [NPC_IDS.spiritMultiattack,[NPC_IDS.energeticStrike]],[NPC_IDS.elathelMultiattack,[NPC_IDS.psychicMelee,NPC_IDS.psychicRanged]]]){
    const {item,actor}=fixture(id);
    assert.notEqual(api.inspectProfile(item)?.state,"managed",id);
    for(const k of required)actor.items.set(k,{type:"feat",system:{identifier:k}});
    assert.equal(api.inspectProfile(item)?.state,"managed",id);
    assert.ok(api.isManaged(item));
    actor.items.delete(required[0]);
    assert.notEqual(api.inspectProfile(item)?.state,"managed",id);
  }
}
console.log("Wiki native profiles · selection, duplicates, competing handlers, receipts, permissions and fresh local plans OK");
