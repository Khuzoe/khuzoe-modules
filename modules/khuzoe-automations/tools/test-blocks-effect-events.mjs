import assert from "node:assert/strict";
import {rules as recipes,recipeIndex} from "../scripts/blocks/recipes.mjs";
import {compose} from "../scripts/blocks/compose.mjs";
import {links,rules} from "../scripts/blocks/effect-events.mjs";
import {exportRules} from "../scripts/blocks/index.mjs";

// Exercise the portable form before loading any adapter globals.
const portable=exportRules([...rules.map(r=>r.id),"scaling.matches","scaling.profile","scaling.minimums","scaling.stock","grant.dance"]);
const engine=compose(JSON.parse(JSON.stringify(portable)));
const using=(id,facts)=>engine.evaluate("scaling."+id,facts);
assert.equal(using("matches",{row:9,classes:["rogue"]}),false);
assert.equal(using("matches",{row:9,classes:["rogue","ranger"]}),true);
assert.deepEqual(using("profile",{row:563,class:"fighter"}),{ability:"str",activation:"special"});
assert.deepEqual(using("profile",{row:109,class:"fighter"}),{ability:"int",activation:"bonus"});
assert.deepEqual(using("profile",{row:221,class:"rogue",stat:"cha"}),{ability:"cha",activation:"action"});
assert.deepEqual(using("minimums",{cha:-1,wis:2,int:0}),{maxH:1,maxW:2,maxI:1});
assert.equal(using("stock",{maximum:"ward",recovery:"lr"}).maximum,"max(1,2*@classes.wizard.levels+@abilities.int.mod)");
for(const [shield,allowShield,eligible] of [[false,false,true],[true,false,false],[true,true,true]]){
 let mode;
 engine.runSync("grant.dance",{bare:true,armorMode:"default",shield,allowShield},{"armor.mode":arg=>{mode=arg;}});
 assert.equal(!!mode,eligible);
 if(mode)assert.deepEqual(mode.formula,{base:10,modifiers:["dex","cha"]});
}
const invoked=new Set();
function trace(name,facts={},reply={}){
 const id="effects."+name,events=[];
 invoked.add(id);
 const ports=Object.fromEntries(engine.describe(id).ports.map(op=>[op,value=>{
   events.push([op,value]);
   return typeof reply[op]==="function"?reply[op](value):reply[op]??true;
 }]));
 const result=engine.runSync(id,facts,ports);
 return {result,events,values:op=>events.filter(([key])=>key===op).map(([,args])=>args)};
}
const tags=new Map();
for(const [entry,keys] of Object.entries({
 roll:"alchemy protect transpose bladesong maximize forceweapon corona dragonchecks normal cleaver bond wildfire dread brave grave crit mentaldie planar psychicspell spirits prey trance hexcurse enmity",
 activate:"quicken elder",expire:"quicken maximize transpose planar psychicspell",start:"regen",avoidance:"spellavoid",evasion:"evade"
}))for(const key of keys.split(" ")){
 if(!tags.has(key))tags.set(key,[]);
 tags.get(key).push(entry);
}
const child=new Map(recipes.map(r=>[r.id,r]));
const affected=new Set();
for(const {source,id} of recipeIndex){
 const seen=new Set([id]);
 for(const program of seen){
   for(const {op,args} of child.get(program)?.steps??[]){
     if(typeof args.program==="string")seen.add(args.program);
     if(op!=="effect.grant"||!Array.isArray(args.tags))continue;
     for(const [tag] of args.tags){
       const consumers=tags.get(tag);
       if(!consumers)continue;
       affected.add(source);
       for(const entry of consumers)assert(links[source]?.includes("effects."+entry),[source,tag,entry].join(" / "));
     }
   }
 }
}
assert(affected.size>=63);

