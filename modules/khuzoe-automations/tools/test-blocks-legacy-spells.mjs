import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,links} from "../scripts/blocks/legacy-spells.mjs";
const book = compile(JSON.parse(JSON.stringify(rules)));
const get = (name,input) => book.runSync("legacy."+name,input);
const run = (name,input,ports) => book.run("legacy."+name,input,ports);
assert.deepEqual(new Set(Object.values(links).flat()),new Set(rules.map(r=>r.id)));
assert.deepEqual(get("wall-of-fire.geometry",{}),{thickness:1,depth:10,baseLevel:4,defaultDc:10,
  lengths:[60,55,50,45,40,35,30,25,20,15,10,5],diameters:[20,15,10,5],heights:[20,15,10,5]});
assert.deepEqual(get("blight.target",{kind:"plant"}),{immune:false,maximize:true,disadvantage:true,seconds:6});
assert.equal(get("blight.target",{kind:"undead"}).immune,true);
assert.deepEqual(get("charm-person",{level:3,base:1,combatant:true,enemy:true}),{maximum:3,advantage:true,seconds:6});
assert.equal(get("blade-ward",{weapon:true,amount:7,type:"piercing",resisted:false}),4);
assert.equal(get("blade-ward",{weapon:true,amount:7,type:"piercing",resisted:true}),0);
assert.equal(await run("chromatic-orb",{},{"choice.pick":()=>null}),null);
assert.equal((await run("chromatic-orb",{},{"choice.pick":()=> "fire"})).type,"fire");
const log=[];
await run("lightning-lure",{failed:true},{"target.distance":()=>20,"movement.slide":({feet})=>log.push(feet),"damage.negate":()=>log.push("negate")});
assert.deepEqual(log,[10,"negate"]);
assert.deepEqual([4,5,11,17].map(level=>get("booming-blade",{level}).movement),[1,2,3,4]);
const never=()=>assert.fail("Unexpected side effect");
await run("booming-blade.move",{forced:true},{"choice.confirm":never,"activity.roll":never,"effect.remove":never});
assert.equal(await run("booming-blade.move",{},{"choice.confirm":()=>true,"activity.roll":()=>false,"effect.remove":never}),false);
for (const [success,expected] of [[true,"allow"],[false,"retarget"],[null,"abort"]]) {
  assert.equal(await run("sanctuary",{type:"attack"},{"save.roll":({consume})=>{assert.equal(consume,false); return success;}}),expected);
}
assert.equal(await run("sanctuary",{area:true,type:"attack"},{"save.roll":never}),"allow");
assert.equal(await run("aura-of-vitality",{targets:1},{"effect.active":()=>false,"target.commit":never}),"source");
await run("aura-of-life",{hp:0,dead:true},{"healing.grant":never});
assert.equal(get("circle-of-power",{magic:true,saved:true,onSave:"half",damage:3,temporary:5}),8);
assert.equal(get("guardian-of-faith",{spent:42,damage:20,duplicate:true}),null);
assert.deepEqual(get("guardian-of-faith",{spent:42,damage:20}),{total:60,dismiss:true});
log.length=0;
await run("death-ward",{oldHP:10,newHP:0,damage:20,temporary:3},{
  "damage.prevent":({amount})=>log.push(amount),"effect.remove":()=>log.push("removed")
});
assert.deepEqual(log,[8,"removed"]);
assert.equal(await run("gaseous-form.end",{active:true,self:false},{"effect.remove":never}),false);
assert.equal(await run("hypnotic-pattern.end",{active:true,self:false},{"action.use":()=>false,"effect.remove":never}),false);
assert.equal(get("crown-of-stars",{level:9}).motes,11);
assert.deepEqual(get("crown-of-stars.light",{motes:3,units:0.3}),{bright:0,dim:9});
assert.equal(await run("wall-of-fire",{inTurn:true,level:6},{"activity.roll":({level})=>{assert.equal(level,6);return false;},"turn.record":never}),false);
assert.equal(await run("create-bonfire",{cast:false},{"region.resolve":never,"concentration.active":never,"concentration.link":never}),false);
assert.equal(await run("create-bonfire",{cast:true},{"region.resolve":()=>true,"concentration.active":()=>true,"concentration.link":()=>true}),true);
console.log("OK legacy spell programs",rules.length);
