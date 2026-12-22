import assert from "node:assert/strict";
import {compose,exportRules} from "../scripts/blocks/index.mjs";
const fire="legacy.rune.invokeFire",rest="progress.charge",selection="progress.spellSources";
const engine=compose(JSON.parse(JSON.stringify(exportRules([fire,rest,selection]))));
for(const [period,long,spent,next] of [["sr",false,1,0],["lr",false,2,null],["lr",true,2,0],["sr",true,0,null]]){
 assert.equal(engine.evaluate(rest,{period,long,spent}),next);
}
const options={expanded:["a"],chosen:["b"],defaults:["c"],until:28800,now:28800};
assert.deepEqual(engine.evaluate(selection,{...options,kind:"markSlot"}),{names:["a"],columns:["spells","expanded"],expired:false});
assert.deepEqual(engine.evaluate(selection,{...options,kind:"playCard"}),{names:["b"],columns:[],expired:true});
assert.equal(engine.evaluate(selection,{...options,kind:"playCard",now:28799}).expired,false);
assert.equal(engine.evaluate(selection,{...options,kind:"playCard",until:null}).expired,false);
assert.deepEqual(engine.evaluate(selection,{...options,kind:"freecast",chosen:null}).names,["c"]);
const facts={weapon:true,unarmed:false,hit:true,uses:1};
for(const [halt,apply] of [["none",true],["unarmed",false],["choice.confirm",false],["target.choose",false],["resource.reserve",false],
 ["damage.addDice",false],["cancel-save",false],["pass-save",false],["immune",false]]){
 const events=[];
 const ports=Object.fromEntries(engine.describe(fire).ports.map(key=>[key,async args=>{
   events.push(key);
   if(key==="save.roll"){assert.equal(args.ability,"str");return halt==="cancel-save"?null:{failed:halt!=="pass-save"};}
   if(key==="trait.immune")return halt==="immune";
   if(key==="effect.apply")assert.deepEqual(args.policy.statuses,["restrained"]);
   if(key==="damage.addDice")assert.deepEqual(args,{formula:"2d6",type:"fire"});
   return halt!==key;
 }]));
 await engine.run(fire,{...facts,unarmed:halt==="unarmed"},ports);
 assert.equal(events.includes("effect.apply"),apply,halt);
 assert.equal(events.includes("resource.refund"),halt==="damage.addDice",halt);
 if(halt==="none")assert.deepEqual(events,["choice.confirm","target.choose","resource.reserve","damage.addDice","save.roll","trait.immune","effect.apply"]);
 if(halt==="unarmed")assert.equal(events.length,0);
 if(["choice.confirm","target.choose","resource.reserve"].includes(halt))assert.equal(events.at(-1),halt);
}
console.log("Fire Rune, TS e rimborsi, riposi e selezione delle magie OK");
