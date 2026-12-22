import assert from "node:assert/strict";
import {rules,links,campaignLinks} from "../scripts/blocks/form-events.mjs";
import {compose,exportRules} from "../scripts/blocks/index.mjs";

// Exercise the public JSON as another application would. No documents,
// Foundry globals or imported JS decision functions are available here.
const roots=new Set([...Object.values(links),...Object.values(campaignLinks)].flat().filter(id=>id.startsWith("form.event.")));
assert.deepEqual(roots,new Set(rules.map(r=>r.id)));
const client=compose(JSON.parse(JSON.stringify(exportRules([...roots]))));
const executed=new Set();
function test(key,input,expected) {
  const id="form.event."+key;
  const result=client.evaluate(id,input);
  if(expected!==undefined)assert.deepEqual(result,expected,key);
  executed.add(id);
  return result;
}

test("wild.moon",{circle:false,elemental:true},true);
test("wild.uses",{free:false,maximum:2,spent:3},0);
test("wild.uses",{free:true,maximum:2,spent:3},null);
test("wild.eligible",{remaining:null,cost:0,knownOnly:true,known:false},false);
test("wild.eligible",{remaining:null,cost:2},true);
test("wild.eligible",{remaining:1,cost:2},false);
test("wild.eligible",{remaining:2,cost:2},true);
const opts=test("wild.options",{combat:true});
assert.ok(opts.remove.includes("tempHP") && opts.retain.includes("spells"));
assert.equal(opts.activation,"bonus");
assert.equal(test("wild.options",{}).activation,"action");
const setup=test("wild.prepare",{level:5,combat:true,primal:true});
assert.equal(setup.seconds,7200);
assert.equal(setup.grantHealing,true);
assert.equal(test("wild.prepare",{level:1,combat:true,healing:true}).grantHealing,false);
test("wild.enhance",{type:"feat",attack:true,primal:true},true);
for(const patch of [{type:"spell"},{attack:false},{primal:false},{retained:true},{temporary:true}])
  test("wild.enhance",{type:"weapon",attack:true,primal:true,...patch},false);
test("wild.use",{transformed:true,active:true},"revert");
test("wild.use",{transformed:true,active:false},"blocked");
test("wild.use",{transformed:false},"transform");
test("wild.slot",{level:0,available:1},false);
test("wild.slot",{level:2,available:0},false);
test("wild.slot",{level:2,available:1},true);
const heal="form.event.wild.heal";
for(const pact of [true,false])for(const active of [true,false])for(const paid of [true,false]){
  const calls=[];
  const result=await client.run(heal,{active,pact,level:3,available:1},{
    "resource.reserve":cost=>{calls.push(cost);return paid;},
    "healing.grant":roll=>{calls.push(roll);return 17;}
  });
  const expected=active?[{kind:"slot",slot:pact?"pact":3,amount:1}]:[];
  if(active&&paid)expected.push({target:"self",count:3,sides:8});
  assert.deepEqual(result,active&&paid?{healed:17}:false);
  assert.deepEqual(calls,expected);
}
executed.add(heal);
test("damage",{parts:[{type:"fire",value:8.5},{type:"cold",value:3},{type:"temphp",value:4},
  {type:"maximum",value:3},{type:"vitality",value:5},{type:"midi-none",value:100}],fallback:44},11);
test("damage",{fallback:-2},0);
test("damage",{parts:[],fallback:8},0);
test("wild.pending",{hp:3,overflow:0},false);
test("wild.pending",{hp:0,overflow:0},true);
test("wild.finish",{hp:1,pending:true},"clear");
test("wild.finish",{hp:0,pending:false},"revert");
test("wild.end",{transformed:true,disabled:true},true);
test("wild.end",{transformed:true,expired:true,reverting:true},false);

