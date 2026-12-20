import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules,standardId} from "../scripts/blocks/standard.mjs";
import {registerStandard} from "../scripts/blocks/standard-data.mjs";
import {registerFormulas,prepareFormula} from "../scripts/engine/formulas.mjs";
const catalog=compile(JSON.parse(JSON.stringify(rules)));
let formulas=0;
const seen=new Set();
function check(ids,spec,editions=[2014,2024],type="spell"){
 for(const name of ids.split(" "))for(const edition of editions){
   const id=standardId({id:name,type,edition});
   assert(!seen.has(id),id);seen.add(id);
   for(const rank of [1,5,11,17,20]){
     const input={level:Math.max(spec.formula?.base??0,Math.min(rank,9)),casterLevel:rank,abilityMod:rank===1?-1:3,
       proficiency:3,maximum:36,talents:[243],element:"fire",dc:15};
     const history=[];
     const adapters=Object.fromEntries(catalog.describe(id).ports.map(p=>[p,args=>{
       history.push({p,args});
       if(p==="choice.pick")return args.options[0];
       if(p==="class.level")return rank;
     }]));
     catalog.runSync(id,input,adapters);
     assert(history.length>0,id);
     for(const {args} of history){
       if(!args.recipients)continue;
       assert.equal(args.recipients.selection,spec.group??"targets",id);
       assert.equal(args.recipients.ifEmpty,spec.potion?"self":"none",id);
     }
     if(spec.formula){
       const [{args,p}]=history;
       const {number,faces,bonus}=args;
       const expected=prepareFormula(spec.formula,input);
       const actual=number?number+"d"+faces+(bonus?((bonus>0?"+":"")+bonus):""):String(bonus);
       assert.equal(actual,expected,id);
       assert.equal(p,spec.formula.ability?"roll.saveDamage":"roll.health");
       assert.equal(args.type,spec.formula.damage);
       if(name==="cure-wounds")assert.equal(args.minimum,3);
       formulas++;
     }else if(spec.aid)assert.equal(history.at(-1).args.amount,Math.max(1,input.level-1)*5);
     else if(!spec.operation){
       const {p,args}=history.at(-1);
       assert.equal(p,"effect.apply",id);
       assert.equal(args.seconds,Object.entries(spec.durations??{}).reduce((s,[at,v])=>input.level>=Number(at)?v:s,spec.seconds),id);
     }
     if(catalog.describe(id).ports.includes("choice.pick")){
       history.length=0;
       catalog.runSync(id,input,{...adapters,"choice.pick":()=>null});
       assert.equal(history.length,0,id);
     }
   }
 }
}
registerStandard(check);registerFormulas(check);
assert.equal(seen.size,rules.length);
assert.equal(seen.size,253);
console.log("Blocks ·",seen.size,"regole, 5 livelli, confronti formule",formulas);
