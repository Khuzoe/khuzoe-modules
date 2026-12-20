import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,finish,overtime} from "../scripts/blocks/ongoing.mjs";

const book=compile(JSON.parse(JSON.stringify(rules)));
async function use(id,input={},answers={}){
 const calls=[];
 const ports=Object.fromEntries(book.describe(id).ports.map(key=>[key,args=>{
   calls.push([key,args]);
   const value=answers[key];
   return typeof value==="function"?value(args):Object.hasOwn(answers,key)?value:true;
 }]));
 const result=await book.run(id,input,ports);
 return {result,calls,order:calls.map(([key])=>key),args:key=>calls.find(([op])=>op===key)?.[1]};
}
const contact="ongoing.heat.contact";
assert.deepEqual((await use(contact,{damage:0})).calls,[]);
for(const [choice,save,held] of [["hold",true,true],["hold",false,false],["unable",false,true],["unable",true,true],["drop",null,false]]){
 const check=await use(contact,{damage:7,level:5},{"choice.pick":choice,"save.roll":save});
 assert.equal(check.result,held);
 assert.equal(check.order.includes("effect.apply"),held);
 assert.equal(check.order.includes("save.roll"),choice!=="drop");
 if(choice!=="drop")assert.equal(check.args("save.roll").level,5);
 assert.equal(check.order.includes("notice.show"),!held);
}
for(const choice of ["hold","unable",null]){
 const check=await use(contact,{damage:5,level:3},{"choice.pick":choice,"save.roll":null});
 assert.equal(check.result,true);
 assert.equal(check.order.includes("effect.remove"),false);
}
const heat={"target.resolve":["target"],"activity.roll":true,"target.each":[{uuid:"target",contact:false}]};
const pulse=await use("ongoing.heat",{level:5,turn:"t"},heat);
assert.deepEqual(pulse.order,["target.resolve","activity.roll","target.each","effect.update"]);
assert.deepEqual(pulse.args("activity.roll"),{key:"heatMetalDamage",targets:["target"],level:5});
assert.equal(pulse.args("effect.update").contacts[0].contact,false);
assert.deepEqual((await use("ongoing.heat",{level:5},{...heat,"activity.roll":false})).order,["target.resolve","activity.roll"]);
assert.deepEqual((await use("ongoing.heat",{level:5},{"target.resolve":[]})).order,["target.resolve"]);
for(const [duplicates,roll,hit] of [[1,10,false],[1,11,true],[2,8,true],[2,7,false],[3,6,true],[3,5,false]]){
 const test=await use("ongoing.mirror",{duplicates,attack:15,dexterity:3},{"dice.roll":roll});
 assert.equal(test.order.includes("hit.remove"),hit);
 assert.equal(test.order.includes("effect.remove"),hit&&duplicates===1);
}
assert.equal((await use("ongoing.touch",{},{"damage.measure":13})).args("healing.grant").amount,6);
assert.equal((await use("ongoing.touch",{},{"damage.measure":1})).args("healing.grant"),undefined);
const chaos=await use("ongoing.chaos",{first:2,second:2});
assert.deepEqual(chaos.result,{damageType:"cold",bounce:true});
assert.deepEqual(chaos.order,["damage.retype"]);
assert.deepEqual((await use("ongoing.chaos.bounce",{visited:["a"]},{"target.choose":"a"})).order,["target.choose"]);
assert.deepEqual((await use("ongoing.holy.burst",{},{"target.choose":null})).order,["target.choose"]);
assert.deepEqual((await use("ongoing.holy.burst",{},{"target.choose":[]})).order,["target.choose","effect.remove","concentration.end"]);
assert.equal((await use("ongoing.breath",{type:"cold",level:5,dc:18})).args("action.grant").number,6);
assert.equal(finish.length,62);
for(const {id} of finish)await use(id,{modifier:4,activity:"cast",hit:false,level:5,minutes:1,dc:16,rank:11},{
 "target.resolve":1,"choice.pick":10,"target.distance":8,"damage.measure":13,"target.choose":2,
 "link.source":{remaining:120},"link.attach":1,"damage.self":12
});
assert.equal((await use("expanded.thorn-whip",{},{"target.resolve":1,"choice.pick":10,"target.distance":8})).args("movement.slide").feet,3);
assert.deepEqual((await use("expanded.earth-tremor",{},{"choice.confirm":false})).order,["target.resolve","condition.apply","choice.confirm"]);
assert.deepEqual((await use("expanded.far-step",{activity:"farStepTeleport"})).order,["movement.teleport"]);
assert.equal((await use("expanded.melfs-acid-arrow",{hit:false},{"target.resolve":1,"damage.measure":7})).args("damage.apply").amount,3);
for(const {id} of overtime)assert.equal(book.runSync(id,{level:4,dc:17}).dc,17);
for(const id of book.forEvent("target.visit"))await use(id,{actor:"caster",kind:"undead",level:5,type:"fire"},{"choice.skill":"ste"});
const one={"target.resolve":1,"choice.ability":"str","effect.find":null,"link.source":{remaining:3600},"link.attach":1};
assert.equal((await use("expanded.hex",{activity:"",level:5},one)).args("link.source").seconds,86400);
assert.equal((await use("expanded.hex",{activity:"hexMove",level:5},one)).args("link.source"),undefined);
assert.equal((await use("expanded.hex",{activity:"hexMove",level:3},{...one,"effect.find":{ability:"dex"}})).args("link.attach").changes[0][1],"dex");
assert.deepEqual((await use("expanded.warding-bond",{activity:"wardingBondDismiss"})).order,["effect.remove"]);
assert.deepEqual((await use("expanded.antagonize",{}, {...one,"attack.use":false})).order.slice(-2),["resource.refund","damage.apply"]);
assert.equal((await use("expanded.antagonize",{},one)).order.at(-1),"attack.use");
assert.equal((await use("expanded.life-transference",{level:5},{...one,"damage.self":17})).args("healing.grant").amount,34);
assert.equal((await use("expanded.life-transference",{level:5},{...one,"damage.self":null})).args("healing.grant"),undefined);
assert.equal((await use("expanded.shadow-blade",{activity:"shadowBlade",level:7},{...one,"activity.exists":false})).args("item.create").count,5);
assert.equal((await use("expanded.wither-and-bloom",{level:5,spellModifier:4},one)).args("hitDice.spend").maximum,4);
assert.equal((await use("trigger.disintegrate",{type:"character",hit:true,before:4,after:0,current:0})).args("condition.apply").status,"dead");
assert.deepEqual((await use("trigger.disintegrate",{type:"character",hit:true,before:4,after:0,current:1})).order,[]);
for(const id of book.forEvent("weapon.damage")){
 const ranged=/lightning-arrow|hail-of-thorns/.test(id);
 const attack={weapon:true,melee:!ranged,ranged,hit:true,level:5,dc:17,remaining:48};
 const roll=await use(id,attack,{"activity.roll":{complete:true,failed:true}});
 assert.equal(roll.order.at(-1),"effect.remove",id);
 assert.deepEqual((await use(id,{...attack,weapon:false})).order,[],id);
 if(!id.endsWith("lightning-arrow"))assert.deepEqual((await use(id,{...attack,hit:false})).order,[],id);
 if(id.endsWith("thunderous-smite"))assert.deepEqual(roll.order.slice(-3),["condition.apply","movement.slide","effect.remove"]);
 if(id.endsWith("branding-smite"))assert.equal(roll.args("damage.addDice").count,5);
 if(ranged)assert.equal(roll.args("activity.roll").level,5);
}
assert.equal(book.runSync("trigger.aura-of-purity",{remaining:0}).seconds,1);
assert.deepEqual(book.runSync("trigger.pass-without-trace",{}).changes,[["skill","ste",10]]);
assert.deepEqual((await use("trigger.magic-missile",{count:2},{"reaction.block":true})).order,["reaction.block"]);
assert.equal((await use("trigger.magic-missile",{count:2},{"reaction.block":false})).args("activity.roll").count,2);
assert.equal((await use("expanded.eldritch-blast",{rank:17},{"target.resolve":2})).args("target.allocate").limit,4);
assert.equal((await use("recurring.lightning-arrow",{level:5,ranged:true,critical:true})).args("damage.replace").count,12);
assert.deepEqual((await use("recurring.heroism",{temporary:5,amount:4})).order,[]);
assert.deepEqual((await use("recurring.investiture-of-flame",{},{
 "event.seen":false,"damage.apply":false
})).order,["token.within","event.seen","damage.apply"]);
assert.deepEqual((await use("recurring.spirit-shroud",{},{"target.visible":false})).order,["token.within","target.visible"]);
assert.deepEqual((await use("expanded.guardian-of-nature",{},{"choice.pick":"tree"})).order,
 ["target.resolve","choice.pick","effect.apply","hp.temporary","area.create"]);
assert.equal((await use("expanded.spirit-shroud",{level:5})).args("effect.apply").dice.count,2);
assert.equal(book.runSync("overtime.tashas-caustic-brew",{level:4}).number,8);
console.log("Ongoing · "+rules.length+" portable programs, contacts, repeat casts, damage, movement and expiration OK");
