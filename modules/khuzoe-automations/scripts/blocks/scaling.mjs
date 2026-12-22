import {compile,calc,ref} from "./core.mjs";

const i=key=>ref("input."+key);
const at=(n,yes,no)=>calc("if",calc("gte",i("level"),n),yes,no);
const plan=(id,value)=>({id:"scaling."+id,on:id==="minimums"?"feature.minimums":"feature.scale",steps:[{op:"return",args:{value}}]});
const row=i("row"),is=n=>calc("eq",row,n);
const which=(value,cases,other)=>Object.entries(cases).reduceRight(
  (next,[key,result])=>calc("if",calc("eq",value,key),result,next),other);
const defaultAbility=which(i("class"),{
  fighter:calc("if",calc("includes",[563,565],row),"str","int"),
  rogue:calc("if",is(1242),"int","dex"),
  barbarian:"con",wizard:"int",artificer:"int",monk:"wis",ranger:"wis",cleric:"wis",druid:"wis"
},"cha");
const resources={B:"@prof","2B":"2*@prof",I:"max(1,@abilities.int.mod)",
  superiority:"4+min(2,floor((@classes.fighter.levels+1)/8))",ward:"max(1,2*@classes.wizard.levels+@abilities.int.mod)"};
// Shared identifiers may also belong to a base class. These rows need a
// class check only when the sheet has not already recorded their source.
export const classChecks=new Map([[9,["rogue","ranger"]]]);
export const rules=[
  {id:"scaling.matches",on:"feature.match",steps:[{op:"return",args:{value:calc("not",calc("and",is(9),
    calc("includes",i("classes"),"rogue"),calc("not",calc("includes",i("classes"),"ranger"))))}}]},
  {id:"scaling.profile",on:"feature.profile",steps:[{op:"return",args:{value:{
    ability:calc("coalesce",i("stat"),defaultAbility),activation:calc("if",is(109),"bonus",calc("if",is(221),"action","special"))
  }}}]},
  plan("minimums",{maxH:calc("max",1,i("cha")),maxW:calc("max",1,i("wis")),maxI:calc("max",1,i("int"))}),
  plan("superiority",{faces:calc("if",i("adept"),6,at(18,12,at(10,10,8))),
    maximum:calc("add",4,at(7,1,0),at(15,1,0))}),
  plan("spellfire",{spellfire:at(6,"1d4+H+L","1d4+H"),flare:at(6,"1d8","1d4")}),
  {id:"scaling.stock",on:"sheet.prepare",steps:[
    {op:"guard",args:{test:calc("and",i("maximum"),i("recovery"))}},
    {op:"return",args:{value:{maximum:which(i("maximum"),resources,i("maximum")),period:i("recovery"),mode:"recoverAll",spent:false}}}
  ]}
];
export const plans=compile(rules);
// Improvements share the progression of the owning action. The sheet does
// not need to contain a second passive copy to apply the level threshold.
export function scalingLinks(d){
 const ids=[];
 if(classChecks.has(d.n))ids.push("scaling.matches");
 if(d.recipe)ids.push("scaling.profile","scaling.minimums");
 if(d.stock)ids.push("scaling.stock");
 if(d.event==="superiority"||d.recipe?.includes("menu maneuver"))ids.push("scaling.superiority");
 if(d.event==="spellfire"||/\b(spellfire|flare)\b/.test(d.recipe??""))ids.push("scaling.spellfire");
 return ids;
}
