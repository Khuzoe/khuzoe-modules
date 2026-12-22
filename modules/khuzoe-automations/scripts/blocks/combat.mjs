import {compile,ref,calc} from "./core.mjs";

const i=key=>ref("input."+key);
const action=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=(test,otherwise=false)=>action("guard",{test,otherwise});
const set=(key,value)=>action("set",{value},key);
const done=(value,when)=>action("return",{value},null,when);
const eq=(a,b)=>calc("eq",a,b);
const valid=(...args)=>calc("and",...args);
const pick=(when,a,b)=>calc("if",when,a,b);
const positive=value=>calc("gt",value,0);
const amount=i("amount");
const offer=[
  action("reaction.offer",{amount},"accepted"),guard(ref("accepted")),
  action("reaction.ready",{},"ready"),guard(ref("ready"))
];
const reserve=item=>[
  action("reaction.reserve",{kind:"reaction",item},"reserved"),guard(ref("reserved"))
];
const reduced=rolled=>calc("min",calc("max",0,amount),calc("max",0,calc("floor",rolled)));
const mode=eq(i("mode"),"normal");
const alternative=calc("and",i("master"),positive(i("remaining")));
const flourish=eq(ref("die"),"free");
const choice=ref("style");
const branch=key=>eq(i("style"),key);
const no=a=>calc("not",a);
const both=valid(i("eligible"),i("turn"));
const once=key=>no(valid(i("combat"),i(key)));
const original=eq(i("edition"),2014);
const stronger=calc("gt",i("temporary"),ref("expected"));
export const rules=[
  {id:"combat.temporary-armor",on:"cast.temporary",steps:[
    set("level",calc("max",1,i("level"))),
    set("expected",calc("mul",5,ref("level"))),
    done({level:ref("level"),amount:ref("expected"),trackSource:original,seconds:3600,
      prompt:valid(original,calc("gte",i("temporary"),ref("expected"))),
      apply:no(valid(original,calc("or",eq(i("replace"),false),valid(eq(i("replace"),null),stronger))))})
  ]},
  {id:"combat.flourish.window",on:"attack.window",steps:[
    // Movement belongs to the attack, the die belongs to a hit. They do
    // not consume each other, even on a miss followed by a second attack.
    done({movement:valid(both,once("moved")),die:valid(both,eq(i("hits"),1),once("spent"))})
  ]},
  {id:"combat.flourish.target",on:"target.secondary",steps:[
    done(valid(no(i("source")),no(i("primary"))))
  ]},
  {id:"combat.flourish.effect",on:"effect.configure",steps:[
    done({expiry:pick(i("defensive"),"sourceStart","sourceEnd"),type:calc("coalesce",i("damageType"),"slashing")})
  ]},
  {id:"combat.retaliation",on:"attack.received",steps:[
    guard(i("hit")),
    set("depleted",calc("or",calc("lte",i("temporary"),0),calc("not",i("sameSource")))),
    action("effect.remove",{},null,ref("depleted")),
    guard(valid(calc("not",ref("depleted")),calc("includes",["mwak","msak"],i("action")),i("attacker"))),
    action("activity.use",{targets:["attacker"],level:i("level"),consume:false}),done(true)
  ]},
  {id:"combat.counter",on:"cast.interrupt",steps:[
    done(true,calc("gte",i("slot"),i("level"))),
    set("dc",calc("add",10,i("level"))),
    action("check.roll",{ability:"spellcasting",school:"abj",dc:ref("dc")},"total"),
    done(valid(calc("ne",ref("total"),null),calc("gte",ref("total"),ref("dc"))))
  ]},
  {id:"combat.uncanny-dodge",on:"damage.before",steps:[
    guard(valid(positive(amount),i("attack"),i("visible"),i("hit"))),
    ...offer,...reserve(false),
    action("activity.use",{consume:false,targets:[]},"completed"),
    guard(ref("completed")),
    set("reduction",calc("ceil",calc("div",amount,2))),
    action("damage.prevent",{amount:ref("reduction")}),done(true)
  ]},
  {id:"combat.stoneReduction",on:"damage.calculate",steps:[done(reduced(i("rolled")))]},
  {id:"combat.stones-endurance",on:"damage.before",steps:[
    guard(valid(positive(amount),positive(i("remaining")))),
    ...offer,...reserve(true),
    action("dice.roll",{count:1,sides:12,bonus:i("modifier")},"total"),
    set("reduction",reduced(ref("total"))),
    action("damage.prevent",{amount:ref("reduction")},null,positive(ref("reduction"))),
    action("dice.publish",{amount,reduction:ref("reduction")}),done(true)
  ]},
  {id:"combat.sneak-attack",on:"attack.hit",steps:[
    guard(valid(eq(i("hits"),1),i("weapon"),calc("not",i("used")))),
    action("target.adjacent",{relation:"enemyOfTarget",excludeSource:true},"adjacent",mode),
    guard(calc("or",eq(i("mode"),"advantage"),valid(mode,ref("adjacent")))),
    action("choice.confirm",{},"accepted"),guard(ref("accepted")),
    action("dice.allocate",{formula:i("formula")},"formula"),guard(ref("formula")),
    action("damage.addDice",{formula:ref("formula"),type:i("type")}),
    action("effect.resolve"),action("turn.mark",{},null,i("combat")),done(true)
  ]},
  {id:"combat.flourish",on:"attack.beforeDamage",steps:[
    guard(valid(eq(i("hits"),1),calc("or",i("master"),positive(i("remaining"))))),
    action("choice.pick",{options:["defensive","mobile","slashing"]},"style"),
    guard(calc("includes",["defensive","mobile","slashing"],choice)),
    action("choice.pick",{options:["free","inspiration"]},"die",alternative),
    guard(calc("or",calc("not",alternative),calc("includes",["free","inspiration"],ref("die")))),
    set("free",valid(i("master"),calc("or",calc("not",alternative),flourish))),
    action("turn.valid",{},"current"),guard(ref("current")),
    action("resource.reserve",{amount:1},"paid",calc("not",ref("free"))),
    guard(calc("or",ref("free"),ref("paid"))),
    done({style:choice,formula:pick(ref("free"),"1d6",i("formula")),paid:calc("not",ref("free"))})
  ]},
  {id:"combat.flourish.result",on:"damage.rolled",steps:[
    action("turn.mark"),
    action("defence.raise",{amount},null,branch("defensive")),
    action("movement.push",{feet:calc("add",5,amount),optional:true},null,branch("mobile")),
    action("damage.secondary",{amount,type:i("type")},null,valid(branch("slashing"),positive(amount)))
  ]}
];
export const plans=compile(rules);
