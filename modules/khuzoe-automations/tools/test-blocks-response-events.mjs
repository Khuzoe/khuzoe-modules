import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,links,legacyLinks,itemLinks} from "../scripts/blocks/response-events.mjs";
import {talentData} from "../scripts/engine/talent-data.mjs";
import {setTalentPolicy} from "../scripts/engine/talent-passives.mjs";
import {reactionOptions,payReaction} from "../scripts/engine/reactions.mjs";
import {talentRoll,calculate,applies,pendingHealing,recordHealing} from "../scripts/engine/talent-rolls.mjs";

const copy=compile(JSON.parse(JSON.stringify(rules)));
const call=(name,input,ports)=>copy.runSync("response."+name,input,ports);
assert.deepEqual(new Set(Object.values({...links,...legacyLinks,...itemLinks}).flat()),new Set(rules.map(r=>r.id)));
for(const key of Object.keys(links))assert(talentData.some(d=>key==="talent."+d.row),key);
for(const [id,status] of [["hypnotic-pattern","charmed"],["fear","frightened"],["ray-of-sickness","poisoned"],["unknown",null]])
  assert.equal(call("inferStatus",{id}),status);
assert.equal(call("spellResistance",{spell:false,resistant:true}),false);
assert.equal(call("spellResistance",{spell:true,resistant:true}),true);
for(const sourceSees of [false,true])for(const defenderSees of [false,true]){
  const outcome=call("obscurity",{sourceSees,defenderSees});
  assert.equal(outcome.advantage,!defenderSees);
  assert.equal(outcome.disadvantage,!sourceSees);
}
assert.equal(call("protected",{type:"fey"}),true);
assert.equal(call("protected",{type:"humanoid"}),false);
for(const status of ["charmed","frightened","possessed","poisoned"])
  assert.equal(call("saveGuard",{status,resistant:false,protected:true}),status!=="poisoned");
for(const [magical,tremor,expected] of [[false,0,false],[true,0,true],[false,20,true],[false,19,false]])
  assert.equal(call("sense",{feet:20,magical,dark:20,tremor,blind:0,trueSight:0}),expected);
for(const status of ["dead","incapacitated","paralyzed","stunned","unconscious","petrified"])
  assert.equal(call("ready",{hp:10,statuses:[status],rune:false,spent:false}),false);
for(const [id,activation,expected] of [["shield","action","hit"],["counterspell","reactionspell","counter"],
  ["absorb-elements","reactiondamage","absorb"],["other","reactionhit","hit"],["other","reaction","manual"],["other","action",""]])
  assert.equal(call("reactionKind",{id,activation}),expected);
assert.equal(call("hitActivity",{kind:"hit",shield:true,multiple:true,explicit:false}),false);
assert.equal(call("hitActivity",{kind:"hit",type:"utility"}),true);
assert.equal(call("hitActivity",{kind:"hit",type:"attack"}),false);
assert.equal(call("hitSlot",{level:1,base:2,available:1}),false);
assert.equal(call("hitSlot",{level:4,base:2,available:1}),true);
assert.deepEqual(call("missile",{trigger:"magic-missile",protected:true,spell:"shield",marked:true}),
  {missile:true,blocked:true,eligible:true});
assert.equal(call("hitWindow",{internal:true,blow:true}),true);
assert.equal(call("hitWindow",{internal:true,projectile:true}),true);
assert.equal(call("hitWindow",{internal:true}),false);
assert.equal(call("hitWindow",{fumble:true}),false);
assert.equal(call("counterWindow",{eligible:true,available:true}),true);
assert.equal(call("counterWindow",{eligible:false,available:true}),false);
assert.equal(call("counterWindow",{delegated:true,duplicate:true}),false);
assert.equal(call("counterWindow",{delegated:true,done:true}),false);
assert.equal(call("counterWindow",{delegated:true}),true);
assert.equal(call("expense",{activation:"action",combat:true}),"action");
assert.equal(call("expense",{activation:"reactionhit",combat:false}),"reaction");
assert.equal(call("expense",{activation:"reaction",internal:true}),null);
assert.equal(call("attacker",{statuses:["invisible"]}).advantage,true);
assert.deepEqual(call("attacker",{statuses:["prone","restrained"]}).disadvantage.filter(Boolean),["prone","restrained"]);
assert.deepEqual(call("defender",{statuses:["paralyzed","stunned"]}).advantage.filter(Boolean),["paralyzed","stunned"]);
assert.equal(call("defender",{statuses:["invisible"]}).disadvantage,true);
for(const [feet,prone,flank] of [[5,"advantage",true],[5.01,"disadvantage",false],[null,"disadvantage",false]])
  assert.deepEqual(call("reach",{feet,prone:true,melee:true,hostile:true}),{prone,flank});
