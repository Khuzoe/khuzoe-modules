// node tools/test-wiki-binding-contracts.mjs "<wiki>/assets/js/shared/khuzoe-blocks"
// This only checks the portable contract with synthetic documents. It neither
// calls Astra nor claims to evaluate a live Foundry action.
import assert from "node:assert/strict";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {bindingCapabilities,validateBinding,SDK} from "../scripts/blocks/binding.mjs";

assert.ok(process.argv[2],"Indica la cartella khuzoe-blocks della wiki");
const wiki=file=>import(pathToFileURL(resolve(process.argv[2],file)));
const {makeRequest,checkPortable,previewFor,envelope}=await wiki("editor/astra-contract.mjs");
const {operation,catalog}=await wiki("index.mjs");
const web=await wiki("binding.mjs");
assert.equal(SDK,catalog.moduleVersion);
assert.deepEqual(bindingCapabilities,web.bindingCapabilities);
const request=makeRequest({mode:"create",instruction:"Confronta le firme dei due adattatori"});
const ref=$ref=>({$ref});
const defaults={
  id:"owned:bite",targets:ref("selected"),consumeResources:false,consumeUsage:false,spellSlot:false,value:2,
  previous:1,subject:"Primo",voluntary:true,penalty:-1,choices:["uno","due"],indices:[0,1],disadvantage:true,
  at:1,pool:"self",direction:"away",optional:true,range:60,toward:false,walls:false,allowEmpty:false,multiple:false,
  excludePrimary:true,skipDeadAndUnconscious:false,mode:"melee",spell:false,family:"k",threshold:2,hit:ref("input.hit"),
  formula:"2d6",label:"Esempio",bonus:1,count:2,sides:6,critical:false,number:2,faces:6,amount:2,recipient:"target",
  magic:false,multiplier:1,self:true,fast:true,target:"self",condition:"prone",status:"prone",seconds:6,
  expiry:["turnStart"],changes:[["ac",1]],suffix:"Bonus",concentration:false,recipients:{selection:"targets"},
  statuses:["prone"],prompt:"Confermi?",text:"Confermi?",options:["a","b"],labels:["A","B"],minimum:1,start:1,
  maximum:5,suggested:3,ability:"dex",dc:12,feet:20,wallsBlock:false,save:"dex",half:true,program:"child",input:{},
  serial:true,group:"targets",fallback:"self"
};
function example(op,keys) {
  const args=Object.fromEntries(keys.map(k=>[k,defaults[k]]));
  if ("type" in args) args.type=/^hp[.]|roll[.]health/.test(op)?"healing":"fire";
  if (op==="choice.key") args.options={a:"Prima",b:"Seconda"};
  if (op==="dice.choose") args.sides=[4,6,8];
  if (op==="condition.apply"&&"expiry" in args) args.expiry="turnStart";
  const parent={id:"main",on:"activity.use",steps:[{op,args}]};
  if(op==="activity.use"){
    if("consume" in args)args.consume="targets" in args?false:{resources:false,action:false,spellSlot:false};
    if("targets" in args)parent.steps.unshift({op:"target.identifiers",args:{},as:"selected"});
    parent.steps.unshift({op:"activity.select",args:{id:defaults.id}});
  }
  // Compensation is an engine edge. Never put a refund in the user-authored sequence.
  if(op==="resource.refund"||op==="flow.commit"){
    parent.steps=[
      {op:"resource.pay",args:{pool:"self",amount:1},as:"paid",rollback:"resource.refund"},
      {op:"guard",args:{test:ref("paid")}},
      {op:"flow.commit",args:{},as:"done",commit:true},
      {op:"guard",args:{test:ref("done")}}
    ];
  }
  const rules=[parent];
  if(args.program)rules.push({id:"child",on:"use",steps:[{op:"return",args:{value:1}}]});
  return rules;
}
let tested=0;
const signatures=Object.entries(bindingCapabilities.signatures);
for(const [op,variants] of signatures){
  const known=new Set(operation(op).variants.map(v=>[...v.fields].sort().join(" ")));
  for(const fields of variants){
    const keys=fields.split(" ").filter(Boolean);
    assert.ok(known.delete(keys.sort().join(" ")),op+" · firma assente o duplicata · "+fields);
    const rules=example(op,keys);
    const answer={status:"proposal",title:"Prova",summary:"Verifica",notes:[],rules,trial:null};
    const value={version:1,sdk:SDK,entry:"main",activity:"test",manifest:{version:1,rules}};
    const activities={test:{type:["counter.streak","attack.roll"].includes(op)?"attack":"utility"}};
    checkPortable(answer,request);
    previewFor(envelope(answer),request);
    for (const validate of [web.validateBinding,validateBinding])validate(value,activities,{item:{type:"feat"}});
    tested++;
  }
}
console.log("Wiki · OK · "+signatures.length+" operazioni e "+tested+" firme con un esempio accettato da editor, Worker e Foundry.");