const roll=(facts,reply)=>trace("roll",{kind:"damage",item:"weapon",...facts},reply);
for(const level of [1,10,11,20]){
 const args={tags:["planar"],owner:"owner",targetEffects:[{creator:"owner",tags:["prey","hexcurse"]}],proficiency:4};
 const seen=new Set(),host={"level.read":({class:cls})=>{assert.equal(cls,"ranger");return level;},
   "event.claim":({scope,id})=>{assert.equal(scope,"turn");assert.equal(id,"prey");if(seen.has(id))return false;seen.add(id);return true;}};
 const damage=roll(args,host);
 const die=level<11?"1d8":"2d8";
 assert.deepEqual(damage.values("roll.bonus"),[{value:4},{value:"1d6"},{value:die}]);
 assert.deepEqual(damage.values("roll.convert"),[{type:"force"}]);
 assert.deepEqual(roll(args,host).values("roll.bonus"),[{value:4},{value:die}]);
 assert.deepEqual(roll({...args,type:"temphp"},host).events,[]);
}
const changed=roll({tags:["grave","dread","forceweapon","cleaver"],details:{cleaver:{element:"acid"}}});
assert.deepEqual(changed.values("roll.dice"),[{number:1,copyPart:0}]);
assert.deepEqual(changed.values("roll.convert"),[{type:"necrotic"},{type:"force"},{type:"acid"}]);
assert.deepEqual(roll({tags:["grave"]}).values("roll.dice"),[]);
assert.deepEqual(roll({features:[559],bow:true}).values("roll.property"),[{key:"mgc"}]);
const spell={item:"spell",type:"fire",features:[909,156],school:"evo",class:"wizard",int:4,cha:3,
 tags:["maximize","psychicspell","transpose"],details:{maximize:{maxTypes:["fire"]},transpose:{element:"cold"}}};
const result=roll(spell);
assert.deepEqual(result.values("event.claim"),[{scope:"workflow",id:909},{scope:"workflow",id:156}]);
assert.deepEqual(result.values("roll.bonus"),[{value:4},{value:3}]);
assert.deepEqual(result.values("roll.maximize"),[{value:true}]);
assert.deepEqual(result.values("roll.convert"),[{type:"psychic"}]);
assert.deepEqual(roll(spell,{"event.claim":false}).values("roll.bonus"),[]);
assert.deepEqual(roll({...spell,type:"healing"}).events,[]);
assert.deepEqual(roll({...spell,class:"bard",level:1,features:[1208]}).values("event.claim"),
 [{scope:"workflow",id:481},{scope:"turn",id:"spirits"}]);
assert.deepEqual(roll({...spell,class:"artificer",features:[10,425],tags:["alchemy"],choices:{425:{owned:true}}}).values("roll.bonus"),
 [{value:4},{value:"1d8"}]);

const attack={kind:"attack",owner:"self",targetEffects:[{creator:"self",tags:["enmity","hexcurse"]}],target:"a",tags:["trance","protect"],
 details:{protect:{creator:"a",subKey:1149}},features:[200],choices:{200:{style:"archery"}},ranged:true};
assert.deepEqual(roll(attack).values("roll.mode"),[{advantage:false,disadvantage:false},{advantage:true},{disadvantage:true}]);
assert.deepEqual(roll({...attack,target:"b"}).values("roll.mode"),[{advantage:false,disadvantage:false},{advantage:true}]);
assert.deepEqual(roll({...attack,details:{protect:{creator:"b",subKey:15}}}).values("roll.mode").at(-1),{disadvantage:true});
assert.deepEqual(roll(attack).values("roll.critical"),[{threshold:19}]);
assert.deepEqual(roll({...attack,critical:17}).values("roll.critical"),[{threshold:17}]);
assert.deepEqual(roll({...attack,critical:17,targetFeatures:[537]}).values("roll.critical"),[{threshold:21}]);
assert.deepEqual(roll({...attack,targetCount:2}).values("roll.critical"),[]);
assert.deepEqual(roll({...attack,owner:"other"}).values("roll.critical"),[]);
assert.deepEqual(roll(attack).values("roll.bonus"),[{value:2}]);
const save=roll({kind:"concentration",tags:["brave","bladesong","dragonchecks","corona","cursewis"],features:[122],
  source:"spell",conditions:["frightened"],ability:"wis",damageTypes:["radiant"],int:-1,concentrating:true});
assert.deepEqual(save.values("roll.bonus"),[{value:2},{value:1}]);
assert.deepEqual(save.values("roll.minimum"),[{value:10}]);
assert.deepEqual(save.values("roll.mode"),[{disadvantage:true},{advantage:true},{disadvantage:true}]);
const check=roll({kind:"skill",tags:["bond","normal","mentaldie","dragonchecks"],ability:"wis",skill:"per",
 features:[595],wis:2,details:{mentaldie:{bardDie:8}}});
assert.deepEqual(check.values("roll.bonus"),[{value:"1d4"},{value:2}]);
assert.deepEqual(check.values("roll.dice"),[{number:1,faces:8}]);
assert.deepEqual(check.values("roll.mode"),[{advantage:false,disadvantage:false}]);
assert.deepEqual(check.values("roll.minimum"),[{value:10}]);