for(const [distance,facts,expected] of [[5,{},true],[5.1,{},false],[4,{dot:1},false],[4,{sine:0.011},false],
  [4,{incapacitated:true},false],[4,{down:true},false],[5,{ally:false},false]])
  assert.equal(call("flank",{dot:-1,sine:0.01,ally:true,...facts},{"range.check":({feet})=>distance<=feet}),expected);
for(const key of ["bubble","bandit","fate","counterspell","dispelmagic"])
  assert.equal(call("period",{key}),"day");
assert.equal(call("period",{key:"wings"}),"lr");
assert.equal(call("day",{seconds:86399}),0);
assert.equal(call("day",{seconds:86400}),1);
assert.equal(call("spent",{period:"day",date:1,today:2,marked:true}),false);
assert.equal(call("spent",{period:"lr",date:1,today:2,marked:true}),true);
assert.equal(call("worn",{available:true,equipped:true,attuned:false}),false);
assert.equal(call("wingsReady",{equipped:true,previous:7,hp:6}),false);
assert.equal(call("wingsReady",{equipped:true,previous:7,hp:7}),true);
assert.deepEqual(call("slots"),[1,2,3]);
assert.equal(call("cross",{hostile:true,active:true}),true);
assert.deepEqual(call("wind",{maximum:2}),{native:false,maximum:3});
assert.deepEqual(call("attune",{spent:false,add:true,remove:true,allowed:false}),{slots:3,available:true});
assert.equal(call("grant").feature,"fratturaarcana");
assert.equal(call("grantItem",{type:"spell",available:true,identifier:"counterspell",requested:"counterspell",level:3,grantedLevel:3}),true);
assert.deepEqual(call("grantOutcome",{created:true,aborted:true,countered:true}),{commit:true,completed:false});
assert.deepEqual(call("grantOutcome",{created:true,aborted:true,countered:false}),{commit:false,completed:false});
assert.deepEqual(call("copies").multiple,[25,140]);
assert.equal(call("origin",{row:55}),97);
const mods={str:4,con:3,dex:3,int:0,wis:2,cha:2};
assert.equal(call("ability",{mods,ability:"strong"}),"str");
assert.equal(call("ability",{mods,ability:"strong",configured:"wis"}),"wis");
assert.equal(call("ability",{mods,ability:"mental",score:"str"}),"wis");
assert.equal(call("ability",{mods,ability:"mental",casting:"int"}),"int");
assert.equal(call("ability",{mods,ability:"mental",inherited:"cha",casting:"int"}),"cha");
assert.equal(call("ability",{mods,ability:"score",score:"con"}),"con");
assert.equal(call("ability",{mods,from:["int","cha","wis"]}),"cha");
assert.deepEqual(call("spellSetup",{ability:"mental",row:89}),{choose:true,origin:97,third:3});
assert.equal(call("expire",{attack:true,applies:false}),false);
assert.equal(call("expire",{attack:true,applies:true}),true);
assert.equal(call("expire",{maximized:true}),true);
for(const [id,minimum] of [["counterspell",3],["absorb-elements",1]]){
  const source=call("source",{id});
  assert.equal(source.minimum,minimum);
  assert.equal(source.edition,2014);
  const payment={requested:id,actual:id,edition:2014,requiredEdition:source.edition,minimum:source.minimum,level:minimum,available:1};
  for(let level=1;level<=9;level++)assert.equal(call("payment",{...payment,level}),level>=minimum);
  for(const bad of [{edition:2024},{available:0},{manual:true},{actual:"shield"}])
    assert.equal(call("payment",{...payment,...bad}),false);
  assert.equal(call("payment",{...payment,available:0,grant:true,granted:source.grant,grantLevel:minimum}),source.grant);
}
assert.equal(call("source",{id:"shield"}),null);
for(const status of ["dead","incapacitated","paralyzed","stunned","unconscious","petrified"]){
  assert.equal(call("ready",{hp:10,statuses:[status]}),false);
}
assert.equal(call("ready",{hp:0,statuses:[]}),false);
assert.equal(call("ready",{hp:10,statuses:[]}),true);
assert.equal(call("ready",{rune:true,statuses:["stunned"]}),false);
assert.equal(call("ready",{rune:true,statuses:[],spent:true}),false);
for(const context of [{immune:true},{resistant:true},{}])
  assert.equal(call("element",context),!context.immune&&!context.resistant);
