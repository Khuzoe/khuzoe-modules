import test from "node:test";
import assert from "node:assert/strict";
import {setImmediate as afterKey} from "node:timers/promises";

let init, binding, visible;
const warnings=[];
const assigned={type:"character",isOwner:true};
const other={type:"npc",isOwner:true};

globalThis.Hooks={once:(name,fn)=>{if(name==="init")init=fn;},on(){}};
globalThis.foundry={applications:{api:{ApplicationV2:class {
  async render(){this.rendered=true;visible=this.actor;}
  async close(){this.rendered=false;visible=null;}
}}}};
globalThis.game={
  system:{id:"dnd5e"},modules:new Map([["khuzoe-inventory",{}]]),
  settings:{register(){}},i18n:{localize:k=>k},
  keybindings:{register:(module,action,options)=>{if(action==="toggle")binding=options;}}
};
globalThis.ui={notifications:{warn:k=>warnings.push(k),error:k=>assert.fail(k)}};
await import("../scripts/main.js");
init();

async function pressI(){
  assert.equal(binding.editable[0].key,"KeyI");
  assert.equal(binding.onDown({event:{code:"KeyI"}}),true);
  await afterKey();
  return visible;
}

test.beforeEach(()=>{
  game.user={isGM:false,character:assigned};
  game.khuzoeMonsterHud={getToken:()=>({actor:other})};
  globalThis.canvas={tokens:{controlled:[]}};
  warnings.length=0;
});
test.afterEach(async()=>{
  if(visible)await game.khuzoeInventory.toggle(visible);
});

test("I opens the assigned character without a selection, even with a pinned or combat token",async()=>{
  assert.equal(await pressI(),assigned);
  assert.equal(await pressI(),null);
  assert.deepEqual(warnings,[]);
});

test("I follows the last controlled token, then switches to the assigned character on deselection",async()=>{
  const selected={type:"npc",isOwner:true};
  canvas.tokens.controlled=[{actor:assigned},{document:{actor:selected}}];
  assert.equal(await pressI(),selected);
  canvas.tokens.controlled=[];
  assert.equal(await pressI(),assigned);
});

test("I reads the current assignment on every press without requiring a scene or the HUD",async()=>{
  delete globalThis.canvas;
  delete game.khuzoeMonsterHud;
  assert.equal(await pressI(),assigned);
  const next=game.user.character={type:"character",isOwner:true};
  assert.equal(await pressI(),next);
});

test("the bag and explicit actor calls still open the requested inventory",async()=>{
  canvas.tokens.controlled=[{actor:assigned}];
  await game.khuzoeInventory.open({actor:other});
  assert.equal(visible,other);
  await game.khuzoeInventory.open(assigned);
  assert.equal(visible,assigned);
});

test("an unassigned GM retains the HUD fallback",async()=>{
  game.user={isGM:true,character:null};
  assert.equal(await pressI(),other);
});

test("I respects ownership and never silently substitutes a different inventory on denial",async()=>{
  game.user.character={type:"character",isOwner:false};
  await pressI();
  assert.ok(!visible);
  assert.deepEqual(warnings,["KHI.Denied"]);
});
