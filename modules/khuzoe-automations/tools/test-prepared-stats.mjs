import assert from "node:assert/strict";
import {prepareSkills,prepareTraits,preparedChange} from "../scripts/runtime/prepared-stats.mjs";
import {snapshot} from "../scripts/runtime/migration-stats.mjs";
import {scanStats,buildReport,exportText} from "../scripts/runtime/migration-audit.mjs";

const damageTypes=Object.fromEntries(["fire","necrotic","bludgeoning","piercing","slashing"].map(k=>
 [k,{isPhysical:!["fire","necrotic"].includes(k)}]));
globalThis.CONFIG={DND5E:{damageTypes,armorTypes:{heavy:{},shield:{}},skillPassive:{modifier:5}}};
const mode={
 combineFields(s,paths,external={}){
  const values=paths.map(path=>path.split(".").reduce((o,k)=>o?.[k],s));
  return {mode:Number(values.includes(1)||!!external.advantages?.count)-Number(values.includes(-1)||!!external.disadvantages?.count)};
 },
 setMode(s,path,n){assert.equal(path,"skills.ste.roll.mode");s.skills.ste.roll.mode=n;}
};
globalThis.dnd5e={dataModels:{fields:{AdvantageModeField:mode}}};
const flags={"midi-qol":{advantage:{ability:{check:{str:true}},skill:{dec:1,slt:"true"}},disadvantage:{skill:{ste:1}}}};
const gear=penalty=>({system:{type:{value:"heavy"},equipped:true,properties:new Set(penalty?["stealthDisadvantage"]:[])}});
function testSkills(items,flags,initial=0){
 const s={parent:{itemTypes:{equipment:items},items,flags},skills:{}};
 for(const [id,ability,base]of [["ath","str",27],["slt","dex",9],["dec","cha",11],["ste","dex",9],["prc","wis",23]]){
  s.skills[id]={ability,base,roll:{mode:id==="ste"?initial:0}};
 }
 let calls=0;
 const native=arg=>{
  calls++;assert.equal(arg,"roll-data");
  for(const [id,skill]of Object.entries(s.skills))skill.passive=skill.base+5*mode.combineFields(s,["skills."+id+".roll.mode"]).mode;
  return 42;
 };
 assert.equal(prepareSkills.call(s,native,"roll-data"),42);
 assert.equal(calls,1);
 return Object.values(s.skills).map(x=>x.passive);
}
assert.deepEqual(testSkills([gear(true)],flags),[32,14,16,4,23]);
assert.deepEqual(testSkills([gear(true)],{},-1),[27,9,11,4,23]);
assert.deepEqual(testSkills([gear(false),gear(true)],{}),[27,9,11,4,23]);
assert.deepEqual(testSkills([gear(false)],{}),[27,9,11,9,23]);
const spare=gear(true);spare.system.equipped=false;
assert.deepEqual(testSkills([spare],{}),[27,9,11,9,23]);
assert.deepEqual(testSkills([gear(true)],{"midi-qol":{advantage:{skill:{ste:true}}}}),[27,9,11,9,23]);
assert.deepEqual(testSkills([gear(true)],{},1),[27,9,11,9,23]);
assert.deepEqual(testSkills([],{"midi-qol":{advantage:{skill:{prc:"1d20"}}}}),[27,9,11,9,23]);