assert.equal(call("cast",{spell:true,base:2,castLevel:3}),true);
for(const bad of [{base:4},{alreadyReacted:true},{castLevel:10},{spell:false}])
  assert.equal(call("cast",{spell:true,base:2,castLevel:3,...bad}),false);

// One shared applicability rule covers attack, damage and consumption.
for(const tag of ["powerShot","powerSwing","precise","rally","offhand","radiant","other"])
  for(const weapon of [true,false])for(const melee of [true,false])for(const heavy of [true,false]){
    const context={tag,weapon,melee,heavy,tags:[tag]};
    const active=weapon&&(tag==="powerShot"?!melee:tag==="powerSwing"?melee&&heavy:tag!=="other");
    const power=active&&tag.startsWith("power");
    assert.equal(call("applies",context),active);
    const policy=call("weapon",context);
    assert.deepEqual([policy.attack,policy.damage],power?[-5,10]:[0,0]);
    assert.equal(policy.advantage,active&&tag==="precise");
  }
const dual={weapon:true,melee:true,tags:["precise","rally","radiant","offhand"],twoWeapon:true,
  modifier:3,infused:true,element:"acid"};
assert.deepEqual(call("weapon",dual),{attack:0,advantage:true,damage:0,dice:["1d8","1d8"],ability:3,
  convert:"radiant",bonus:{type:"acid",formula:"1d4",magic:true,critical:true}});
assert.equal(call("weapon",{...dual,hasModifier:true}).ability,null);
assert.equal(call("weapon",{...dual,modifier:-2}).ability,0);
assert.deepEqual(call("dice",{type:"fire",flames:true,spell:true,affinity:["fire"],maximize:[]}),
  {reroll:1,minimum:2,maximize:false});
assert.deepEqual(call("dice",{type:"radiant",flames:true,spell:true,affinity:["fire"],maximize:["radiant"]}),
  {reroll:0,minimum:0,maximize:true});
assert.equal(call("damage",{type:"temphp"}),false);
assert.equal(call("damage",{type:"healing"}),false);
assert.equal(call("damage",{type:"force"}),true);
assert.equal(call("death",{talents:[211]}),true);
assert.equal(call("death",{talents:[]}),false);
assert.deepEqual(call("natural",{kind:"Attack",talents:[61,135,212],die:20}).filter(Boolean),[61,135]);
assert.deepEqual(call("natural",{kind:"SavingThrow",talents:[61,135,212],die:1}).filter(Boolean),[212,61]);
assert.deepEqual(call("natural",{kind:"Attack",talents:[61,135,212],die:10}).filter(Boolean),[]);
assert.equal(call("ignore",{type:"necrotic",identifier:"chilltouch",talents:[211]}),true);
assert.equal(call("ignore",{type:"necrotic",identifier:"other",talents:[211]}),false);
assert.equal(call("ignore",{type:"slashing",talents:[135]}),true);
assert.equal(call("ignore",{type:"poison",talents:[91]}),true);
assert.equal(call("ignore",{type:"radiant",talents:[262]}),true);
assert.equal(call("ignore",{type:"acid",talents:[25],spell:true,affinity:["acid"]}),true);
const context={enabled:true,bloodied:true,weapon:true,proficiency:4};
let claims=0;
const claimsPort={"turn.claim":({key})=>{assert.equal(key,"bloodshed");return ++claims===1;}};
for(const bad of [{bloodied:false},{weapon:false},{enabled:false}])
  assert.equal(call("bloodshed",{...context,...bad},claimsPort),false);