test("shape.source",{type:"npc"},true);
test("shape.source",{type:"character",same:true},false);
test("shape.source",{type:"npc",active:true},false);
const target={present:true,transformed:false},caster={...target,transformed:true};
test("shape.target",{count:1,caster,target},"target");
test("shape.target",{count:0,caster,target},"transformed");
test("shape.target",{count:2,caster,target},"multiple");
test("shape.target",{count:1,caster},"missing");
test("shape.target",{count:0,caster:target},"caster");
test("shape.start",{concentration:true},"ready");
test("shape.start",{concentration:false},"missing");
test("shape.start",{concentration:true,transformed:true},"transformed");
const resources=test("shape.resources",{polymorph:true,self:true,seconds:3600,now:777,mass:true,hp:21});
assert.equal(resources.retain,false);
assert.equal(resources.originalHP,21);
assert.equal(resources.copyConcentration,true);
assert.equal(resources.expiresAt,4377);
test("shape.slot",{start:2,current:4,destination:2,maximum:3},3);
test("shape.slot",{start:2,current:0,destination:1},0);
test("shape.slot",{start:1,current:1,destination:2},null);
test("shape.finish",{self:true,polymorph:true,shared:true},{removeConcentration:false,removeCopy:false});
test("shape.finish",{self:true,polymorph:true,shared:false},{removeConcentration:true,removeCopy:true});
test("shape.end",{hp:1,temporary:0,mass:false},false);
test("shape.end",{hp:1,temporary:0,mass:true},true);
test("shape.end",{hp:0},true);
test("shape.end",{now:99,expiresAt:100,concentration:true},false);
test("shape.end",{now:100,expiresAt:100,concentration:true},true);
test("shape.end",{now:99,expiresAt:100,concentration:false},true);
test("shape.effect",{own:true,self:true,copy:true},true);
test("shape.effect",{own:false,self:true,copy:true},false);
test("shape.prevent",{transformed:true,concentration:true},true);

test("npc.psionic",{npc:true,melee:true,ranged:true},true);
for(const [action,facts,feet,visible] of [["mending",{spell:true},5,true],["brain",{psionic:true},30,false],
    ["bend",{psionic:true},30,true],["maximize",{purifying:true,aura:true},null,false],["spirit",{summon:true,aura:true},30,false]]){
  test("npc.request",{action,[action]:true,...facts},{feet,visible});
  test("npc.request",{action,[action]:true},null);
}
test("npc.request",{action:"invented",psionic:true},null);
test("npc.use",{summon:true,aura:true,limited:true,spent:1,maximum:1},{mode:"spirit",feet:30,exhausted:true});
test("npc.use",{psionic:true,crush:true},{mode:"attack",sequence:"crush"});
test("npc.use",{crush:true},null);
test("npc.bend-action",{activation:"bonus"},"bonus");
test("npc.repair",{long:false,bent:true},true);
test("npc.after",{mending:true,spell:true,telekinetic:false},{repair:true,prone:false});
test("npc.attacks",{single:true,available:true},{normal:false,special:true,maximum:1,modes:["melee","ranged"]});
test("npc.turn",{started:true,hasToken:true,actor:true,token:false},false);
test("npc.turn",{started:true,hasToken:false,actor:true},true);
test("npc.interval",{now:29999},0);
test("npc.interval",{now:30000},1);
test("npc.ego",{active:true,charisma:4},4);
test("npc.ego",{active:false,charisma:4},0);
test("npc.poison",{immunities:["poisoned"]},null);
test("npc.poison",{immunities:[]},{condition:"poisoned",seconds:60,expiry:"turnEnd",remaining:10,ability:"int",dc:16});
test("npc.maximize",{},{seconds:60,expiry:"sourceStart"});
assert.equal(test("npc.item",{melee:true}).attack.feet,5);
assert.equal(test("npc.item",{ranged:true}).attack.feet,60);
assert.equal(test("npc.item",{brain:true}).clearExtras,true);
test("npc.sequence",{energy:true},"energy");
test("npc.sequence",{native:true,psionic:true},"psychic");
test("npc.rider",{crush:true},"crush");
test("spirit.model",{npc:true,aura:true,burst:true,strike:true},true);
test("spirit.model",{npc:true,aura:true,burst:true,strike:true,summoned:true},false);
const model=test("spirit.data",{});
assert.equal(model.armor,13);
assert.equal(model.hp,102);
assert.deepEqual(model.immune,["charmed"]);
assert.deepEqual(model.resist,["bludgeoning","piercing","slashing"]);
test("spirit.refresh",{maximum:0},{max:model.hp,temp:0,tempMax:0,restore:true,grant:true});
test("spirit.refresh",{maximum:77,elegant:true},{max:77,temp:0,tempMax:0,restore:true,grant:false});
test("spirit.inherit",{transfer:true},true);
for(const key of ["statuses","origin","duration"])test("spirit.inherit",{transfer:true,[key]:true},false);
test("spirit.select",{count:4,known:true},"known");
test("spirit.select",{count:2},"pick");
test("spirit.select",{count:0},"default");
test("spirit.ending",{dead:true,spirit:true},"finish");
test("spirit.ending",{dead:true,spirit:true,disabled:true},null);
test("spirit.position",{},{feet:30});
test("spirit.follower",{npc:true,aura:true,burst:true,hp:3},true);
test("spirit.follower",{npc:true,aura:true,burst:true,hp:0},false);
test("spirit.leader",{summon:true,aura:true},true);
test("spirit.order",{leader:14.005,scores:[14,8,2,14.005,16]},14);
test("spirit.order",{leader:5,scores:[8,5]},null);

