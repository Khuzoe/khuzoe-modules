import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,classRuleIds} from "../scripts/blocks/classes.mjs";
import {classDefinitions} from "../scripts/engine/class-library.mjs";

const plans=compile(JSON.parse(JSON.stringify(rules)));
const covered=new Set();
function run(name,input={},answers={}){
 const id="class."+name,calls=[];
 covered.add(id);
 const ports=Object.fromEntries(plans.describe(id).ports.map(op=>[op,args=>{
   calls.push({op,...args});
   return answers[op]??null;
 }]));
 return {result:plans.runSync(id,input,ports),calls};
}
const value=(...args)=>run(...args).result;
const calls=(...args)=>run(...args).calls;
for(let rank=1;rank<=20;rank++){
 const count=(...list)=>list.filter(n=>rank>=n).length;
 assert.equal(value("martial",{rank}),4+2*count(5,11,17));
 assert.equal(value("martial",{rank,modern:true}),6+2*count(5,11,17));
 assert.equal(value("bard",{rank}),6+2*count(5,10,15));
 assert.equal(value("monkSpeed",{rank}),rank===1?0:10+5*count(6,10,14,18));
 assert.equal(value("spark",{rank}),1+count(7,13,18));
 assert.equal(value("song",{rank}),6+2*count(9,13,17));
 assert.equal(value("channel",{class:"cleric",rank}),1+count(6,18));
 assert.equal(value("destroyUndead",{rank}),[.5,1,2,3,4][count(8,11,14,17)]);
 assert.equal(value("brutal",{rank}),1+count(13,17));
 assert.equal(value("strike",{rank}),1+count(14));
 assert.equal(value("cunningLimit",{rank}),1+count(11));
}
const move={features:["unarmored-movement","roving-2014","fast-movement"],rank:14,unarmored:true,defense:"monk"};
assert.equal(value("armor",move).speed,40);
assert.equal(value("armor",{...move,metric:true}).speed,12);
assert.equal(value("armor",{...move,heavy:true,armored:true,unarmored:false}).speed,0);
assert.deepEqual(calls("training",{features:["magician","thaumaturge"],wisdom:16}).map(c=>c.value),[3,3,3]);
assert.equal(value("save",{features:["danger-sense"],ability:"dex",aware:true}).advantage,true);
assert.equal(value("might",{features:["indomitable-might"],ability:"str",strength:18,bonus:4,minimum:8}),14);
assert.equal(value("evasion",{half:true,dex:true,evasion:true}),true);
assert.equal(value("concentration",{features:["relentless-hunter"],mark:true}),true);
assert.deepEqual(calls("attack",{weapon:true,style:"archery",ranged:true,elusive:true}).map(c=>c.value),[2,false]);
const weapon={features:["improved-divine-smite"],melee:true};
assert.equal(calls("weapon",weapon)[0].type,"radiant");
assert.equal(calls("weapon",{...weapon,embedded:true}).length,0);
assert.equal(value("spell",{cantrip:true,class:"druid",features:["potent-spellcasting"],wisdom:5}).bonus,5);
assert.equal(value("metamagic",{duration:18,units:"hour",range:30,extend:true}).duration,24);
assert.equal(calls("initiative",{features:["perfect-focus"]})[0].count,4);
assert.equal(calls("shortRest",{features:["tireless"],exhaustion:2})[0].levels,-1);
assert.equal(value("pact",{feature:"magical-cunning",max:3,value:0}),2);
const slot={kind:"convert",value:1,max:4,points:5,spent:3,rank:3};
assert.deepEqual(calls("exchange",slot).map(c=>c.cost),[-3,5]);
assert.deepEqual(calls("exchange",{...slot,pact:true}).map(c=>c.cost),[-3]);
assert.deepEqual(calls("exchange",{...slot,kind:"harness",proficiency:5,nativeCost:true}).map(c=>c.cost),[0]);
assert.deepEqual(calls("exchange",{...slot,kind:"resurgence",key:"spell1",rank:1}).map(c=>c.cost),[1]);
assert.equal(value("flurry",{features:["heightened-focus"]}),3);
for(const name of ["stun","cunning.poison","cunning.daze","cunning.knock-out","cunning.obscure","cunning.trip"]){
 for(const passed of [true,false,null]){
   const list=calls(name,{label:"test",dc:15},{"save.roll":passed});
   assert.equal(list.length,passed===false?2:1);
   assert.equal(list[0].dc,15);
 }
}
assert.equal(calls("cunning.withdraw")[0].selfMove,true);
assert.deepEqual(value("intervention",{rank:11},{"dice.roll":12}),{success:false,rests:1});
assert.deepEqual(value("intervention",{rank:11},{"dice.roll":11}),{success:true,rests:7});
assert.deepEqual(value("intervention",{rank:20,greater:true},{"dice.roll":5}),{success:true,rests:5});
assert.equal(value("sense",{extended:true,rank:3}).seconds,180);
assert.ok(value("cleanse",{kind:"selfRestore"}).includes("poisoned"));
for(const name of ["innate","favored","countercharm","empty","superior","veil","hide","tinker","genius"]){
 const [effect]=calls(name,{rank:14,kind:name==="genius"?"save":"light",modifier:3});
 assert.equal(effect.op,"effect.add");
 assert.ok(effect.seconds>0);
}
assert.equal(calls("relentless",{dc:10},{"save.roll":true,"hp.current":0}).at(-1).op,"healing.grant");
assert.equal(calls("relentless",{dc:10},{"save.roll":false}).at(-1).value,15);
assert.deepEqual(value("turn",{modern:true}).statuses,["frightened","incapacitated"]);
for(const feature of classDefinitions){
 const ids=classRuleIds({feature});
 assert.ok(ids.length,feature.id);
 for(const id of ids)assert.ok(plans.describe(id));
 if(feature.changes?.length){
   const steps=calls("passive."+feature.edition+"."+feature.id);
   assert.deepEqual(steps.map(s=>[s.property,...s.values]),feature.changes);
 }
}
assert.equal(value("monkPool",{rank:7}).points,7);
assert.deepEqual(value("grants",{feature:"signature-spells",kind:"grant"}).levels,[3]);
assert.equal(value("grants",{kind:"store",intelligence:4}).maximum,8);
assert.equal(value("preparation",{feature:"cantrip-formulas"}).cantrip,true);
assert.deepEqual(value("equipment",{kind:"dedicated"}).types,["weapon"]);
assert.equal(value("metaCost",{kind:"quick"}).cost,2);
assert.equal(value("choiceBonus",{kind:"expertise"}).skill,2);
assert.equal(value("dexterity",{ability:"str",dex:5,str:2,martial:true,features:["martial-arts"]}),3);
assert.equal(value("shapeCost",{feature:"wildshape",features:["archdruid"]}),false);
assert.equal(value("help",{rank:18}).count,2);
assert.equal(value("companion",{rank:9}).seconds,16200);
assert.equal(value("inspiration",{rank:7,die:10}).die,10);
assert.equal(calls("magicInspiration",{kind:"healing",die:8})[0].sides,8);
const choice={"choice.pick":"a","state.current":true,"resource.spend":true};
assert.equal(value("cleanSpell",{options:["a"]},choice),true);
assert.equal(value("retrain",{options:["a"]},choice),"a");
assert.equal(value("retrain",{options:["b"]},choice),undefined);
assert.equal(value("step",{kind:"step",action:"dash"}).jump,2);
assert.equal(calls("retry",{ability:"dex"},{"ability.roll":false}).length,1);
assert.equal(value("reduce",{kind:"slowFall",rank:5,dex:3,damage:30}).remaining,5);
assert.equal(value("focusAim",{},{"choice.pick":2,"resource.spend":true}),4);
assert.equal(calls("mind",{},{"dice.roll":8,"choice.confirm":false}).length,2);
assert.equal(value("luck",{},choice),"a");
assert.equal(value("tactical",{brutal:true,rank:17,kind:"slow"}).change[1],-15);
assert.equal(value("sear",{wisdom:4,modern:true,features:["sear-undead"]}).count,4);
assert.equal(value("strikeDice",{kind:"coordinated"}).count,2);
assert.equal(calls("skill",{kind:"vanish"})[0].skill,"ste");
assert.equal(calls("advance")[0].selfMove,true);
// Replaying the portable entry points needs only JSON and primitive ports.
for(const feature of classDefinitions){
 const key="profile."+feature.edition+"."+feature.id;
 for(const rank of [1,5,6,9,10,14,18,20])for(const cls of [null,...feature.classes]){
   const p=value(key,{rank,class:cls});
   assert.equal(p.identity.id,feature.id);
   assert.equal(p.identity.edition,feature.edition);
   assert.equal(p.personal,!feature.targets);
   assert.equal(p.button,feature.op||feature.id==="soul-of-artifice"||feature.id==="unarmored-defense"&&!cls?feature.activation??"special":null);
   if(feature.op==="inspire")assert.equal(p.uses[1],rank>=5?"sr":"lr");
   if(feature.id==="channel-divinity")assert.equal(p.uses[0],cls==="cleric"?1+Number(rank>=6)+Number(rank>=18):1);
 }
}
assert.equal(value("use.guard",{native:true}),true);
assert.equal(value("recovery",{spent:4,amount:4,available:3,floor:4}),1);
assert.equal(value("slot.source",{kind:"pact",native:true,capacity:4}).cost,0);
assert.deepEqual(value("rest",{long:true,exchangeUsed:true,relentless:true,spent:true,intervention:4}),
 {clearExchange:true,resetDC:true,clearCast:true,rests:3});
