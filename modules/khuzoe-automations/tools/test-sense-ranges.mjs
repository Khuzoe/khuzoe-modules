import test from "node:test";
import assert from "node:assert/strict";
import {actor} from "./native-flow-harness.mjs";
import {prepareTalents,setTalentPolicy} from "../scripts/engine/talent-passives.mjs";
import {prepareSubclass} from "../scripts/engine/subclass-events.mjs";
import {setSubclassPolicy} from "../scripts/engine/subclass-model.mjs";
import {standardRule} from "../scripts/engine/standard.mjs";
import {effectChanges} from "../scripts/engine/effect-adapter.mjs";
import {darknessModifiers} from "../scripts/runtime/combat-flags.mjs";
import {combat} from "../scripts/runtime/combat-provider.mjs";
import {Flow} from "../scripts/runtime/combat-flow.mjs";
import {groups} from "../scripts/runtime/migration-stats.mjs";

setTalentPolicy(()=>true);
setSubclassPolicy(()=>true);
const names=["darkvision","blindsight","tremorsense","truesight"];
function senses(ranges={},units="ft"){
  const data={ranges:{...ranges},units,special:"echolocation"};
  for(const name of names)Object.defineProperty(data,name,{
    enumerable:true,
    get(){throw Error("Read obsolete sense "+name);},
    set(){throw Error("Wrote obsolete sense "+name);}
  });
  return data;
}
function grant(id,year,kind,ranges={},units){
  const a=actor("owner"),s=senses(ranges,units);
  a.system.attributes.senses=s;
  const feature={actor:a,type:"feat",system:{identifier:id,type:{value:kind},source:{rules:year}}};
  a.items.set(id,feature);
  prepareSubclass(a);prepareTalents(a);
  assert.equal(s.special,"echolocation");
  return s.ranges;
}
for(const [id,year,kind,key,value] of [
  ["eyes-of-night","2014","class","darkvision",300],
  ["eyes-of-the-dark","2014","class","darkvision",120],
  ["power-of-shadow","2024","class","blindsight",10],
  ["blind-fighting","2024","feat","blindsight",10],
  ["boon-of-truesight","2024","feat","truesight",60]
])test(id+" grants the range without lowering a stronger sense",()=>{
  assert.equal(grant(id,year,kind)[key],value);
  assert.equal(grant(id,year,kind,{[key]:400})[key],400);
  assert.equal(grant(id,year,kind,{},"m")[key],value*0.3);
});
test("Umbral Sight and Keenness extend existing darkvision in the actor's units",()=>{
  assert.equal(grant("umbral-sight","2014","class").darkvision,60);
  assert.equal(grant("umbral-sight","2014","class",{darkvision:60}).darkvision,90);
  assert.equal(grant("keenness-of-the-stone-giant","2014","feat",{darkvision:18},"m").darkvision,36);
});
for(const [id,year,key,value] of [
  ["darkvision","2014","darkvision",60],["darkvision","2024","darkvision",150],
  ["true-seeing","2014","truesight",120],["draconic-transformation","2014","blindsight",30]
])test(id+" "+year+" writes a native upgrade",()=>{
  const rule=standardRule({type:"spell",system:{identifier:id,source:{rules:year}}});
  const changes=effectChanges(rule.changes??rule.spell.changes,{});
  assert.ok(changes.some(c=>c.key==="system.attributes.senses.ranges."+key&&c.value===String(value)&&c.type==="upgrade"));
});
test("Special sense text and named ranges are distinct",()=>{
  for(const key of names)assert.equal(effectChanges([["sense",key,15]],{})[0].key,"system.attributes.senses.ranges."+key);
  assert.equal(effectChanges([["specialSense","Feral Senses"]],{})[0].key,"system.attributes.senses.special");
});
test("Imported changes normalize only the four legacy sense paths",()=>{
  const mapped=key=>effectChanges([["field",key,[10,"upgrade"]]],{})[0].key;
  for(const prefix of ["system.senses.","system.attributes.senses."]){
    for(const key of names)assert.equal(mapped(prefix+key),prefix+"ranges."+key);
    for(const suffix of ["ranges.truesight","special","units","custom","darkvision.extra"]){
      assert.equal(mapped(prefix+suffix),prefix+suffix);
    }
  }
  assert.equal(mapped("flags.other.senses.blindsight"),"flags.other.senses.blindsight");
});
test("Blindsight respects the distance boundary and zero",()=>{
  const a=actor("source"),b=actor("target");
  const s=a.system.attributes.senses=senses({blindsight:10});
  cat.utils.tokenUtils={getDistance:()=>10};
  assert.equal(combat().canSense(a.token,b.token),true);
  s.ranges.blindsight=9;
  assert.equal(combat().canSense(a.token,b.token),false);
  s.ranges.blindsight=0;
  assert.equal(combat().canSense(a.token,b.token),false);
});
test("Obscured targets use ranges and keep magical darkness flags separate",()=>{
  const region={flags:{"khuzoe-automations":{visibility:{obscured:true}}},testPoint:()=>true};
  const a=actor("observer"),b=actor("other");
  const parent={regions:new Set([region])};
  const token=actor=>({actor,parent,center:{x:1,y:2}});
  const dis=new Set();
  for(const name of ["blindsight","truesight","tremorsense"]){
    a.system.attributes.senses=senses({[name]:20});
    darknessModifiers(token(a),token(b),20,new Set(),dis);
    assert.equal(dis.size,0);
  }
  darknessModifiers(token(a),token(b),21,new Set(),dis);
  assert.equal(dis.size,1);
});
test("Integrity snapshots distinguish null and zero without invoking compatibility accessors",()=>{
  const a=actor("comparison"),values={darkvision:60,blindsight:0,truesight:10,tremorsense:null};
  for(const source of [senses(values),values]){
    a.system.attributes.senses=source;
    assert.deepEqual(groups(a).Sensi,[60,0,null,10]);
  }
  const absent=senses();delete absent.ranges;
  a.system.attributes.senses=absent;
  assert.deepEqual(groups(a).Sensi,[null,null,null,null]);
});
test("D&D5e's damage dialog can clone Khuzoe weapon rolls without reading live sense aliases",()=>{
  const s=senses({truesight:30,tremorsense:15,custom:7});
  const a=actor("blade");
  a.system.attributes.senses=s;
  const w=new Flow({type:"attack",item:{type:"weapon",system:{identifier:"sword"},actor:a}});
  const data={attributes:a.system.attributes,mod:3};
  const cfg={workflow:w,rolls:[{data,parts:["1d8","@mod"]},{data,parts:["1d8"]}]};
  const dialog={configure:true};
  Hooks.call("dnd5e.preRollDamageV2",cfg,dialog,{});
  Hooks.call("dnd5e.preRollV2",cfg,dialog,{});
  const cloned=structuredClone(cfg.rolls);
  for(const roll of cloned){
    assert.deepEqual(roll.data.attributes.senses.ranges,s.ranges);
    assert.equal(Object.getOwnPropertyDescriptor(roll.data.attributes.senses,"truesight").value,30);
    assert.equal(roll.data.attributes.senses.special,s.special);
    assert.equal(roll.data.mod,3);
  }
  assert.equal(a.system.attributes.senses,s);
  assert.equal(data.attributes.senses,s);
  const outside={rolls:[{data}]};
  Hooks.call("dnd5e.preRollDamageV2",outside,dialog,{});
  Hooks.call("dnd5e.preRollV2",outside,dialog,{});
  assert.equal(outside.rolls[0].data,data);
  const plain={attributes:{senses:{ranges:{truesight:10}}}};
  a.system.attributes.senses=plain.attributes.senses;
  const modern={workflow:w,rolls:[{data:plain}]};
  Hooks.call("dnd5e.preRollV2",modern,dialog,{});
  assert.equal(modern.rolls[0].data,plain);
});
