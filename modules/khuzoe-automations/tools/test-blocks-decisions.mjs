import assert from "node:assert/strict";
import {compose,exportRules,createClient,ref} from "../scripts/blocks/index.mjs";
import {directory} from "./blocks-coverage.mjs";
import {sessionItem} from "../scripts/runtime/session-items.mjs";
const clone=value=>JSON.parse(JSON.stringify(value));
const client=createClient(clone({manifest:exportRules(),directory:directory()}));
const kind=(type,identifier,edition=2014,group="legacy")=>client.select({type,identifier,edition,group});
const heat=kind("spell","heat-metal",2024);
assert(heat.fallback);
const visible=(facts={})=>heat.runSync("policy.activity",facts);
for(const [turn,previous,otherTurn,ok] of [["","",true,true],["a","a",false,false],["a","b",true,false],["a","b",false,true]]){
  const facts={turn,previous,otherTurn,action:"pulse",active:true,concentration:true,level:3,base:2};
  assert.equal(visible(facts),ok);
  assert.equal(!heat.runSync("spell.proc.heat-metal.follow",facts).reason,ok);
}
for (const active of [true,false])for (const stop of [true,false]){
 const f={active,stop,available:true}, rage=kind("feat","rage");
 const state=rage.runSync("legacy.toggle",f);
 assert.equal(visible({...f,action:"toggle"}),["start","end"].includes(state));
 assert.equal(visible({...f,action:"toggle"}),active===stop);
}
for(const [facts,expected] of [
 [{internal:true},false],[{hidden:true},false],[{rider:true},false],[{saveOnly:true},false],
 [{requiresGrant:true,granted:true,hidden:true},true],[{action:"automatic"},false],
 [{action:"mote",active:true,motes:0},false],[{action:"mote",active:true,motes:1},true],
 [{action:"charge",charges:0},false],[{action:"charge",charges:2},true],
 [{action:"source",hidden:true,active:true},true],[{action:"pact",pools:["spell3"]},false],
 [{action:"pact",pools:["pact"]},true],[{action:"command",kind:"cannon",summons:1,onScene:false},true],
 [{action:"command",kind:"cannon",summons:0},false],[{action:"command",kind:"hand",summons:1,onScene:false},false],
 [{action:"command",kind:"hand",summons:1,onScene:true},true]
])assert.equal(visible(facts),expected,JSON.stringify(facts));
for(const concentrating of [false,true])assert.equal(heat.runSync("policy.action-grant",{
 origin:true,granted:true,concentration:true,concentrating
}),concentrating);

const flour=kind("feat","blade-flourish");
for(const hits of [0,1,2])for(const moved of [false,true])for(const spent of [false,true])for(const turn of [false,true]){
 const f={combat:true,eligible:true,turn,hits,moved,spent};
 assert.deepEqual(flour.runSync("combat.flourish.window",f),{movement:turn&&!moved,die:turn&&!spent&&hits===1});
}
assert.equal(flour.runSync("combat.flourish.target",{primary:true}),false);
assert.equal(flour.runSync("combat.flourish.target",{source:true}),false);
assert.equal(flour.runSync("combat.flourish.target",{source:false,primary:false}),true);
assert.equal(flour.runSync("combat.flourish.effect",{defensive:true}).expiry,"sourceStart");
assert.equal(flour.runSync("combat.flourish.effect",{defensive:false}).expiry,"sourceEnd");
for(const edition of [2014,2024])for(const level of [1,3,7])for(const temporary of [0,level*5,level*5+1])for(const replace of [false,true,null]){
 const plan=kind("spell","armor-of-agathys",edition).runSync("combat.temporary-armor",{edition,level,temporary,replace});
 assert.equal(plan.amount,level*5);
 assert.equal(plan.prompt,edition===2014&&temporary>=level*5);
 assert.equal(plan.apply,edition===2024||replace===true||replace==null&&temporary<=level*5);
 assert.equal(plan.trackSource,edition===2014);
}
const sculpt=kind("feat","sculpt-spells",2014,"standard");
for(const source of [false,true])for(const selected of [false,true])for(const affected of [false,true]){
 assert.equal(sculpt.runSync("trait.sculpt-target",{source,selected,affected}),selected&&affected&&!source);
}
assert(sculpt.runSync("trait.sculpt-spells",{subclassFeatures:[914],school:"evo",template:true,selected:true}));
assert(!sculpt.runSync("trait.sculpt-spells",{subclassFeatures:[914],school:"evo",native:true,template:true,selected:true}));
const blade=kind("spell","booming-blade");
for(const targets of [0,1,2]){
 const plan=blade.runSync("attack.cantrip",{targets,dice:2,damageType:"thunder"});
 if(targets===1)assert.deepEqual(plan.extra,{count:2,sides:8,type:"thunder"});
 else assert.equal(plan,null);
}
assert.equal(blade.runSync("attack.weapon",{type:"weapon",modes:["ranged"]}),false);
assert.equal(blade.runSync("attack.melee",{activity:"attack",prepared:"melee"}),true);
assert.equal(blade.runSync("attack.melee",{activity:"attack",mode:"ranged",prepared:"melee"}),false);
const needle={type:"weapon",system:{identifier:"ago-nevra-gil",activities:{a:{type:"attack"}}}};
const item={...needle,toObject:()=>clone(needle)};
const raw=sessionItem(item,"a");
assert.equal(raw.system.damage.base.denomination,6);
assert.equal(raw.system.magicalBonus,"2");
assert.equal(needle.system.damage,undefined);
needle.system.damage={base:{number:1,denomination:8}};
assert.equal(sessionItem(item,"a"),undefined);
const spell=kind("spell","spiritual-weapon",2014,"standard");
assert.equal(spell.runSync("equipment.profile",{type:"spell",identifier:"spiritual-weapon",edition:2024}),null);
assert.equal(spell.runSync("equipment.spell",{profile:"spellAttack",activity:"utility",strike:true}).kind,"spell");
assert.throws(()=>heat.runSync("combat.flourish.window",{}),/estraneo/);

