import assert from "node:assert/strict";
import {grants,plans} from "../scripts/blocks/grants.mjs";
import {grantPassives} from "../scripts/engine/grants.mjs";
import {plans as progress} from "../scripts/blocks/progression.mjs";
import {plans as actions} from "../scripts/blocks/encounters.mjs";

const actor={system:{attributes:{prof:3,movement:{units:"m",walk:9},senses:{units:"ft",ranges:{darkvision:0}},ac:{calc:"default"},init:{},hp:{max:7}},
  skills:{prc:{value:0}},tools:{},traits:{dr:{value:new Set(),bypasses:new Set()}},abilities:{dex:{value:16},cha:{value:14}}}};
const {attributes:s,traits,skills}=actor.system;
grantPassives(actor,new Set(["expert:prc","initiative:H","dark:60","umbra","speed:10","climb","physical","draconic","paired"]),
  {bare:true,level:5,weapons:2});
assert.equal(s.hp.max,12);
assert.equal(s.ac.calc,"draconic");
assert.equal(s.ac.bonus,"1");
assert.equal(s.init.bonus,"2");
assert.equal(s.movement.walk,12);
assert.equal(s.movement.climb,12);
assert.equal(s.senses.ranges.darkvision,90);
assert.equal(skills.prc.value,2);
assert(traits.dr.value.has("slashing")&&traits.dr.bypasses.has("mgc"));
for(const id of grants.values()){
 const {inputs,ports}=plans.describe(id);
 const args=Object.fromEntries(inputs.map(k=>[k.slice(6),k==="input.armorMode"?"default":3]));
 plans.runSync(id,args,Object.fromEntries(ports.map(k=>[k,()=>{}])));
}
for(const [hp,expected] of [[0,0],[1,8],[10,8],[11,0]]){
 let result=0;
 await progress.run("progress.survivor",{hp,maximum:20,con:3},{"hp.restore":({amount})=>{result=amount;}});
 assert.equal(result,expected);
}
for(const [n,pool] of [[108,"combatsuperiority"],[599,"fightingspirit"],[558,"arcaneshot"]]){
 let recovered=0;
 for(const [count,remaining] of [[0,null],[2,0],[1,2],[1,0]])await progress.run("progress.recover."+pool,{},{
   "resource.inspect":arg=>{assert.equal(arg.pool,pool);return {count,remaining};},
   "resource.restore":({amount})=>{recovered+=amount;}
 });
 assert.equal(recovered,1,n);
}
for(const [kind,count] of [["energy",2],["purifying",3],["psychic",3],["crush",1]]){
 for(let stop=0;stop<=count;stop++){
   let rolled=0,paid=0,after=0;
   const result=await actions.run("sequence."+kind,{combat:true},{
     "attack.choose":({index})=>index<stop,
     "attack.execute":()=>{rolled++;return true;},
     "turn.consume":()=>{paid++;},
     "attack.after":()=>{after++;}
   });
   assert.deepEqual([result,rolled,paid,after],[stop>0,stop,Number(stop>0),stop]);
 }
}
for(const skip of ["reaction.offer","target.valid","position.swap","event.open",null]){
 const id="reaction.interpose",history=[];
 const host=Object.fromEntries(actions.describe(id).ports.map(op=>[op,()=>{history.push(op);return op!==skip;}]));
 assert.equal(await actions.run(id,{visible:true,attack:true},host),!skip);
 assert.equal(history.includes("resource.commit"),!skip);
 if(skip)assert.equal(history.at(-1),skip);
}
console.log("Passivi, turni, multiattacco, reazione e ripristini OK");
