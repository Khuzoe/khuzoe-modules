import test from "node:test";
import assert from "node:assert/strict";
import {installTheme, leftColumn, motionOnly, panelBounds, placeWidget, setIfChanged, setAttributeIfChanged} from "../scripts/ui.mjs";

test("repeating text, flags and ARIA states does not rewrite a widget",()=>{
  let writes=0, aria, text="", hidden=false;
  const field={
    get textContent(){return text},set textContent(v){writes++;text=v},
    get hidden(){return hidden},set hidden(v){writes++;hidden=v},
    getAttribute:()=>aria,setAttribute:(_,v)=>{writes++;aria=v}
  };
  for(let i=0;i<30;i++){
    setIfChanged(field,"textContent","7:01");
    setIfChanged(field,"hidden",true);
    setAttributeIfChanged(field,"aria-expanded",false);
  }
  assert.equal(writes,3);
  assert.equal(aria,"false");
  setIfChanged(field,"textContent","7:02");
  setIfChanged(field,"hidden",false);
  setAttributeIfChanged(field,"aria-expanded",true);
  assert.equal(writes,6);
  assert.equal(aria,"true");
});

test("the theme installs once, with the route derived from the module URL",()=>{
  const sheets=[];
  const doc={
    head:{append:node=>sheets.push(node)},
    getElementById:id=>sheets.find(e=>e.id===id),
    createElement:()=>({})
  };
  installTheme(doc);
  installTheme(doc);
  assert.equal(sheets.length,1);
  assert.equal(sheets[0].rel,"stylesheet");
  assert.ok(sheets[0].href.endsWith("/khuzoe-ui/styles/theme.css"));
});

test("Foundry position updates include ID and optional combat movement history",()=>{
  assert.equal(motionOnly({_id:"one",x:0,y:49}),true);
  assert.equal(motionOnly({_id:"one",elevation:10,rotation:0,_movementHistory:[]}),true);
  for (const data of [null,undefined,{}, {_id:"one"}, {hidden:false}, {x:10,hidden:true},
    {rotation:4,actorLink:false}, {y:3,flags:{}}, {x:10,delta:{}}, {level:"floor2",elevation:2}]) {
    assert.equal(motionOnly(data),false);
  }
});

test("the left column respects minimized cameras and missing UI",()=>{
  const dock={},left={},fallback={};
  const doc={querySelector:()=>dock,getElementById:()=>left};
  assert.equal(leftColumn(doc).host,dock);
  doc.querySelector=()=>null;
  assert.equal(leftColumn(doc).host,left);
  doc.getElementById=()=>null;
  assert.equal(leftColumn(doc,fallback).host,fallback);
  assert.equal(panelBounds({top:200,bottom:220,right:310,width:306},350).above,true);
});

test("ordering is independent of module initialization and repeated mounts leave nodes in place",()=>{
  const slots=["scenes","users","combat","party","clock","settings"];
  for (const order of [slots,slots.toReversed(),["clock","settings","scenes","users","combat","party"]]) {
    const children=[];
    let moves=0;
    const host={
      get firstElementChild(){return children[0]},
      querySelector:s=>children.find(node=>s===":scope > "+node.selector) ?? null,
      insertBefore(node,anchor) {
        moves++;
        if (children.includes(node)) children.splice(children.indexOf(node),1);
        node.parentElement=host;
        children.splice(anchor ? children.indexOf(anchor) : children.length,0,node);
      }
    };
    const nodes={};
    for (const key of slots) nodes[key]={
      key,selector:key==="clock"?"#khuzoe-calendar-clock":"#khuzoe-token-stats-"+key,
      get nextElementSibling(){return children[children.indexOf(this)+1] ?? null;}
    };
    children.push({key:"controls",selector:".user-controls"});
    for (const key of order) placeWidget(host,key,nodes[key]);
    assert.deepEqual(children.map(n=>n.key),[...slots,"controls"]);
    for (const key of order) placeWidget(host,key,nodes[key]);
    assert.equal(moves,6);
    children.splice(children.indexOf(nodes.scenes),1);
    nodes.scenes.parentElement=null;
    assert.equal(children[0],nodes.users);
    const camera={selector:".scrollable",get nextElementSibling(){return children[1]}};
    children.unshift(camera);
    placeWidget(host,"users",nodes.users);
    placeWidget(host,"scenes",nodes.scenes);
    for (const key of order) placeWidget(host,key,nodes[key]);
    assert.deepEqual(children.slice(0,3),[camera,nodes.scenes,nodes.users]);
    assert.equal(moves,7);
  }
});
