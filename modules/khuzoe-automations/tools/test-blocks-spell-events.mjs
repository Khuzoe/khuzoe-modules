import assert from "node:assert/strict";
import {compose,exportRules,describe} from "../scripts/blocks/index.mjs";
import {specialEvent,spellEventLinks} from "../scripts/blocks/spells.mjs";

for(const ids of Object.values(spellEventLinks))for(const id of ids)describe(id);
const ids=Object.values(spellEventLinks).flat();
const replay=compose(JSON.parse(JSON.stringify(exportRules(ids))));
const cast=specialEvent("spell.cast","heatMetal");
const use=specialEvent("activity.use","heatMetalPulse");
const prepare=specialEvent("spell.prepare","heatMetal");
assert.ok((await replay.run(prepare,{count:0})).reason);
assert.ok((await replay.run(prepare,{count:1})).ready);
assert.equal(specialEvent("activity.use","heatMetal"),undefined);
const follow={active:true,concentration:true,base:2,level:5,turn:"t2",previous:"t1"};
const config=await replay.run(use,follow);
assert.equal(config.scaling,3);
assert.equal(config.consume.spellSlot,false);
assert.equal(config.consume.resources,false);
assert.equal(config.configure,false);
for(const changed of [{active:false},{concentration:false},{previous:"t2"},{otherTurn:true}]){
 assert.ok((await replay.run(use,{...follow,...changed})).reason);
}
for(const key of ["heatMetalDamage","heatMetalHeld","holyWeaponBurst","chaosBoltBounce"]){
 const rider=await replay.run(specialEvent("activity.rider",key),{level:5,base:2});
 assert.equal(rider.slotGrowth,3);
 assert.deepEqual(rider.consume,{action:false,spellSlot:false,resources:false});
 assert.equal(rider.configure,false);
 assert.equal(rider.internal,key!=="chaosBoltBounce");
}
let targets=[],contacts=[],turn="",damageRolls=0;
const held=[],saves=[];
const port={
 "effect.start":({level,unhide,contacts:initial})=>{
   assert.equal(level,5);
   assert.deepEqual(unhide,["heatMetalPulse"]);
   targets=initial;
   return true;
 },
 "target.resolve":({initial})=>initial??contacts.filter(x=>x.contact).map(x=>x.uuid),
 "activity.roll":({level,targets:group})=>{
   damageRolls++;
   assert.equal(level,5);
   assert.deepEqual(group,damageRolls===1?targets:["armor","immune"]);
   return true;
 },
 "target.each":async({targets:group},ctx,apply)=>{
   const remaining=[];
   for(const uuid of group){
     const contact=await apply({damage:uuid==="immune"?0:12},uuid);
     remaining.push({uuid,contact});
   }
   return remaining;
 },
 "choice.pick":({},uuid)=>uuid==="armor"?"unable":"drop",
 "save.roll":({ability,level},uuid)=>{saves.push([ability,level,uuid]);return false;},
 "effect.remove":()=>{},
 "effect.apply":({seconds,expiry},uuid)=>held.push([seconds,expiry,uuid]),
 "effect.update":args=>{contacts=args.contacts;turn=args.lastPulseTurn;},
 "notice.show":()=>{}
};
await replay.run(cast,{level:5,targets:["armor","sword","immune"],turn:"t1"},port);
assert.equal(turn,"t1");
assert.deepEqual(contacts,[{uuid:"armor",contact:true},{uuid:"sword",contact:false},{uuid:"immune",contact:true}]);
assert.deepEqual(saves,[["con",5,"armor"]]);
assert.deepEqual(held,[[12,["turnStartSource"],"armor"]]);
await replay.run("ongoing.heat",{level:5,turn,previous:turn},port);
assert.equal(damageRolls,1);
await replay.run("ongoing.heat",{level:5,turn:"t2",previous:turn},port);
assert.equal(damageRolls,2);
assert.equal(turn,"t2");
await replay.run("ongoing.heat",{level:5,turn:"t3",previous:turn},{...port,"activity.roll":()=>false});
assert.equal(turn,"t2");
assert.equal((await replay.run("spell.proc.flame-blade",{level:6})).count,5);
assert.equal(await replay.run("spell.proc.ray-of-enfeeblement",{weapon:true,ability:"str",total:11}),5);
assert.equal(await replay.run("spell.proc.ray-of-enfeeblement",{weapon:true,ability:"dex",total:11}),undefined);
assert.equal(await replay.run("spell.proc.warding-bond.share",{last:true,assigned:5,amount:8,total:9,value:4}),3);
const added=[];
await replay.run("spell.proc.beacon-of-hope",{healing:true,rolled:-5},{"dice.maximum":()=>9,"healing.increase":x=>added.push(x.amount)});
assert.deepEqual(added,[4]);
let attacks=0;
const counter={"token.within":({feet})=>feet>=7,"damage.apply":()=>attacks++};
for(const name of ["fire-shield","shadow-of-moil"]){
 await replay.run("spell.proc."+name,{attack:true,melee:true},counter);
}
assert.equal(attacks,1);
console.log("OK · standalone spell events, Heat Metal, turn guards, scaling, owner actions and linked receipts");
