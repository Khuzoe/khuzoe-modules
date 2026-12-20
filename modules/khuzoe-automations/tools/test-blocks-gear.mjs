import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,itemLinks} from "../scripts/blocks/gear.mjs";

// A second host needs only the interpreter and the serialized catalog.
const plans=compile(JSON.parse(JSON.stringify(rules)));
const covered=new Set();
async function run(id,input={},answers={}){
 const key="gear."+id, calls=[];
 const ports=Object.fromEntries(plans.describe(key).ports.map(op=>[op,async args=>{
   calls.push([op,args]);return answers[op]??null;
 }]));
 covered.add(key);
 return {result:await plans.run(key,input,ports),calls};
}
const value=async(...args)=>(await run(...args)).result;
const calls=async(...args)=>(await run(...args)).calls;
const traits=await calls("traits",{items:["boondellasintoniarapida","magicitemsavant"],worn:["astralaegis","lamadelvento"]});
assert.equal(traits[0][1].minimum,6);
assert.equal(traits.length,3);
assert.equal(await value("cover",{items:["fortifiedposition"],summon:"cannon",active:true,ally:true},{"token.within":true}),2);
assert.equal(await value("save",{items:["boonofmagicresistance"],magic:true}),true);
assert.equal((await calls("attack",{effects:["wings"]}))[0][0],"roll.advantage");
assert.equal((await calls("ranged",{ranged:true,hostile:true,effects:["gravity"]},{"token.within":true}))[1][0],"roll.disadvantage");
const hit={item:"greatswordofdestruction",critical:true,worn:true};
assert.equal((await calls("damage",hit))[1][1].value,17);
assert.equal((await calls("critical",hit))[0][1].status,"prone");
assert.equal(await value("slotCost",{level:3,value:1,max:2,points:6}),6);
assert.equal(await value("mitigation",{level:3,damage:50}),30);
assert.equal(await value("survive",{oldHP:2,newHP:0,maximum:16}),16);
const flash={kind:"save",uses:1,modifier:5};
const ok={"token.within":true,"reaction.offer":true,"resource.reserve":true,"roll.add":true};
assert.equal((await calls("flash",flash,ok)).at(-1)[1].value,5);
assert.equal((await calls("flash",flash,{...ok,"reaction.offer":false})).length,2);
const astral={hostile:true,radiant:12.5,amount:20,area:true};
const swap={"reaction.offer":true,"target.consent":true,"area.contains":false,"state.current":true,
 "reaction.reserve":true,"token.swap":true};
assert.equal((await calls("astral",astral,swap)).at(-1)[1].amount,12);
assert.equal((await calls("astral",astral,{...swap,"area.contains":true})).at(-1)[0],"token.swap");
assert.equal((await calls("astral",astral,{...swap,"area.contains":null})).at(-1)[0],"area.contains");
assert.equal(await value("astral",astral,{...swap,"token.swap":false}),false);
assert.equal(await value("fateEligible",{ready:true,visible:true},{"token.within":true}),true);
assert.equal(await value("attunement",{count:7,slots:8}),false);
assert.equal(await value("switch",{active:true,mode:"a",previous:"a"}),false);
assert.equal((await value("freeCast",{items:["fratturaarcana"],spell:"counterspell"})).level,3);
assert.equal((await calls("wings"))[0][1].movement.value,60);
assert.equal((await calls("extraTurnEnd",{items:[],worn:[],level:20}))[0][0],"exhaustion.add");
for(const n of [3,4])assert.equal((await calls("bandit",{},{"dice.roll":n}))[1][1].key,n===3?"bandit":"reroll");
assert.equal((await calls("dance"))[0][1].seconds,60);
assert.equal(await value("dawn",{balance:2},{"dice.roll":3}),3);
assert.equal(await value("cone",{hostile:true},{"token.within":true}),true);
for(const n of [null,true,false])assert.deepEqual((await calls("gust",{},{"save.roll":n})).map(x=>x[0]),
 n===false?["save.roll","token.push","condition.apply"]:["save.roll"]);
assert.equal((await calls("gravity"))[0][1].seconds,60);
assert.equal((await calls("boundary",{proficiency:4,charisma:3}))[0][1].dc,15);
assert.equal((await calls("ward"))[0][1].seconds,86400);
assert.equal((await calls("barrier"))[0][1].dc,17);
assert.equal(await value("dc",{items:["boondellasintoniarapida"],attuned:true,base:13,proficiency:5,intelligence:4},
 {"choice.confirm":true}),17);
