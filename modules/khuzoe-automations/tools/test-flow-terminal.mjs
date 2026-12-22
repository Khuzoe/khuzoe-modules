import assert from "node:assert/strict";
import {caster,target,wrappers,Item} from "./native-flow-harness.mjs";
import {listen,combat} from "../scripts/runtime/combat-provider.mjs";

// Use the installed hooks and wrapper, including card deletion during each
// asynchronous step. Cancellation before the recipe commits must still work.
const item=new Item({_id:"flow",name:"Flow",type:"feat",flags:{},system:{
  identifier:"flow",activities:{use:{type:"utility",effects:[],consumption:{targets:[]}}}
}},{parent:caster});
const activity=item.system.activities.get("use");
const use=wrappers.get("CONFIG.DND5E.activityTypes.utility.documentClass.prototype.use");
let mode,card,events;
function remove(){
  game.messages.delete(card.id);
  Hooks.callAll("deleteChatMessage",card);
}
listen("midi-qol.premades.postSavesComplete",()=>{if(mode==="early")remove();});
listen("midi-qol.RollComplete",async w=>{
  events.push("roll");
  w.saves.add(target.token); // force a summary on an otherwise empty use
  await Promise.resolve();
  if(mode==="pending")remove();
  if(mode==="flag")w.aborted=true;
  if(mode==="committed"||mode==="explicit"){
    assert.equal(w.commitFeature(),true);
    await Promise.resolve();
    assert.equal(w.commitFeature(),true);
    remove();
    if(mode==="explicit")await combat().cancel(w);
  }
});
listen("midi-qol.preAbort",async w=>{
  events.push("abort");
  await combat().cancel(w);
});
listen("midi-qol.postCleanup",w=>{
  events.push("cleanup");
  remove();
});
ChatMessage.create=async()=>{
  events.push("summary");
  if(mode==="summary")remove();
  return {id:"summary"};
};

for(const [kind,expected] of [
  ["early",["abort","cleanup"]],
  ["pending",["roll","abort","cleanup"]],
  ["flag",["roll","abort","cleanup"]],
  ["committed",["roll","summary","cleanup"]],
  ["explicit",["roll","abort","cleanup"]],
  ["summary",["roll","summary","abort","cleanup"]],
  ["normal",["roll","summary","cleanup"]]
]){
  mode=kind;events=[];card={id:kind,uuid:"ChatMessage."+kind};
  game.messages.set(card.id,card);
  const before=combat().status();
  const result=await use.call(activity,async()=>({message:card}),{});
  const w=result.khuzoeFlow;
  remove();
  await combat().cancel(w);
  const after=combat().status(),aborted=expected.includes("abort");
  assert.deepEqual(w.errors,[],kind);
  assert.deepEqual(events,expected,kind);
  assert.equal(w.commitFeature(),false,kind);
  assert.equal(w.done,true,kind);
  assert.equal(w.aborted,aborted,kind);
  assert.equal(w.phase,aborted?"aborted":"finished",kind);
  assert.equal(after.started-before.started,1,kind);
  assert.equal(after.aborted-before.aborted,Number(aborted),kind);
  assert.equal(after.completed-before.completed,Number(!aborted),kind);
  assert.equal(after.errors-before.errors,0,kind);
  assert.equal(after.open,0,kind);
  assert.equal(after.preparing,0,kind);
}
console.log("Flussi di combattimento · 7 esiti univoci e una sola pulizia per flusso");
