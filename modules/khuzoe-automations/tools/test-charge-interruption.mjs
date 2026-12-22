// Test harness owns only in-memory actors, documents, Hooks and activity stub.
import assert from "node:assert/strict";

import {actor,wrappers,Item} from "./native-flow-harness.mjs";
import {listen,combat} from "../scripts/runtime/combat-provider.mjs";
import {registerExtensions,dispatchFinished,extensionApi,eligible} from "../scripts/engine/extension.mjs";
import {useRuntime} from "../scripts/runtime/provider.mjs";

game.settings.get=(_module,k)=>k==="extendActivities";
useRuntime(globalThis.cat);
registerExtensions(()=>true);
let current,prior;
listen("midi-qol.RollComplete",w=>{if(prior)prior();});
listen("midi-qol.RollComplete",w=>dispatchFinished(current=w));
const wrapper=wrappers.get("CONFIG.DND5E.activityTypes.utility.documentClass.prototype.use");
const rows=[];
for(const test of ["control","beforePayment","duringUpdate","afterFinish","empty"]){
 const owner=actor("caster-"+test),recipient=actor("recipient-"+test), events=[];
 const source="subclass.31",card={id:"card-"+test,uuid:"ChatMessage.card-"+test};
 game.messages.set(card.id,card);
 const item=new Item({_id:"zealous",name:"Zealous Presence",type:"feat",flags:{"khuzoe-automations":{subOrigin:31}},system:{identifier:"zealous-presence",source:{rules:"2014"},type:{value:"class"},uses:{spent:+(test==="empty"),max:1},activities:{use:{type:"utility",name:"Zealous Presence",effects:[],consumption:{targets:[]}}}}},{parent:owner});
 owner.items.set(item.id,item);owner.system.details={level:14};
 const activity=item.system.activities.get("use"),before=item.system.uses.spent;
 const rule=eligible(item,activity);assert.equal(rule?.sub?.n,31);
 const usage={midiOptions:{targetsToUse:new Set([recipient.token])}};
 const remove=()=>{events.push("deleteChatMessage");game.messages.delete(card.id);Hooks.callAll("deleteChatMessage",card);};
 item.update=async patch=>{
   events.push({patch,phase:current.phase});
   if(test==="duringUpdate"&&patch["system.uses.spent"]===1){remove();remove();}
   item.updateSource(patch);
   return item;
 };
 const first=combat().status();
 prior=test==="beforePayment"?remove:null;
 const res=await wrapper.call(activity,async()=>({message:card}),usage);
 const w=res?.khuzoeFlow;
 if(test==="afterFinish")remove();
 const result=await extensionApi.settled(w);
 const last=combat().status();
 const delta=Object.fromEntries(["started","completed","aborted","errors"].map(k=>[k,last[k]-first[k]]));
 const row={source,test,events,delta,before,after:item.system.uses.spent,effects:recipient.effects.size,aborted:w.aborted,done:w.done,phase:w.phase,errors:w.errors,committed:result?.count??0,problem:extensionApi.problem(w)??null};
 assert.equal(row.problem,null);
 assert.deepEqual(row.errors,[]);
 rows.push(row);
}

const [control,before,during,after,empty]=rows;
assert.equal(control.after,1);assert.equal(control.effects,1);assert.equal(control.committed,1);
assert.equal(before.after,0);assert.equal(before.effects,0);assert.equal(before.aborted,true);
assert.equal(after.after,1);assert.equal(after.effects,1);assert.equal(after.aborted,false);

assert.equal(empty.after,1);assert.equal(empty.effects,1);
assert.deepEqual(during.events.filter(e=>e.patch).map(e=>e.patch["system.uses.spent"]),[1,0]);
assert.equal(during.after,0);assert.equal(during.committed,0);assert.equal(during.effects,0);
for(const row of [before,during]){
 assert.equal(row.done,true);assert.equal(row.phase,"aborted");
 assert.deepEqual(row.delta,{started:1,completed:0,aborted:1,errors:0});
}
console.log("Zealous Presence · interruzione, rimborso singolo e conteggio terminale OK");
