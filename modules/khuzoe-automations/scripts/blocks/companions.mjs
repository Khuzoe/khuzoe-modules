import {compile,ref,calc} from "./core.mjs";
import {availableMode} from "./gear.mjs";

const i=k=>ref("input."+k),eq=(a,b)=>calc("eq",a,b);
const all=(...xs)=>calc("and",...xs),any=(...xs)=>calc("or",...xs),not=x=>calc("not",x);
const choose=(test,a,b)=>calc("if",test,a,b),kind=k=>eq(i("kind"),k),mode=k=>eq(i("mode"),k);
const has=(xs,x)=>calc("includes",xs,x),action=k=>eq(i("action"),k);
const add=(...xs)=>calc("add",...xs),mul=(a,b)=>calc("mul",a,b),gt=(a,b)=>calc("gt",a,b);
export const handCost=5;
const end=(value,when)=>({op:"return",args:{value},...(when?{when}:{})});
const keys={cannon:"feat.2014.create-eldritch-cannon",hand:"feat.2024.mano-tonante",nythera:"feat.2024.nythera-torna",
 spirit:"spell.2014.summon-fey",fey:"spell.2014.conjure-fey",woodland:"spell.2014.conjure-woodland-beings"};
const allKeys=Object.keys(keys),props=["cannon","hand"];
export const rules=[],links={};
function program(kinds,key,on,...steps){
 const id="companion."+key;
 rules.push({id,on:on+"."+key,steps});
 for(const k of kinds)(links[keys[k]]??=[]).push(id);
}
const cannon=kind("cannon"),hand=kind("hand"),nythera=kind("nythera"),spirit=kind("spirit");
const concentration=has(["spirit","fey","woodland"],i("kind"));
const extra=all(any(spirit,kind("fey")),i("blessed"));
const level=i("level"),charges=i("charges"),scale=add(1,...[5,11,17].map(n=>choose(calc("gte",level,n),1,0)));
const free=choose(i("redundant"),2,1),perAction=choose(i("fortified"),2,1);
program(["cannon"],"turret","summon.configure",end({free,perAction,
 modes:choose(i("accelerator"),["flame","ballista","lightning","protector"],["flame","ballista","protector"])}));
program(allKeys,"batch","summon.plan",end({
 maximum:choose(cannon,perAction,choose(kind("woodland"),i("maximum"),1)),
 separateCosts:cannon,replacePrevious:nythera,immediateAttack:hand,groupInitiative:kind("woodland"),
 initiative:choose(any(nythera,spirit),"follows",choose(kind("fey"),"standard","none")),
 duration:choose(nythera,null,choose(hand,60,3600)),concentration:choose(concentration,3600,null),
 recovery:choose(any(cannon,nythera),{period:"lr",max:choose(nythera,1,free)},null)
}));
program(props,"body","summon.prepare",end({
 hp:choose(hand,mul(charges,10),i("stats.hp")),ac:choose(hand,20,i("stats.ac")),
 walk:choose(hand,0,i("stats.speed")),fly:choose(hand,60,0),hover:hand,
 size:choose(hand,"lg",null),repairable:all(cannon,i("redundant")),detonate:all(cannon,i("explosive"))
}));
program(["spirit","fey","nythera","woodland"],"creature","summon.prepare",end({
 hp:add(choose(nythera,mul(i("wizard"),5),choose(spirit,mul(level,10),i("hp"))),choose(extra,i("ownerLevel"),0)),
 ac:choose(spirit,add(12,level),null),blessing:choose(extra,{formula:"+1d4",magic:true},null),
 attack:choose(spirit,[{die:"1d6",bonus:add(3,level),type:"piercing"},{die:"1d6",type:"force"}],null)
}));
program(["nythera"],"spells","summon.spells",end({fire:{count:scale,sides:10,type:"fire"},
 fear:choose(i("fear"),{level:1,uses:3,recovery:"lr",save:"wis",status:"frightened",minutes:1},null)}));
const attack=add(i("prof"),i("modifier")),dc=choose(i("dc"),i("dc"),add(8,attack));
const save=(count,type)=>({kind:"save",ability:"dex",dc,onSave:"half",count,sides:8,type});
program(props,"power","summon.power",
 end({kind:"attack",bonus:attack,melee:true,count:charges,sides:6,type:"thunder"},hand),
 end({kind:"attack",linked:true,melee:false,count:i("dice"),sides:8,type:"force"},mode("ballista")),
 end({kind:"heal",count:1,sides:8,bonus:i("modifier"),type:"temphp"},mode("protector")),
 end(save(3,"force"),mode("detonate")),
 end(save(i("dice"),choose(mode("flame"),"fire","lightning"))));
