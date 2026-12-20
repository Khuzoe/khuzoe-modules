import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,spellId} from "../scripts/blocks/spells.mjs";
import {library} from "../scripts/engine/spell-library.mjs";
import {resolveSpell} from "../scripts/engine/spell-runtime.mjs";

const book=compile(JSON.parse(JSON.stringify(rules)));
const normal={level:5,growth:3,modifier:3,dc:16,hp:30,maximum:60,strength:14,strengthMod:2,kind:"fiend"};
async function exercise(name,overrides={},option=0){
 const calls=[];
 async function run(id,input){
   const ports=Object.fromEntries(book.describe(id).ports.map(key=>[key,async args=>{
     calls.push([key,args]);
     if(key==="choice.pick")return args.options[args.prompt==="Effetto"?option:0];
     if(key==="item.link"||key==="choice.text")return "Test";
     if(key==="dice.roll")return overrides.roll??3;
     if(key==="save.roll")return false;
     if(key==="target.resolve")return 1;
     if(key==="target.each")return run(args.program,{...input,amount:args.amount??0});
     if(key==="health.maximum")return 63;
     return true;
   }]));
   await book.run(id,input,ports);
 }
 await run(spellId(name),{...normal,...overrides});
 return calls;
}
const entries=Object.entries(library).filter(([,s])=>!s.scene);
assert.equal(entries.length,271);
assert.deepEqual(book.forEvent("spell.resolve").sort(),entries.map(([key])=>spellId(key)).sort());
const actor={name:"Caster",uuid:"a",system:{attributes:{hp:{value:40,max:40}},details:{level:11}}};
const token={actor,uuid:"t"};
const cast=(id,opts={})=>resolveSpell({
 rule:{id,spell:library[id],edition:library[id].edition},item:{actor,name:id},targets:[token],instance:{token},
 level:5,dc:16,abilityMod:3,cancelled:()=>false,...opts
});
let variants=0;
for(const [id,s] of entries){
 // Preflight even when the real host is cancelled. No documents may be written.
 assert.deepEqual((await cast(id,{cancelled:()=>true})).errors,[],id);
 for(let n=0;n<(s.options?.length??1);n++){
   variants++;
   const calls=await exercise(id,{},n);
   assert.equal(calls.filter(([op])=>op==="target.resolve").length,1,id);
   await exercise(id,{nativeSave:true,nativeParts:true,rolled:true,indexedAttack:true},n);
 }
}
const args=async (id,op,overrides,option)=>(await exercise(id,overrides,option)).filter(([k])=>k===op).map(([,args])=>args);
assert.equal((await args("prismatic-spray","roll.resolve")).length,1);
assert.deepEqual(await args("power-word-kill","hp.kill",{hp:101}),[]);
assert.equal((await args("power-word-kill","hp.kill",{hp:100})).length,1);
assert.deepEqual((await args("divine-word","effect.apply",{hp:40}))[0].statuses,["deafened","blinded"]);
assert.deepEqual(await args("sleep","dice.roll"),[{number:11,faces:8,label:"Riserva PF"}]);
assert.deepEqual(await args("sleep","dice.roll",{rolled:true}),[]);
assert.deepEqual(await args("plane-shift","roll.cast"),[]);
assert.deepEqual(await args("plane-shift","roll.cast",{nativeSave:true}),[{save:"cha"}]);
assert.equal((await args("healing-spirit","action.publish"))[0].remaining,4);
assert.deepEqual((await args("magic-weapon","effect.apply",{level:6}))[0].changes,[["weaponHit",3],["weaponDamage",3]]);
assert.equal((await args("pyrotechnics","area.create",{},1))[0].radius,20);
assert.deepEqual(await args("pyrotechnics","roll.cast",{},1),[]);
assert.equal((await args("divine-smite","roll.resolve"))[0].damage[0][0],3);
assert.deepEqual(await args("divine-smite","roll.resolve",{rolled:true}),[]);
assert.equal((await args("heroes-feast","healing.grant"))[0].amount,3);
assert.deepEqual((await args("ice-knife","roll.resolve"))[0].damage,[[2,6,"cold",1]]);
const applied=[];
const create=async (owner,item,spec)=>{applied.push(spec);return [{}];};
assert.deepEqual((await cast("jump",{create,targets:[{actor:{...actor,system:{...actor.system,abilities:{str:{value:14,mod:2}}}}}]})).errors,[]);
assert.match(applied.pop().name,/42 ft · alto 15 ft/);
const native=t=>({token,activity:{type:"save"},failedSaves:new Set(t),saves:new Set()});
assert.deepEqual((await cast("divine-word",{create,instance:native([token])})).errors,[]);
assert.deepEqual(applied.pop().statuses,["deafened","blinded"]);
assert.deepEqual((await cast("divine-word",{create,instance:native([])})).errors,[]);
assert.equal(applied.length,0);
console.log("Spell blocks · "+entries.length+" spells · "+variants+" variants · target phases, scaling, native saves and cancellation OK");
