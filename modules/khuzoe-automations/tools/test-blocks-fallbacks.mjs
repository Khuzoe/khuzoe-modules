import assert from "node:assert/strict";
import {compose,exportRules} from "../scripts/blocks/index.mjs";
const a="policy.fallback-sheet",b="policy.inspiration-die";
const engine=compose(JSON.parse(JSON.stringify(exportRules([a,b]))));
const run=(id,facts)=>engine.evaluate(a,{id,...facts});
assert.equal(run("recklessattack",{edition:"2024"}),null);
assert.deepEqual(run("recklessattack",{edition:"2014"}),{kind:"sheet",changes:[],button:"special",personal:true});
assert.equal(run("patientdefense",{original:false}),null);
assert.deepEqual(run("patientdefense",{original:true}),{button:"bonus",personal:true});
for(const sidekick of [0,19,20])for(const fighter of [0,1]){
 const classes={"warrior-sidekick":sidekick,fighter};
 const result=run("secondwind",{classes,original:true});
 if(!sidekick||fighter)assert.equal(result,null);
 else assert.deepEqual(result.uses,[sidekick===20?"2":"1",[["sr","recoverAll",""]],true]);
}
assert.deepEqual(engine.evaluate(b,{formula:"1d12"}),{formula:"1d12"});
assert.deepEqual(engine.evaluate(b,{}),{count:1,sides:6});
console.log("Azioni senza profilo di classe e dado originale dell’ispirazione OK");
