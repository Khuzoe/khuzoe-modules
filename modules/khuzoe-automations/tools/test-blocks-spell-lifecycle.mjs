import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules as spells,tickId,spellLifecycleIds,spellEventLinks} from "../scripts/blocks/spells.mjs";
import {rules as scenes,areaLifecycleIds,areaEventId} from "../scripts/blocks/scenes.mjs";
import {rules as legacy} from "../scripts/blocks/legacy-spells.mjs";
import {library,spellAreas} from "../scripts/engine/spell-library.mjs";
import {zones} from "../scripts/engine/zone-rules.mjs";
import {triggerZone} from "../scripts/engine/zones.mjs";

const book=compile(JSON.parse(JSON.stringify([...spells,...scenes,...legacy])));
const replay=async(id,input={},answers={})=>{
 const log=[];
 const ports=Object.fromEntries(book.describe(id).ports.map(key=>[key,args=>{
   log.push([key,args]);
   const value=Object.hasOwn(answers,key)?answers[key]:true;
   return typeof value==="function"?value(args):value;
 }]));
 const result=await book.run(id,input,ports);
 return {result,log,keys:log.map(([key])=>key),args:key=>log.find(([k])=>k===key)?.[1]};
};
for(const [id,s] of Object.entries(library)){
 for(const link of [...spellLifecycleIds(s),...areaLifecycleIds(id)])book.describe(link);
}
assert.equal(tickId("regenerate","end"),undefined);
const tick=(name,input,answers)=>replay(tickId(name,"start")??tickId(name,"end"),input,answers);
assert.equal((await tick("charge",{elapsed:4})).args("effect.update").elapsed,5);
assert.equal((await tick("regenerate")).args("healing.grant").amount,1);
assert.deepEqual((await tick("vines",{level:5})).args("roll.resolve").damage,[[5,6,"piercing"]]);
for(const n of [10,11])assert.equal(!!(await tick("blink",{},{"dice.roll":n})).args("effect.apply"),n===11);
for(let n=1;n<=10;n++){
 const reality=await tick("reality",{},{"dice.roll":n});
 assert.equal(reality.log.filter(([k])=>k==="roll.resolve").length,1);
 assert.equal(!!reality.args("condition.apply"),n>=6&&n<=8);
 const confused=await tick("confusion",{},{"dice.roll":({formula})=>formula==="1d8"?7:n});
 assert.equal(confused.keys.length,n===1?3:2);
 if(n===1)assert.equal(confused.args("notice.show").text,"Movimento verso O");
}
for(const name of ["immolation","weird","disease","stone"]){
 for(const answer of [true,false,null]){
   const out=await tick(name,{success:2,failure:2,name:"Status",dc:16},{"save.roll":answer});
   if(answer==null)assert.deepEqual(out.keys,["save.roll"]);
   else if(answer)assert.deepEqual(out.keys,["save.roll","effect.remove"]);
   else if(["stone","disease"].includes(name))assert.deepEqual(out.keys,["save.roll","effect.apply","effect.remove"]);
   else assert.deepEqual(out.keys,["save.roll","roll.resolve"]);
 }
}
assert.deepEqual((await tick("stone",{failure:1},{"save.roll":false})).args("effect.update"),{values:{failure:2}});
assert.deepEqual((await replay("spell.discharge",{completed:false})).keys,[]);
assert.deepEqual((await replay("spell.after-cast",{weapon:true,hits:2,next:true})).result,{targets:1,index:0});
assert.deepEqual((await replay("spell.linked",{loss:6,owner:false})).keys,["notice.show"]);
assert.deepEqual((await replay("spell.recovery",{longRest:true,recovery:3})).args("effect.update"),{recovery:2,penalty:-2});
assert.deepEqual((await replay("spell.cap",{type:"necrotic",amount:16,hp:8,temporary:3,minimum:1,failed:true,duration:20},
 {"damage.calculate":16})).args("damage.pure"),{amount:10,hp:1,temporary:0});
assert.deepEqual((await replay("spell.hit-dice",{count:3,maximum:2,formula:"3d6"})).keys,[]);
assert.deepEqual((await replay("spell.hit-dice",{count:2,maximum:2,formula:"2d6"},{"dice.roll":9})).keys,
 ["resource.spend","dice.roll","healing.grant"]);
assert.deepEqual((await replay("spell.grant",{amount:3,clear:["prone"]})).keys,["healing.grant","condition.clear"]);
const route=(args)=>book.runSync("spell.cast.route",{save:true,nativeSave:true,half:true,damage:true,...args});
assert.equal(route({}).notifyHalf,true);
assert.equal(route({parts:true}).extra,false);
assert.equal(route({rolled:true}).extra,false);
assert.equal(route({follow:true}).native,false);

