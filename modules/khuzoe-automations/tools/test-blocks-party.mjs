import assert from "node:assert/strict";
import {compile, calc, ref} from "../scripts/blocks/core.mjs";
import {plans as source} from "../scripts/blocks/party.mjs";

// A second host has only the published JSON and an implementation of each port.
const manifest=JSON.parse(JSON.stringify(source.manifest)),plans=compile(manifest);
async function run(id,input,replies={},host=plans) {
 const calls=[];
 const name="party."+id;
 const ports=Object.fromEntries(host.describe(name).ports.map(op=>[op,async args=>{
   calls.push([op,args]);
   return Object.hasOwn(replies,op)?replies[op]:true;
 }]));
 const result=await host.run(name,input,ports);
 return {result,ops:calls.map(([op])=>op),get:op=>calls.find(([key])=>key===op)?.[1]};
}
const movement={hit:true,melee:true,thrown:false,ready:true,inCombat:true,proficiency:6,intelligence:5,type:"slashing"};
const move=await run("stride-hit",movement,{"movement.request":{feet:25}});
assert.deepEqual(move.get("damage.addDice"),{count:2,sides:6,type:"slashing",magical:false});
assert.equal(move.ops.at(-1),"turn.mark");
assert.equal(plans.runSync("party.stride",{...movement,feet:900}),11);
assert.deepEqual((await run("stride-hit",movement,{"movement.request":null})).ops,["movement.request"]);
assert.equal((await run("stride-hit",movement,{"movement.request":{dice:3},"roll.execute":false})).ops.includes("turn.mark"),false);
assert.deepEqual((await run("stride-hit",{...movement,thrown:true})).ops,[]);

const harm={amount:21,ready:true,other:true,visible:true,feet:60};
const prevent=await run("generosity",harm);
assert.equal(prevent.get("damage.prevent").amount,21);
assert.equal(prevent.get("damage.defer").amount,11);
assert.deepEqual((await run("generosity",{...harm,feet:61})).ops,[]);
assert.deepEqual((await run("generosity",harm,{"reaction.offer":false})).ops,["reaction.offer"]);
assert.deepEqual((await run("generosity",harm,{"state.current":false})).ops,["reaction.offer","state.current"]);
for(const limited of [true,false]){
 const share=await run("share",{...harm,entries:[{limited}]},{"reaction.offer":{limited}});
 assert.equal(share.ops.includes("turn.reserve"),limited);
 assert.equal(share.get("damage.prevent").amount,10);
 assert.equal(share.get("damage.defer").amount,10);
}
const settle={applied:true,present:true,amount:10,reserved:true,limited:true};
assert.deepEqual((await run("transfer",settle,{"damage.pure":false})).ops,["damage.pure"]);
assert.deepEqual((await run("transfer",settle)).ops,["damage.pure","resource.commit","turn.commit"]);
const bond={...harm,spent:59,hostile:true,attack:true};
assert.deepEqual((await run("vital-bond",bond)).ops,["resource.track"]);
assert.equal((await run("vital-bond",{...bond,spent:60})).get("resource.restore").amount,60);
const heal=await run("link-heal",{extra:8,reduction:5,applied:true,present:true,temporary:18});
assert.equal(heal.get("healing.grant").amount,13);
assert.equal(heal.get("hp.temporary"),undefined);

const exchange={bonus:true,spent:1,proficiency:4,dc:18,inCombat:true};
assert.deepEqual((await run("exchange",exchange,{"target.consent":"yes"})).ops,
 ["target.consent","state.current","resource.reserve","state.current","token.swap","resource.commit","action.spend"]);
assert.equal((await run("exchange",exchange,{"target.consent":"no","save.roll":true})).ops.includes("token.swap"),false);
assert.equal((await run("exchange",exchange,{"target.consent":"yes","token.swap":false})).ops.includes("resource.commit"),false);
assert.deepEqual((await run("command",{ownTurn:true,ready:true,count:1},{"turn.add":false})).ops,["turn.add"]);
assert.deepEqual((await run("allure",{dc:18,unconscious:false},{"save.roll":false,"reaction.available":false})).ops,
 ["save.roll","state.current","effect.remove","effect.apply","reaction.available"]);
assert.equal((await run("item-cast",{equipped:true,attuned:true,dc:19,managed:true,maximum:14,amount:5})).get("resource.reserve").amount,5);

// Variant composed outside Foundry: same ports, one third instead of half.
const variant=manifest.rules.find(r=>r.id==="party.generosity");
variant.steps.find(s=>s.as==="cost").args.value=calc("ceil",calc("div",ref("input.amount"),3));
assert.equal((await run("generosity",harm,{},compile([variant]))).get("damage.defer").amount,7);
assert.equal((await run("generosity",harm)).get("damage.defer").amount,11);
console.log("OK · "+manifest.rules.length+" programmi party, ricomposizione, costi e interruzioni.");
