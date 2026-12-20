import {compile,ref,calc} from "./core.mjs";

const input=k=>ref("input."+k);
const not=x=>calc("not",x);
const guard=(test,otherwise=false)=>({op:"guard",args:{test,otherwise}});
const end=value=>({op:"return",args:{value}});
const place=(as,feet)=>({op:"position.free",args:{feet},as});

// The host serializes the second phase on the owner and rolls back any
// outstanding receipts if a step fails or is interrupted.
function companion(id,{feet,action,initiative,dismissAtZero,label}){
  return [
    {id:id+".preview",on:"summon.request",steps:[
      place("available",feet),guard(ref("available"),"range"),
      {op:"choice.confirm",when:not(input("gm")),args:{subject:"summon"},as:"confirmed"},
      end(calc("or",input("gm"),ref("confirmed")))
    ]},
    {id:id+".place",on:"summon.authorized",steps:[
      guard(input("valid")),
      place("position",feet),guard(ref("position"),"occupied"),
      {op:"turn.available",args:{action},as:"ready",when:input("combat")},
      guard(calc("or",not(input("combat")),ref("ready")),"turn"),
      {op:"summon.snapshot",args:{scope:"source"}},
      {op:"resource.reserve",args:{kind:"item",amount:1},as:"paid"},
      guard(ref("paid"),"empty"),
      {op:"turn.consume",args:{action},when:input("combat")},
      {op:"summon.create",args:{initiative,dismissAtZero,label}},
      {op:"source.valid",as:"valid"},
      place("current",feet),
      guard(calc("and",ref("valid"),ref("current")),"rollback"),
      {op:"summon.spawn",args:{position:ref("current")},as:"placed"},
      guard(ref("placed"),"rollback"),
      {op:"resource.commit",args:{kind:"item"}},
      {op:"summon.dismissPrevious",args:{scope:"source"}},
      {op:"aura.refresh",args:{recipient:"summon"}},
      end(true)
    ]}
  ];
}
export const rules=companion("summon.fey-spirit",{feet:30,action:"bonus",initiative:"follows",
  dismissAtZero:false,label:"Spirito Elementale Fatato"});
export const summonPlans=compile(rules);
