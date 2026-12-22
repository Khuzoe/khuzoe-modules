import {calc,compile,ref} from "./core.mjs";

const i=key=>ref("input."+key);
const eq=(a,b)=>calc("eq",a,b),not=a=>calc("not",a);
const any=(...args)=>calc("or",...args),all=(...args)=>calc("and",...args);
const pick=(when,a,b)=>calc("if",when,a,b);
const kind=key=>eq(i("action"),key);
const positive=value=>calc("gt",calc("coalesce",value,0),0);
const done=(value,when)=>({op:"return",args:{value},...(when?{when}:{})});

// Build the exact same conditions for the picker, use validation and resolution.
// No turn marker means that no combat is tracking usage.
export const pulseRepeated=all(i("turn"),eq(i("turn"),i("previous")));
export const pulseOutsideTurn=all(i("turn"),i("otherTurn"));
export const pulseAllowed=not(any(pulseRepeated,pulseOutsideTurn));
export const toggleState=pick(i("stop"),pick(i("active"),"end","inactive"),
  pick(i("active"),"active",pick(i("available"),"start","empty")));
const permission=pick(i("requiresGrant"),i("granted"),not(i("hidden")));
const hasSummon=positive(i("summons"));
const validCommand=any(not(i("kind")),all(hasSummon,any(eq(i("kind"),"cannon"),i("onScene"))));
export const fallbackClasses={secondwind:["warrior-sidekick","fighter"]};
export const rules=[
 {id:"policy.fallback-sheet",on:"sheet.fallback",steps:[
   done({kind:"sheet",changes:[],button:"special",personal:true},all(eq(i("id"),"recklessattack"),eq(i("edition"),"2014"))),
   done({uses:[pick(calc("gte",i("classes.warrior-sidekick"),20),"2","1"),[["sr","recoverAll",""]],true]},
     all(i("original"),eq(i("id"),"secondwind"),positive(i("classes.warrior-sidekick")),not(positive(i("classes.fighter"))))),
   done({button:"bonus",personal:true},all(i("original"),eq(i("id"),"patientdefense"))),
   done(null)
 ]},
 {id:"policy.inspiration-die",on:"inspiration.bonus",steps:[
   done({formula:i("formula")},not(eq(i("formula"),null))),
   {op:"program.run",args:{program:"class.inspiration",input:{rank:1}},as:"base"},
   done({count:1,sides:ref("base.die")})
 ]},
 {id:"policy.activity",on:"activity.visible",steps:[
   done(false,any(i("rider"),i("internal"),i("saveOnly"),eq(i("usable"),false))),
   done(false,all(not(kind("source")),not(kind("mote")),not(permission))),
   done(i("active"),kind("source")),
   done(all(i("active"),positive(i("motes"))),kind("mote")),
   done(pulseAllowed,kind("pulse")),
   done(calc("includes",["start","end"],toggleState),kind("toggle")),
   done(positive(i("charges")),kind("charge")),
   done(calc("includes",i("pools"),"pact"),kind("pact")),
   done(validCommand,kind("command")),
   done(false,kind("automatic")),
   done(true)
 ]},
 {id:"policy.action-grant",on:"grant.visible",steps:[
   done(all(i("origin"),i("granted"),any(not(i("concentration")),i("concentrating"))))
 ]}
];
export const plans=compile(rules);
