import test from "node:test";
import assert from "node:assert/strict";
globalThis.foundry={applications:{api:{ApplicationV2:class{}}}};
const {healthStage,estimateFor,useKhuzoeEstimates,refreshEstimate,clearEstimates,
  zoomEstimates,estimateBottom,estimateClearance}=await import("../scripts/health-estimate.mjs");
const {mapVitals}=await import("../scripts/party.mjs");
const {cachePartyMembers}=await import("../scripts/stats.mjs");

function setup() {
  const scene={};
  globalThis.canvas={scene,tokens:{},interface:{healthEstimate:{renderable:true}}};
  globalThis.CONFIG={specialStatusEffects:{DEFEATED:"dead"}};
  globalThis.game={user:{isGM:false},modules:new Map([["healthEstimate",{active:true}]])};
  cachePartyMembers([]);
  return {visible:true,renderable:true,hover:false,mesh:{texture:{valid:true}},
    actor:{type:"npc",uuid:"Actor.1",system:{attributes:{hp:{max:90,effectiveMax:100,value:42,temp:90}}},
      statuses:new Set(),testUserPermission:()=>true},
    document:{parent:scene,uuid:"Scene.1.Token.1",actorLink:true,actorId:"1",texture:{src:"token.webp"}}};
}
test("seven discrete states, negative or temporary HP never promote a defeated token",()=>{
  assert.deepEqual([0,1,25,26,50,51,75,76,99,100,115].map(current=>healthStage({current,max:100,temp:50})),
    ["Down","Critical","Critical","Severe","Severe","Wounded","Wounded","Light","Light","Healthy","Healthy"]);
  assert.equal(healthStage({current:25,max:40},true),"Dead");
  assert.equal(healthStage({current:0,max:0}),null);
  assert.equal(healthStage(null),null);
});
test("GM always keeps live HP and players only get exact HP for roster members",()=>{
  const t=setup();
  assert.equal(mapVitals(t),null);
  assert.equal(estimateFor(t,"always"),"Severe");
  game.user.isGM=true;
  assert.equal(estimateFor(t,"always"),null);
  assert.equal(mapVitals(t).current,42);
  game.user.isGM=false;
  cachePartyMembers(["Actor.1"]);
  assert.equal(mapVitals(t).current,42);
  t.document.actorLink=false;
  assert.equal(mapVitals(t),null);
  cachePartyMembers([t.document.uuid]);
  assert.equal(mapVitals(t).current,42);
});
test("stealth, walls, secret disposition, detection filters, loot and GM opt-outs hide estimates",()=>{
  for(const change of [
    t=>t.visible=false,t=>t.isVisible=false,t=>t.isFilteredOut=true,t=>t.detectionFilter={},
    t=>t.document.hidden=true,t=>t.document.isSecret=true,t=>t.isPreview=true,t=>t.destroyed=true,
    t=>t.document.flags={"khuzoe-merchant":{groundLoot:true}},
    t=>t.document.flags={"khuzoe-merchant":{container:true}},
    t=>t.document.flags={healthEstimate:{hideHealthEstimate:true}},
    t=>t.actor.flags={healthEstimate:{hideHealthEstimate:true}},t=>t.actor.type="group",
    t=>t.actor.system.attributes.hp=null
  ]){
    const t=setup();change(t);
    assert.equal(estimateFor(t,"always"),null);
  }
});
test("hover option, defeated state, zero HP and legacy 2D layer coexistence",()=>{
  const t=setup();
  assert.equal(estimateFor(t,"off"),null);
  assert.equal(estimateFor(t,"hover"),null);
  t.hover=true;
  assert.equal(estimateFor(t,"hover"),"Severe");
  t.actor.system.attributes.hp.value=0;
  assert.equal(estimateFor(t,"always"),"Down");
  t.combatant={defeated:true};
  assert.equal(estimateFor(t,"always"),"Dead");
  useKhuzoeEstimates();
  assert.equal(canvas.interface.healthEstimate.renderable,false);
  game.modules.clear();
  canvas.interface={};
  useKhuzoeEstimates();
  assert.equal(estimateFor(t,"always"),"Dead");
});
test("zoom reuses the label and aligns icons immediately, skipping empty tokens",()=>{
  const t=setup(), positions=[];
  const align=(token,bottom)=>{assert.equal(token,t);positions.push(bottom)};
  let paints=0;
  game.settings={get:()=>"always"};game.i18n={localize:k=>k};
  canvas.stage={scale:{x:1}};
  const ctx={measureText:()=>({width:160}),createLinearGradient:()=>({addColorStop(){}}),
    beginPath(){},roundRect(){},fill(){},stroke(){},fillText(){paints++}};
  globalThis.document={createElement:()=>({getContext:()=>ctx})};
  globalThis.PIXI={Texture:{from:()=>({destroy(){}})},Sprite:class {
    anchor={set(){}};position={set(){}};scale={set:n=>{this.height=64*n}};destroy(){}
  }};
  Object.assign(t,{w:100,h:100,addChild(){},effects:{children:[{}]}});
  try {
    refreshEstimate(t);
    assert.equal(estimateBottom(t),83);
    zoomEstimates(2,align);
    assert.equal(estimateBottom(t),91.5);
    assert.equal(estimateClearance(t),20);
    assert.deepEqual(positions,[]);
    t.effects.children.push({});
    zoomEstimates(.5,align);
    assert.equal(estimateBottom(t),80);
    zoomEstimates(2,align);
    assert.deepEqual(positions,[80,91.5]);
    assert.equal(paints,1);
  } finally {clearEstimates()}
  assert.equal(estimateBottom(t),100);
  assert.equal(estimateClearance(t),0);
});