const command=action("command"),initial=action("firstStrike"),detonate=action("detonate");
const one=eq(i("count"),1),remoteDismiss=all(cannon,action("dismiss"));
program(allKeys,"route","summon.dispatch",end({
 scope:choose(all(cannon,action("redeploy")),"unplaced",choose(remoteDismiss,"owned","local")),
 valid:choose(action("redeploy"),all(cannon,one),choose(action("switch"),all(cannon,one),
   choose(action("return"),all(nythera,one),choose(action("pedine"),all(concentration,i("extraTurn")),true)))),
 power:choose(detonate,"detonate",i("mode")),linked:all(not(detonate),cannon,mode("ballista"))
}));
program(["cannon"],"switch","summon.switch",
 end("unavailable",not(all(cannon,i("enabled"),has(i("modes"),i("mode"))))),
 end("turn",i("otherTurn")),
 end("recent",not(availableMode(one,i("spent"),i("mode"),i("current"),i("previous")))),
 end("ok"));
program(["nythera"],"revive","summon.revive",
 end("missing",not(all(nythera,one))),end("alive",not(i("allowed"))),
 end("absent",not(all(i("present"),gt(i("remaining"),0)))),
 end({clear:["dead","unconscious"],success:0,failure:0}));
const manual=all(hand,command,i("manual"));
const ballista=all(cannon,mode("ballista"),not(detonate));
const single=any(hand,ballista);
const actions=["command","firstStrike","detonate"];
program(props,"attack","summon.attack",
 end("unknown",not(all(any(cannon,hand),has(actions,i("action"))))),
 end("expired",all(initial,not(all(hand,i("pending"),i("sameTurn"),i("sameRequest"),not(i("expired")))))),
 end("disabled",all(detonate,not(all(cannon,i("explosive"))))),
 end("oneTurret",all(detonate,not(eq(i("count"),1)))),
 end("oneHand",all(hand,not(eq(i("count"),1)))),
 end("wait",all(hand,command,not(manual),i("castTurn"))),
 end("broken",i("broken")),
 end({range:choose(all(cannon,command),60,null),bonus:command,flexible:manual,consumeFirst:initial,dismiss:detonate,action:detonate}));
program(props,"targets","summon.targets",end({required:has(actions,i("action")),single,range:choose(all(ballista,command),120,null)}));
const used=calc("max",choose(i("current"),i("used"),0),i("recorded"));
program(props,"bonus","action.reserve",end(choose(any(i("flexible"),calc("lt",used,i("max"))),add(used,1),null)));
program(allKeys,"options","summon.options",end([
 choose(all(concentration,i("extraTurn")),"pedine",null),
 choose(all(nythera,i("return")),"return",null),
 choose(all(any(cannon,hand),i("local")),"command",null),
 "dismiss",
 choose(all(cannon,i("unplaced")),"redeploy",null),
 choose(all(cannon,i("local"),i("switch")),"switch",null),
 choose(all(cannon,i("local"),i("explosive")),"detonate",null)
]));
program(allKeys,"choices","summon.choices",end({
 group:all(any(cannon,concentration),not(has(["redeploy","switch","detonate"],i("action")))),
 local:not(remoteDismiss),manual:all(hand,command),
 direct:choose(i("first"),"firstStrike",choose(i("detonate"),"detonate",choose(any(i("direct"),all(hand,eq(i("local"),1),i("targeted"))),"command",null)))
}));
program(["cannon"],"repair","activity.complete",
 end("2d6",all(cannon,has(["mending","riparare"],i("spell")),not(i("healing")),calc("lt",i("hp"),i("maximum")))),end(null));
program(["cannon"],"restore","healing.resolve",end(calc("min",i("maximum"),add(i("hp"),i("amount")))));
program(["cannon"],"destroy","damage.before",
 end(all(cannon,i("repairable"),gt(i("amount"),0),calc("lte",i("hp"),0))));
program(allKeys,"payment","resource.check",end({slot:any(concentration,all(cannon,not(i("free")))),
 minimum:calc("max",1,i("level")),charges:choose(hand,handCost,0),uses:choose(nythera,1,0)}));
program(allKeys,"concentration","cast.complete",end(calc("max",0,
 calc("sub",add(i("previous"),1),calc("max",1,i("limit"))))));
const engine=compile(rules);
export const companion=(id,input)=>engine.runSync("companion."+id,input);