assert.equal(call("bloodshed",context,claimsPort),4);
assert.equal(call("bloodshed",context,claimsPort),false);
assert.equal(call("trackHealing",{enabled:true,turn:true,gain:true,constitution:3}),true);
assert.equal(call("confirmHealing",{sameActor:true,sameTurn:false,gain:true}),null);
assert.equal(call("confirmHealing",{sameActor:true,sameTurn:true,gain:true}),"fortitude");

assert.equal(call("rune.skill",{id:"cloud-rune",skill:"dec"}),true);
assert.equal(call("rune.skill",{id:"cloud-rune",skill:"ins"}),false);
assert.equal(call("rune.save",{statuses:["poisoned"]}),true);
assert.equal(call("rune.save",{statuses:[]}),false);
assert.deepEqual(call("rune.sizes"),{baseSize:"lg",juggernautSize:"huge"});
for(const id of ["frost-rune","hill-rune","storm-rune","giants-might","fire-rune","stone-rune"]){
  const p=call("rune."+id);
  assert.equal(p.seconds,id==="frost-rune"?600:60);
  assert.equal(p.expiry,"turnStart");
}
assert.deepEqual(call("rune.fire-rune").damage,{turn:"start",type:"fire",formula:"2d6"});
assert.deepEqual(call("rune.stone-rune").save,{turn:"end",ability:"wis",successes:1});
assert.equal(call("rune.afflicted",{failed:true,immune:true}),false);
assert.equal(call("rune.afflicted",{failed:true,immune:false}),true);
for(const [id,feet] of [["cloud-rune",30],["runic-shield",60]]){
  const name="rune.window."+id;
  assert.deepEqual(call(name,{attack:true,hits:1}),{feet,sight:true});
  for(const input of [{attack:false,hits:1},{attack:true,hits:0},{attack:true,hits:2}])assert.equal(call(name,input),null);
}
assert.deepEqual(call("rune.window.stone-rune",{type:"npc"}),{feet:30,sight:true});
for(const bad of [{dead:true},{self:true},{type:"vehicle"}])assert.equal(call("rune.window.stone-rune",{type:"npc",...bad}),null);
assert.deepEqual(call("rune.window.storm-rune"),{feet:60,sight:true});
assert.equal(call("rune.redirect",{attacker:true}),false);
assert.equal(call("rune.redirect",{original:true}),false);
assert.equal(call("rune.redirect",{}),true);
assert.deepEqual(call("rune.reroll"),{faces:20,count:1,formula:"1d20"});
assert.equal(call("rune.replace",{total:24,previous:19,fresh:7}),12);
for(const [key,mode] of [["stone-rune","save"],["cloud-rune","redirect"],["runic-shield","reroll"]]){
  for(const failed of ["prompt","reserve","invoke","apply",null]){
    const calls=[];
    const step=x=>{calls.push(x);return x!==failed;};
    const result=await copy.run("response.rune.invoke."+key,{},{
      "choice.confirm":()=>step("prompt"),
      "resource.reserve":args=>{assert.deepEqual(args,{reaction:true,amount:1});return step("reserve");},
      "resource.refund":()=>step("refund"),
      "activity.invoke":({required})=>{assert.equal(required,mode==="save");return step("invoke");},
      ["attack."+mode]:({reactions})=>{assert.equal(reactions,false);return step("apply");}
    });
    const trace=["prompt"];
    if(failed!=="prompt"){
      trace.push("reserve");
      if(failed!=="reserve"){
        trace.push("invoke");
        if(mode!=="save")trace.push("apply");
        if(failed===trace.at(-1))trace.push("refund");
      }
    }
    assert.deepEqual(calls,trace);
    assert.equal(result,!(trace.includes("refund")||["prompt","reserve"].includes(failed)));
  }
}

