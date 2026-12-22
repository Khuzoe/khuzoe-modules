import assert from "node:assert/strict";
import {compose,exportRules,describe} from "../scripts/blocks/index.mjs";
import {specialEvent,spellEventLinks} from "../scripts/blocks/spells.mjs";

for(const ids of Object.values(spellEventLinks))for(const id of ids)describe(id);
const ids=Object.values(spellEventLinks).flat();
const replay=compose(JSON.parse(JSON.stringify(exportRules(ids))));
const proc=(id,input)=>replay.evaluate("spell.proc."+id,input);
assert.deepEqual(spellEventLinks["spell.2024.aid"],spellEventLinks["spell.2014.aid"]);
for(const edition of [2014,2024]){
 const id="standard.spell."+edition+".aid";
 const castAid=compose(JSON.parse(JSON.stringify(exportRules([id]))));
 for(let level=2;level<=9;level++){
   let bonus;
   await castAid.run(id,{level},{"targets.advise":()=>{},"hp.raiseMaximum":({amount})=>{bonus=amount;}});
   assert.equal(bonus,(level-1)*5);
   assert.deepEqual(proc("aid.request",{amount:bonus}),{level:2});
 }
}
for(const amount of [-5,0,1,4,5.5,6,39,41,45,Number.MAX_SAFE_INTEGER,"5",null])
 assert.equal(proc("aid.request",{amount}),undefined);
const aid={live:1,current:5,amount:10};
assert.deepEqual(proc("aid.upgrade",aid),{action:"apply",increase:5,seconds:28800});
assert.deepEqual(proc("aid.upgrade",{...aid,seconds:300,current:10}),{action:"apply",increase:0,seconds:300});
assert.equal(proc("aid.upgrade",{...aid,current:15}).action,"retain");
for(const change of [{live:2},{conflicting:true},{current:0}])assert.equal(proc("aid.upgrade",{...aid,...change}).action,"review");
for(const [raw,maximum,expected] of [[4,20,0],[22,20,17],[30,20,20],[10,null,5]])
 assert.equal(proc("aid.expire",{raw,maximum,amount:5}),expected);
assert.equal(proc("aid.expire",{raw:18,amount:0}),undefined);
assert.equal(proc("shield.expiry",{combat:false}).value,6);
assert.equal(proc("shield.expiry",{combat:true}).units,"turns");
assert.equal(proc("guardian-of-faith.interval",{time:11.99}),1);
assert.equal(proc("guardian-of-faith.interval",{time:12}),2);
assert.equal(proc("booming-blade.mark",{hit:false}),undefined);
assert.deepEqual(proc("booming-blade.mark",{hit:true}),{replace:true,seconds:12,end:["turnStartSource"]});
assert.equal(proc("protection-from-evil-and-good.block",{statuses:["charmed"]}),true);
assert.equal(proc("protection-from-evil-and-good.block",{statuses:["poisoned"]}),false);
assert.deepEqual(proc("chaos-bolt.dice",{}),{faces:8,count:2});
assert.equal(proc("vampiric-touch.contact",{hits:1,healed:true}),false);
assert.equal(proc("vampiric-touch.contact",{hits:1,healed:false}),true);
assert.equal(proc("vampiric-touch.contact",{hits:2,healed:false}),false);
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
