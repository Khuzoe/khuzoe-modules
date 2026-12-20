import {compile,ref,calc} from "./core.mjs";

const i=key=>ref("input."+key);
const action=(op,args={},as,when)=>({op,args,...(as?{as}:{}),...(when?{when}:{})});
const guard=test=>action("guard",{test});
const set=(key,value)=>action("set",{value},key);
const result=(value,when)=>action("return",{value},null,when);
const pick=(when,a,b)=>calc("if",when,a,b);
const heal=calc("eq",i("mode"),"heal"),remaining=i("remaining");
const maximum=calc("max",1,calc("min",remaining,i("missing")));
const amount=calc("min",remaining,calc("max",1,calc("floor",ref("selected"))));
const condition=pick(calc("eq",i("mode"),"poison"),"poisoned","diseased");
export const rules=[
  {id:"resource.distribute",on:"cost.select",steps:[
    guard(calc("includes",["heal","poison","disease"],i("mode"))),
    set("needed",pick(heal,1,5)),set("enough",calc("gte",remaining,ref("needed"))),
    action("notice.shortfall",{minimum:ref("needed"),remaining},null,calc("not",ref("enough"))),
    guard(ref("enough")),
    action("number.request",{minimum:1,maximum:remaining,suggested:maximum},"selected",heal),
    guard(calc("or",calc("not",heal),calc("ne",ref("selected"),null))),
    result({mode:"heal",amount},heal),
    action("condition.choose",{condition},"effect"),
    guard(ref("effect")),
    result({mode:i("mode"),amount:ref("needed"),effect:ref("effect")})
  ]},
  {id:"resource.resolve",on:"cost.reserved",steps:[
    guard(calc("gt",i("amount"),0)),
    action("activity.use",{amount:i("amount"),targets:["target"],consume:false},"applied",heal),
    result(ref("applied"),heal),
    action("effect.remove",{condition,selected:true}),
    action("effect.present",{selected:true},"remains"),
    result(calc("not",ref("remains")))
  ]},
  {id:"resource.scale",on:"cost.scale",steps:[
    set("extra",calc("max",0,calc("sub",i("level"),i("baseLevel")))),
    result(calc("add",i("base"),calc("mul",i("perLevel"),ref("extra"))))
  ]},
  {id:"resource.element",on:"damage.bonus",steps:[
    action("choice.pick",{options:i("types")},"selected"),
    set("type",calc("coalesce",ref("selected"),i("types.0"))),
    guard(calc("includes",i("types"),ref("type"))),
    action("damage.addDice",{formula:i("formula"),type:ref("type")})
  ]}
];
export const plans=compile(rules);
