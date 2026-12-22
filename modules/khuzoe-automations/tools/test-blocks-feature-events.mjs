import assert from "node:assert/strict";
import {rules,links} from "../scripts/blocks/feature-events.mjs";
import {exportRules,compose} from "../scripts/blocks/index.mjs";
const ids=[...new Set(Object.values(links).flat())];
const copy=compose(JSON.parse(JSON.stringify(exportRules(ids))));
const visited=new Set();
function test(name,input={}){
 const id="feature."+name;
 visited.add(id);
 return copy.evaluate(id,input);
}
for(const [level,radius] of [[0,10],[17,10],[18,30],[20,30]]){
 assert.equal(test("aura.range",{level}),radius);
 for(const [distance,ally,expected] of [[radius,true,true],[radius+.01,true,false],[0,false,false],[-1,true,false]]){
   assert.equal(test("aura.member",{distance,ally,radius}),expected);
 }
}
for(const [hp,statuses,ready] of [[0,[],false],[1,[],true],[5,["unconscious"],false],[2,["dead"],false]]){
 assert.equal(test("aura.ready",{hp,statuses}),ready);
}
const aura={kind:"aura-of-protection",bonus:3,previous:2,first:false};
assert.equal(test("aura.prefer",aura),true);
assert.equal(test("aura.prefer",{...aura,previous:4}),false);
assert.deepEqual(test("aura.effect",aura),{key:"save",value:3});
assert.deepEqual(test("aura.effect",{kind:"aura-of-courage"}),{key:"immunity",value:"frightened"});
assert.deepEqual(test("hands",{level:5,stored:10,spent:3}),{maximum:25,spent:3,remaining:22});
assert.deepEqual(test("hands",{level:0,stored:10,spent:13}),{maximum:10,spent:10,remaining:0});
assert.equal(test("smite",{action:"mwak",identifier:"sword"}),true);
assert.equal(test("smite",{action:"mwak",identifier:"unarmed-strike"}),false);
assert.equal(test("launcher").long,300);
assert.equal(test("launcher.turn",{combat:false,seconds:11}),1);
assert.equal(test("launcher.turn",{combat:true,ownTurn:false}),false);
assert.equal(test("launcher.reserve",{turn:"a",requested:"a",previous:"a"}),false);
assert.equal(test("launcher.reserve",{turn:"a",requested:"a",previous:"b"}),true);
const {models,abilities}=test("armor.options");
for(const model of models)for(const ability of abilities){
 assert.equal(test("armor.valid",{model,ability}),true);
 assert.equal(test("armor.valid",{model,ability,bind:true,previous:"other"}),false);
}
assert.equal(test("armor.attack",{count:2}),false);
assert.equal(test("field").max,"@prof");
assert.equal(test("stealth",{skill:"ste"}),true);
assert.equal(test("stealth",{skill:"ath"}),false);
assert.deepEqual(test("expiry",{combat:true}),{value:1,units:"turns",expiry:"turnStart"});
assert.deepEqual(test("expiry",{combat:false}),{value:6,units:"seconds",expiry:"turnStart"});
assert.equal(test("first",{attack:true,ownTurn:true,recorded:true}),false);
assert.equal(test("reasoning").sides,6);
assert.equal(test("natural",{active:[5,16]}),false);
assert.equal(test("natural",{active:[20]}),true);
for(const evasion of [true,false]){
 assert.equal(test("evasion",{abilities:["int"],lucky:true,evasion,onSave:"half"}),evasion);
 assert.equal(test("evasion",{abilities:["dex"],lucky:true,evasion,onSave:"half"}),false);
}
for(const hp of [0,5,11])assert.equal(test("healing",{hp,max:10,tempmax:1}),hp===5);
assert.deepEqual(visited,new Set(rules.map(r=>r.id)));
console.log("Aure, armatura e capacità di campagna ·",visited.size,"programmi esportati verificati");
