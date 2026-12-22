import assert from "node:assert/strict";
import {compile} from "../scripts/blocks/core.mjs";
import {rules} from "../scripts/blocks/motion.mjs";
import {directory} from "./blocks-coverage.mjs";
const exported=compile(JSON.parse(JSON.stringify({version:1,rules})));
const catalog=new Set(directory().rows.flatMap(r=>r.programs));
for(const {id} of rules){
  assert.ok(catalog.has(id),id);
  const get=(query,facts={})=>{
    for(const type of ["spell","feat","weapon"]){
      const result=exported.runSync(id,{type,query,manual:false,equipped:true,attuned:true,...facts});
      if(result!==null)return result;
    }
    return null;
  };
  const profile=get("profile");
  assert.ok(profile,id);
  if(profile.placement){
    assert.equal(get("move",{feet:5}),null);
    assert.equal(get("placement",{size:"med",length:3,unit:0.3,elevation:0}),true);
  }else{
    const request={feet:profile.limit,mobile:true,distance:15};
    assert.equal(get("move",request).amount,profile.limit);
    for(const feet of [-1,0,profile.limit+1])assert.equal(get("move",{...request,feet}),null);
  }
}
const test=(key,facts)=>exported.runSync("motion."+key,facts);
const blade={query:"move",type:"feat",feet:6,mobile:true};
for (const bad of [{feet:5},{feet:6.5},{feet:30},{mobile:false},{type:"spell"}])
  assert.equal(test("blade-flourish",{...blade,...bad}),null);
assert.equal(test("blade-flourish",blade).once,true);
const crush={query:"placement",type:"weapon",size:"med",unit:1,length:10,elevation:-10};
for(const fail of [{length:11},{elevation:-11},{size:"grg"}])assert.equal(test("psychic-crush",{...crush,...fail}),false);
assert.equal(test("psychic-crush",{...crush,manual:true}),null);
const sword={query:"move",type:"weapon",feet:10,distance:15,attuned:true,equipped:true};
for(const fail of [{distance:16},{attuned:false},{equipped:false},{distance:null}])assert.equal(test("lama-del-vento",{...sword,...fail}),null);
for(const [distance,amount] of [[3,0],[5,0],[9,4],[25,10]])
  assert.equal(test("lightning-lure",{query:"move",type:"spell",feet:10,distance}).amount,amount);
console.log("Movimenti autorizzati, portata e destinazioni OK",rules.length);
