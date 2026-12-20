import {compile} from "./core.mjs";
import {lookup} from "../engine/generated.mjs";
import {talentData} from "../engine/talent-data.mjs";

// These plans describe transferable sheet bonuses. They never increase the
// source score directly or decide whether an imported effect is redundant.
const transfers=new Set([18,30,37,40,42,50]);
const profiles=new Map();
export const rules=[];
export const links={
 // Portent already checks the feature list when rolling a fresh pool.
 "subclass.337":["recipe.subclass.338.1"],
 "subclass.1049":["recipe.subclass.1050.1"]
};
for(const d of talentData){
  if(!transfers.has(d.row))continue;
  const source=lookup([d.edition,"feat",d.id.replace(/[^a-z0-9]/g,"")].join(":"));
  if(!source||source.kind!=="sheet")throw Error("Profilo di scheda mancante · "+d.id);
  const id="sheet.talent."+d.row;
  const steps=source.changes.map(([stat,a,b])=>({
    op:"sheet.bonus",args:{stat,subject:b===undefined?null:a,amount:b??a}
  }));
  const select=source.select??d.select;
  if(select)steps.push({op:"sheet.abilityChoice",args:{from:[...select.from],save:select.save,limit:select.limit}});
  rules.push({id,on:"sheet.prepare",steps});
  profiles.set(d.row,{id,source});
  links["talent."+d.row]=[id];
}
export const plans=compile(rules);
export function talentProfile(row,base){
  const profile=profiles.get(row);
  return profile&&base===profile.source?profile.id:null;
}
