import test from "node:test";
import assert from "node:assert/strict";
import {MonsterHudController} from "../scripts/hud.js";
import {actionList,filteredActions} from "../scripts/bar-model.js";
import {ShortcutPicker} from "../scripts/shortcut-picker.js";

const cfg={autoQuick:true,quick:[],groups:[]};
function fixture(){
  const items=[];
  items.get=k=>items.find(i=>i.id===k);
  const actor={id:"hero",items,isOwner:true,type:"character",system:{}};
  const add=(id,type,activation)=>{
    const acts=activation.map(key=>[key,{id:key,activation:{type:key},canUse:true}]);
    items.push({actor,type,name:id,id,system:{activities:new Map(acts)}});
  };
  return {actor,add};
}

test("A player keeps their character without a selection and explicit tokens still win",t=>{
  const before={canvas:globalThis.canvas,user:game.user,settings:game.settings};
  t.after(()=>{globalThis.canvas=before.canvas;game.user=before.user;game.settings=before.settings;});
  const hud=new MonsterHudController(),{actor}=fixture();
  game.user={isGM:false,character:actor};game.settings={get:(_,key)=>key==="docked"};
  globalThis.canvas={ready:true,tokens:{controlled:[],placeables:[]}};
  const fallback=hud.currentTokenDocument();
  assert.equal(fallback.actor,actor);
  assert.equal(fallback,hud.currentTokenDocument());
  const linked={actor,id:"linked"};
  canvas.tokens.placeables=[{actor,document:linked}];
  assert.equal(hud.currentTokenDocument(),linked);
  const npc={actor:{isOwner:true,type:"npc"}};
  canvas.tokens.controlled=[{document:npc}];
  assert.equal(hud.currentTokenDocument(),npc);
  canvas.tokens.controlled=[];
  actor.isOwner=false;
  assert.equal(hud.currentTokenDocument(),null);
  actor.isOwner=true;
  game.user.isGM=true;
  assert.equal(hud.currentTokenDocument(),null);
});

test("Filtering includes alternate activations, overflow and only matching spells",async()=>{
  const {actor,add}=fixture();
  for(let i=0;i<11;i++)add("a"+i,"feat",["action"]);
  add("quick","feat",["action","bonus"]);
  add("counter","spell",["reaction"]);
  const data=await actionList(actor,cfg);
  assert.equal(filteredActions(data,""),data);
  assert.deepEqual(filteredActions(data,"bonus").quick.map(o=>o.label),["quick"]);
  assert.equal(filteredActions(data,"reaction").quick.length,0);
  assert.equal(filteredActions(data,"reaction").spells[0].spells[0].label,"counter");
  assert.equal(filteredActions(data,"action").spells.length,0);
  assert.equal(data.quick.length,9);
});

test("Picker previews suggestions, searches, reorders, clears and restores automatic mode",async()=>{
  const {actor,add}=fixture();
  add("Scatto","feat",["bonus"]);add("Spada","weapon",["action"]);add("Lùce","spell",["action"]);
  const picker=await ShortcutPicker.create(actor,cfg);
  assert.equal(picker.limit,9);
  assert.equal(picker.selected.includes("Lùce"),false);
  picker.query="luce";
  assert.deepEqual(picker.results().map(o=>o.label),["Lùce"]);
  picker.kind="feat";assert.equal(picker.results().length,0);
  picker.toggle("Lùce");picker.move("Lùce",0);
  assert.equal(picker.selection().quick[0].itemId,"Lùce");
  picker.reset(false);
  assert.deepEqual(picker.selection(),{quick:[],autoQuick:false});
  picker.reset(true);
  assert.deepEqual(picker.selection(),{quick:[],autoQuick:true});
});

test("Inventory pins stay separate until the user removes them",async t=>{
  const {actor,add}=fixture();
  const previous=game.khuzoeInventory;
  t.after(()=>{game.khuzoeInventory=previous;});
  game.khuzoeInventory={getPins:()=>["item"]};
  add("item","tool",["action"]);add("spell","spell",["action"]);
  const picker=await ShortcutPicker.create(actor,{...cfg,autoQuick:false,quick:[{itemId:"spell"}]});
  assert.deepEqual(picker.selected,["item","spell"]);
  picker.toggle("item");
  assert.deepEqual(picker.removedPins,["item"]);
  assert.deepEqual(picker.selection().quick.map(ref=>ref.itemId),["spell"]);
  picker.reset(true);assert.deepEqual(picker.removedPins,[]);
});