const evaluate=(name,facts)=>trace(name,facts).result;
assert.deepEqual(evaluate("prepare",{key:"ac",argument:"1d8"}),{argument:"1d8",roll:"1d8"});
assert.deepEqual(evaluate("prepare",{key:"ac",argument:"1d8",rolled:true}),{argument:"1d8",roll:null});
assert.equal(evaluate("prepare",{key:"dr",argument:"element",element:"acid"}).argument,"acid");
assert.deepEqual(evaluate("decode",{key:"nexttest"}).expiry,["save","check","skill","attack"]);
assert.deepEqual(evaluate("decode",{key:"maximize",terms:["cold","fire"]}).extra,{maxTypes:["cold","fire"]});
assert.deepEqual(evaluate("decode",{key:"doublefly",walk:35}).changes,[["speedMin","fly",70]]);
assert.deepEqual(evaluate("decode",{key:"max",argument:"2*X",count:9}).changes,[["maximum",18]]);
assert.deepEqual(evaluate("decode",{key:"curse",argument:"cha"}).marker,["curse","cha"]);
assert.deepEqual(evaluate("decode",{key:"charmed"}).status,"charmed");
const night=evaluate("decode",{key:"night"}).changes;
assert(night.some(([,mode,type])=>mode==="dr"&&type==="fire"));
assert(!night.some(([,,type])=>["radiant","psychic"].includes(type)));
const replacement={creator:"a",row:33,talent:true,identifier:"a-one",previous:{row:33,creator:"a",identifier:"a-two"}};
assert.equal(evaluate("replace",replacement),false);
assert.equal(evaluate("replace",{...replacement,talent:false}),true);
assert.equal(evaluate("replace",{...replacement,talent:false,creator:"b"}),false);
for(const [tag,facts,expected] of [
 ["transpose",{item:"spell"},true],["psychicspell",{item:"weapon",attack:true},false],
 ["quicken",{item:"spell",subKey:509},true],["quicken",{item:"spell",subKey:400},false],
 ["planar",{attack:true,hit:false},false],["planar",{attack:true,hit:true},true],
 ["maximize",{item:"spell",damage:false},false],["maximize",{item:"spell",damage:true},true]
])assert.equal(evaluate("expire",{tags:[tag],...facts}),expected);
assert.equal(evaluate("activate",{item:"spell",class:"paladin",tags:["elder"],activation:"action"}),"bonus");
assert.equal(evaluate("activate",{item:"spell",class:"wizard",tags:["elder"],activation:"action"}),null);
assert.equal(evaluate("activate",{item:"spell",tags:["quicken"],activation:"reaction"}),null);
assert.equal(evaluate("avoidance",{item:"spell",tags:["spellavoid"]}),true);
assert.equal(evaluate("avoidance",{item:"spell",tags:["spellavoid"],statuses:["incapacitated"]}),false);
assert.equal(evaluate("evasion",{tags:["evade"]}),true);
assert.equal(evaluate("concentration",{features:[333],schools:["con","con"]}),true);
assert.equal(evaluate("concentration",{features:[333],schools:["con","evo"]}),false);
assert.equal(evaluate("concentration",{features:[333],schools:[]}),false);
assert.deepEqual(trace("passives",{features:[122,143]}).values("passive.add"),[{tag:"durable"},{tag:"umbra"}]);
const immune={features:[794],type:"fire",amount:19,immune:true};
assert.deepEqual(evaluate("resistance",immune),{amount:9,ignoreImmunity:true,ignoreResistance:true});
assert.equal(evaluate("resistance",{...immune,type:"force"}),undefined);
assert.equal(evaluate("resistance",{...immune,ignored:true}).amount,19);

