import assert from "node:assert/strict";
import {scanStats,buildReport,exportText} from "../scripts/runtime/migration-audit.mjs";
import {panelViews} from "../scripts/runtime/migration-impact.mjs";
import {activateCombat} from "../scripts/runtime/combat-provider.mjs";
import {MODIFIERS} from "../scripts/runtime/migration-values.mjs";

const game=globalThis.game={system:{id:"dnd5e",version:"5.3.3"},world:{id:"view-test"},user:{isGM:true,id:"gm"},
 modules:new Map(),actors:new Map()};
globalThis.localStorage={setItem(){assert.fail("Unexpected baseline write");}};
activateCombat({});
const old="midi-qol",kh="khuzoe-automations";
function actor(id){
 const a={id,name:"Private "+id,type:"npc",items:[],effects:[],flags:{},system:{
  attributes:{ac:{value:13},hp:{value:22,max:30}},
  skills:{ste:{ability:"dex",passive:7,total:2,roll:{mode:-1}},prc:{ability:"wis",passive:17,total:2,roll:{mode:1}}}
 }};
 game.actors.set(id,a);return a;
}
const loss=()=>({[old]:{disadvantage:{skill:{ste:1}}}});
const armor=actor("armor"),mixed=actor("mixed"),missing=actor("missing"),real=actor("real"),
 state=actor("state"),malformed=actor("malformed"),swap=actor("swap"),both=actor("both"),
 passive=actor("passive"),gain=actor("gain"),opaque=actor("opaque"),unreadable=actor("unreadable");
for(const a of [armor,mixed,real,passive])a.flags=loss();
real.system.skills.ste.roll.mode=0;
malformed.flags={[old]:{advantage:{ability:{check:{ins:1,per:1,dec:1}}}}};
swap.flags={[old]:{magicResistance:{all:1}}};
gain.flags={[old]:{advantage:{skill:{prc:true}}}};
opaque.system.traits={dr:{value:[],custom:"hidden"}};
const before=await scanStats();
missing.system.traits={dr:{value:["fire"]}};
delete before.actors.find(x=>x.id==="missing").details;
before.actors.find(x=>x.id==="missing").fields["Resistenze e immunità"]="e".repeat(64);
const saved=JSON.stringify(before);
armor.flags={};
mixed.flags={[old]:{magicResistance:{all:1}}};
mixed.system.attributes.ac.value=12;
mixed.system.attributes.hp.value=7;
passive.flags={};passive.system.skills.ste.passive=12;
state.system.attributes.hp.value=9;
malformed.flags={};real.flags={};
swap.flags={[kh]:{magicResistance:{all:true}}};
both.flags={[old]:{magicResistance:{all:true}},[kh]:{magicResistance:{all:true}}};
gain.flags={};
opaque.system.traits.dr.custom="still hidden";
const now=await scanStats();
now.actors.find(x=>x.id===unreadable.id).error=true;
const report=await buildReport(before,now);
const sets=panelViews(report.cards);
const ids=kind=>sets[kind].map(c=>c.id).sort();
assert.deepEqual(ids("game"),["both","mixed","passive","real"]);
assert.deepEqual(ids("technical"),["armor","gain","mixed","passive","swap"]);
assert.deepEqual(ids("review"),["malformed","missing","opaque","unreadable"]);
assert.deepEqual(ids("state"),["mixed","state"]);
assert.equal(sets.all.length,12);
assert.equal(sets.all.length,new Set(ids("all")).size);
const rows=kind=>sets[kind].find(c=>c.id==="mixed").rows;
assert.deepEqual(rows("game").map(r=>r.group).sort(),["CA",MODIFIERS]);
const mod=rows("game").find(r=>r.group===MODIFIERS);
assert.equal(mod.lines.length,1);assert.match(mod.lines[0],/Resistenza magica/);
assert.match(mod.preview,/TS contro incantesimi/);
assert.equal(rows("technical").length,1);assert.match(rows("technical")[0].lines[0],/Furtività/);
assert.equal(rows("all").length,4);
assert.equal(report.cards.find(c=>c.id==="mixed").rows.length,3);
assert.equal(report.missing,1);assert.equal(report.unreadable,1);
const txt=await exportText(report);
assert.doesNotMatch(txt,/Private|still hidden/);
assert.equal((txt.match(/^=== /gm)??[]).length,sets.all.length);
assert.equal((txt.match(/^KZ1\|/gm)??[]).length,report.cards.flatMap(c=>c.rows).filter(r=>r.expected).length);
for(const label of ["In gioco","Da verificare","Tecniche","Stato e risorse"])assert.ok(txt.includes("Vista · "+label));
assert.equal(JSON.stringify(before),saved);
assert.deepEqual(panelViews([]),{game:[],review:[],technical:[],state:[],all:[]});
console.log("Integrity views OK · native modes, roll switches, mixed groups, missing data, snapshot preservation and complete export.");
