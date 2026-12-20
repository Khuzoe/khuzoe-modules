import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {plans,recipeIndex,recipeCommand,preparedRecipe,recipeFormula,commands,menuVariants} from "../scripts/blocks/recipes.mjs";
import {branches,possibleTypes} from "../scripts/blocks/recipes-language.mjs";
import {subclassData} from "../scripts/engine/subclass-data.mjs";
import {talentData} from "../scripts/engine/talent-data.mjs";

// A JSON-only host replays every published branch and compares it to its
// component programs, without importing Foundry, CAT or a client profile.
const copy=compile(JSON.parse(JSON.stringify(plans.manifest)));
const records=new Map(recipeIndex.map(m=>[m.source+"."+m.branch,m]));
assert.equal(records.size,recipeIndex.length);
function fixture(replies={}){
 const log=[];
 const defaults={
   "flow.active":true,"resource.find":true,"activity.current":{valid:true,id:"id",base:1,level:3,stock:true,protect:true},
   "activity.use":true,"dice.roll":3,"stat.read":5,"number.request":10,"ability.choose":"wis",
   "spell.catalogue":2,"spell.select":["a"],"choice.pick":["ath"],"equipment.check":false,
   "prepared.read":4,"hp.ensure":true,"token.unchanged":true,"hitDice.info":{formula:"1d8",constitution:3,prepaid:false,minimum:false,type:null},
   "pool.read":[],"counter.read":0,"initiative.read":20,"choice.one":"fire","skill.check":10,
   "armor.read":{base:2,bonus:1},"feature.pick":null,"time.now":120
 };
 const ports=Object.fromEntries([...new Set(copy.manifest.rules.flatMap(r=>copy.describe(r.id).ports))].map(op=>[op,args=>{
   log.push([op,args]);
   const value=Object.hasOwn(replies,op)?replies[op]:defaults[op]??null;
   return typeof value==="function"?value(args):value;
 }]));
 ports["program.run"]=({program,input})=>copy.runSync(program,input,ports);
 return {log,ports,names:()=>log.map(([key])=>key)};
}
let count=0;
for(const d of [...subclassData,...talentData]){
 if(!d.recipe)continue;
 for(const [k,path] of branches(d.recipe).entries()){
   const source=d.row?"talent."+d.row:"subclass."+d.n;
   const record=records.get(source+"."+(k+1));
   assert.ok(record);
   if(!record.id){assert.ok(record.pending.length);continue;}
   assert.deepEqual(record.pending,[]);
   if(record.options){
     const variants=menuVariants(d,path);
     assert.equal(variants.length,record.options.length);
     for(const [option,v] of variants.entries()){
       assert.deepEqual(preparedRecipe(d,v.seq,k+1),{id:record.id,input:{option}});
       const full=fixture(),parts=fixture();
       assert.equal(copy.runSync(record.id,{option},full.ports),true);
       for(const command of v.seq)copy.runSync("recipe.op."+command.key,command.input,parts.ports);
       assert.deepEqual(full.log,parts.log,record.id);
     }
     count++;continue;
   }
   const steps=[];
   for(const [key,x,y,z,w] of path.steps){
     if(["element","number","use","slot","input"].includes(key))continue;
     const choices=possibleTypes[y]??(y==="element"?(possibleTypes[path.steps.find(s=>s[0]==="element")?.[1]]??possibleTypes.all):null);
     const type=choices&&["a","d"].includes(key)?choices[0]:y;
     const command=recipeCommand([key,x,type,z,w],!!d.row);
     assert.ok(command,record.id+" "+key);
     steps.push(command);
   }
   const selected=preparedRecipe(d,steps,k+1);
   assert.equal(selected?.id,record.id,record.id);
   const sequence=fixture(),singles=fixture();
   assert.equal(copy.runSync(record.id,selected.input,sequence.ports),true,record.id);
   for(const command of steps)assert.equal(copy.runSync("recipe.op."+command.key,command.input,singles.ports),true);
   assert.deepEqual(sequence.log,singles.log,record.id);
   count++;
 }
}
assert.equal(count,copy.forEvent("recipe.resolve").length);
assert.equal(count,recipeIndex.length);
for(const rule of copy.manifest.rules){
 for(const step of rule.steps){
   const dep=step.args?.program;
   if(dep&&dep!=="class.metaCost")assert.ok(copy.describe(dep),rule.id+" → "+dep);
 }
}
assert.equal(recipeFormula("jolt",{stats:{L:15}}),"4d6");
assert.equal(recipeFormula("1dJ+H",{stats:{L:8,J:8,H:-2}}),"1d8-2");