const flow={features:[1266,841,116],item:"spell",identifier:"huntersmark",consumed:true,level:4};
const recovery=trace("finish",{...flow,school:"abj"},{"level.read":()=>11,"dice.roll":()=>17});
assert.deepEqual(recovery.values("dice.roll"),[{row:1266,number:1,faces:10,bonus:11}]);
assert.deepEqual(recovery.values("resource.restore"),[{row:841,amount:8}]);
assert.deepEqual(trace("finish",{...flow,school:"div",identifier:"other"}).values("slot.choose"),[{minimum:1,maximum:3,missing:true}]);
assert.deepEqual(trace("finish",{...flow,school:"div",identifier:"other",consumed:false}).values("slot.choose"),[]);
assert.equal(trace("init",{features:[108,599,558]},{"resource.inspect":()=>({count:1,remaining:0})}).values("resource.restore").length,3);
const turn={features:[895,204,728],hp:10,maximum:40,con:3,tags:["regen"],details:{regen:{regen:10}}};
assert.deepEqual(trace("start",turn).values("hp.restore").map(o=>o.amount),[8,10]);
assert.deepEqual(trace("start",{...turn,hp:0}).values("hp.restore"),[]);
assert.deepEqual(trace("end",turn,{"level.read":()=>12,"dice.roll":()=>9}).values("hp.restore"),[{amount:9,type:"healing"}]);
assert.deepEqual(trace("rest",{features:[1240,1238]}).values("resource.restore"),[{row:1238,amount:1}]);
assert.deepEqual(trace("reset",{row:44,item:true,portent:true,runes:true}).events,[["choice.write",{key:"runes",value:[]}]]);
assert.deepEqual(trace("reset",{row:44,item:true,portent:true,long:true}).values("choice.clear"),[{key:"portent"},{key:"item"}]);

// All event roots are exercised, including synchronous and asynchronous clients.
for(const rule of rules)if(!rule.on.startsWith("effects.roll."))assert(invoked.has(rule.id),rule.id);
const output=[];
const ports=Object.fromEntries(engine.describe("effects.roll").ports.map(key=>[key,async args=>{
 if(key==="level.read")return 11;
 output.push([key,args]);
}]));
await engine.run("effects.roll",{kind:"damage",item:"weapon",tags:["planar"]},ports);
assert.deepEqual(output,[["roll.convert",{type:"force"}],["roll.bonus",{value:"2d8"}]]);
assert.throws(()=>engine.runSync("effects.roll",{},ports),/asincrono/);

// Verify the bridge also passes the correct target's markers and respects
// cancelled workflows, disabled effects, duplicate hooks and claim lifetimes.
const {registerSubclass}=await import("../scripts/engine/subclass-events.mjs");
const {subEffect}=await import("../scripts/engine/subclass-effects.mjs");
const effect=subEffect({owner:{uuid:"A",system:{attributes:{movement:{walk:35}}}},spec:{n:400},stats:{J:8},targets:[],number:2},
 60,"doublefly,proficiency:prc,mentaldie,curse:wis,nexttest,poisoned,regen:5");
assert.equal(effect.extra.bardDie,8);
assert.equal(effect.extra.regen,5);
assert(effect.extra.subTags.includes("cursewis"));
assert.deepEqual(effect.def.statuses,["poisoned"]);
assert.deepEqual(effect.def.expiry,["isSave","isCheck","isSkill","1Attack"]);
assert.deepEqual(effect.def.changes,[["speedMin","fly",70],["field","system.skills.prc.value",[1,"upgrade"]]]);
const hooks=new Map(),scope="khuzoe-automations";
globalThis.Hooks={on:(name,fn)=>hooks.set(name,fn)};
globalThis.game={combat:{id:"combat",started:true,turn:0,round:1}};
registerSubclass(()=>true);
const actor=uuid=>({uuid,items:[],effects:[],system:{attributes:{prof:3}},classes:{ranger:{system:{levels:11}}}});
const owner=actor("owner"),target=actor("target");
function give(parent,tag,creator="owner",disabled=false){
 parent.effects.push({parent,disabled,flags:{[scope]:{expandedSpell:{creator,subTags:[tag]}}}});
}
give(owner,"planar");
give(owner,"grave","owner",true);
give(target,"prey");
give(target,"hexcurse","other");
const item={actor:owner,type:"weapon",system:{properties:new Set()}};
const fire=hooks.get("dnd5e.preRollDamageV2");
function hit(aborted=false){
 const r={parts:["1d8"],options:{type:"piercing"}};
 const ctx={rolls:[r],subject:{item},workflow:{targets:new Set([{actor:target}]),aborted}};
 fire(ctx);fire(ctx);
 return r;
}
assert.deepEqual(hit(true).parts,["1d8"]);
const first=hit();
assert.equal(first.options.type,"force");
assert.deepEqual(first.parts,["1d8","1d6","2d8"]);
assert.deepEqual(hit().parts,["1d8","2d8"]);
game.combat.turn++;
assert.deepEqual(hit().parts,["1d8","1d6","2d8"]);
console.log("Effetti, tiri e durata ·",rules.length,"programmi,",affected.size,"profili con effetti collegati");
