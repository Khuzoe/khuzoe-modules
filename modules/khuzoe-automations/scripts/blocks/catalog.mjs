import {pilotRules} from "../engine/catalog.mjs";
import {calc,ref} from "./core.mjs";

// A catalog step keeps its recipient policy, condition and payment separate.
// Each selected target gets a fresh invocation. Costs wrap only the last
// operation, after the condition has been checked.
export function catalogAction(step){
  const name=({chooseLayOnHands:"resource.chooseDistribution",healOrCleanse:"resource.applyDistribution",
    spendReaction:"reaction.spend",condition:"status.apply",confirmedCondition:"status.confirm",
    temporaryFromDamage:"hp.temporaryFromDamage",raiseMaximum:"hp.increase",effect:"effect.attach",
    endConcentration:"concentration.end",adviseTargets:"target.advise",changeDamageDie:"damage.replaceDie",
    chooseBonusDamage:"damage.chooseBonus",push:"movement.push"})[step.action]??"action."+step.action;
  return {op:name,args:{params:step.params??{},cost:step.cost??null},as:"outcome"};
}
export function catalogTarget(id,step){
  return {id,on:"catalog.target",steps:[
    ...(step.when?[
      {op:"condition.test",as:"matches",args:{predicate:step.when}},
      {op:"guard",args:{test:ref("matches")}}
    ]:[]),
    catalogAction(step),
    {op:"return",args:{value:ref("outcome")}}
  ]};
}
export function catalogPhase(rule,event){
  const id=["catalog",rule.type,rule.rules,rule.identifier,event].join(".");
  const children=rule.events[event].map((step,i)=>catalogTarget(id+".target"+i,step));
  const steps=rule.events[event].flatMap((step,i)=>[
    {op:"target.each",as:"result"+i,args:{program:children[i].id,selection:step.targets??"cast",
      isolate:!!step.isolate,limit:step.limit??null,suggested:step.suggested??null,allowInternal:!!rule.allowInternal}},
    {op:"guard",args:{test:calc("ne",ref("result"+i),"cancel"),otherwise:"cancel"}}
  ]);
  return [{id,on:"catalog."+event,steps},...children];
}
export const rules=pilotRules.flatMap(rule=>Object.keys(rule.events).flatMap(event=>catalogPhase(rule,event)));
