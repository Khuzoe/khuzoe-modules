import assert from "node:assert/strict";
import {compile,calc,ref,manifest,exportRules,requirements,inventory} from "../scripts/blocks/index.mjs";
const rule=(...steps)=>({id:"test.rule",on:"test.trigger",steps});
const end=value=>({op:"return",args:{value}});
const apply={op:"test.apply",args:{amount:ref("input.amount")},as:"result"};
const ok=rule(apply,end(ref("result")));
const bad=source=>assert.throws(()=>compile(source),TypeError);
for(const source of [
 {version:2,rules:[ok]},[ok,ok],[rule()],Array(1),
 [rule(end(ref("other")))], [rule(end(ref("input.constructor")))],
 [rule(end({$calc:"missing",args:[]}))],[rule(end({$bad:"no"}))],
 [rule(end(calc("if",true,1)))],[rule(end(Infinity))],[rule(end(1n))],
 [rule(end(new Date()))],[rule(end(()=>0))],[rule(end(JSON.parse('{"__proto__":1}')))],
 [rule(apply,apply)],[rule({op:"guard",args:{}})],[rule({op:"set",as:"input",args:{value:true}})],
 [rule({...apply,op:"prototype"})],[rule({...apply,as:"constructor"})],
 [rule(...Array(129).fill(end(true)))],[rule(end({$ref:"input.x",extra:true}))]
])bad(source);
let hits=0;
const getter=()=>{hits++;return 1;};
const withGetter=(o,key)=>Object.defineProperty(o,key,{get:getter,enumerable:true});
bad(withGetter({rules:[ok]},"version"));
bad(withGetter([],"0"));
bad([rule(end(withGetter({},"malicious")))]);
const cycle={};cycle.loop=cycle;bad([rule(end(cycle))]);
assert.throws(()=>compile([ok],{allow:[]}),/autorizzata/);
const engine=compile([ok],{allow:["test.apply"]});
assert.throws(()=>engine.runSync(ok.id,withGetter({},"amount")));
assert.throws(()=>engine.runSync(ok.id,{},withGetter({},"test.apply")));
assert.equal(hits,0);
assert.throws(()=>engine.runSync(ok.id,{},{"test.apply":async()=>true}),/asincrono/);
assert.throws(()=>engine.runSync(ok.id,{},Object.create({"test.apply":()=>true})),/mancante/);
const sequence=compile([rule(apply,{op:"test.last",when:false})]);
assert.throws(()=>sequence.runSync(ok.id,{},{"test.apply":getter}),/mancante/);
assert.equal(hits,0);
const stop=new AbortController();
await assert.rejects(sequence.run(ok.id,{},{
 "test.apply":async()=>{stop.abort();},"test.last":getter
},{signal:stop.signal}),{name:"AbortError"});
assert.equal(hits,0);
const lazy=compile([rule(end(calc("if",false,calc("div",1,0),calc("coalesce",ref("input.x"),8))))]);
assert.equal(lazy.runSync(ok.id),8);
assert.throws(()=>compile([rule(end(calc("div",1,0)))]).runSync(ok.id),/numero/);
const calls=Array.from({length:48},(_,amount)=>amount);
assert.deepEqual(await Promise.all(calls.map(amount=>engine.run(ok.id,{amount},{
 "test.apply":async args=>{assert(Object.isFrozen(args));await Promise.resolve();return args.amount;}
}))),calls);
const full=JSON.parse(JSON.stringify(exportRules()));
assert.deepEqual(compile(full).manifest,manifest);
const ids=manifest.rules.map(r=>r.id);
const contracts=requirements();
assert.equal(contracts.rules.length,ids.length);
assert.equal(inventory().programs,ids.length);
for(const {id,steps} of manifest.rules){
 const children=steps.flatMap(s=>typeof s.args?.program==="string"?[s.args.program]:[]);
 if(!children.length)continue;
 const childIds=new Set(exportRules([id]).rules.map(r=>r.id));
 for(const c of children)assert(childIds.has(c));
}
assert.throws(()=>exportRules(["unknown"]));
const selected=exportRules(["npc.protect","npc.transfer"]);
selected.rules[0].steps.length=0;
assert(manifest.rules.find(r=>r.id==="npc.protect").steps.length>1);
assert.deepEqual(compile(exportRules(["npc.protect"])).forEvent("damage.before"),["npc.protect"]);
const place="summon.fey-spirit.place",runner=compile(exportRules([place]));
for(const test of ["ok","taken","occupied","failed","invalid"]){
 const visited=[];
 const ports=Object.fromEntries(runner.describe(place).ports.map(op=>[op,()=>{
   visited.push(op);
   if(op==="position.free")return test==="occupied"&&visited.length>1?null:{x:1,y:2};
   if(op==="turn.available")return test!=="taken";
   if(op==="summon.spawn")return test!=="failed";
   return true;
 }]));
 const result=await runner.run(place,{valid:test!=="invalid",combat:true},ports);
 assert.equal(result,({ok:true,taken:"turn",occupied:"rollback",failed:"rollback",invalid:false})[test]);
 assert.equal(visited.includes("resource.commit"),test==="ok");
 assert.equal(visited.includes("summon.dismissPrevious"),test==="ok");
 assert.equal(visited.includes("resource.reserve"),!["invalid","taken"].includes(test));
}
console.log("Blocks · validazione, cancellazione, isolamento, dipendenze, evocazione e round trip",ids.length);
