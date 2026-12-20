import assert from "node:assert/strict";
import {registerClassEvents,prepareClass,classRoll,classUse,onInitiative} from "../scripts/engine/class-events.mjs";
import {scope} from "../scripts/engine/class-model.mjs";
import {rechargeAtRest} from "../scripts/engine/class-resources.mjs";

registerClassEvents(()=>true);
const actor={
 id:"A",uuid:"Actor.A",isOwner:true,items:new Map(),effects:[],statuses:new Set(),
 system:{details:{level:17},abilities:{wis:{value:16},str:{value:20,mod:5},dex:{value:14,mod:2}},
   attributes:{movement:{walk:30},ac:{calc:"default"},exhaustion:2},tools:{craft:{value:1}}},
 async update(patch){assert.equal(patch["system.attributes.exhaustion"],1);this.system.attributes.exhaustion=1;}
};
const add=(id,edition=2014,choice={})=>{
 const f={id,uuid:actor.uuid+".Item."+id,actor,type:"feat",system:{identifier:id,type:{value:"class"},source:{rules:String(edition)}},
   flags:{[scope]:{classChoice:choice}}};
 actor.items.set(id,f);return f;
};
add("unarmored-defense",2014,{cls:"monk"});
add("unarmored-movement");
add("danger-sense");
add("tool-expertise");
add("fighting-style",2014,{option:"archery"});
add("radiant-strikes",2024);
prepareClass(actor);
assert.equal(actor.system.attributes.ac.calc,"unarmoredMonk");
assert.equal(actor.system.attributes.movement.walk,55);
assert.equal(actor.system.tools.craft.value,2);
const save=()=>({subject:actor,rolls:[{options:{},parts:[]}],ability:"dex"});
const s=save();
classRoll("save",s);
assert.equal(s.rolls[0].options.advantage,true);
actor.statuses.add("blinded");
const blind=save();
classRoll("save",blind);
assert.equal(blind.rolls[0].options.advantage,undefined);
const weapon={actor,type:"weapon",system:{type:{value:"simpleR"}}};
const attack={subject:{item:weapon,attack:{type:{value:"ranged"}}},rolls:[{parts:["1d20"]}]};
classRoll("attack",attack);
classRoll("attack",attack);
assert.deepEqual(attack.rolls[0].parts,["1d20","2"]);
const damage={subject:{item:weapon,attack:{type:{value:"melee"}}},rolls:[{parts:["1d6"]}]};
classRoll("damage",damage);
classRoll("damage",damage);
assert.equal(damage.rolls.length,2);
assert.equal(damage.rolls[1].options.type,"radiant");

const stored={id:"spell",activation:{type:"action"},duration:{value:"18",units:"hour"},range:{value:30},save:{dc:{value:14}}};
const spell={actor,id:"spell",type:"spell",system:{classIdentifier:"sorcerer",activities:new Map([["spell",stored]])}};
actor.items.set("spell",spell);
for(const classKind of ["innate","extend","quick","distant"])actor.effects.push({parent:actor,flags:{[scope]:{expandedSpell:{classKind}}}});
const act={...structuredClone(stored),item:spell};
classUse(act,{});
classUse(act,{});
assert.equal(act.save.dc.value,15);
assert.equal(act.range.value,60);
assert.equal(act.activation.type,"bonus");
assert.equal(act.duration.value,"24");
assert.equal(stored.save.dc.value,14);
assert.equal(stored.range.value,30);
assert.equal(stored.activation.type,"action");

add("perfect-self");
const ki=add("ki");
ki.system.uses={max:10,spent:10,value:0};
ki.update=async patch=>{
 ki.system.uses.spent=patch["system.uses.spent"];
 ki.system.uses.value=10-ki.system.uses.spent;
};
await onInitiative(actor);
assert.equal(ki.system.uses.value,4);
await onInitiative(actor);
assert.equal(ki.system.uses.value,4);
await rechargeAtRest(actor,{longRest:false},new Map([["tireless",true]]));
assert.equal(actor.system.attributes.exhaustion,1);
console.log("Classi · dati preparati, tiri, metamagia, recuperi e deduplica");
