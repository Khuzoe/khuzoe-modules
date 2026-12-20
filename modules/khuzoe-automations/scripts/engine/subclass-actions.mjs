import {values,mod,dc,completeCost} from "./class-model.mjs";
import {numbers,ability} from "./subclass-model.mjs";
import {tagged} from "./subclass-effects.mjs";
import {recipePorts} from "./subclass-ports.mjs";
import {preparationPorts} from "./subclass-menus.mjs";
import {recipients} from "./dispatch.mjs";
import {selectedTokens} from "./selection.mjs";
import {plans} from "../blocks/recipes.mjs";

export const runSubclass=(raw,create)=>runFeatureProgram(raw,create,raw.rule.sub);
export async function runFeatureProgram(raw,create,d,adapter){
 if(!d.recipe)return;
 const a=raw.owner,targets=recipients(raw.targets),explicit=values(raw.instance.targets).length>0;
 const selected=explicit?[]:recipients(selectedTokens(raw.instance));
 const i={...raw,create,spec:d,stats:numbers(a,d),targets:selected.length?selected:targets,
   explicit:explicit||!!selected.length,errors:[],activities:[],dc:dc(a,ability(d)),abilityMod:mod(a,ability(d)),symbiotic:!!tagged(a,"symbiotic")};
 if(!i.targets.length)return;
 const input={stats:i.stats,explicit:i.explicit,selfLabel:"Applica a "+a.name,prepaid:completeCost(raw.instance.activity),
   level:Number(i.level)||0,...adapter?.context(i)};
 const ports=recipePorts(i);
 Object.assign(ports,preparationPorts(i),adapter?.ports(i));
 await plans.run("recipe.use."+(d.row?"talent."+d.row:"subclass."+d.n),input,ports);
 if(i.committed)return {count:i.committed,errors:i.errors};
}
