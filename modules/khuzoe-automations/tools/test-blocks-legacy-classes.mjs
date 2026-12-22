import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,links} from "../scripts/blocks/legacy-classes.mjs";

const plans=compile(JSON.parse(JSON.stringify(rules)));
const covered=new Set();
function check(id,args,expected){
  covered.add("legacy."+id);
  assert.deepEqual(plans.runSync("legacy."+id,args),expected,id);
}
async function run(id,args,ports,expected){
  covered.add("legacy."+id);
  assert.deepEqual(await plans.run("legacy."+id,args,ports),expected,id);
}
for(const level of [1,3,4,5,6,8,9,10,15,16,17,18,20]){
  check("rage.damage",{level,scale:0},level<9?2:level<16?3:4);
  check("slot.budget",{level},Math.ceil(level/2));
  check("ward.maximum",{level,intelligence:-3},Math.max(0,level*2-3));
  check("summon.count",{level,base:4},4*(level<6?1:level<8?2:3));
  for(const moon of [false,true])check("form.limits",{level,moon,combat:moon,elemental:moon,primal:true,spells:true,archdruid:true},
    {level,moon,combatWildShape:moon,elementalWildShape:moon&&level>=10,primalStrike:level>=6,
      forbidFly:level<8,forbidSwim:level<4,beastSpells:level>=18,archdruid:level>=20,
      maxCr:moon?Math.max(1,Math.floor(level/3)):level>=8?1:level>=4?.5:.25});
}
check("rage.damage",{scale:6.5,level:18},6);
check("rage.maintain",{persistent:false,maintained:true},true);
check("strengthAttack",{action:"mwak",ability:"dex"},false);
check("strengthAttack",{action:"mwak",ability:"str"},true);
check("powerAttack",{difference:0,grappled:true},true);
check("sizeDamage",{difference:2,strength:4},8);
check("form.cost",{free:true,elemental:true},0);
check("form.cost",{free:false,elemental:true},2);
check("form.overflow",{damage:13.9,temp:2,hp:8},{temp:0,hp:0,overflow:3});
check("form.overflow",{damage:1,temp:5,hp:8},{temp:4,hp:8,overflow:0});
check("slot.missing",{pact:true,level:4,current:0,maximum:3},0);
check("slot.missing",{pact:false,level:6,current:0,maximum:3},0);
check("slot.missing",{pact:false,level:2,current:1,maximum:3},2);
check("song.bonus",{intelligence:-1},{ac:1,concentration:1,skills:["acr"],speed:10,seconds:60});
check("song.reduction",{damage:4,level:3},4);
check("ward.refresh",{created:false,create:false,level:8,spent:3},null);
check("ward.refresh",{created:true,level:2,spent:5},1);
check("ward.refresh",{created:true,level:3,spent:5},0);
check("ward.absorb",{incoming:9,available:4},{remaining:5,absorbed:4,available:0});
check("ward.incoming",{type:"fire",amount:19,saved:true,saveMultiplier:0.5},9);
check("ward.incoming",{type:"fire",amount:19,saved:true,superSaver:true},0);
check("ward.incoming",{type:"fire",amount:19,superSaver:true},9);
check("ward.incoming",{type:"fire",amount:19,superSaver:true,saved:true,ignore:true},19);
check("ward.incoming",{type:"temphp",amount:19},null);
check("ward.health",{amount:7.8,hp:12,temporary:4,maximum:16,lostMaximum:0,granted:2},{hp:9,temporary:2});
check("ward.health",{amount:-5.5,hp:12,temporary:4,maximum:16,lostMaximum:1,granted:2},{hp:15,temporary:4});
check("armor.active",{feature:true,model:"guardian",dead:true},null);
check("armor.ability",{ordinary:true,gauntlets:true},"str");
check("field",{level:5,temp:7,spent:2,prof:2},{ready:false,next:3,replacement:true,temp:5});
check("mark.disadvantage",{source:"A",targets:["B","A"]},false);
check("mark.disadvantage",{source:"A",targets:["B"]},true);
check("rune.uses",{master:true},2);
check("rune.dc",{prepared:0,prof:4,constitution:3},15);
check("rune.dc",{prepared:17},17);
check("rune.fire",{weapon:true,unarmed:false,hit:true,uses:1},{formula:"2d6",type:"fire"});
await run("rune.invokeFire",{weapon:false,unarmed:false,hit:true,uses:1},
  Object.fromEntries(plans.describe("legacy.rune.invokeFire").ports.map(key=>[key,({program,input})=>{
    assert.equal(key,"program.run");return plans.runSync(program,input);
  }])),false);
