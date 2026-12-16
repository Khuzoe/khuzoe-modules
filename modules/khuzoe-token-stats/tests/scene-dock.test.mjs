import test from "node:test";
import assert from "node:assert/strict";
import {panelBounds} from "../scripts/scene-dock.mjs";
import {iconKey,iconVisible} from "../scripts/scene-icons.mjs";

const row={right:320,top:720,bottom:745,width:308};

test("a side panel stays above the bottom of its row",()=>{
  assert.deepEqual(panelBounds(row,1920),{above:false,width:260,height:733});
});

test("a side panel can shrink without leaving the viewport",()=>{
  assert.deepEqual(panelBounds(row,540),{above:false,width:210,height:733});
});

test("the scene list and the icon editor take extra space when available",()=>{
  assert.equal(panelBounds(row,1920,320).width,320);
  assert.equal(panelBounds(row,540,320).width,210);
});

test("scenes above users open down the map or below the row on a narrow screen",()=>{
  const scenes={...row,top:34,bottom:59};
  assert.deepEqual(panelBounds(scenes,1920,320,900),{below:false,width:320,height:854});
  assert.deepEqual(panelBounds(scenes,390,320,720),{below:true,width:308,height:649});
  assert.equal(panelBounds(scenes,390,320,60).height,0);
});

test("default icons include new tools and keep Art Browser hidden",()=>{
  const defaults=new Set();
  assert.equal(iconVisible(defaults,"tokens"),true);
  assert.equal(iconVisible(defaults,"tokens","select"),true);
  assert.equal(iconVisible(defaults,"ve-art__btn-scene"),false);
  assert.equal(iconVisible(defaults,"tiles","ve-art__btn-scene"),false);
});

test("visibility exceptions stay specific to each layer, tool and user",()=>{
  const prefs=new Set([iconKey("tokens","select"),iconKey("ve-art__btn-scene")]);
  assert.equal(iconVisible(prefs,"tokens","select"),false);
  assert.equal(iconVisible(prefs,"walls","select"),true);
  assert.equal(iconVisible(prefs,"tokens"),true);
  assert.equal(iconVisible(prefs,"ve-art__btn-scene"),true);
  assert.equal(iconVisible(new Set(),"tokens","select"),true);
  assert.notEqual(iconKey("a/b"),iconKey("a","b"));
});

test("narrow windows open the panel above its row",()=>{
  assert.deepEqual(panelBounds({...row,width:160},390),{above:true,width:160,height:708});
  assert.deepEqual(panelBounds({top:0,bottom:0,right:0,width:0},0),{above:true,width:0,height:0});
});
