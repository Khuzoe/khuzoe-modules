import assert from "node:assert/strict";
import {finishExpandedSpell} from "../scripts/expanded-spells-2014.mjs";

const actor=(uuid)=>({uuid,items:[],effects:[],system:{skills:{ste:{value:0}},attributes:{spell:{dc:16}}}});
const caster=actor("Actor.caster"), target={uuid:"Token.other",actor:actor("Actor.patient")};
const state=e=>e.flags["khuzoe-automations"].expandedSpell;
const deleted=[],created=[],answers=[];
let failLink=false,failEffect=false;
globalThis.CONFIG={DND5E:{skills:{ste:{label:"Stealth"}},abilities:{str:{label:"Strength"}}}};
globalThis.game={user:{id:"gm",isGM:true}};
globalThis.cat={utils:{
 actorUtils:{typeOrRace:()=>"Undead",getFirstToken:()=>({actor:caster})},
 effectUtils:{
  createEffects:async (owner,docs)=>{
   if(failEffect)throw Error("effect write failed");
   const e={uuid:"effect"+created.length,...docs[0]};
   created.push(e);owner.effects.push(e);
   return [e];
  },
  getConcentrationEffect:()=>null
 },
 documentUtils:{
  createEmbeddedDocuments:async (owner,type,docs)=>[{...docs[0],uuid:"temporary"}],
  makeDependent:async ()=>{if(failLink)throw Error("link failed");},
  deleteDocument:async e=>{deleted.push(e.uuid);}
 },
 dialogUtils:{buttonDialog:async ()=>answers.shift()}
}};
const cast=(identifier,level=3)=>{
 const item={actor:caster,name:identifier,uuid:"item."+identifier,system:{identifier,level,activities:new Map()}};
 return finishExpandedSpell({workflow:{actor:caster,item,activity:{type:"utility"},targets:new Set([target]),hitTargets:new Set([target])}});
};
await cast("chill-touch");
assert.equal(state(created.at(-1)).undead,true);
assert.equal(created.at(-1).system.changes[0].value,"healing");
answers.push("ste");
await cast("borrowed-knowledge");
assert.equal(created.at(-1).system.changes[0].key,"system.skills.ste.value");
await cast("ray-of-enfeeblement");
assert.match(created.at(-1).system.changes[0].value,/saveDC=16/);
answers.push("str");
failLink=true;
await assert.rejects(cast("hex"),/link failed/);
assert.deepEqual(deleted.slice(-2),[created.at(-1).uuid,created.at(-2).uuid]);
failLink=false;
failEffect=true;
await assert.rejects(cast("shadow-blade"),/effect write failed/);
assert.equal(deleted.at(-1),"temporary");
failEffect=false;
await cast("warding-bond");
assert.equal(state(created.at(-1)).sourceEffectUuid,created.at(-2).uuid);
assert.deepEqual(created.at(-1).system.changes.map(c=>c.value),["ALL","1","1"]);
console.log("Ongoing host · conditions, skills, DC, rollback and paired effects OK");