let live=true;
const filter=fixture({"save.filter":()=>{live=false;},"flow.active":()=>live});
assert.equal(await copy.run("recipe.talent.55.1",{},filter.ports),false);
assert.deepEqual(filter.names(),["flow.active","damage.deal","flow.active","save.filter","flow.active"]);
const bad=fixture();
assert.equal(copy.runSync("recipe.subclass.565.2",{type1:"fire"},bad.ports),false);
assert.deepEqual(bad.log,[]);
const cast=fixture({"activity.use":false});
assert.equal(await copy.run("recipe.op.freecast",{},cast.ports),true);
assert.deepEqual(cast.names(),["flow.active","activity.current","activity.use","target.clear"]);
assert.deepEqual(cast.log[2][1],{configure:false,consumeSlot:false,consumeResources:false,scaling:2});
const grant=fixture({"spell.select":[]});
await copy.run("recipe.op.grant",{},grant.ports);
assert.deepEqual(grant.names(),["flow.active","spell.catalogue","spell.select","choice.save"]);
assert.deepEqual(grant.log.at(-1)[1],{key:"spells",value:[]});
const refund=fixture({"resource.find":false});
await copy.run("recipe.op.refill",{x:"psi",y:"1d8"},refund.ports);
assert.deepEqual(refund.names(),["flow.active","resource.find","message.send"]);

const lost={maximum:null,half:true,ward:false,transfer:false,self:false};
const half=fixture({"damage.request":15,"hp.confirm":"restore"});
assert.equal(await copy.run("recipe.adjust",lost,half.ports),true);
assert.equal(half.log.find(([key])=>key==="hp.restore")[1].amount,8);
const ward=fixture({"damage.request":15,"hp.confirm":"restore","resource.debit":false});
assert.equal(await copy.run("recipe.adjust",{...lost,maximum:5,half:false,ward:true},ward.ports),false);
assert.deepEqual(ward.names(),["damage.request","hp.confirm","resource.debit","message.send"]);
assert.equal(ward.log[2][1].amount,5);
const transfer=fixture({"damage.request":15,"hp.confirm":"restore","damage.pickType":"force","damage.deal":false});
assert.equal(await copy.run("recipe.adjust",{...lost,half:false,transfer:true},transfer.ports),false);
assert.equal(transfer.names().includes("hp.restore"),false);
const cancel=fixture({"spell.select":null});
await copy.run("recipe.op.grant",{},cancel.ports);
assert.deepEqual(cancel.names(),["flow.active","spell.catalogue","spell.select"]);
const unready=fixture({"activity.current":{valid:false}});
await copy.run("recipe.op.freecast",{},unready.ports);
assert.deepEqual(unready.names(),["flow.active","activity.current","target.clear"]);