const source={traits:{dr:{value:["physical","fire"],bypasses:["mgc"]}}};
const original=structuredClone(source);
const traits={dr:{value:new Set(source.traits.dr.value),bypasses:new Set(["mgc"])},di:{value:new Set(["physical"])},dv:{value:new Set()}};
const actor={type:"npc",_source:{system:source},system:{traits,attributes:{movement:{units:"ft"}}}};
for(let i=0;i<2;i++){
 assert.equal(prepareTraits.call(actor,()=>traits.dr.value.size),5);
 assert.equal(traits.di.value.size,4);
 assert.deepEqual(traits.dr.bypasses,new Set(["mgc"]));
 assert.deepEqual(source,original);
}
const change=Object.freeze({type:"custom",key:"system.traits.di.value",value:"fire",effect:{}});
assert.equal(preparedChange(actor,change).type,"add");
assert.equal(change.type,"custom");
for(const v of ["fire,necrotic","-fire","@fire","ALL","unknown","fire()","__proto__"]){
 const c={...change,value:v};assert.equal(preparedChange(actor,c),c);
}
const mobile={type:"feat",system:{identifier:"mobile",source:{rules:"2014"}}};
const move={type:"custom",key:"system.attributes.movement.all",effect:{transfer:true,parent:mobile},value:"+10"};
assert.equal(preparedChange(actor,move).key,"system.attributes.movement.bonus");
for(const v of ["*0","-10","+20","1d10","@abilities.str",""]){
 const c={...move,value:v};assert.equal(preparedChange(actor,c),c);
}
mobile.system.source.rules="2024";assert.equal(preparedChange(actor,move),move);
mobile.system.source.rules="2014";actor.system.attributes.movement.units="m";assert.equal(preparedChange(actor,move),move);
actor.system.attributes.movement.units="ft";
move.effect.system={changes:[{key:"system.attributes.movement.walk"}]};assert.equal(preparedChange(actor,move),move);

const game=globalThis.game={world:{id:"local"},user:{id:"gm",isGM:true},system:{id:"dnd5e"},modules:new Map(),actors:new Map()};
globalThis.localStorage={setItem(){assert.fail("Unexpected baseline write");}};
function add(id){
 const a={id,name:id,items:[],effects:[],type:"npc",system:{attributes:{},traits:{},skills:{}},flags:{}};
 game.actors.set(id,a);return a;
}
const pg=add("pg"),t=add("traits"),p=add("physical"),m=add("move"),f=add("flags"),z=add("stealth"),tr=add("transfer");
pg.type="character";pg.flags=flags;
for(const [id,ability,passive]of [["ath","str",32],["slt","dex",14],["dec","cha",16],["ste","dex",4]])pg.system.skills[id]={ability,passive};
pg.effects=[{id:"foo",disabled:false,isSuppressed:true,duration:{expired:false}}];
t.system.traits={di:{value:["fire"]},dv:{value:["necrotic"]}};
t.effects=[{id:"x",system:{changes:[change,{...change,key:"system.traits.dv.value",value:"necrotic"}]}}];
p.system.traits=structuredClone(traits);
m.system.attributes.movement={walk:55,fly:0,climb:0,swim:0,burrow:0,hover:false,units:"ft"};
const check={ins:1,dec:1,per:1};
f.flags={"midi-qol":{advantage:{ability:{check}}}};
f.effects=[{id:"b",system:{changes:Object.keys(check).map(id=>({key:"flags.midi-qol.advantage.ability.check."+id,value:"1"}))}}];
z.flags={"midi-qol":{disadvantage:{skill:{ste:true}}}};z.system.skills.ste={roll:{mode:-1},ability:"dex",passive:7};
tr.items=[{id:"ring",effects:["a","b"].map(id=>({id,transfer:true,disabled:false,isSuppressed:false}))}];
const before=await snapshot(),copy=structuredClone(before);
for(const [id,v]of Object.entries(pg.system.skills))v.passive+=id==="ste"?5:-5;
pg.effects[0].isSuppressed=false;
t.system.traits.di.value=[];t.system.traits.dv.value=[];
for(const k of ["di","dr"])for(const v of ["bludgeoning","piercing","slashing"])p.system.traits[k].value.delete(v);
m.system.attributes.movement.walk=45;
f.flags={};z.flags={};
for(const e of tr.items[0].effects)e.isSuppressed=true;
const report=await buildReport(before,await scanStats());
assert.equal(report.verified,8);
assert.equal(report.missing,0);
const txt=await exportText(report);
assert.match(txt,/registra già lo svantaggio/);
assert.match(txt,/55 → 45/);
assert.deepEqual(before,copy);
before.actors.find(x=>x.id==="move").fields["Velocità"]="a".repeat(64);
assert.equal((await buildReport(before,await scanStats())).missing,1);
console.log("Prepared stats OK · passives, armor, damage, movement, 8 exact legacy matches, unknown digest, no source or reference writes.");
