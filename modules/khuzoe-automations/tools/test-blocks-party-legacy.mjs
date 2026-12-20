import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,links} from "../scripts/blocks/legacy-party.mjs";

const copy=compile(JSON.parse(JSON.stringify(rules)));
assert.deepEqual(new Set(Object.values(links).flat()),new Set(rules.map(rule=>rule.id)));
async function run(name,input={},replies={}){
 const id="campaign."+name,calls=[];
 const ports=Object.fromEntries(copy.describe(id).ports.map(op=>[op,async args=>{
   calls.push([op,args]);
   return Object.hasOwn(replies,op)?replies[op]:true;
 }]));
 const result=await copy.run(id,input,ports);
 return {result,ops:calls.map(([key])=>key),get:op=>calls.find(([key])=>key===op)?.[1]};
}
assert.deepEqual((await run("grapple",{},{"skill.contest":1,"flow.current":false})).ops,["skill.contest","flow.current"]);
assert.deepEqual((await run("escape",{},{"skill.choose":"ath","skill.contest":2})).ops,
 ["skill.choose","skill.contest","condition.unlink","action.cleanup"]);
assert.deepEqual((await run("shove",{},{"skill.choose":"acr","skill.contest":0})).ops,
 ["skill.choose","skill.contest","contest.resisted"]);
for(const mode of ["prone","push"]){
 const shove=await run("shove",{},{"skill.choose":"acr","skill.contest":2,"choice.offer":mode});
 assert.deepEqual(shove.get("skill.contest"),{source:"ath",target:"acr"});
 assert.equal(shove.ops.at(-1),mode==="push"?"movement.force":"condition.apply");
}
assert.deepEqual((await run("guard",{ownTurn:true,active:false,attacked:true})).ops,[]);
assert.deepEqual((await run("guard-attack",{active:true,attack:true,self:true,applied:false})).get("roll.disadvantage"),
 {forced:true,cancelAdvantage:true});
const hit={hostile:true,hit:true,wisdom:3,previous:3,duplicate:false};
assert.equal((await run("premonition",hit)).get("effect.upsert").bonus,3);
assert.deepEqual((await run("premonition",{...hit,duplicate:true})).ops,[]);
const save={spent:0,intelligence:-1,save:true,lucky:true};
assert.deepEqual((await run("reasoning",save,{"choice.offer":"advantage"})).result,{advantage:true,count:1,sides:6});
assert.deepEqual((await run("reasoning",{...save,spent:1})).ops,[]);
assert.deepEqual((await run("reasoning-recover",{naturalTwenty:true,recovered:true})).ops,[]);
assert.deepEqual((await run("regeneration",{hp:1,max:10,tempmax:0,online:true},{"flow.current":false})).ops,
 ["choice.offer","flow.current"]);
assert.equal(copy.runSync("campaign.critical",{threshold:2}),2);
for(const [type,empowered,count] of [["fiend",true,7],["undead",true,8],["fiend",false,6],["humanoid",false,5]]){
 const smite=await run("smite",{level:8,type,empowered});
 assert.deepEqual(smite.get("damage.addDice"),{type:"radiant",count,sides:8});
}
const weave={level:4,charisma:4,proficiency:5};
assert.deepEqual((await run("weave",weave,{"save.roll":null})).ops,["save.roll"]);
const drain=await run("weave",weave,{"save.roll":false,"dice.roll":3});
assert.deepEqual(drain.get("slot.drain"),{count:3});
assert.equal(drain.get("save.roll").dc,17);
const bond=copy.runSync("campaign.bond-share",{amount:21});
assert.deepEqual(bond,{incoming:21,retained:11,transferred:10});
assert.deepEqual((await run("bond",{...bond,amount:10,ready:true,limited:true},{"flow.current":false})).ops,["target.select","flow.current"]);
const settle=await run("bond-settle",{amount:10,limited:true},{"damage.transfer":false});
assert.deepEqual(settle.ops,["damage.transfer","damage.restore","turn.rollback"]);
assert.deepEqual((await run("bond-settle",{amount:10,limited:true},{"damage.transfer":false,"damage.restore":false})).ops,
 ["damage.transfer","damage.restore"]);
assert.equal((await run("embrace-hit",{type:"mwak",hit:true,attack:true})).get("damage.addDice").count,2);
assert.equal((await run("embrace-collect",{amount:9.75,ready:true})).get("resource.add").amount,9);
assert.deepEqual((await run("embrace-spend",{amount:21,healing:false,dc:18},{"save.roll":true})).get("hp.apply"),{type:"radiant",amount:10});
assert.deepEqual((await run("embrace-spend",{amount:21,healing:false,dc:18},{"save.roll":null})).ops,["save.roll"]);
assert.deepEqual((await run("embrace-spend",{amount:21,healing:true,dc:0})).get("hp.apply"),{type:"healing",amount:21});
console.log("OK · "+rules.length+" programmi di campagna, "+Object.keys(links).length+" profili verificati.");
