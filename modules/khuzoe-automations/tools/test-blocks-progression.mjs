import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {plans,links} from "../scripts/blocks/progression.mjs";
const copy=compile(JSON.parse(JSON.stringify(plans.manifest)));
function run(name,input,options={}){
 const log=[],id="progress."+name;
 const ports=Object.fromEntries(copy.describe(id).ports.map(op=>[op,args=>{
   log.push([op,args]);return options[op]??true;
 }]));
 const result=copy.runSync(id,input,ports);
 return {result,log,events:log.map(([op])=>op)};
}
assert(links["talent.140"].includes("progress.talentChoices"));
assert(links["subclass.269"].includes("progress.subChoices"));
for(const armor of [[],["light"],["medium"],["heavy"],["shield"],["shield","heavy"]]){
 const {bare,heavy,shield}=run("armor",{armor}).result;
 assert.equal(bare,!armor.some(s=>s!=="shield"));
 assert.equal(heavy,armor.includes("heavy"));
 assert.equal(shield,armor.includes("shield"));
 assert.equal(run("subChoices",{row:200,style:"defense",bare}).events.includes("armor.bonus"),!bare);
}
assert.deepEqual(run("subChoices",{row:44,magic:true,equipped:true,equipment:true}).events,[]);
assert.deepEqual(run("subChoices",{row:44,magic:false,equipped:true,equipment:true}).events,["armor.bonus"]);
assert.equal(run("subChoices",{row:269,skills:["ste"]}).log[0][1].minimum,2);
assert.equal(run("subChoices",{row:200,skills:["ste"]}).log[0][1].minimum,1);
assert.deepEqual(run("talentChoices",{row:25,affinities:["fire"]}).events,[]);
assert.deepEqual(run("talentChoices",{row:90,affinities:["fire"]}).events,["trait.add"]);
assert.deepEqual(run("talentChoices",{row:140,scores:["dex","wis"]}).events,["score.increase"]);
assert.equal(run("style",{class:"thrown",subclass:"thrown"}).result.subclass,false);
assert.equal(run("weaponStyle",{style:"dueling",damage:true,melee:true,weapons:1}).result,2);
assert.equal(run("weaponStyle",{style:"dueling",damage:true,melee:true,weapons:2}).result,0);
assert.deepEqual(run("weapon",{ability:"str",modifier:1,int:4,cha:3,charisma:true,intelligence:true,magical:true}).log,
 [["roll.bonus",{value:2}]]);
assert.deepEqual(run("damage106",{class:"druid",type:"fire",wildfire:true},{"event.claim":false}).events,["event.claim"]);
assert.deepEqual(run("damage106",{class:"druid",type:"healing",wildfire:true}).events,["event.claim","roll.bonus"]);
assert.deepEqual(run("daylight",{enabled:true,statuses:["stunned"]}).events,["effect.remove"]);
assert.deepEqual(run("daylight",{enabled:true,statuses:[]}).events,["hp.restore"]);
assert.equal(run("concentration",{known:true,recorded:true}).result,true);
assert.equal(run("concentration",{known:false,recorded:true}).result,false);
assert.equal(run("rest",{long:false,row:59}).result.card,false);
assert.equal(run("rest",{long:true,row:59}).result.card,true);
assert.deepEqual(run("start",{features:[98,134]}).events,["resource.restore","resource.restore"]);
console.log("Passivi · armatura, competenze, bonus, spesa e riposo OK");