check("rune.frost",{},{abilities:["str","con"],rolls:["check","save"],bonus:2});
check("rune.hill",{},{resist:["bludgeoning","piercing","slashing"]});
check("redirect",{cloud:true,ready:true,uses:1,friendly:false},false);
check("redirect",{cloud:false,ready:true,uses:1,enemy:false,self:false},true);
check("rune.stone",{ready:true,enemy:true,uses:1,immune:true},false);
check("giant.dice",{juggernaut:true,stature:true},"1d10");
check("turret.stats",{level:15,total:17,armored:true,prof:6,accelerator:true,fast:true},{ac:20,hp:92,dice:6,speed:30});
check("return.allowed",{dead:false,failures:3},true);
check("return.hp",{remaining:42,maximum:31},31);
check("summon.health",{kind:"cannon",repairable:true,disabled:false,hp:0},"disable");
check("summon.health",{kind:"cannon",repairable:true,disabled:true,hp:2},"restore");
check("summon.health",{kind:"hand",hp:0},"dismiss");
check("summon.end",{kind:"fey",hostile:false},"hostile");
check("summon.end",{kind:"spirit",hostile:false},"dismiss");

const attempts=[];
const port=(name,result)=>async args=>{attempts.push([name,args]);return result;};
const damage={"damage.add":port("hit")};
await run("powerDamage",{selectedHit:false},damage,false);
await run("song.damage",{active:true,melee:false,intelligence:4},damage,false);
assert.equal(attempts.length,0);
await run("powerDamage",{selectedHit:true},damage,true);
await run("song.damage",{active:true,melee:true,intelligence:4},damage,true);
assert.deepEqual(attempts.splice(0),[["hit",{amount:10,ignoreCrit:true}],["hit",{amount:4}]]);
const launch=(prompt,turn)=>run("launcher",{turn:true,used:false},{
  "choice.confirm":port("prompt",prompt),"turn.reserve":port("reserve",turn),"damage.addDice":port("bonus")
},prompt&&turn);
await launch(false,true);await launch(true,false);await launch(true,true);
assert.deepEqual(attempts.splice(0).map(([name])=>name),["prompt","prompt","reserve","prompt","reserve","bonus"]);
for(const mode of [null,"invalid","advantage"])await run("rune.influence",{},{
  "choice.pick":port("offer",mode),"reaction.reserve":port("reserve",true)
},mode==="advantage"?mode:false);
assert.deepEqual(attempts.splice(0).map(([name])=>name),["offer","offer","offer","reserve"]);
await run("ballista",{hit:true,vehicle:true},{"movement.push":port("push",true)},false);
await run("ballista",{hit:true,vehicle:false,object:false},{"movement.push":port("push",true)},true);
assert.deepEqual(attempts.splice(0),[["push",{feet:5,range:120}]]);
const payment={"resource.reserve":port("cost",true)};
await run("summon.cost",{kind:"spirit",slots:["spell4"],payment:"free"},payment,"missing");
await run("summon.cost",{kind:"unknown",payment:"free"},payment,false);
assert.equal(attempts.length,0);
for(const [kind,selection,pool,amount] of [["cannon","free","free",1],["hand",null,"charges",5],["nythera",null,"item",1],
  ["woodland","spell4","slot",1],["spirit","spell4","slot",1],["fey","spell6","slot",1]]){
  await run("summon.cost",{kind,payment:selection,slots:["spell4","spell6"]},payment,true);
  assert.deepEqual(attempts.splice(0),[["cost",{pool,amount}]]);
}
for(const [stop,active,available,expect] of [[true,true,false,"end"],[true,false,false,"inactive"],[false,false,false,"empty"],[false,true,true,"active"],[false,false,true,"start"]])
  check("toggle",{stop,active,available},expect);
