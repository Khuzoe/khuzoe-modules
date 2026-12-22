import assert from 'node:assert/strict';
import {plans,recipeIndex} from '../scripts/blocks/recipes.mjs';
import {compile} from '../scripts/blocks/core.mjs';
import {compose} from '../scripts/blocks/compose.mjs';
import {pay,undoCharge,confirmCharge} from '../scripts/engine/class-resources.mjs';
const replies={
 "flow.active":true,"resource.find":true,"activity.current":{valid:true,id:"id",base:1,level:3,stock:true,protect:true},
 "activity.use":true,"dice.roll":1,"stat.read":5,"number.request":2,"ability.choose":"wis",
 "spell.catalogue":2,"spell.select":["a"],"choice.pick":["ath"],"equipment.check":false,
 "prepared.read":4,"hp.ensure":true,"token.unchanged":true,"hitDice.info":{formula:"1d8",constitution:3,prepaid:false,minimum:false,type:null},
 "pool.read":[],"counter.read":0,"initiative.read":20,"skill.check":10,"armor.read":{base:2,bonus:1},
 "feature.pick":null,"time.now":120,"resource.pay":true,"slot.select":{rank:3},"slot.exchange":true,
 "choice.one":args=>args.choices?.[0]??"fire","choice.confirm":true,"ability.select":args=>args.allowed[0],
 "activity.select":1,"hitDice.select":2,"spell.prepare":true,"actor.choose":55,
 "token.snapshot":{owned:true,sameScene:true,count:2,names:"A B"},"distribution.choose":[1],"effect.count":0,
 "choice.index":args=>args.indices?.[0]??0
};


import {exportRules} from '../scripts/blocks/index.mjs';
const paid=plans.manifest.rules.filter(r=>r.id.startsWith("recipe.prepare.")&&r.steps.some(s=>s.op==="resource.pay"));
const engine=compose(JSON.parse(JSON.stringify(exportRules(paid.map(r=>r.id)))));
const sources=new Set(),paths=new Set();
assert.equal(paid.length,788);
for(const {id} of paid){
 const task=recipeIndex.find(t=>t.setup===id||id.startsWith(t.setup+"."));
 assert(task,id);sources.add(task.source);paths.add(task.setup);
 const level=Number(id.match(/\.level(\d+)/)?.[1])||20;
 const input={stats:{L:level,J:level>=15?12:6,B:level>=17?6:2,S:1,D:5,C:3,H:3,W:4,I:3,K:8,Q:8},level:0,explicit:true,stat:"dex",score:true,number:2};
 const ports=Object.fromEntries(engine.describe(id).ports.map(op=>[op,args=>typeof replies[op]==='function'?replies[op](args):replies[op]??null]));
 for(const mode of ['stop','refuse','veto','signal','error','normal']){
  const ctrl=new AbortController();let debit,refund=0,commits=0;
  const host={...ports,
   "flow.active":()=>!debit||mode!=="stop",
   "resource.pay":async args=>{assert(!debit);debit=args;if(mode==="signal")ctrl.abort(new Error("signal"));return mode!=="refuse";},
   "resource.refund":async args=>{assert.deepEqual(args,debit);await Promise.resolve();refund++;},
   "flow.commit":()=>{if(mode==="error")throw Error("commit error");if(mode==="veto")return false;commits++;return true;}
  };
  const exec=()=>engine.run(id,input,host,{signal:ctrl.signal});
  if(mode==='error'||mode==='signal')await assert.rejects(exec,/commit error|signal/);
  else assert.equal(await exec(),mode==="normal",id+" "+mode);
  assert(debit,id);assert.equal(commits,+(mode==="normal"),id);
  assert.equal(refund,+!['refuse','normal'].includes(mode),id);
 }
}
assert.equal(sources.size,338);assert.equal(paths.size,362);
const rule={id:'host.demo',on:'test.event',steps:[{op:'pay',rollback:'undo'},{op:'check'},{op:'finish',commit:true},{op:'after'}]};
assert.throws(()=>compile([rule],{allow:['pay','check','finish','after']}),/autorizzata/);
assert.throws(()=>compile([{...rule,steps:rule.steps.slice(0,2)}]),/conferma/);
const demo=compile([rule]);let paidOnce=0,refunds=0;
const host={pay:()=>++paidOnce,check:()=>{throw Error("interrupt")},finish:()=>true,after:()=>{throw Error("after")}};
assert.throws(()=>demo.runSync(rule.id,{},host),/mancante/);assert.equal(paidOnce,0);
host.undo=()=>++refunds;
assert.throws(()=>demo.runSync(rule.id,{},host),/interrupt/);assert.equal(refunds,1);
assert.throws(()=>demo.runSync(rule.id,{}, {...host,check:()=>true}),/after/);assert.equal(refunds,1);
const owner={uuid:'Actor.memory',items:new Map()};
let calls=0;
const item={actor:owner,id:'a',system:{uses:{max:5,spent:1}},async update(p){calls++;this.system.uses.spent=p["system.uses.spent"]}};
owner.items.set('a',item);
const ctx=()=>({owner,item,instance:{},cancelled:()=>false});
const charge=i=>pay(i,"self",2,true);
const first=ctx();assert(await charge(first));assert.equal(item.system.uses.spent,3);
await Promise.all([undoCharge(first),undoCharge(first)]);assert.equal(item.system.uses.spent,1);assert.equal(calls,2);
assert(await charge(first));confirmCharge(first);await undoCharge(first);
assert.equal(item.system.uses.spent,3);assert.equal(calls,3);
for(const extra of [{instance:first.instance},{free:true},{instance:{activity:{consumption:{targets:[{}]}}}}]){
 const use={...ctx(),...extra};assert(await charge(use));await undoCharge(use);assert.equal(calls,3);
}
const conflict=ctx();assert(await charge(conflict));item.system.uses.spent=0;
await assert.rejects(()=>undoCharge(conflict),/Riserva cambiata/);assert.equal(item.system.uses.spent,0);
console.log("Prenotazioni ·",sources.size,"profili,",paths.size,"rami,",paid.length,"varianti × 6 esiti. Addebiti reali simulati, duplicati e conflitti OK");