for(const [identifier,feet,ally] of [["appealtothefervent",5,true],["astralaegis",30,true],["boondelcambiodiscena",60,false]]){
  const profile=test("swap.profile",{identifier});
  assert.equal(profile.feet,feet);
  test("swap.target",{profile,ally:true,distance:feet},true);
  test("swap.target",{profile,ally:false,distance:feet},!ally);
  test("swap.target",{profile,ally:true,distance:feet+0.001},false);
  test("swap.target",{profile,ally:true,distance:0,self:true},false);
  test("swap.mode",{consent:profile.consent,mode:"yes"},!ally);
  test("swap.mode",{consent:profile.consent,mode:"other"},false);
}
test("swap.profile",{name:"unrelated"},null);
const bonus={bonus:true,proficiency:4,intelligence:3,spent:3};
const swap=test("swap.prepare",bonus);
assert.equal(swap.dc,15);
assert.equal(swap.feet,60);
assert.equal(swap.ready,true);
assert.equal(test("swap.prepare",{...bonus,dc:18}).dc,18);
assert.equal(test("swap.prepare",{...bonus,spent:4}).ready,false);
test("swap.current",{combat:true,inCombat:true,sameCombat:true},true);
test("swap.current",{combat:false,now:101,expires:100},false);
test("swap.turn",{current:true,sameTurn:false},"enter");
test("swap.turn",{previous:true,entered:true},"remove");
test("stride.ready",{attack:true,melee:true,hit:true},true);
test("stride.ready",{attack:true,melee:true,hit:true,used:true},false);
test("cut.current",{sameTurn:true,combat:false,expires:20,now:21},false);
test("gear.active",{type:"equipment",attuned:true,equipped:true},true);
test("gear.active",{type:"equipment",equipped:true},false);
test("bond.hostile",{source:1,target:-1},true);
test("bond.hostile",{source:1,target:0},false);
test("defense.queue",{},["bond","equipment","share","survival"]);
test("defense.queue",{transfer:true},[]);
test("defense.next",{remaining:0},false);
test("share.choose",{amount:7,queen:true},{enabled:true,offer:true});
assert.equal(test("share.choose",{amount:7,spirit:true}).enabled,false);
test("share.next",{chosen:true,paid:false,current:true},"stop");
test("share.next",{current:true},"generosity");
test("share.next",{chosen:true,paid:true},"defer");
test("share.reserve",{turn:true,used:true},false);
test("lila.elf",{name:"elathelclone"},true);
test("lila.effect",{active:true,origin:true,concentration:true},false);
test("lila.effect",{active:true,origin:true,existing:true},false);
test("lila.effect",{active:true,origin:true},true);
test("lila.copy",{required:true,concentrating:false},false);
test("lila.marker",{kind:"lilasfeylink"},{concentration:true,stack:"origin",seconds:60});
assert.equal(test("lila.marker",{byDay:true,days:null}).seconds,0);
test("gear.flash",{ready:true,ally:true,visible:true},true);
test("gear.flash",{ready:true,ally:false,visible:true},false);
test("gear.cover",{kind:"save",ability:"dex",statuses:[]},true);
test("gear.cover",{kind:"save",ability:"con",statuses:[]},false);
test("gear.cover",{kind:"ac",statuses:["coverThreeQuarters"]},false);
test("gear.cannon",{summon:"cannon",ally:true,hp:3},true);
test("gear.cannon",{summon:"cannon",ally:true,hp:0},false);
test("gear.astral",{parts:[{type:"radiant",value:6},{type:"radiant",value:-2},{type:"fire",value:1}],source:-1,target:1,targets:2},
  {mixed:true,area:true,hostile:true,radiant:6});
test("gear.defender",{ready:true,ally:true,worn:true,self:true},false);
test("gear.wings",{hp:0,aborted:false},true);
test("gear.wings",{hp:0,aborted:true},false);
assert.deepEqual(executed,roots);
console.log("Programmi esportati per trasformazioni, evocazioni, NPC e scambi verificati",executed.size);
