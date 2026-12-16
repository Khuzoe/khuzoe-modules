import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {acceptsStatus,positionPalette} from "../scripts/condition-panel.mjs";
import {conditions,conditionIcon,displayedIcon,trackerIcon} from "../scripts/condition-icons.mjs";

test("the 40 standard choices and additional markers have complete local artwork",()=>{
  assert.equal(conditions.size,43);
  for (const id of conditions.keys()){
    const data=readFileSync(new URL("../assets/conditions/"+id+".webp",import.meta.url));
    assert.equal(data.toString("ascii",8,12),"WEBP");
  }
  assert.equal(conditionIcon("unknown"),null);
  assert.equal(conditionIcon("__proto__"),null);
  assert.equal(trackerIcon("systems/dnd5e/icons/svg/statuses/cover-three-quarters.svg"),conditionIcon("coverThreeQuarters"));
  assert.equal(trackerIcon("systems/dnd5e/icons/svg/statuses/exhaustion-2.svg"),conditionIcon("exhaustion"));
  assert.equal(trackerIcon("custom/dead.svg"),null);
});
test("use status artwork without overriding a spell granting that condition",()=>{
  globalThis.CONFIG={statusEffects:{blinded:{_id:"native",img:"native.svg",name:"Blinded",hud:{actorTypes:["npc"]}}}};
  const effect={statuses:new Set(["blinded"]),img:"illustrated-spell.webp",id:"spell",name:"Blinded"};
  assert.equal(displayedIcon(effect,"npc"),effect.img);
  assert.equal(displayedIcon({...effect,id:"native"},"npc"),conditionIcon("blinded"));
  assert.equal(displayedIcon({...effect,img:"native.svg"},"npc"),conditionIcon("blinded"));
  assert.equal(displayedIcon({...effect,id:"native"},"vehicle"),effect.img);
  CONFIG.DND5E={bloodied:{img:"systems/dnd5e/icons/svg/statuses/bloodied.svg"}};
  assert.equal(displayedIcon({statuses:new Set(["bloodied"]),img:CONFIG.DND5E.bloodied.img}),conditionIcon("bloodied"));
});
test("only matching rows appear under the category and text filters",()=>{
  const r={key:"avvelenato poisoned",active:true,group:"Harm"};
  assert.ok(acceptsStatus(r,"All","  Poison "));
  assert.ok(acceptsStatus(r,"Harm","AVVEL"));
  assert.ok(!acceptsStatus(r,"Tactics",""));
  assert.ok(acceptsStatus(r,"Active",""));
  assert.ok(!acceptsStatus({...r,active:false},"Active",""));
  assert.ok(!acceptsStatus(r,"Harm","prone"));
});
test("palette stays inside the viewport and flips at the right edge",()=>{
  const at=x=>positionPalette({left:x,right:x+30,top:10,height:34},462,635,1200,820);
  assert.equal(at(500).x,542);
  assert.equal(at(1000).x,526);
  assert.equal(at(1000).y,10);
  assert.deepEqual(positionPalette({left:140,right:180,top:380,height:30},300,380,320,400),{x:10,y:10});
});