// The real adapter owns activities, document references and per-target
// errors. Verify queue ordering, cancellation, hit filtering and deferral of
// the secondary cost on a cancelled free cast.
const {resolvePrepared}=await import("../scripts/engine/subclass-ports.mjs");
const {prepareActivity}=await import("../scripts/engine/subclass-options.mjs");
const a={actor:{uuid:"a"}},b={actor:{uuid:"b"}},events=[];
const actor={items:new Map()};
const fake={owner:actor,targets:[a,b],spec:{n:21},item:{id:"item"},cancelled:()=>false,errors:[],activities:[]};
actor.items.set("sword",{id:"sword",system:{activities:[{type:"attack",use:(usage,dialog)=>{
 events.push({usage,dialog});
 return {workflow:{hitTargets:new Set([b])}};
}}]}});
fake.activities.push(await prepareActivity(fake,"attack"));
await resolvePrepared(fake,[["attack"],["planned",()=>{}]],1,async(i,step)=>{
 assert.equal(step[0],"planned");
 assert.deepEqual(i.targets,[b]);
 return {errors:["partial"]};
});
assert.deepEqual(events,[{usage:{},dialog:{configure:true}}]);
assert.deepEqual(fake.errors,["partial"]);
let payments=0;
fake.spec={row:6};
fake.activities.push({current:()=>({valid:true,base:1,level:2,stock:true}),use:()=>false,pay:()=>{payments++;}});
await resolvePrepared(fake,[["freecast"],["planned",()=>{}]],1,()=>assert.fail("continued after aborted cast"));
assert.equal(payments,0);
assert.deepEqual(fake.targets,[]);
assert.equal(recipeCommand(["planned",()=>{}]),undefined);
fake.targets=[a,b];
fake.spec={n:123};
actor.items.clear();
actor.items.set("spell",{id:"spell",type:"spell",name:"Heal",system:{identifier:"heal",level:6,activities:[{
 type:"heal",use:(usage,dialog)=>{events.push({usage,dialog});return {workflow:{}};}
}]}});
fake.activities.push(await prepareActivity(fake,"sp","heal","8"));
await resolvePrepared(fake,[["sp","heal","8"]],1,()=>assert.fail("Unexpected fallback"));
assert.deepEqual(events.at(-1),{usage:{consume:{spellSlot:false,resources:false},scaling:2},dialog:{configure:false}});
fake.activities.push(await prepareActivity(fake,"sp","heal","8"));
actor.items.clear();
await resolvePrepared(fake,[["sp","heal","8"]],1,()=>assert.fail("Unexpected fallback"));
assert.deepEqual(fake.targets,[]);
assert.equal(events.length,2);
fake.targets=[a,b];
fake.spec={row:6};
fake.activities.push({current:()=>({valid:true,base:1,level:2,stock:true,protect:false}),use:()=>true,pay:()=>{payments++;}});
await resolvePrepared(fake,[["freecast"]],2,()=>assert.fail("Unexpected fallback"));
assert.equal(payments,1);
const {resolveSingle}=await import("../scripts/engine/subclass-ports.mjs");
const hpUse=fixture({"dice.roll":8,"hitDice.info":{formula:"2d8",constitution:3,prepaid:true,minimum:false,type:null}});
await copy.run("recipe.op.hd",{x:"healing"},hpUse.ports);
assert.equal(hpUse.names().includes("hitDice.spend"),false);
assert.deepEqual(hpUse.log.find(([k])=>k==="hp.give")[1],{self:false,type:"healing",amount:11});
const aborted=fixture({"token.unchanged":false});
await copy.run("recipe.op.swap",{},aborted.ports);
assert.deepEqual(aborted.names(),["flow.active","token.unchanged","message.send"]);
const state={updates:[]},scene={updateEmbeddedDocuments:(type,patches)=>state.updates.push([type,patches])};
const tokens=[{id:"a",x:1,y:2},{id:"b",x:5,y:9}].map(t=>({...t,parent:scene,isOwner:true}));
fake.prepared={tokens,positions:tokens.map(({x,y})=>({x,y})),scene};
await resolveSingle(fake,["swap"]);
assert.deepEqual(state.updates,[["Token",[{_id:"a",x:5,y:9},{_id:"b",x:1,y:2}]]]);
const change=fixture({"save.check":true,"hp.confirmSet":true});
await copy.run("recipe.survive",{dc:12,value:5},change.ports);
assert.deepEqual(change.log.at(-1),["hp.confirmSet",{value:5,payment:{pool:"self",amount:1}}]);
const invalid=fixture({"save.check":null});
await copy.run("recipe.palm",{dc:13},invalid.ports);
assert.deepEqual(invalid.names(),["save.check"]);
console.log("OK · "+count+"/"+recipeIndex.length+" rami di risoluzione, "+commands.length+" programmi di comando.");
