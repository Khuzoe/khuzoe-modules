import assert from "node:assert/strict";
import {calc,compile,ref} from "../scripts/blocks/core.mjs";
import {plans as damage,elements} from "../scripts/blocks/damage.mjs";
import {createClient,exportRules} from "../scripts/blocks/index.mjs";
import {directory} from "./blocks-coverage.mjs";

const roundTrip=v=>JSON.parse(JSON.stringify(v));
const data=roundTrip(directory());
const client=createClient({manifest:roundTrip(exportRules()),directory:data});
for(const row of data.rows){
 const {identifier,type,edition,group,source}=row;
 const s=client.select({identifier,type,edition,source,group});
 assert.equal(s.row.identifier,identifier);
 assert.equal(s.fallback,false);
 assert(row.roots.length,source);
 assert(row.roots.every(id=>row.programs.includes(id)),source);
 if(!row.definition||!row.entry)continue;
 const facts={activity:"utility",single:true,utilityAid:true,selected:true,groupPresent:true};
 assert.equal(s.plan({...facts,disabled:true}),null);
 assert.equal(s.plan({...facts,handled:true}),null);
 assert.equal(s.plan({...facts,internal:true}),null);
 if(!s.inspect(facts))continue;
 assert.equal(s.plan(facts).entry,row.entry);
 for(const reason of ["aborted","reaction","overTime"])assert.equal(s.plan({...facts,[reason]:true}),null);
 const family=row.definition.family;
 if(["class","subclass","talent","operation","formula","aid"].includes(family))
   assert.equal(s.plan({...facts,rolledDamage:true}),null);
 if(["class","subclass","talent","formula"].includes(family))assert.equal(s.plan({...facts,rolledSave:true}),null);
}
const spell=(identifier,edition=2024,extra={})=>client.select({identifier,type:"spell",edition,...extra});
assert.equal(spell("heat-metal").fallback,true);
assert.equal(spell("heat-metal",2024,{fallback:false}),null);
assert.equal(spell("syluns-viper").row.identifier,"sylunes-viper");
assert.equal(spell("sacred-flame").row.edition,2024);
assert.equal(spell("sacred-flame",2014).row.edition,2014);
assert.deepEqual(spell("heat-metal").events("spell.cast"),["spell.proc.heat-metal.cast"]);
assert.throws(()=>spell("aid",2014),/Più profili/);
assert.throws(()=>spell("heat-metal").run("combat.counter",{}),/estraneo/);
assert.throws(()=>spell("heat-metal").emit("nonexistent",{}),/un solo/);
let rolled;
const flame=spell("sacred-flame");
await flame.run(flame.plan({activity:"utility",single:true}).entry,{level:0,casterLevel:11,dc:15},{"roll.saveDamage":args=>{rolled=args;}});
assert.equal(rolled.number,3);
assert.equal(rolled.save,"dex");
for(const r of data.rows.filter(r=>r.entry?.startsWith("native."))){
 const x=client.select(r);
 const ports=Object.fromEntries(client.describe(r.entry).ports.map(p=>[p,()=>assert.fail(p)]));
 assert.equal(await x.run(r.entry,{nativeHandled:true},ports),false);
}
let recipients=[],rolls=0;
await spell("spray-of-cards",2014,{group:"legacy"}).emit("activity.use",{level:3,dc:14},{
 "target.each":async(args,ctx,run)=>{for(const t of ["a","b"])await run({},{id:t});},
 "save.roll":({dc},t)=>{assert.equal(dc,14);return t.id==="a";},
 "dice.roll":({count})=>{rolls++;assert.equal(count,3);return 17;},
 "damage.apply":({multiplier},t)=>recipients.push([t.id,multiplier]),
 "effect.apply":({statuses},t)=>recipients.push([t.id,...statuses])
});
assert.equal(rolls,1);
assert.deepEqual(recipients,[["a",.5],["b",1],["b","blinded"]]);
for(const [local,expected] of [
 [{closed:true},[]],[{attempted:false},["remote","stop"]],[{attempted:true,paid:false},[]],
 [{attempted:true,paid:true,slot:3},["check","stop"]],[{attempted:true,paid:true,slot:6},["stop"]]
]){
 const seen=[];
 await client.run("reaction.interrupt",{level:5,local:true,remote:true},{
  "reaction.local":()=>local,"reaction.remote":()=>{seen.push("remote");return {countered:true};},
  "check.roll":({dc})=>{seen.push("check");assert.equal(dc,15);return 16;},
  "workflow.stop":({refund})=>{assert.equal(refund,false);seen.push("stop");}
 });
 assert.deepEqual(seen,expected);
}
for(const stale of [false,true]){
 let rechecked=0,paid=0;
 await client.run("reaction.claim",{selected:true,remote:true},{
  "reaction.validate":()=>++rechecked===1||!stale,"reaction.claim":()=>true,"reaction.pay":()=>++paid
 });
 assert.equal(rechecked,2);
 assert.equal(paid,stale?0:1);
}
// Recompute from the original component arithmetic on deterministic mixed
// inputs. Compare numbers, never just counts of compiled programs.
const kinds=[...elements,"none","healing","vitality","temphp","maximum","midi-none","force"];
const total=rows=>rows.reduce((n,p)=>["healing","temphp","midi-none","vitality","maximum"].includes(p.type)?n:n+p.value,0);
const amount=parts=>Math.max(0,Math.floor(total(parts)));
let seed=123456;
const rnd=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
for(let j=0;j<10000;j++){
 const ignore=[kinds[rnd(kinds.length)]];
 const parts=Array.from({length:1+rnd(10)},()=>{
   const type=kinds[rnd(kinds.length)];
   return {type,value:(["healing","none"].includes(type)?-1:1)*rnd(80)/2,immune:!rnd(24),resistant:!rnd(12),vulnerable:!rnd(3)};
 });
 const out=damage.runSync("damage.resist",{parts,ignore});
 for(const type of elements){
   const rows=parts.filter(p=>p.type===type);
   let cut=0;
   if(!ignore.includes(type)&&!rows.some(p=>p.immune||p.resistant))for(const p of rows){
     const x=p.vulnerable?2:1;
     cut+=p.value-Math.trunc(p.value/(2*x))*x;
   }
   assert.equal(out[type],amount(parts)-amount([...parts,{type:"none",value:-cut}]));
 }
 const old=rnd(80),temp=rnd(15),maximum=old+rnd(20),whole=!!rnd(2);
 const result=damage.runSync("damage.predict",{parts,old,temp,maximum,whole});
 const net=amount(parts)+Math.ceil(parts.filter(p=>p.type==="healing").reduce((v,p)=>v+p.value,0));
 const lost=net>0?Math.min(temp,net):0;
 const hpDamage=Math.max(old-maximum,Math.min(old,net-lost));
 const granted=Math.max(0,...parts.filter(p=>p.type==="temphp").map(p=>Math.abs(p.value)));
 assert.equal(result.newHP,old-hpDamage);
 assert.equal(result.newTempHP,Math.max(granted,temp-lost));
 assert.equal(result.totalDamage,whole?amount(parts):Math.max(0,total(parts)));
}
const fold=expr=>compile([{id:"a",on:"test",steps:[{op:"return",args:{value:expr}}]}]);
assert.throws(()=>fold(ref("$row")),/riferimento/);
assert.throws(()=>fold(calc("fold",[],0,ref("$memo.constructor"))),/riferimento/);
assert.throws(()=>fold(calc("fold",ref("input.list"),0,calc("fold",ref("input.list"),0,1))).runSync("a",{list:Array(400).fill(1)}),/limite/);
console.log("Catalogo, precedenza nativa, reazioni e 10000 confronti danni OK",data.rows.length);