const directory=JSON.parse(JSON.stringify(itemLinks));
for(const [key,root] of Object.entries(directory)){
 assert.match(key,/^[a-z0-9]+$/);
 assert.ok(root.length&&new Set(root).size===root.length,key);
 for(const id of root)assert.ok(plans.describe(id),key+" references "+id);
}
assert.deepEqual(new Set(Object.values(directory).flat()),new Set(rules.map(r=>r.id)));
assert.deepEqual(directory.chronolometertb11fs11,directory.chronolometer);
assert.ok(directory.astralaegis.includes("gear.astral"));
assert.ok(directory.spallacciangelici.includes("gear.survive"));
assert.ok(directory.lamadelvento.includes("gear.gust"));
for(const [attuned,locked,attunement,expected] of [
 [false,true,"required",undefined],[false,false,1,"add"],[true,false,null,"remove"],[false,false,"none",null]
])assert.equal(await value("quickCandidate",{attuned,locked,attunement}),expected);
assert.equal(await value("quickSwap",{add:true,allowed:true,requestedRemoval:true,remove:false}),undefined);
assert.deepEqual(await value("quickSwap",{add:true,allowed:false,remove:true}),{period:"lr",remove:true});
const restore={ownTurn:true,cost:4,level:2};
const grant={"resource.reserve":true,"state.current":true,"slot.restore":true};
assert.equal(await value("restore",restore,grant),true);
assert.equal((await calls("restore",{...restore,cost:0},grant)).length,0);
assert.deepEqual((await calls("restore",restore,{...grant,"state.current":false})).map(x=>x[0]),["resource.reserve","state.current"]);
for(const [charges,native,dawnUsed,gust,restore] of [[0,false,false,false,true],[1,false,false,true,true],
  [1,true,false,true,false],[2,false,true,true,false],[3,false,false,true,false]]){
 const wind=await value("windChoices",{equipped:true,charges,native,dawnUsed,danceUsed:true});
 assert.equal(wind.dance,false);assert.equal(wind.gust,gust);assert.equal(wind.restore,restore);
 assert.equal(wind.next,Math.max(0,charges-1));
}
assert.equal(await value("windChoices",{equipped:false,charges:3}),undefined);
assert.deepEqual(await value("barrierChoices",{equipped:true,ward:false,time:31,ready:31}),{ward:"create",end:true,next:604831});
assert.deepEqual(await value("barrierChoices",{equipped:true,ward:true,time:31,ready:32}),{ward:"challenge",end:false,next:604831});
const extra={ownTurn:true,started:true,currentToken:true,tracked:true};
const handlers={"resource.reserve":true,"turn.grant":true};
for(const delta of [{pending:true},{extra:true},{started:false},{ownTurn:false},{currentToken:false}])
 assert.equal((await calls("bubble",{...extra,...delta},handlers)).length,0);
assert.equal((await calls("bubble",extra,{})).length,1);
assert.deepEqual((await calls("bubble",extra,handlers)).map(x=>x[0]),["resource.reserve","turn.grant"]);
assert.deepEqual((await calls("bubble",{...extra,tracked:false},handlers)).map(x=>x[0]),["turn.grant"]);
for(const item of ["bolladeltempo","switchrapido","chronolometer","trascendenzadelmythallar"]){
 const facts={item,ownTurn:true,currentToken:true,equipped:true};
 assert.equal(await value("turnReady",facts),true);
 assert.equal(await value("turnReady",{...facts,ownTurn:false}),false);
 assert.equal(await value("turnReady",{...facts,spent:true}),false);
}
assert.equal(await value("gravityMode",{active:true,spent:true}),"boundary");
assert.equal(await value("gravityMode",{active:false,spent:true}),null);
assert.deepEqual(await value("gravityMode",{active:false,spent:false}),{mode:"activate",period:"sr"});
assert.deepEqual(await value("fractureChoices"),["dispel-magic","counterspell"]);
assert.equal(await value("fractureReady",{targets:1,reaction:true,spent:true}),false);
assert.equal(await value("fractureReady",{targets:1,reaction:false,spent:true}),true);
assert.equal(await value("flashTrigger",{kind:"save",total:15,dc:15}),false);
assert.equal(await value("flashTrigger",{kind:"attack",total:10,dc:15}),false);
assert.equal(await value("flashTrigger",{kind:"skill",total:10,dc:15}),true);
const zero={equipped:true,newHP:0,loss:8,oldHP:8};
for(const delta of [{warded:true},{spent:true},{loss:0},{equipped:false},{oldHP:0}])
 assert.equal(await value("finalDefense",{...zero,...delta}),undefined);
assert.equal(await value("finalDefense",zero),"wings");
assert.equal(await value("finalDefense",{newHP:1}),"fate");
for(const flag of ["quiet","unreducible","transfer"])assert.equal(await value("damageEligible",{damage:2,[flag]:true}),false);
assert.equal(await value("damageEligible",{damage:1}),true);
for(const item of ["lamadelvento","greatswordofdestruction","other"]){
 const args={item,attack:true,weapon:true,includeBase:true,radiantDie:true,rolled:true};
 assert.equal(await value("damageIncluded",args),item!=="other");
 assert.equal(await value("damageIncluded",{...args,rolled:false}),false);
}
for(const [period,long,reset] of [["day",true,false],["lr",false,false],["sr",false,true],["lr",true,true]])
 assert.equal(await value("reset",{period,long}),reset);
const defense={damage:40,slots:[{slot:"2",level:2},{slot:"pact",level:3}]};
const defend={"reaction.offer":"2","state.current":true,"resource.reserve":true};
assert.deepEqual((await calls("protect",defense,{...defend,"reaction.offer":"pact"})).at(-1),["damage.prevent",{amount:30}]);
assert.deepEqual((await calls("protect",defense,defend)).at(-1),["damage.prevent",{amount:20}]);
assert.equal((await calls("protect",defense,{...defend,"reaction.offer":{slot:"spell4",level:4}})).length,1);
assert.equal((await calls("protect",defense,{...defend,"state.current":false})).length,2);
assert.equal((await calls("protect",defense,{...defend,"resource.reserve":false})).length,3);
assert.equal(covered.size,rules.length);
console.log("Gear · "+rules.length+" programmi eseguiti da JSON, senza Foundry");
