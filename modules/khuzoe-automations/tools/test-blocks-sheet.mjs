import assert from "node:assert/strict";
import {rules,links} from "../scripts/blocks/sheet.mjs";
import {compile} from "../scripts/blocks/core.mjs";
import {rules as recipes} from "../scripts/blocks/recipes.mjs";
import {menuChoices} from "../scripts/blocks/recipes-menus.mjs";
import {recipeFormula} from "../scripts/blocks/recipes-language.mjs";
import {lookup} from "../scripts/engine/generated.mjs";
import {talentData} from "../scripts/engine/talent-data.mjs";
import {talentPlan} from "../scripts/engine/talent-model.mjs";
import {subclassData} from "../scripts/engine/subclass-data.mjs";
import {subclassSheet} from "../scripts/engine/subclass-model.mjs";
import {additions,sheetPlan} from "../scripts/engine/sheet.mjs";

const plans=compile(JSON.parse(JSON.stringify(rules)));
const expected=new Map([
 [18,[["initiative",5]]],[30,[["ability","int",1]]],[37,[["walk",10]]],
 [40,[["passive","prc",5],["passive","inv",5]]],[42,[]],[50,[["perLevel",2]]]
]);
assert.equal(expected.size,rules.length);
for(const [row,changes] of expected){
 const d=talentData.find(t=>t.row===row);
 const base=lookup("2014:feat:"+d.id.replaceAll("-",""));
 const observed=[];
 let choice;
 plans.runSync(links["talent."+row][0],{},{
   "sheet.bonus":({stat,subject,amount})=>{observed.push(subject===null?[stat,amount]:[stat,subject,amount]);},
   "sheet.abilityChoice":spec=>{choice=spec;}
 });
 assert.deepEqual(observed,changes);
 assert.deepEqual(choice,base.select);
 const item={type:"feat",name:d.id,actor:{system:{}},system:{source:{rules:"2014"},identifier:d.id,type:{value:"feat"}}};
 const plan=sheetPlan(item);
 assert.deepEqual(plan.changes,changes);
 assert.deepEqual(plan.select,base.select);
 assert.deepEqual(talentPlan(item,d,{changes:[["initiative",3]]}).changes,[["initiative",3]]);
 const patch=additions(item);
 assert.equal(patch.effects?.[0].system.changes.length??0,changes.length);
 assert.equal(!!patch["flags.khuzoe-automations.sheet"].choice,[40,42].includes(row));
 assert.equal(additions({...item,effects:[{flags:{}}]}),undefined);
 assert.equal(additions({...item,flags:{"khuzoe-automations":{manualOnly:true}}}),undefined);
}
for(const n of [337,1049]){
 const [id]=links["subclass."+n];
 const steps=recipes.find(r=>r.id===id).steps;
 const test=steps.find(s=>s.op==="feature.has"&&s.args.any.includes(n));
 assert.ok(test&&steps.some(s=>s.op==="dice.roll"&&s.when?.$ref===test.as));
}
for(const n of [273,755]){
 const plan=subclassSheet({},subclassData.find(d=>d.n===n));
 assert.deepEqual(plan.uses,["1",[["sr","recoverAll",""]],false]);
 assert.equal(plan.button,undefined);
}
// These are level-based progressions, independent of an extra feature flag.
for(const [level,die] of [[9,8],[10,10],[18,12]]){
 const [first]=menuChoices("maneuver",null,{n:302},level);
 assert.equal(first.steps[0].at(-1),"1d"+die);
}
for(const [L,dice,temp] of [[5,"1d4","1d4+3"],[6,"1d8","1d4+3+6"]]){
 assert.equal(recipeFormula("flare",{stats:{L,H:3}}),dice);
 assert.equal(recipeFormula("spellfire",{stats:{L,H:3}}),temp);
}
console.log("Scheda · 6 talenti, protezione dei bonus preesistenti, Portento, riserve e progressioni per livello.");
