import assert from "node:assert/strict";
import {readdirSync,readFileSync} from "node:fs";
import {confirmedTraits,featureSet,registerTraits} from "../scripts/engine/traits.mjs";
import {resolveAction,healingFormula} from "../scripts/engine/book.mjs";
import {bindingRoute} from "../scripts/blocks/manual.mjs";
import {manifest,compose,exportRules,inventory} from "../scripts/blocks/index.mjs";
import {profiles} from "../scripts/blocks/profiles.mjs";
import {standards} from "../scripts/engine/standard.mjs";

const tables=["catalog","generated","class-library","spell-library","subclass-data","talent-data","zone-rules"];
const dir=new URL("../scripts/blocks/",import.meta.url);
const files=readdirSync(dir).filter(x=>x.endsWith(".mjs"));
for(const name of [...files,...tables.map(t=>"../engine/"+t+".mjs")]){
 const code=readFileSync(new URL(name,dir),"utf8").replace(/^\s*\/\/[^\n]*/gm,"");
 assert.doesNotMatch(code,/\b(?:game|canvas|foundry|globalThis|document|window|ui|Hooks)\.(?:user|settings|actors|scene|tokens|utils|applications|game|get|querySelector|on|once|notifications|socket)\b|\bfromUuid(?:Sync)?\s*\(|\beval\s*\(|\bnew\s+Function\b|\bimport\s*\(/,name);
 for(const [,dep] of code.matchAll(/^\s*(?:import|export)\s*(?:[^;"']*?\bfrom\s*)?["']([^"']+)["']/gm)){
   assert(files.some(f=>"./"+f===dep)||tables.some(t=>"../engine/"+t+".mjs"===dep),name+" importa "+dep);
 }
}
assert.deepEqual(standards(),profiles().map(({source,...p})=>p));
const names=new Set(manifest.rules.map(r=>r.id));
for(const {id,steps} of manifest.rules)for(const {op,args} of steps){
 if(op==="program.run")assert(Object.keys(args).every(k=>["input","program"].includes(k)),id);
 if(typeof args?.program==="string")assert(names.has(args.program),id);
}
for(const {id,entry,setup} of inventory().branches)for(const k of [id,entry,setup])assert(names.has(k),k);
const actor={uuid:"A",items:[{type:"feat",system:{identifier:"dark-ones-blessing",source:{rules:"2014"}}}]};
registerTraits(()=>true);
assert(featureSet(actor).has("dark-ones-blessing"));
await confirmedTraits({actor:{uuid:"B"}},{workflow:{actor,item:{type:"weapon"}},damageItem:{oldHP:10,newHP:4,hpDamage:6}});
assert.equal(bindingRoute(["damage","2d10","force"],true),null);
assert.equal(bindingRoute(["condition","prone"],true),"condition");
assert.equal(healingFormula(["healSpell",2,8,1],3,-1),"6d8-1");
const targets=["A","B","C"].map(uuid=>({actor:{uuid}})),hits=[];
let rolled=0;
assert.deepEqual(await resolveAction(["damage","2d10","force"],{targets,save:["save","dex",14],success:"half"},{
 roll:()=>{rolled++;return 17;},save:({actor})=>actor.uuid==="C"?null:{success:actor.uuid==="B"},
 apply:(a,n)=>hits.push([a.uuid,n]),error:e=>{throw e;}
}),["risolto","risolto","annullato"]);
assert.equal(rolled,1);
assert.deepEqual(hits,[["A",17],["B",8]]);
const use=compose(exportRules(["class.config.strike","policy.class-use"]));
const selected=[];
await use.run("class.config.strike",{id:"elemental-fury",rank:14,features:[]},{
 "choice.pick":({options})=>options.includes("use")?"use":options[0],
 "choice.store":()=>assert.fail(),"hp.temporary":()=>assert.fail(),"damage.roll":x=>selected.push(x)
});
assert.deepEqual(selected,[{type:"cold",count:2,sides:8}]);
const profile={selectPool:"ki",action:"check",upfront:true,spend:"ki",amount:2};
let debits=0;
for(const ok of [false,true]){
 const result=await use.run("policy.class-use",{profile},{"pool.select":()=>ok,"pool.spend":({amount})=>!!(debits+=amount)});
 assert.equal(result,ok?"check":null);
}
assert.equal(debits,2);
console.log("Confini del motore, profili, attacchi sintetici e ricette OK",files.length);