assert.equal(value("weapon.eligible",{simple:true,unarmored:true,heavy:true}),false);
assert.equal(value("armor.bonus",{equipment:true,equipped:true,magical:true,bonus:3}),0);
assert.equal(value("mark.bonus",{active:true,turn:true,own:true,used:true}),false);
assert.equal(value("careful",{protected:["A","B"],target:"B"}),true);
assert.deepEqual(value("finish",{rank:7,features:["studied-attacks","heightened-focus"],attack:true,single:true,miss:true,defense:true,token:true}),
 {study:6,temp:{count:2,sides:8},expire:[]});
assert.equal(value("cunning.remaining",{value:4,cost:2}).count,2);
assert.equal(calls("cunning.options",{available:2,rank:14,selected:["trip"]}).length,3);
assert.equal(calls("target.turn",{modern:false,gm:true,kind:"undead",cr:1,limit:2},{"choice.confirm":true}).at(-1).status,"dead");
const replay=(key,mode,facts={},extra={})=>calls("action."+key,{rank:14,features:[],str:2,dex:4,modern:true,
 wisdom:3,intelligence:4,...facts},{"choice.pick":mode,"choice.confirm":true,"resource.spend":true,...extra});
assert.equal(replay("spark","healing").at(-1).op,"healing.grant");
assert.equal(replay("strike","radiant").at(-1).count,2);
for(const act of ["unarmed","forceHit","flurry"])assert.equal(replay(act,null).at(-1).ability,"dex");
assert.equal(replay("counter",null,{apply:true,damage:12,counter:true}).at(-1).save,"dex");
assert.equal(replay("slayer","hit").at(-1).op,"notice.show");
assert.equal(replay("coordinated","slashing").at(-1).count,2);
assert.equal(replay("restore",null,{options:["charmed"]}).at(-1).status,"charmed");
assert.equal(replay("tireless",null).at(-1).bonus,3);
assert.equal(replay("metabolism",null).at(-1).bonus,14);
assert.equal(replay("song",null).at(-1).sides,10);
assert.equal(replay("companion",null).length,1);
assert.equal(replay("companion",null,{},{"summon.place":true}).at(-1).op,"resource.spend");
assert.equal(replay("infusionRestore","A",{hp:0,options:["A"]},{"state.current":false}).length,2);
assert.equal(replay("genius","current").at(-1).amount,4);
assert.equal(replay("help","attack").at(-1).changes[0][0],"attackAdvantage");
assert.equal(replay("tinker","light").at(-1).changes[0][0],"light");
assert.equal(replay("step","hide",{kind:"cunningAction"}).at(-1).op,"skill.roll");
assert.equal(replay("tactical","slow",{kind:"tactical"}).at(-1).changes[0][1],-10);
const config=(name,selected,input={},extra={})=>calls("config."+name,input,{"choice.pick":selected,...extra});
for(const [name,selected] of Object.entries({style:"archery",role:"attacker",sharp:"wis",order:"warden",school:"evo",classIdentity:"fighter"})){
 assert.equal(config(name,selected,{classes:["fighter"],schools:["evo"]}).at(-1).value,selected);
}
assert.equal(config("replace","protect",{protection:true}).at(-1).op,"effect.add");
assert.equal(config("scores",null,{},{"choice.multiple":["wis","wis"]}).at(-1).op,"choice.store");
assert.equal(config("skills",null,{options:["arc"]},{"choice.multiple":["arc"]}).at(-1).op,"choice.store");
assert.equal(config("strike","shield",{wisdom:3}).at(-1).amount,6);
assert.equal(config("favored","nat",{label:"Foresta"}).at(-1).advantage,true);
assert.equal(config("deft","expertise").at(-1).program,"class.config.skills");
assert.equal(config("prepare","B",{ready:[],other:["B"]}).at(-1).op,"spell.prepare");
assert.equal(config("metamagic","extend",{},{"state.read":{},"resource.spend":true}).at(-1).op,"effect.add");
assert.equal(config("metamagic","extend",{},{"state.read":{},"resource.spend":false}).at(-1).op,"resource.spend");
assert.equal(config("freeCast",null,{maximum:1,used:1}).length,1);
assert.equal(config("grant","A",{pool:[],options:["A"],feats:[],always:true}).at(-1).op,"spell.remember");
assert.equal(config("equipment","copy",{kind:"infuse"}).at(-1).op,"item.copyChoice");
assert.equal(covered.size,rules.length);
console.log("Classi · "+covered.size+" programmi JSON senza Foundry");
