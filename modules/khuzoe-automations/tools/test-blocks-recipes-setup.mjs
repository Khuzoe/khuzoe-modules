import assert from "node:assert/strict";
import {recipeIndex,plans} from "../scripts/blocks/recipes.mjs";
import {compile} from "../scripts/blocks/core.mjs";

const copy=compile(JSON.parse(JSON.stringify(plans.manifest)));
const portsUsed=new Set(copy.manifest.rules.flatMap(r=>copy.describe(r.id).ports));
const sample={stats:{L:12,J:10,B:4,S:1,D:5,C:3},level:0,explicit:true,stat:"dex",score:true};
function run(id,input=sample,replies={}){
 const log=[],calls=[];
 const defaults={
   "flow.active":true,"number.request":2,"resource.pay":true,"slot.select":{rank:3},"slot.exchange":true,
   "choice.index":args=>args.indices?.[0]??0,"choice.one":args=>args.choices[0],"choice.confirm":true,
   "ability.select":args=>args.allowed[0],"activity.select":1,"hitDice.select":2,"spell.prepare":true,"actor.choose":55,
   "token.snapshot":{owned:true,sameScene:true,count:2,names:"A B"},"dice.roll":1,"distribution.choose":[1],"effect.count":0
 };
 const ports=Object.fromEntries([...portsUsed].map(key=>[key,args=>{
   log.push([key,args]);
   const value=Object.hasOwn(replies,key)?replies[key]:defaults[key];
   return typeof value==="function"?value(args):value;
 }]));
 ports["program.run"]=({program,input})=>{
   const meta=copy.describe(program);
   if(meta.on==="recipe.resolve"){
     calls.push([program,input]);
     return true;
   }
   return copy.runSync(program,input,ports);
 };
 const result=copy.runSync(id,input,ports);
 return {result,calls,log,events:key=>log.filter(([k])=>k===key).map(([,args])=>args)};
}
const records=new Map(recipeIndex.map(m=>[m.source+"."+m.branch,m]));
for(const record of records.values()){
 const {setup,entry,id,source,branch}=record;
 const replay=run(setup);
 assert.equal(replay.result,true,setup+" · "+JSON.stringify(replay.log));
 assert.equal(replay.calls.length,1,setup);
 assert.equal(replay.calls[0][0],id,setup);
 if(record.options)assert.ok(record.options[replay.calls[0][1].option],setup);
 let initial=records.has(source+".2");
 const viaEntry=run(entry,sample,{"choice.index":({indices})=>{if(initial){initial=false;return branch-1;}return indices?.[0]??0;}});
 assert.equal(viaEntry.calls[0]?.[0],id,entry+"."+branch);
 const stopped=run(entry,sample,{"flow.active":false});
 assert.equal(stopped.calls.length,0);
 assert.equal(stopped.events("resource.pay").length,0);
}
const spend="recipe.use.subclass.148";
for(const replies of [{"number.request":null},{"choice.index":null},{"choice.index":1000}]){
 const declined=run(spend,sample,replies);
 assert.equal(declined.events("resource.pay").length,0);
 assert.equal(declined.calls.length,0);
}
const insufficient=run(spend,sample,{"resource.pay":false});
assert.deepEqual(insufficient.events("resource.pay"),[{pool:"sorcery",amount:2}]);
assert.equal(insufficient.calls.length,0);
const ranks=recipeIndex.find(m=>m.requires.includes("slot")).setup;
assert.equal(run(ranks,{...sample,prepaid:true,level:4}).events("slot.select").length,0);
assert.equal(run(ranks,sample,{"slot.select":null}).calls.length,0);
assert.equal(run(ranks,sample,{"slot.exchange":false}).calls.length,0);
const style=run("recipe.use.talent.73",{...sample,style:"unarmed"},{"choice.index":1});
assert.ok(style.events("flow.commit").length);
const ward=run("recipe.ward",{pool:2,label:"ward"},{"number.request":3});
assert.equal(ward.events("effect.discard").length,0);
assert.equal(ward.events("effect.set").length,0);
assert.equal(run("recipe.ward",{pool:2,label:"ward"}).events("target.each")[0].program,"recipe.adjust");
const spell=(row,id,extra={})=>copy.runSync("recipe.spellEligible",{row,id,names:[id],kind:"freecast",base:1,stats:{L:11},...extra});
assert.equal(spell(65,"detectmagic").limit,null);
assert.equal(spell(65,"magicweapon",{names:[]}),false);
assert.equal(spell(197,"magicweapon",{owned:[245]}).level,3);
assert.deepEqual(spell(195,"curewounds",{proficiency:4,owned:[243]}).limit,{max:4,period:"lr"});
assert.equal(spell(6,"magicweapon").limit.period,"sr");
assert.equal(spell(195,"spell",{kind:"genie"}).level,2);
assert.equal(spell(195,"spell",{kind:"markSlot"}).level,5);
assert.equal(spell(222,"gaseousform").after.tags,"fly:20,regen:10,mistForm");
const count=(before,success)=>run("recipe.counter",{maximum:2},{"counter.read":before,"action.perform":success});
assert.deepEqual(count(0,true).events("counter.write"),[{expected:0,next:1}]);
assert.equal(count(0,false).events("counter.write").length,0);
assert.equal(count(2,true).events("message.warn").length,1);
assert.equal(count(2,true).events("counter.write").length,0);
const split=(parts,yes)=>run("recipe.distribute",{formula:"2d8"},{"dice.roll":8,"distribution.choose":parts,"distribution.confirm":yes});
assert.equal(split([3,5],false).result,true);
assert.equal(split([3,6],false).result,false);
assert.equal(split([3,6],true).result,true);
for(const bad of [[1,-1],[0.5],[0,0]])assert.equal(split(bad,true).result,false);
console.log("OK · "+records.size+" ingressi e preparazioni, annullamenti prima del pagamento, dadi e slot");
