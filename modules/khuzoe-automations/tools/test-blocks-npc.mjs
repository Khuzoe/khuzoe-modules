import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules} from "../scripts/blocks/npc.mjs";

// Exercise the portable catalog with no Foundry imports or game state.
const json=JSON.parse(JSON.stringify(rules));
const npc=compile(json);
async function run(id,input,results={}) {
  const calls=[];
  const ports=Object.fromEntries(npc.describe(id).ports.map(key=>[key,args=>{
    calls.push([key,args]);
    const r=results[key];
    return typeof r==="function"?r(args):Object.hasOwn(results,key)?r:true;
  }]));
  return {calls,get order(){return calls.map(c=>c[0]);},
    value:await npc.run(id,input,ports)};
}

const hit={amount:12,transfer:false,unreducible:false};
for (const skip of [{amount:0},{transfer:true},{unreducible:true}])
  assert.deepEqual((await run("npc.protect",{...hit,...skip})).calls,[]);
for (const key of ["reaction.offer","event.claim","reaction.reserve","damage.prevent"]) {
  const result=await run("npc.protect",hit,{[key]:false});
  assert.equal(result.value,false);
  assert.equal(result.order.at(-1),key);
}
let valid=true;
const cancelled=await run("npc.protect",hit,{"target.valid":()=>valid,"reaction.offer":()=>{valid=false;return true;}});
assert.equal(cancelled.order.at(-1),"target.valid");
assert.equal(cancelled.value,false);
const success=await run("npc.protect",hit);
assert.deepEqual(success.calls.slice(-2),[["damage.prevent",{amount:12}],["damage.defer",{amount:12,recipient:"source"}]]);
for (const [applied,conscious,source,target,status] of [
  [false,true,true,true,"cancelled"],[true,true,true,true,"applied"],[true,false,true,true,"restored"],
  [true,true,false,true,"restored"],[true,true,false,false,"failed"]
]) {
  const transfer=await run("npc.transfer",{applied,conscious,amount:12},{"damage.pure":({recipient})=>recipient==="source"?source:target});
  assert.equal(transfer.value,status);
  assert.deepEqual(transfer.order.slice(-1),[status==="applied"?"resource.commit":"resource.refund"]);
  const recipients=transfer.calls.filter(c=>c[0]==="damage.pure").map(c=>c[1].recipient);
  assert.deepEqual(recipients,!applied?[]:!conscious?["target"]:source?["source"]:["source","target"]);
}

const burst=await run("npc.burst",{total:null},{"dice.roll":()=>15});
assert.deepEqual(burst.order,["dice.roll","checkpoint.write"]);
assert.equal(burst.value.total,15);
assert.deepEqual((await run("npc.burst",{total:15})).order,["checkpoint.write"]);
assert.deepEqual((await run("npc.burst",{triggered:true})).order,[]);
for (const [completed,wounded,maximized,amount] of [[true,true,true,0],[false,false,false,0],[false,true,false,15],[false,true,true,24]]) {
  const target=await run("npc.burst.target",{...burst.value,completed,wounded,maximized},{"healing.grant":({amount})=>amount});
  assert.equal(target.value??0,amount);
  assert.deepEqual(target.order,completed?[]:wounded?["healing.grant","checkpoint.complete"]:["checkpoint.complete"]);
}

assert.deepEqual(npc.runSync("npc.counter",{hits:1,threshold:2,fired:false}),{hits:2,reached:true,fired:true});
assert.equal(npc.runSync("npc.counter",{hits:2,threshold:2,fired:true}).reached,false);
for(const [save,margin,amount] of [[null,null,0],[true,0,0],[false,4,"2d8"],[false,5,16]]){
  const res=await run("npc.purify.bonus",{},{"save.roll":save,"save.report":margin});
  assert.equal(res.calls.find(([key])=>key==="healing.grant")?.[1].amount??0,amount);
  assert.equal(res.order.includes("healing.maximize"),amount===16);
}
const crush={ownTurn:true,size:"huge",dc:17,immune:false};
assert.deepEqual((await run("npc.crush",crush,{"save.roll":false})).order,["counter.advance","save.roll","condition.apply","movement.offer"]);
assert.deepEqual((await run("npc.crush",{...crush,immune:true},{"save.roll":false})).order,["counter.advance","save.roll","movement.offer"]);
assert.deepEqual((await run("npc.crush",{...crush,size:"grg"})).order,["counter.advance"]);
assert.deepEqual((await run("npc.strike",{},{"save.roll":null})).order,["counter.advance","save.roll"]);
for(const [save,remaining,last] of [[true,4,"effect.remove"],[false,1,"effect.remove"],[false,2,"effect.update"],[null,1,"save.roll"]])
  assert.equal((await run("npc.poison.repeat",{remaining},{"save.roll":save})).order.at(-1),last);
assert.equal(npc.runSync("npc.follow",{leader:10,lower:9.994}),9.997);
assert.equal(npc.runSync("npc.follow",{leader:10,lower:null}),9.99);

// Recompose a selectable temporary HP grant as healing in an external host.
const copy=json.find(rule=>rule.id==="npc.energy");
copy.id="external.recovery";
copy.steps.at(-1).op="healing.grant";
const other=compile([copy]);
let amount;
await other.run(copy.id,{damage:7},{"target.choose":()=>true,"healing.grant":args=>{amount=args.amount;}});
assert.equal(amount,7);
assert.equal((await run("npc.energy",{damage:7})).order.at(-1),"hp.temporary");
assert.deepEqual((await run("npc.purify.heal",{damage:0})).order,[]);
console.log("NPC · portable rules, reactions, transfers, retries, saves and recomposition OK");
