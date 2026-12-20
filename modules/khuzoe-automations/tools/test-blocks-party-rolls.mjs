import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,links} from "../scripts/blocks/rolls.mjs";
import {talentData} from "../scripts/engine/talent-data.mjs";
import {setTalentPolicy} from "../scripts/engine/talent-passives.mjs";
import {calculate,talentRoll} from "../scripts/engine/talent-rolls.mjs";

const copy=compile(JSON.parse(JSON.stringify(rules)));
const run=(name,args)=>copy.runSync("talentRoll."+name,args);
for(const [key,programs] of Object.entries(links)){
 assert.ok(talentData.some(d=>key==="talent."+d.row),key);
 for(const id of programs)assert.equal(copy.describe(id).id,id);
}
assert.deepEqual(new Set(Object.values(links).flat()),new Set(rules.map(r=>r.id)));
assert.equal(run("markSpell",{row:195,spell:"curewounds",greater:true,proficiency:5,base:1}).maximum,5);
assert.equal(run("markSpell",{row:197,spell:"magicweapon",greater:true,base:2}).level,3);
assert.equal(run("markSpell",{row:201,spell:"invisibility",greater:false,base:2}).level,2);
assert.equal(run("mark197",{tool:"smith",greater:true}),6);
assert.equal(run("mark201",{skill:"ste",greater:false}),4);
assert.equal(run("finesse",{doubleBlade:true,ability:"str",dex:5,str:2}),3);
assert.equal(run("range",{cause:"longrange",count:2,bomber:true,throwable:true}),false);
assert.equal(run("range",{cause:"longrange",count:1,bomber:true,throwable:true}),true);
assert.equal(run("save",{tempest:true,lightning:true}).disadvantage,true);
assert.equal(run("save",{poisonSave:true,poisoned:true}).advantage,true);
assert.equal(run("attack",{nimble:true,opportunity:true}).disadvantage,true);
assert.equal(run("weapon",{melee:true,great:true,versatile:true,bothHands:true,modern:true}).minimum,3);
assert.equal(run("weapon",{melee:true,great:true,versatile:true,bothHands:false,modern:true}).minimum,0);
const events=[];
const ports={"dice.roll":()=>{events.push("roll");return 3;},"slot.restore":()=>{events.push("restore");return true;},"slot.report":()=>events.push("message")};
assert.equal(await copy.run("talentRoll.recall",{debited:false,current:true,rank:3},ports),false);
assert.equal(await copy.run("talentRoll.recall",{debited:true,current:false,rank:3},ports),false);
assert.deepEqual(events,[]);
assert.equal(await copy.run("talentRoll.recall",{debited:true,current:true,rank:2},ports),false);
assert.equal(await copy.run("talentRoll.recall",{debited:true,current:true,rank:3},ports),true);
assert.deepEqual(events,["roll","roll","restore","message"]);

// In-memory client - simulated documents, no game writes.
globalThis.game={user:{targets:[]}};
setTalentPolicy(()=>true);
function actor(...rows){
 const feat=rows.map(row=>{
   const d=talentData.find(d=>d.row===row);
   return {type:"feat",system:{identifier:d.id,type:{value:"feat"},source:{rules:String(d.edition)}},flags:{"khuzoe-automations":{talentOrigin:row}}};
 });
 return {effects:[],itemTypes:{feat},items:feat,system:{abilities:{con:{mod:3},dex:{mod:5},str:{mod:2}},attributes:{hp:{max:60,value:15}}}};
}
const hero=actor(10,24,68,80,81,114,144,195,215,243);
hero.itemTypes.equipment=[{type:"equipment",system:{equipped:true,type:{value:"heavy"}}}];
const parts=[{type:"piercing",value:2},{type:"slashing",value:9},{type:"healing",value:2},{type:"healing",value:3},{type:"temphp",value:7}];
calculate(hero,parts);
assert.deepEqual(parts.map(p=>p.value),[0,8,5,3,12]);
const hit={subject:hero,rolls:[{parts:["1d8+3"]}]};
talentRoll("HitDie",hit);
assert.deepEqual(hit.rolls[0].parts,["max(6, 8+3)"]);
const shot={ability:"dex",subject:{item:{type:"weapon",actor:hero,system:{type:{value:"martialR"}}}},rolls:[{parts:[],options:{disadvantage:true}}],disadvantageSources:["nearbyfoe"]};
talentRoll("Attack",shot);
talentRoll("Attack",shot);
assert.deepEqual(shot.rolls[0].parts,["2"]);
assert.equal(shot.rolls[0].options.disadvantage,false);
assert.equal(shot.rolls[0].options.elvenAccuracy,true);
const heal={subject:{item:{type:"spell",actor:hero,system:{identifier:"cure-wounds"}}},rolls:[{parts:["1d8"],options:{type:"healing"}}]};
talentRoll("Damage",heal);
assert.deepEqual(heal.rolls[0].parts,["1d8min3"]);
console.log("OK · "+rules.length+" programmi di tiro e "+Object.keys(links).length+" profili.");
