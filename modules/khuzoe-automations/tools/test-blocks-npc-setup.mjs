import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {plans,links} from "../scripts/blocks/npc.mjs";
const copy=compile(JSON.parse(JSON.stringify(plans.manifest)));
for(const ids of Object.values(links))for(const id of ids)assert.ok(copy.describe(id));

const actor={hp:1,statuses:[],combat:"current",spentIn:"earlier",started:true};
const active=input=>copy.runSync("npc.reaction.ready",{...actor,...input});
assert.equal(active({}),true);
for(const denied of [{hp:0},{statuses:["stunned"]},{spentIn:"current"},{spent:true}])assert.equal(active(denied),false);
assert.equal(active({started:false,spentIn:"current"}),true);

const hit={amount:13,current:13,native:true,live:true,inside:false,owner:"caster",insideOwner:true,ally:true};
const valid=input=>copy.runSync("npc.protect.target",{...hit,...input});
assert.equal(valid({inside:true,insideOwner:false}),true);
assert.equal(valid({}),true);
for(const denied of [{owner:null},{insideOwner:false},{same:true},{aborted:true},{ally:false},{current:9},{transferred:true},{live:false}]){
 assert.equal(valid(denied),false);
}
assert.equal(valid({native:false,live:false}),true);

const targets=[
 {sameActor:true,hp:0,hpMax:55},
 {hp:1,hpMax:25,expanded:["beacon-of-hope"]},
 {hp:5,hpMax:16},
 {hp:16,hpMax:16},
 {hp:1,hpMax:23,maximumFlag:1},
 {hp:9,hpMax:20,effects:["khuzoe-naniss-maximized-healing"]}
];
const state={triggered:false,total:null,native:true};
const applied=new Map(),completed=new Set();
let retry=false,rolls=0,reports=0;
const ports={
 "program.run":({program,input})=>copy.run(program,input,ports),
 "dice.roll":({formula})=>{assert.equal(formula,"4d6");rolls++;return 13;},
 "checkpoint.write":({total})=>{state.total=total;},
 "target.each":async({input,group,includeInactiveSource,program})=>{
   assert.equal(group,"alliedAuras");
   assert.equal(includeInactiveSource,true);
   for(const [k,t] of targets.entries())await copy.run(program,{...input,...t,native:true,completed:completed.has(k)},{
     "healing.grant":({amount})=>{
       if(!retry&&k===2)throw Error("Interruzione");
       assert.equal(applied.has(k),false);
       applied.set(k,amount);
       return amount;
     },
     "checkpoint.complete":()=>{completed.add(k);}
   });
   return applied.size;
 },
 "checkpoint.finish":({triggered})=>{state.triggered=triggered;},
 "healing.summary":({total})=>{reports++;assert.equal(total,13);}
};
const burst=()=>copy.run("npc.burst.apply",state,ports);
await assert.rejects(burst,/Interruzione/);
assert.equal(state.triggered,false);
assert.deepEqual([...applied],[[1,24]]);
retry=true;
await burst();
await burst();
assert.equal(rolls,1);
assert.equal(reports,1);
assert.equal(state.triggered,true);
assert.deepEqual([...applied],[[1,24],[2,13],[4,24],[5,24]]);
assert.deepEqual([...completed],[1,2,3,4,5]);
assert.equal(copy.runSync("npc.burst.trigger",{hp:4,saved:true,hasExplosion:true}).reset,true);
assert.equal(copy.runSync("npc.spirit.retire",{hp:0,unchanged:true,triggered:false}).retire,false);
assert.equal(copy.runSync("npc.spirit.retire",{hp:0,unchanged:true,triggered:true}).retire,true);
assert.equal(copy.runSync("npc.spirit.retire",{hp:25,unchanged:true,triggered:true}).retire,false);
console.log("NPC · autorizzazione, aree, massimizzazione, ripresa e fine evocazione OK");
