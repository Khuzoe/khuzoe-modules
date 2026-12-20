// Campaign and combat programs. Adapters keep ownership checks, document
// locks, reservations and the rollback paths for interrupted workflows.
import {compile,calc,ref} from "./core.mjs";

const i=key=>ref("input."+key),v=ref,c=calc;
const o=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>o("guard",{test,otherwise:false});
const result=value=>o("return",{value});
const set=(key,value)=>o("set",{value},key);
const rule=(id,on,...steps)=>({id:"campaign."+id,on,steps});
const eq=(a,b)=>c("eq",a,b);
const all=(...terms)=>c("and",...terms),any=(...terms)=>c("or",...terms);
const not=t=>c("not",t),has=t=>c("ne",t,null),when=(test,a,b)=>c("if",test,a,b);
const positive=t=>c("gt",t,0),add=(...args)=>c("add",...args);
const half=n=>c("floor",c("div",n,2));
const amount=i("amount"),level=i("level"),type=i("type"),ready=i("ready");
const skill=(source)=>[
 o("skill.choose",{skills:["ath","acr"],actor:source?"self":"target"},"skill"),
 o("flow.abort",{reason:"skill"},null,not(v("skill"))),guard(v("skill"))
];
const contest=(source,target)=>[
 o("skill.contest",{source,target},"margin"),
 o("flow.abort",{reason:"roll"},null,not(has(v("margin")))),guard(has(v("margin"))),
 o("contest.resisted",{},null,not(positive(v("margin")))),guard(positive(v("margin")))
];
const check=[o("flow.current",{},"current"),guard(v("current"))];

