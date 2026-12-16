import test from "node:test";
import assert from "node:assert/strict";
import {cachePartyMembers} from "../scripts/stats.mjs";
import {movementMode,partyToken,passiveScores,toggleFreeMovement} from "../scripts/party-tools.mjs";

globalThis.game={user:{id:"u1",isGM:false}};

test("passives are prepared 5e values, visible only with access to the sheet",()=>{
  const actor={system:{skills:{prc:{passive:18},inv:{passive:0}}},testUserPermission:()=>false};
  assert.deepEqual(passiveScores(actor),{perception:null,investigation:null});
  actor.testUserPermission=(_user,level)=>level==="OBSERVER";
  assert.deepEqual(passiveScores(actor),{perception:18,investigation:0});
  delete actor.system.skills.inv;
  assert.equal(passiveScores(actor).investigation,null);
  assert.equal(passiveScores(null).perception,null);
});

test("active scene and visibility gate the pan, matching linked actors and individual tokens",()=>{
  const scene={id:"current"};
  const token=(id,extra={})=>({visible:true,renderable:true,
    document:{uuid:"Scene.current.Token."+id,actorLink:true,actorId:"pc",parent:scene,...extra}});
  const a=token("a"),b=token("b"),unlinked=token("u",{actorLink:false});
  b.controlled=true;
  const invisible=[token("x",{hidden:true}),token("y",{isSecret:true}),token("z",{parent:{}}),
    {...token("f"),visible:false},{...token("g"),detectionFilter:{}},{...token("h"),isPreview:true}];
  cachePartyMembers(["Actor.pc",unlinked.document.uuid]);
  globalThis.canvas={ready:true,scene,tokens:{placeables:[...invisible,unlinked,a,b]}};
  assert.equal(partyToken("Actor.pc"),b);
  assert.equal(partyToken("Actor.pc",b.document.uuid),a);
  assert.equal(partyToken(unlinked.document.uuid),unlinked);
  canvas.tokens.placeables=invisible;
  assert.equal(partyToken("Actor.pc"),null);
  canvas.ready=false;
  assert.equal(partyToken("Actor.pc"),null);
});

test("movement is GM-only and does not change a saved mode on startup",()=>{
  const calls=[];
  let mode;
  game.modules=new Map([["monks-tokenbar",{active:true}]]);
  game.MonksTokenBar={changeMovement:(...args)=>calls.push(args)};
  game.settings={get:(module,key)=>{
    assert.equal(module,"monks-tokenbar");assert.equal(key,"movement");return mode;
  }};
  assert.equal(movementMode(),null);
  toggleFreeMovement();
  game.user.isGM=true;
  try {
    assert.equal(movementMode(),"free");
    mode="combat";assert.equal(movementMode(),"combat");
    assert.deepEqual(calls,[]);
    toggleFreeMovement();
    mode="free";toggleFreeMovement();
    mode="none";toggleFreeMovement();
    game.modules.clear();assert.equal(movementMode(),null);toggleFreeMovement();
    assert.deepEqual(calls,[["free"],["none"],["free"]]);
  } finally { game.user.isGM=false; }
});
