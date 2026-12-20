import assert from "node:assert/strict";
import {library} from "../scripts/engine/spell-library.mjs";
import {commandId,commandIds,plans} from "../scripts/blocks/follow.mjs";
import {compile,exportRules} from "../scripts/blocks/index.mjs";
import {executeCommand} from "../scripts/engine/spell-runtime.mjs";

let tested=0;
const routes=new Set();
for(const [id,spell] of Object.entries(library)){
 for(const variant of [spell,...spell.options??[]]){
  if(!variant.commands)continue;
  const subset=exportRules(["spell."+id]);
  const engine=compile(JSON.parse(JSON.stringify(subset)));
  const listed=commandIds(variant.commands);
  for(const [index,cmd] of variant.commands.entries()){
   const key=commandId(id,JSON.parse(JSON.stringify(cmd)));
   assert.equal(key,listed[index],id);
   const called=[];
   const ports=Object.fromEntries(engine.describe(key).ports.map(op=>[op,args=>{
     called.push(op);
     if(op==="choice.pick")return args.options[0];
     if(op==="action.special")assert(engine.describe(args.program));
     if(op==="effect.group"&&cmd.banish)assert.deepEqual(args.statuses,["incapacitated"]);
     if(op==="target.filter")assert.equal(args.maxHP,50);
     return true;
   }]));
   const facts={level:5,manual:true};
   assert.equal(await engine.run(key,facts,ports),true,key);
   if(cmd.roll){
      assert(called.includes("roll.resolve"));
      assert.equal(await engine.run(key,facts,{...ports,"roll.resolve":()=>false}),false);
   }
   if(called.includes("target.resolve")){
     called.length=0;
     assert.equal(await engine.run(key,facts,{...ports,"target.resolve":()=>false}),false);
     assert.equal(called.length,0);
   }
   if(cmd.types)assert.equal(await engine.run(key,facts,{...ports,"choice.pick":()=>null}),false);
   assert.equal(await executeCommand({rule:{id,spell},level:5,targets:[],cancelled:()=>true},cmd),false);
   routes.add(key);tested++;
  }
 }
}
assert.equal(tested,153);
assert.equal(routes.size,tested);
assert.throws(()=>commandId("produce-flame",{label:"unknown"}));
for(const [completed,remaining,endSource,expected] of [
  [false,3,false,[]],[true,null,true,[]],[true,2,true,[1,"tell"]],
  [true,1,false,[0,"tell","actions"]],[true,1,true,[0,"tell","source","actions"]]
]){
  const calls=[];
  await plans.run("follow.settle",{completed,remaining,endSource},{
    "resource.update":a=>calls.push(a.remaining),
    "resource.report":()=>calls.push("tell"),
    "effect.remove":a=>calls.push(a.group)
  });
  assert.deepEqual(calls,expected);
}
console.log("Azioni successive ·",tested,"comandi, rinuncia, bersagli, dipendenze, effetti e addebiti OK");