// Adapter parity using narrow in-memory documents. No hooks or world writes.
globalThis.game={user:{targets:[]},combat:{started:true,id:"test",round:1,turn:1}};
setTalentPolicy(()=>true);
const scope="khuzoe-automations";
function actor(...rows){
  const feat=rows.map(row=>{
    const d=talentData.find(d=>d.row===row);
    return {type:"feat",system:{identifier:d.id,type:{value:"feat"},source:{rules:String(d.edition)}},flags:{[scope]:{talentOrigin:row}}};
  });
  return {effects:[],itemTypes:{feat},items:feat,system:{abilities:{con:{mod:3}},attributes:{prof:4,hp:{max:60,value:15}}}};
}
const hero=actor(214);
const item={id:"test-weapon",actor:hero,type:"weapon",system:{type:{value:"martialR"}}};
const event=()=>({subject:{item},rolls:[{parts:["1d8"],options:{type:"piercing"}}]});
const tags=(...subTags)=>hero.effects=[{parent:hero,flags:{[scope]:{expandedSpell:{talentRow:14,subTags}}}}];
tags("powerShot","precise","rally","radiant");
const attack=event();
talentRoll("Attack",attack);
assert.deepEqual(attack.rolls[0].parts,["1d8","-5"]);
assert.equal(attack.rolls[0].options.advantage,true);
assert.equal(applies("powerShot",item,attack.subject),true);
assert.equal(applies("powerSwing",item,attack.subject),false);
const damage=event();
talentRoll("Damage",damage);
assert.deepEqual(damage.rolls[0].parts,["1d8","10","1d8","1d8","4"]);
assert.equal(damage.rolls[0].options.type,"radiant");
tags();
const again=event();
talentRoll("Damage",again);
assert.deepEqual(again.rolls[0].parts,["1d8"]);
game.combat.turn++;
const next=event();
talentRoll("Damage",next);
assert.deepEqual(next.rolls[0].parts,["1d8","4"]);
const caster=actor(74);
const fire={subject:{item:{type:"spell",actor:caster}},rolls:[{parts:["2d6"],options:{type:"fire"}},{parts:["1d6"],options:{type:"cold"}}]};
talentRoll("Damage",fire);
assert.deepEqual(fire.rolls.map(r=>r.parts[0]),["2d6r<=1","1d6"]);
const patient=actor(144);
const preview=()=>{const parts=[{type:"healing",value:5}];calculate(patient,parts);return parts[0].value;};
assert.equal(preview(),8);
const hpOptions={};
pendingHealing(patient,8,{"system.attributes.hp.value":23},hpOptions);
recordHealing(patient,8,hpOptions);
assert.equal(preview(),8);
pendingHealing(patient,8,{"system.attributes.hp.value":23},hpOptions);
patient.system.attributes.hp.value=23;
recordHealing(patient,8,hpOptions);
assert.equal(preview(),5);

const mage={isOwner:true,name:"Mage",items:new Map(),system:{spells:{spell2:{value:1},pact:{level:4,value:1}}}};
const token={actor:mage};
const activity={type:"utility",activation:{type:"reactionspell"},consumption:{spellSlot:true}};
const spell={id:"c",type:"spell",actor:mage,name:"Counterspell",system:{identifier:"counterspell",level:3,source:{rules:"2014"},activities:[activity]}};
mage.items.set(spell.id,spell);
const entries=reactionOptions(mage,"counterspell",token);
assert.deepEqual(entries.map(e=>e.slot),["pact"]);
mage.system.spells.pact.level=2;
assert.equal(await payReaction(entries[0],token),undefined);
assert.equal(mage.system.spells.pact.value,1);
assert.deepEqual(reactionOptions(mage,"counterspell",token),[]);
console.log("OK · "+rules.length+" programmi portabili. Reazioni, modificatori e rune.");