// Reuse the same program for synchronous roll hooks and asynchronous clients.
const compiled=compose([
 {id:"list",on:"test",steps:[{op:"start"},{op:"target.each",args:{program:"one"},as:"values"},{op:"return",args:{value:ref("values")}}]},
 {id:"one",on:"test",steps:[{op:"get",as:"n"},{op:"return",args:{value:ref("n")}}]},
 {id:"main",on:"test",steps:[{op:"program.run",args:{program:"constant"},as:"answer"},{op:"return",args:{value:ref("answer")}}]},
 {id:"constant",on:"test",steps:[{op:"return",args:{value:17}}]}
]);
let starts=0;
const host={start:()=>{starts++;},"target.each":(_,entries,run)=>entries.map(n=>run({},n)),get:(_,n)=>n};
assert.equal(compiled.evaluate("main"),17);
assert.throws(()=>compiled.runSync("list",{}, {...host,get:async()=>0}),/asincrono/);
assert.equal(starts,0);
assert.deepEqual(compiled.runSync("list",{},host,{context:[1,3]}),[1,3]);
assert.equal(starts,1);
const turret=kind("feat","create-eldritch-cannon");
const cmd=(id,facts)=>turret.runSync("companion."+id,{kind:"cannon",...facts});
assert.equal(cmd("repair",{spell:"mending",hp:1,maximum:5}),"2d6");
assert.equal(cmd("repair",{spell:"mending",hp:5,maximum:5}),null);
assert.equal(cmd("restore",{hp:4,amount:6,maximum:5}),5);
assert.equal(cmd("destroy",{hp:0,repairable:true,amount:2}),true);
assert.equal(cmd("destroy",{hp:1,repairable:true,amount:2}),false);
assert.equal(cmd("bonus",{current:true,used:1,recorded:0,max:1}),null);
assert.equal(cmd("bonus",{current:false,used:1,recorded:0,max:1}),1);
assert.deepEqual(cmd("targets",{mode:"ballista",action:"command"}),{required:true,single:true,range:120});
assert.equal(cmd("attack",{action:"command"}).range,60);
assert.equal(cmd("attack",{action:"detonate",count:2,explosive:true}),"oneTurret");
assert.equal(cmd("turret",{redundant:true,fortified:true}).perAction,2);
assert.equal(cmd("turret",{accelerator:false}).modes.includes("lightning"),false);
assert.equal(cmd("batch",{fortified:true}).maximum,2);
assert.equal(cmd("concentration",{previous:3,limit:2}),2);
const hand=kind("feat","mano-tonante",2024);
assert.equal(hand.runSync("companion.attack",{kind:"hand",action:"firstStrike",sameTurn:false}),"expired");
assert.equal(hand.runSync("companion.body",{kind:"hand",charges:5}).hp,50);
assert.equal(hand.runSync("companion.payment",{kind:"hand",level:0}).charges,5);
assert.equal(hand.runSync("companion.power",{kind:"hand",charges:5,prof:3,modifier:2}).bonus,5);
assert.equal(kind("feat","nythera-torna",2024).runSync("companion.spells",{level:11}).fire.count,3);
const fey=kind("spell","summon-fey");
assert.equal(fey.runSync("companion.creature",{kind:"spirit",level:4,ownerLevel:7,blessed:true}).hp,47);
assert.deepEqual(cmd("options",{local:true}).filter(Boolean),["command","dismiss"]);
assert.equal(cmd("choices",{local:1,direct:true}).direct,"command");
assert.equal(cmd("route",{action:"dismiss",count:2}).scope,"owned");
assert.equal(cmd("route",{action:"redeploy",count:2}).valid,false);
assert.equal(cmd("route",{action:"detonate",mode:"ballista",count:1}).linked,false);
assert.equal(cmd("route",{action:"command",mode:"ballista",count:1}).linked,true);
const swap={modes:["flame","ballista","protector"],mode:"flame",current:"ballista",previous:"protector",enabled:true,count:1};
for (const [facts,outcome] of [[{},"ok"],[{mode:"lightning"},"unavailable"],[{otherTurn:true},"turn"],[{spent:true},"recent"],
  [{count:2},"recent"],[{mode:"protector"},"recent"],[{mode:"ballista"},"recent"],[{enabled:false},"unavailable"]])
  assert.equal(cmd("switch",{...swap,...facts}),outcome);
const revive=facts=>kind("feat","nythera-torna",2024).runSync("companion.revive",{
  kind:"nythera",count:1,remaining:8,present:true,allowed:true,...facts});
assert.equal(revive({allowed:false}),"alive");
assert.equal(revive({count:2}),"missing");
assert.equal(revive({present:false}),"absent");
assert.equal(revive({remaining:0}),"absent");
assert.deepEqual(revive({}),{clear:["dead","unconscious"],success:0,failure:0});
assert.equal(fey.runSync("companion.route",{kind:"spirit",action:"pedine",extraTurn:true,count:1}).valid,true);
console.log("Portable choices, companions, effect windows, cantrips, traits and synchronous composition OK");