const enter=(id,config={},answers={})=>replay(areaEventId(id),{
 phase:"enter",hostile:true,level:5,intervals:1,remaining:2,apply:true,...config
},{"roll.resolve":{completed:true,failed:true},...answers});
const active={...zones,...spellAreas};
let total=0;
for(const [id,s] of Object.entries(active)){
 if(!areaEventId(id))continue;
 total++;
 for(const phase of ["initial","enter","start","left","end","distance"]){
   const out=await enter(id,{phase,hostile:!s.allies});
   assert.equal(out.keys.includes("roll.resolve"),phase!=="left"&&!!s.events?.includes(phase),id+" · "+phase);
 }
}
assert.equal((await enter("web",{phase:"left"})).keys[0],"effect.remove");
assert.deepEqual((await enter("snare",{phase:"left"})).keys,[]);
assert.equal((await enter("evards-black-tentacles",{existing:true})).args("roll.resolve").skipSave,true);
assert.equal((await enter("cordon-of-arrows")).args("resource.update").remaining,1);
assert.equal((await enter("cordon-of-arrows",{},{"roll.resolve":null})).args("resource.update"),undefined);
assert.equal((await enter("cordon-of-arrows",{remaining:0})).args("roll.resolve"),undefined);
assert.equal((await enter("zone-of-truth",{alreadyCast:true})).args("roll.resolve"),undefined);
assert.equal((await enter("moonbeam",{},{"turn.claim":false})).args("roll.resolve"),undefined);
assert.equal((await enter("spirit-guardians",{hostile:false})).args("roll.resolve"),undefined);
assert.equal((await enter("spike-growth",{phase:"distance",intervals:3})).args("roll.resolve").damage.count,6);
assert.equal((await enter("hunger-of-hadar",{phase:"end"})).args("roll.resolve").save,"dex");
assert.deepEqual((await replay("scene.summon.place",{duration:60,focus:false},{"summon.place":2,"dependent.link":false})).keys,
 ["summon.place","effect.create","dependent.link","summon.cleanup"]);

assert.deepEqual((await replay("legacy.grease.move",{phase:"end",turn:"1",seen:true})).keys,[]);
assert.deepEqual((await replay("legacy.grease.move",{phase:"enter",turn:"1",seen:true,dc:17},{"save.roll":false})).keys,
 ["save.roll","condition.apply"]);
assert.deepEqual((await replay("legacy.grease.move",{phase:"end",turn:"1",dc:17},{"save.roll":null})).keys,["save.roll"]);
assert.deepEqual((await replay("legacy.guardian-of-faith.cast",{},{"summon.place":false})).keys,
 ["summon.create","summon.place","summon.cleanup"]);
assert.deepEqual((await replay("legacy.guardian-of-faith.trigger",{duplicate:false,spent:60})).keys,[]);
assert.deepEqual((await replay("legacy.guardian-of-faith.trigger",{dc:18,spent:59})).args("activity.roll"),{dc:18,consume:false});
assert.equal(book.runSync("legacy.aura-of-life.enter",{remaining:42}).resistance,"necrotic");
assert.equal(book.runSync("legacy.circle-of-power.save",{magical:true}).type,"advantage");
assert.equal(book.runSync("legacy.aura-of-life.protect",{maximum:true,value:-5}).replace,0);
assert.deepEqual((await replay("legacy.sanctuary.cast",{existing:true})).keys,["effect.remove","effect.apply"]);
assert.equal((await replay("legacy.death-ward.cast")).args("effect.apply").seconds,28800);

// Exercise region entry/exit through adapters without a world or document writes.
const scope="khuzoe-automations",created=[],deleted=[],links=[];
const scene={tokens:new Map(),regions:new Map()};
const actor={effects:[]},token={parent:scene,id:"token",actor},origin={id:"source",actor:{}};
scene.tokens.set(origin.id,origin);
const region={id:"zone",uuid:"region",parent:scene,flags:{[scope]:{spellArea:{engine34:true,rule:"silence",sourceTokenId:origin.id,
 itemUuid:"spell",controller:"focus",slot:2}}}};
scene.regions.set(region.id,region);
globalThis.game={user:{isGM:true}};
const focus={uuid:"focus"};
globalThis.fromUuid=async id=>id==="focus"?focus:{actor:{},uuid:"spell",name:"Silence"};
globalThis.cat={utils:{
 effectUtils:{createEffects:async(a,docs)=>{created.push(...docs);a.effects.push(...docs);return docs;}},
 documentUtils:{makeDependent:async(parent,docs)=>links.push([parent,...docs]),deleteDocument:async e=>deleted.push(e)}
}};
await triggerZone(region,token,"enter");
await triggerZone(region,token,"start");
assert.equal(created.length,1);
assert.deepEqual(created[0].statuses,["deafened"]);
assert.equal(links[0][0],focus);
await triggerZone(region,token,"left");
assert.equal(deleted[0],created[0]);
console.log("OK · spell lifecycle and "+total+" area programs");
