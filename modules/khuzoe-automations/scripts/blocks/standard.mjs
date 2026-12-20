import {compile,ref,calc} from "./core.mjs";
import {registerStandard} from "./standard-data.mjs";
import {registerFormulas} from "./formula-data.mjs";

const input=k=>ref("input."+k);
const put=(as,value)=>({op:"set",as,args:{value}});
const guard=test=>({op:"guard",args:{test}});
const step=(op,args,when)=>({op,args,...(when===undefined?{}:{when})});
const pick= (options,prompt,otherwise=null)=>[
  {op:"choice.pick",as:"choice",args:{options,prompt,preferred:otherwise}},
  guard(calc("includes",options,ref("choice")))
];
const effect=(spec,when)=>step("effect.apply",spec,when);
const level=ref("rank");
const scale=(base,...thresholds)=>thresholds.reduce((value,[at,n])=>calc("if",calc("gte",level,at),n,value),base);
const rank=key=>({op:"class.level",args:{key},as:"rank"});
const temp=(bonus,when)=>step("roll.health",{bonus,type:"temphp",number:0},when);
const heal=(number,faces,bonus)=>step("roll.health",{number,faces,bonus,type:"healing"});
const cleanse=(statuses,all=true)=>step("condition.clear",{statuses,all});
const energy=["acid","cold","fire","lightning","thunder"];
const abilities=["str","dex","con","int","wis","cha"];
const individual=new Set(["lesser","poison","powerHeal","dispel","surge"]);
const operations={
  lesser:[cleanse(["blinded","deafened","paralyzed","poisoned"],false)],
  poison:[cleanse(["poisoned"]),effect({seconds:3600,changes:[["trait","dr","poison"]]})],
  powerHeal:[guard(calc("gt",calc("coalesce",input("maximum"),0),0)),heal(0,0,input("maximum")),
    cleanse(["charmed","frightened","paralyzed","stunned"])],
  dispel:[step("effect.dispel",{level:input("level"),check:"spellcasting",baseDC:10})],
  secondWind:[rank("fighter"),heal(1,10,level)],
  wholeness:[rank("monk"),heal(0,0,calc("mul",3,level))],
  samurai:[rank("fighter"),temp(scale(5,[10,10],[15,15])),
    effect({seconds:6,changes:[["weaponAdvantage"]],expiry:["turnEnd"]})],
  mantle:[rank("bard"),temp(scale(5,[5,8],[10,11],[14,14]))],
  surge:[step("turn.restore",{resource:"action"}),effect({seconds:6,expiry:["turnEnd"],changes:[]})],
  burst:[rank("monk"),heal(1,scale(4,[5,6],[11,8],[17,10]),input("proficiency"))],
  element:[...pick(energy,"Tipo di energia da assorbire",input("element")),
    effect({id:"absorb-elements-hit",seconds:12,changes:[],elementHit:ref("choice"),expiry:["turnEnd"]}),
    effect({seconds:6,changes:[["trait","dr",ref("choice")]],expiry:["turnStartSource"]})],
  focus:[...pick(abilities,"Caratteristica da potenziare"),
    effect({seconds:3600,changes:[["checkAdvantage",ref("choice")]],concentration:true}),
    step("roll.health",{type:"temphp",number:2,faces:6,bonus:0},calc("eq",ref("choice"),"con"))]
};
const operationIds=new Map();
export const standardId=({id,type,edition,operation})=>operation?operationIds.get(operation):["standard",type,edition,id].join(".");
function formulaSteps(spec,id){
  const count=spec.base===0?calc("add",spec.number,...[5,11,17].map(n=>calc("if",calc("gte",input("casterLevel"),n),1,0))):
    calc("add",spec.number,calc("mul",ref("up"),spec.growth??0));
  const bonus=calc("add",spec.bonus??0,calc("mul",ref("up"),spec.flatGrowth??0),spec.mod?input("abilityMod"):0);
  return [
    put("up",calc("min",9,calc("max",0,calc("sub",input("level"),spec.base)))),
    put("dice",count),put("bonus",bonus),
    step(spec.ability?"roll.saveDamage":"roll.health",{number:ref("dice"),faces:spec.faces??0,bonus:ref("bonus"),type:spec.damage,
      ...(spec.ability?{save:spec.ability,half:spec.half??false,dc:input("dc")}:{ }),
      ...(id==="cure-wounds"?{minimum:calc("if",calc("includes",input("talents"),243),3,null)}:{})})
  ];
}
function effectSteps(spec){
  const {choice,durations,group,potion,seconds,...rest}=spec;
  // Empty fields in old catalogs were implicit optional values.
  const values=Object.fromEntries(Object.entries(rest).filter(([,v])=>v!==undefined));
  const steps=choice?pick(choice,"Scegli l’effetto da applicare."):[];
  let duration=seconds;
  for(const [slot,n] of Object.entries(durations??{}))
    duration=calc("if",calc("gte",input("level"),Number(slot)),n,duration);
  steps.push(put("duration",duration));
  if(choice){
    if(choice.includes("blinded"))values.statuses=[ref("choice")];
    else values.changes=[...(rest.changes??[]),rest.curse?["curse",ref("choice")]:["trait","dr",ref("choice")]];
  }
  if(rest.curse)values.concentration=calc("lt",input("level"),5);
  steps.push(effect({...values,seconds:ref("duration")}));
  return steps;
}
export const rules=[];
function add(ids,spec,editions=[2014,2024],type="spell"){
  for(const id of ids.split(" "))for(const edition of editions){
    const operation=spec.operation;
    const key=standardId({id,type,edition});
    if(operation)operationIds.set(operation,key);
    const perTarget=individual.has(operation);
    const steps=spec.aid?[
      put("increase",calc("mul",5,calc("max",1,calc("sub",input("level"),1)))),
      step("targets.advise",{suggested:3}),
      step("hp.raiseMaximum",{amount:ref("increase"),seconds:28800,raiseCurrent:true,stack:false})
    ]:operation?operations[operation]:spec.formula?formulaSteps(spec.formula,id):effectSteps(spec);
    const select=spec.group??"targets";
    const source={selection:select,ifEmpty:spec.potion?"self":"none",distinct:true};
    rules.push({id:key,on:perTarget?"target.finish":"cast.finish",steps:[
      put("recipients",source),...steps.map(s=>["effect.apply","roll.health","roll.saveDamage","condition.clear","effect.dispel","turn.restore","hp.raiseMaximum","targets.advise"].includes(s.op)?
        {...s,args:{...s.args,recipients:ref("recipients")}}:s)
    ]});
  }
}
registerStandard(add);
registerFormulas(add);
// Compile on first use in the game. Reading a sheet does not execute or compile the full catalog.
const index=new Map(rules.map(r=>[r.id,r]));
const cache=new Map();
export function standardPlan(rule) {
  const id=standardId(rule);
  if(!index.has(id))throw Error("Regola standard assente · "+id);
  if(!cache.has(id))cache.set(id,compile([index.get(id)]));
  return cache.get(id);
}
