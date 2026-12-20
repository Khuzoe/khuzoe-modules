import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,sceneRuleIds,summonSpecs} from "../scripts/blocks/scenes.mjs";
import {zones} from "../scripts/engine/zone-rules.mjs";
import {library} from "../scripts/engine/spell-library.mjs";
import {summonData,resolveSummon} from "../scripts/engine/companions.mjs";
import {zoneRoll} from "../scripts/engine/zones.mjs";

const plans=compile(JSON.parse(JSON.stringify(rules)));
const entries=[
 ...Object.keys(summonSpecs).map(id=>({id,scene:"summon"})),
 ...Object.keys(zones).map(id=>({id,scene:"zone"})),
 ...["polymorph","true-polymorph"].map(id=>({id,scene:"form"})),
 ...Object.entries(library).filter(([,s])=>s.scene).map(([id,spell])=>({id,spell,scene:spell.scene}))
];
assert.equal(entries.length,47);
const seen=new Set(),item={type:"spell",name:"Example"};
for(const rule of entries){
 const {id,scene,spell}=rule,ids=sceneRuleIds(rule);
 assert.ok(ids.length,id);
 for(const key of ids)plans.describe(key);
 const [first]=ids;
 assert.ok(!seen.has(first));seen.add(first);
 if(scene==="summon"){
   const input={item,rule,instance:{activity:{id:"cast"}},level:9};
   const choice={count:2,scale:true};
   const model={name:"Template",uuid:"Actor.npc"};
   const raw=summonData(input,model,choice);
   const p=plans.runSync(first,{level:9,scale:true});
   const expected=summonSpecs[id]??({"spirit-of-death":[4,10],"summon-dragon":[5,10]}[id]??[]);
   assert.equal(p.focus,spell?!!spell.concentration:!id.startsWith("find-"));
   assert.equal(raw.consumption.spellSlot,false);
   assert.equal(raw.match.attacks,!!expected.length);
   if(expected.length){
     const n=9-expected[0];
     assert.deepEqual(raw.bonuses,{ac:String(n),attackDamage:String(n),hp:String(n*expected[1])});
   }else assert.deepEqual(raw.bonuses,{});
   assert.deepEqual(summonData(input,model,{...choice,scale:false}).bonuses,{});
   assert.throws(()=>summonData(input,model,{...choice,count:.5}));
 }else if(scene==="form"){
   const p=plans.runSync(first,{save:true,hp:22,max:50,tempMax:0,formMax:100});
   assert.equal(p.group,"failedSaves");
   assert.equal(p.hp.temp,id==="mass-polymorph"?100:0);
   assert.equal(p.hp.value,id==="mass-polymorph"?22:100);
   assert.equal(p.seconds,id==="animal-shapes"?86400:3600);
 }else {
   for(const phase of ["enter","start","left","end","distance"]){
     const s=zones[id],d=zoneRoll(item,{rule:id,slot:7,saveDC:16},phase,2);
     if(!s.events.includes(phase)||phase==="left"){assert.equal(d,undefined);continue;}
     const part=phase==="end"&&s.endDamage||s.damage;
     if(part){
       const [count,sides,type,minimum,step=1]=part;
       const roll=d.damage.parts[0];
       assert.equal(roll.number,2*(count+(minimum?(7-minimum)*step:0)));
       assert.equal(roll.denomination,sides);
       assert.equal(roll.types[0],type);
     }
     assert.equal(d.save?.ability[0],phase==="end"&&s.endSave||s.save);
   }
 }
}
const run=(id,input)=>plans.runSync("scene."+id,input);
assert.deepEqual(run("area.distance",{length:3.5,balance:2}),{steps:1,balance:.5});
assert.equal(run("area.shape",{level:5,base:3,radius:10,grow:5,unit:.3,charges:4,perSlot:2}).charges,8);
assert.equal(run("area.membership",{phase:"enter",events:["enter"],alert:true,allies:true,hostile:true}),undefined);
assert.equal(run("area.membership",{phase:"enter",events:["enter"],alert:true}).alert,true);
assert.deepEqual(run("form.return",{current:0,mass:false,hp:27,temp:7,overflow:12}),{temp:0,value:22});
assert.deepEqual(run("form.return",{current:10,mass:true,hp:27,temp:7,overflow:0,max:50,start:20}),{temp:0,value:17});
assert.ok(run("form.settings",{polymorph:true,mental:true}).keep.includes("mental"));
for(const op of ["scene.summon.select","scene.form.select"]){
 const choose=uuid=>plans.run(op,{options:["A"]},{"choice.pick":async()=>uuid?{uuid}:null});
 assert.deepEqual(await choose("A"),{uuid:"A"});
 assert.equal(await choose("B"),undefined);
 assert.equal(await choose(null),undefined);
}
const scene={tokens:new Map()},model={id:"X",uuid:"Actor.X",type:"npc",isOwner:true,prototypeToken:{}};
globalThis.canvas={scene};globalThis.game={actors:new Map([[model.id,model]])};
const token={parent:scene,id:"T",actorId:model.id,actorLink:false};
scene.tokens.set(token.id,token);
const cast={rule:{id:"find-familiar"},item:{actor:{uuid:"Actor.caster"}},instance:{},cancelled:()=>false};
let placements=0;
const make=()=>({canSummon:true,placeSummons:async()=>{placements++;return [token];}});
assert.equal((await resolveSummon(cast,()=>({uuid:model.uuid,count:1}),make)).count,1);
await resolveSummon(cast,()=>null,make);
await assert.rejects(resolveSummon(cast,()=>{model.isOwner=false;return {uuid:model.uuid,count:1};},make));
assert.equal(placements,1);
console.log("Scene · 47 profili, aree, modelli, focus, ritorno ed esclusione delle scelte non valide");
