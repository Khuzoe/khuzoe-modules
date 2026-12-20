import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {compose} from "../scripts/blocks/compose.mjs";
import {rules,specialId} from "../scripts/blocks/follow-special.mjs";
import {library} from "../scripts/engine/spell-library.mjs";
import {commandSpecial} from "../scripts/engine/spell-actions.mjs";

const book=compile(JSON.parse(JSON.stringify(rules)));
const available=new Set();
for(const spell of Object.values(library)){
 for(const option of [spell,...(spell.options??[])]){
   for(const cmd of option.commands??[]){
     const id=specialId(cmd.mechanic);
     if(id)available.add(id);
   }
 }
}
assert.deepEqual(available,new Set(book.forEvent("spell.command")));
assert.equal(available.size,13);
assert.equal(specialId("constructor"),undefined);
assert.equal(specialId("hitDice"),undefined);
const facts={count:1,dc:16,level:5,stat:"wis",linked:"spell",elapsed:3};
const external=compose(book.manifest);
const freed=[];
await external.run(specialId("escape"),facts,{
 "target.each":async ({serial},context,apply)=>{
   assert.equal(serial,true);
   for(const name of ["first","second"])await apply({},name);
 },
 "effect.find":()=>true,
 "save.roll":({ability,dc},name)=>{
   assert.equal(ability,"wis");
   assert.equal(dc,16);
   return name==="second";
 },
 "effect.remove":(args,name)=>freed.push(name)
});
assert.deepEqual(freed,["second"]);
async function run(mechanic,overrides={},answers={}){
 const log=[];
 const input={...facts,...overrides};
 async function play(id){
   const ports=Object.fromEntries(book.describe(id).ports.map(key=>[key,async args=>{
     log.push([key,args]);
     if(key==="target.each")return play(args.program);
     if(Object.hasOwn(answers,key))return answers[key];
     if(key==="item.resolve")return {type:"spell",sameActor:true};
     return true;
   }]));
   return book.run(id,input,ports);
 }
 const value=await play(specialId(mechanic));
 return {value,log,keys:log.map(([key])=>key),args:key=>log.find(([k])=>k===key)?.[1]};
}

const link=await run("linked");
assert.deepEqual(link.keys,["item.resolve","activity.choose","activity.use"]);
assert.deepEqual(link.args("activity.use"),{consume:{spellSlot:false,resources:false,action:false}});
for(const selected of [null,{type:"weapon",sameActor:true},{type:"spell",sameActor:false}]){
 const denied=await run("linked",{},{"item.resolve":selected});
 assert.equal(denied.value,false);
 assert.deepEqual(denied.keys,["item.resolve"]);
}
for(const [id,picker] of [["potion","item.choose"],["weaponRoll","item.choose"],["linked","activity.choose"]]){
 const skipped=await run(id,{},{[picker]:false});
 assert.equal(skipped.value,false);
 assert.equal(skipped.keys.at(-1),picker);
}
assert.equal((await run("potion")).args("item.choose").subtype,"potion");
assert.equal((await run("weaponRoll")).args("item.choose").type,"weapon");
assert.deepEqual((await run("escape")).keys,["target.each","effect.find","save.roll","effect.remove"]);
assert.deepEqual((await run("escape",{},{"effect.find":false})).keys,["target.each","effect.find"]);
assert.equal((await run("escape",{},{"save.roll":null})).keys.at(-1),"save.roll");
for(const [level,dc] of [[3,16],[4,21],[5,21],[6,26],[8,26]]){
 assert.deepEqual((await run("strength",{level})).args("check.roll"),{ability:"str",dc});
}
assert.equal((await run("maze",{},{"check.roll":false})).keys.at(-1),"check.roll");
assert.equal((await run("maze")).keys.at(-1),"effect.remove");
assert.deepEqual((await run("grip")).args("effect.apply"),{statuses:["restrained"],seconds:6});
assert.deepEqual((await run("break")).args("condition.clear").statuses,["charmed","frightened","possessed"]);
for(const id of ["dash","zephyr","fortune"])assert.equal((await run(id)).args("effect.apply").seconds,6);
assert.equal((await run("fatigue",{},{"save.roll":false})).value,false);
assert.deepEqual((await run("detonate",{count:0})).keys,[]);
assert.equal((await run("detonate",{},{"roll.resolve":false})).value,false);
assert.deepEqual((await run("detonate",{},{"roll.resolve":false})).keys,["roll.resolve"]);
const fire=await run("detonate");
assert.deepEqual(fire.args("roll.resolve"),{save:"dex",half:true,damage:[[15,6,"fire",1]]});
assert.equal(fire.keys.at(-1),"effect.remove");

// Simulate two actors, a stored activity and a template with no world writes.
const scope="khuzoe-automations",actor={items:[]},item={actor,name:"Spell",uuid:"caster.spell"};
const i={item,instance:{token:{actor}},targets:[],level:6,dc:16,
 effect:{flags:{[scope]:{expandedSpell:{linked:"stored"}}}}};
const execute=mechanic=>commandSpecial(i,{mechanic});
let dialogCount=0,cancel=false,used;
globalThis.foundry={utils:{escapeHTML:String},applications:{api:{DialogV2:{wait:async()=>{
 dialogCount++;
 return cancel?null:{get:()=>"0"};
}}}}};
const receipt=new Map();
const stored={actor:{},type:"spell",system:{activities:[{name:"Stored",use:config=>{used=config;return receipt;}}]}};
globalThis.fromUuid=async uuid=>uuid==="stored"?stored:null;
assert.equal(await execute("linked"),false);
assert.equal(dialogCount,0);
stored.actor=actor;
assert.equal(await execute("linked"),receipt);
assert.deepEqual(used,{consume:{spellSlot:false,resources:false,action:false}});
const model={name:"Potion",_id:"original",system:{type:{value:"potion"},quantity:8},type:"consumable"};
actor.items=[{name:"Weapon",type:"weapon",use:()=>receipt},{...model,toObject:()=>structuredClone(model)}];
actor.createEmbeddedDocuments=(kind,items)=>{assert.equal(kind,"Item");return items;};
const [copy]=await execute("potion");
assert.equal(copy._id,undefined);
assert.equal(copy.system.quantity,1);
assert.equal(copy.flags[scope].conjured,item.uuid);
assert.equal(model.system.quantity,8);
assert.equal(await execute("weaponRoll"),receipt);
cancel=true;
assert.equal(await execute("weaponRoll"),false);
assert.equal(await execute("potion"),false);
const checks=[],removed=[];
globalThis.cat={utils:{documentUtils:{deleteDocument:e=>removed.push(e)}}};
i.targets=[19,20].map(total=>{
 const actor={effects:[],rollAbilityCheck:async({ability},{target})=>{
   checks.push([ability,target,total]);
   return [{total}];
 }};
 for(const controls of [true,false]){
   actor.effects.push({parent:actor,origin:item.uuid,flags:{[scope]:{expandedSpell:{library:true,controls}}}});
 }
 return {actor};
});
await execute("strength");
await execute("maze");
assert.deepEqual(checks,[["str",26,19],["str",26,20],["int",20,19],["int",20,20]]);
assert.deepEqual(removed,[i.targets[1].actor.effects[1]]);
console.log("OK · 13 follow-up mechanics and 5 per-target programs");