export const rules=[
 rule("grapple","action.use",...contest("ath","chosen"),...check,
   o("condition.link",{condition:"grappled",escape:true}),result(true)),
 rule("escape","action.use",...skill(true),...contest(v("skill"),"ath"),
   o("condition.unlink",{condition:"grappled"}),o("action.cleanup",{whenUnused:true}),result(true)),
 rule("shove","action.use",...skill(false),...contest("ath",v("skill")),
   o("choice.offer",{options:["push","prone"],feet:5},"choice"),
   o("flow.abort",{reason:"choice"},null,not(v("choice"))),guard(v("choice")),
   o("condition.apply",{condition:"prone"},null,eq(v("choice"),"prone")),
   o("movement.force",{feet:5,direction:"away"},null,eq(v("choice"),"push")),result(true)),

 rule("guard","turn.start",
   guard(all(i("ownTurn"),not(i("active")),not(i("attacked")))),
   o("choice.offer",{},"accepted"),guard(v("accepted")),
   o("effect.start",{until:"turnStart"}),result(true)),
 rule("guard-attack","attack.before",
   guard(all(i("active"),i("attack"),not(i("applied")))),
   o("roll.disadvantage",{forced:i("self"),cancelAdvantage:i("self")}),result(true)),
 rule("premonition","attack.after",
   guard(all(i("hostile"),i("hit"),not(i("duplicate")),positive(i("wisdom")))),
   set("bonus",c("min",i("wisdom"),add(i("previous"),1))),
   o("effect.upsert",{attribute:"ac",bonus:v("bonus"),until:"turnStart",recordHit:true}),result(true)),
 rule("reasoning","roll.before",
   guard(c("lt",i("spent"),c("max",1,i("intelligence")))),
   set("advantage",all(i("save"),i("lucky"))),
   o("choice.offer",{count:1,sides:6,advantage:v("advantage")},"choice"),
   guard(v("choice")),o("resource.reserve",{amount:1},"reserved"),guard(v("reserved")),
   result({advantage:all(v("advantage"),eq(v("choice"),"advantage")),count:1,sides:6})),
 rule("reasoning-recover","roll.after",
   guard(all(i("naturalTwenty"),not(i("recovered")))),o("resource.restore",{amount:1}),result(true)),
 rule("regeneration","turn.start",
   guard(all(positive(i("hp")),c("lt",i("hp"),add(i("max"),i("tempmax"))))),
   o("choice.offer",{amount:10},"accepted",i("online")),
   guard(any(not(i("online")),v("accepted"))),...check,
   o("hp.heal",{amount:10,fast:i("online")}),result(true)),

 rule("critical","roll.prepare",result(c("max",2,c("sub",i("threshold"),1)))),
 rule("smite","damage.roll",
   set("bonus",when(c("includes",["undead","fiend"],type),1,0)),
   set("maximum",when(i("empowered"),when(eq(type,"undead"),8,7),add(5,v("bonus")))),
   set("count",c("min",add(level,1,v("bonus")),v("maximum"))),
   o("damage.addDice",{type:"radiant",count:v("count"),sides:8},"applied"),result(v("applied"))),
 rule("weave","damage.after",
   guard(c("gte",level,4)),
   o("save.roll",{ability:"con",magic:true,dc:add(8,i("proficiency"),i("charisma"))},"passed"),
   guard(all(has(v("passed")),not(v("passed")))),
   o("dice.roll",{count:1,sides:4},"quantity"),
   o("slot.drain",{count:v("quantity")},"applied"),guard(v("applied")),
   o("slot.report"),result(true)),

 rule("bond-share","damage.preview",
   set("transfer",half(amount)),result({incoming:amount,transferred:v("transfer"),retained:c("sub",amount,v("transfer"))})),
 rule("bond","damage.before",
   guard(all(positive(amount),ready)),
   o("target.select",{amount,incoming:i("incoming"),retained:i("retained")},"recipient"),
   guard(v("recipient")),...check,
   o("turn.reserve",{duration:"turn"},null,i("limited")),
   o("damage.prevent",{amount}),o("damage.defer",{amount}),result(true)),
 rule("bond-settle","damage.after",
   o("damage.transfer",{amount},"applied"),
   o("return",{value:{applied:true}},null,v("applied")),
   o("damage.restore",{amount},"restored"),
   o("turn.rollback",{},null,all(i("limited"),v("restored"))),result({restored:v("restored")})),

 rule("embrace-hit","damage.roll",
   guard(all(i("hit"),i("attack"),c("includes",["mwak","msak"],type))),
   o("damage.addDice",{type:"radiant",count:2,sides:4}),result(true)),
 rule("embrace-collect","damage.after",
   set("gain",c("floor",amount)),guard(all(ready,positive(v("gain")))),
   o("resource.add",{amount:v("gain")}),result(true)),
 rule("embrace-spend","action.use",
   guard(positive(amount)),
   o("save.roll",{ability:"dex",dc:i("dc")},"saved",not(i("healing"))),
   guard(any(i("healing"),has(v("saved")))),
   o("hp.apply",{type:when(i("healing"),"healing","radiant"),amount:when(v("saved"),half(amount),amount)},"applied"),
   result(v("applied")))
];
export const plans=compile(rules);
const ids=(...names)=>names.map(n=>"campaign."+n);
const bond=ids("bond-share","bond","bond-settle");
export const links={
 "feat.2014.grapple":ids("grapple"),
 "feat.2014.grappleEscape":ids("escape"),
 "feat.2014.shove":ids("shove"),
 "feat.2024.difesa-impenetrabile":ids("guard","guard-attack"),
 "feat.2024.premonizione-ripetuta":ids("premonition"),
 "feat.2024.ragionamento-preciso":ids("reasoning","reasoning-recover"),
 "feat.2014.regeneration":ids("regeneration"),
 "feat.2014.boon-del-verdetto-radiante":ids("critical","smite","weave"),
 "feat.2014.divine-smite":ids("smite","weave"),
 "feat.2014.damage-bond":bond,
 "feat.2014.damage-bond-once-per-turn":bond,
 "feat.2024.abbraccio-di-ginevra":ids("embrace-hit","embrace-collect","embrace-spend")
};
