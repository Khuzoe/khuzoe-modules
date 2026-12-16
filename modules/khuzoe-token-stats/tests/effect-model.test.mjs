import test from "node:test";
import assert from "node:assert/strict";
import {effectRows, effectTarget, effectTimer, effectPermissions} from "../scripts/effect-model.mjs";

globalThis.CONST={ACTIVE_EFFECT_SHOW_ICON:{ALWAYS:2,CONDITIONAL:1}};
globalThis.CONFIG={specialStatusEffects:{CONCENTRATING:"concentrating"}};
globalThis.game={user:{isGM:false}};
const actor={uuid:"Actor.1",testUserPermission:()=>true,canUserModify:()=>true};
const make=(id,props={})=>({id,name:id,active:true,showIcon:1,statuses:new Set(),...props});

test("selection takes precedence over a player's character, without falling back on ambiguous or hidden tokens",()=>{
  const scene={}, selected={...actor};
  const token={visible:true,renderable:true,document:{parent:scene},actor:selected};
  globalThis.canvas={ready:true,scene,tokens:{controlled:[]}};
  game.user.character=actor;
  assert.equal(effectTarget().actor,actor);
  canvas.tokens.controlled=[token];
  assert.equal(effectTarget().actor,selected);
  canvas.tokens.controlled=[token,token];
  assert.equal(effectTarget(),null);
  canvas.tokens.controlled=[token];
  token.document.hidden=true;
  assert.equal(effectTarget(),null);
  token.document.hidden=false;
  selected.testUserPermission=()=>false;
  assert.equal(effectTarget(),null);
  canvas.tokens.controlled=[];
  game.user.isGM=true;
  assert.equal(effectTarget(),null);
  game.user.isGM=false;
});

test("show timed effects and conditions first, filter hidden data, keep transferred items distinct",()=>{
  const fromItem={documentName:"Item",id:"a"};
  const effects=[
    make("inactive",{disabled:true,active:false}),make("spell",{isTemporary:true}),
    make("status",{statuses:new Set(["poisoned"])}),make("passive"),make("passive",{parent:fromItem}),
    make("unidentified",{parent:{...fromItem,system:{identified:false}}}),make("concealed",{isConcealed:true}),
    make("expired",{duration:{expired:true}}),make("suppressed",{isSuppressed:true}),
    make("rider",{dependentOrigin:{active:false}}),make("always",{showIcon:2})
  ];
  const doc={...actor,allApplicableEffects:()=>effects.values()};
  const {main,extra}=effectRows(doc,new Map());
  assert.deepEqual(main.map(e=>e.key),["a-spell","a-status","a-always"]);
  assert.deepEqual(extra.map(e=>e.key),["a-passive","i-a-passive","a-inactive"]);
  const prefs=new Map([[main[0].preference,false],[extra[1].preference,true],[extra[2].preference,true]]);
  assert.deepEqual(effectRows(doc,prefs).main.map(e=>e.key),["a-status","i-a-passive","a-always"]);
  assert.deepEqual(effectRows({...doc,uuid:"Actor.2"},prefs).main.map(e=>e.key),["a-spell","a-status","a-always"]);
});

test("time badges use prepared time, rounds and turns, with no fabricated countdown",()=>{
  const timer=duration=>effectTimer(make("fx",{isTemporary:true,duration}));
  assert.deepEqual(timer({units:"rounds",value:4,remaining:1,secondsRemaining:6}),{text:"1R",urgent:true,fraction:.25});
  assert.equal(timer({units:"turns",value:4,remaining:2}).text,"2T");
  assert.deepEqual(timer({units:"minutes",seconds:180,secondsRemaining:90}),{text:"1:30",urgent:false,fraction:.5});
  assert.equal(timer({secondsRemaining:6}).urgent,true);
  assert.equal(timer({secondsRemaining:1200}).text,"20m");
  assert.equal(timer({secondsRemaining:3600}).text,"1h");
  assert.equal(timer({value:Infinity,secondsRemaining:Infinity}),null);
  assert.equal(effectTimer(make("inactive",{disabled:true,isTemporary:true,duration:{secondsRemaining:10}})),null);
});

test("map controls require a token, edits require permission, concentration must end through the system",()=>{
  const effect=make("fx",{canUserModify:()=>true});
  assert.deepEqual(effectPermissions({actor},effect),{map:false,update:true,remove:true,concentration:false});
  assert.equal(effectPermissions({actor:{...actor,canUserModify:()=>false}},effect).remove,false);
  effect.statuses.add("concentrating");
  const caster={...actor,concentration:{effects:new Set([effect])}};
  assert.deepEqual(effectPermissions({actor:caster},effect),{map:false,update:false,remove:true,concentration:true});
});