check("rage.defense",{bear:false},{resist:["bludgeoning","piercing","slashing"],includeConfigured:false,exclude:[]});
check("rage.defense",{bear:true},{resist:["acid","bludgeoning","cold","fire","force","lightning","necrotic","piercing","poison","radiant","slashing","thunder"],includeConfigured:true,exclude:["psychic"]});
for(const [hp,statuses,unconscious,disabled] of [[0,[],true,true],[1,["dead"],true,true],
 [1,["incapacitated"],false,true],[1,["stunned"],false,true],[1,["poisoned"],false,false]]){
  check("rage.unconscious",{hp,statuses},unconscious);
  check("song.incapacitated",{hp,statuses},disabled);
  check("reactionReady",{hp,statuses,spent:false},!disabled);
  check("reactionReady",{hp,statuses,spent:true},false);
}
for(const initial of [false,true])for(const current of [false,true]){
  const end=!initial&&current,reset=initial&&!current;
  check("rage.status",{started:initial,unconscious:current},{end,reset});
  check("song.status",{startedArmored:initial,armored:current,startedIncapacitated:false,incapacitated:false},
    {end,resetArmor:reset,resetIncapacitated:false});
  check("song.status",{startedIncapacitated:initial,incapacitated:current,startedArmored:false,armored:false},
    {end,resetArmor:false,resetIncapacitated:reset});
}
check("strengthAdvantage",{ability:"str"},true);
check("strengthAdvantage",{ability:"dex"},false);
check("rage.attacked",{rolled:true,knownRelation:true,enemy:false},false);
check("rage.attacked",{rolled:true,knownRelation:false},true);
check("rage.attacked",{attack:true,knownRelation:true,enemy:true},true);
await run("rage.start",{active:true},{"effect.remove":port("remove"),"effect.apply":port("apply")},true);
assert.deepEqual(attempts.splice(0),[["remove",{scope:"source"}],["remove",{status:"concentrating"}],["apply",{scope:"source"}]]);
check("song.armored",{equipped:["shield","light"]},true);
check("song.armored",{equipped:["light"]},false);
check("song.attack",{weapon:true,attack:true,two:false,mode:"twoHanded"},true);
check("song.attack",{weapon:false,attack:true,two:true},false);
for(const [active,paid] of [[true,true],[false,false],[false,true]]){
  await run("song.start",{active,available:true},{"resource.reserve":port("reserve",paid),"effect.apply":port("apply",true)},!active&&paid);
  assert.deepEqual(attempts.splice(0).map(([name])=>name),active?[]:paid?["reserve","apply"]:["reserve"]);
}
check("sneak.weapon",{ranged:true},true);
check("sneak.weapon",{melee:true,finesse:false},false);
check("sneak.weapon",{melee:true,finesse:true},true);
check("sneak.dice",{npc:true,challenge:5,level:10},{count:3,faces:6});
check("sneak.dice",{npc:false,challenge:5,level:10},{count:5,faces:6});
for(const applied of [true,false])await run("penalty",{power:true,applied},{"roll.add":port("bonus")},!applied);
assert.deepEqual(attempts.splice(0),[["bonus",{amount:-5}]]);
const crit={critical:true,hits:1,amount:6,ownTurn:true,used:false,combat:true};
for(const delta of [{hits:2},{used:true},{ownTurn:false},{amount:0},{critical:false},{}])
  await run("critical",{...crit,...delta},{"damage.add":port("hit"),"turn.mark":port("mark")},!Object.keys(delta).length);
assert.deepEqual(attempts.splice(0),[["hit",{amount:6,ignoreCrit:true}],["mark",{}]]);
for(const proficiency of [0,0.5,1,2])check("rune.tool",{proficiency},proficiency===1?"@prof":null);
const growth={normalSize:"lg",normal:3,advancedSize:"huge",advanced:4,huge:4};
for(const [current,juggernaut,size,reach] of [[1,true,"huge",5],[5,true,null,5],[2,false,"lg",0],[4,false,null,0],[null,true,null,0]])
  check("giant.grow",{...growth,current,juggernaut},{size,reach});
const strike={weapon:true,hits:1,combat:true,ownTurn:true,used:false,formula:"1d10"};
for(const [delta,accept,expect] of [[{ownTurn:false},true,false],[{used:true},true,false],[{},false,false],[{},true,true],[{combat:false,ownTurn:false},true,true]])
  await run("giant.strike",{...strike,...delta},{"choice.confirm":port("offer",accept),"damage.addDice":port("hit"),"turn.mark":port("mark")},expect);
assert.deepEqual(attempts.splice(0).map(([name])=>name),["offer","offer","hit","mark","offer","hit"]);
assert.deepEqual(covered,new Set(rules.map(r=>r.id)));
assert.deepEqual(covered,new Set(Object.values(links).flat()));
console.log("Classi ed evocazioni · "+covered.size+" programmi JSON, "+Object.keys(links).length+" collegamenti verificati.");
