import {compile,calc,ref} from "./core.mjs";

const i=key=>ref("input."+key);
const at=(n,yes,no)=>calc("if",calc("gte",i("level"),n),yes,no);
const plan=(id,value)=>({id:"scaling."+id,on:"feature.scale",steps:[{op:"return",args:{value}}]});
export const rules=[
  plan("superiority",{faces:calc("if",i("adept"),6,at(18,12,at(10,10,8))),
    maximum:calc("add",4,at(7,1,0),at(15,1,0))}),
  plan("spellfire",{spellfire:at(6,"1d4+H+L","1d4+H"),flare:at(6,"1d8","1d4")}),
  {id:"scaling.stock",on:"sheet.prepare",steps:[
    {op:"guard",args:{test:calc("and",i("maximum"),i("recovery"))}},
    {op:"return",args:{value:{maximum:i("maximum"),period:i("recovery"),mode:"recoverAll",spent:false}}}
  ]}
];
export const plans=compile(rules);
// Improvements share the progression of the owning action. The sheet does
// not need to contain a second passive copy to apply the level threshold.
export function scalingLinks(d){
 const ids=[];
 if(d.stock)ids.push("scaling.stock");
 if(d.event==="superiority"||d.recipe?.includes("menu maneuver"))ids.push("scaling.superiority");
 if(d.event==="spellfire"||/\b(spellfire|flare)\b/.test(d.recipe??""))ids.push("scaling.spellfire");
 return ids;
}
