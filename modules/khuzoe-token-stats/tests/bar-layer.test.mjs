import test from "node:test";
import assert from "node:assert/strict";
import {BarLayer,barHidden} from "../scripts/bar-layer.mjs";

function environment(t) {
  const scene={}, stage={}, window=new EventTarget(), doc=new EventTarget();
  doc.defaultView=window;
  doc.createElement=()=>({setAttribute(){},append(){},remove(){}});
  let resize, disconnected=false, reads=0;
  Object.assign(globalThis,{
    document:doc, game:{user:{isGM:true}}, canvas:{scene},
    ResizeObserver:class {
      constructor(fn){resize=fn}
      observe(target){assert.equal(target,view)}
      disconnect(){disconnected=true}
    },
    PIXI:{Texture:{EMPTY:{orig:{width:1,height:1}}},Sprite:class {
      constructor(texture){this.texture=texture}
      destroy(){this.destroyed=true}
    }}
  });
  const rect={left:5,top:15,width:1000,height:800,right:1005,bottom:815};
  const view={ownerDocument:doc,after(){},getBoundingClientRect(){reads++;return rect}};
  const renderer={lastObjectRendered:stage,renderTexture:{current:null},renderingToScreen:true,
    screen:{width:1000,height:800},on(){},off(){}};
  const token={visible:true,renderable:true,document:{parent:scene},addChild(){}};
  t.after(()=>{
    for (const key of ["document","game","canvas","ResizeObserver","PIXI"]) delete globalThis[key];
  });
  return {app:{view,renderer,stage},token,rect,window,doc,resize:()=>resize(),reads:()=>reads,disconnected:()=>disconnected};
}

function setup(t) {
  const {app,token,rect,window,doc,resize,reads,disconnected}=environment(t);
  const layer=new BarLayer(app);
  const surface={width:200,height:30,style:{},remove(){}};
  const anchor=layer.attach(token,surface);
  anchor.worldAlpha=1;
  anchor.worldTransform={a:100,b:0,c:0,d:15,tx:32,ty:140};
  t.after(()=>{
    layer.destroy();
    assert.ok(disconnected());
    assert.ok(anchor.destroyed);
  });
  function render() {
    layer.before();
    anchor._render();
    layer.present();
    return surface.style.transform;
  }
  return {layer,anchor,render,surface,screen:app.renderer.screen,rect,window,doc,resize,reads};
}

test("clipping and fog hide the overlay and its readout without toggling [hidden]",t=>{
  const {render,surface,layer,anchor}=setup(t);
  const {token}=layer.entries.get(anchor);
  assert.ok(barHidden(surface));
  assert.equal(surface.style.display,"none");
  render();
  assert.equal(barHidden(surface),false);
  anchor.worldTransform.tx=-101;
  render();
  assert.ok(barHidden(surface));
  anchor.worldTransform.tx=999;
  render();
  assert.equal(barHidden(surface),false);
  token.visible=false;
  render();
  assert.ok(barHidden(surface));
  token.visible=true;
  game.user.isGM=false;
  token.document.hidden=true;
  render();
  assert.ok(barHidden(surface));
  token.document.hidden=false;
  render();
  assert.equal(barHidden(surface),false);
  layer.before();
  layer.present();
  assert.ok(barHidden(surface));
  assert.ok(!Object.hasOwn(surface,"hidden"));
});

test("panning updates the transform without a layout read per frame",t=>{
  const {render,anchor,rect,window,doc,resize,screen,reads}=setup(t);
  for (let i=0;i<60;i++) {
    anchor.worldTransform.tx=32+i;
    assert.equal(render(),"matrix(0.5,0,0,0.5,"+(37+i)+",155)");
  }
  assert.equal(reads(),1);
  rect.top=18;
  resize();
  assert.equal(render(),"matrix(0.5,0,0,0.5,96,158)");
  assert.equal(reads(),2);
  screen.width=500;
  assert.equal(render(),"matrix(1,0,0,0.5,187,158)");
  assert.equal(reads(),3);
  window.dispatchEvent(new Event("resize"));
  render();
  doc.dispatchEvent(new Event("fullscreenchange"));
  render();
  render();
  assert.equal(reads(),5);
});

test("resizing a bitmap after rendering keeps its screen bounds until the next frame",t=>{
  const {render,anchor,surface,layer,reads}=setup(t);
  assert.equal(render(),"matrix(0.5,0,0,0.5,37,155)");
  surface.width=400;
  surface.height=15;
  layer.syncBitmap(anchor);
  assert.equal(surface.style.transform,"matrix(0.25,0,0,1,37,155)");
  assert.equal(render(),"matrix(0.25,0,0,1,37,155)");
  assert.equal(reads(),1);
});

function effectSprites(token,count) {
  class Graphics {
    children=[]; y=0; draws=0;
    clear(){this.draws++;return this}
    beginFill(){return this}
    lineStyle(){return this}
    drawRoundedRect(){return this}
    endFill(){}
    addChild(child){this.children.push(child);return child}
    once(){}
  }
  PIXI.Graphics=Graphics;
  const bg=new Graphics(),effects=token.effects={bg,children:[bg]};
  function add() {
    const icon=new PIXI.Sprite();
    Object.assign(icon,{visible:true,renderable:true,parent:effects,anchor:{x:0,y:0},
      position:{set(x,y){icon.x=x;icon.y=y}}});
    effects.children.push(icon);
    return icon;
  }
  const icons=Array.from({length:count},add);
  const overlay=effects.overlay=add();
  overlay.y=50;
  return {bg,icons,overlay,add};
}

test("the bar and icons follow fast zoom immediately and stay put when the bitmap catches up",{timeout:2000},async t=>{
  globalThis.foundry={applications:{api:{ApplicationV2:class {}}}};
  t.after(()=>{delete globalThis.foundry});
  const {clearBars,positionEffectIcons,refreshBar,scheduleZoom}=await import("../scripts/bars.mjs");
  const {app,token,doc,window}=environment(t);
  app.stage.scale={x:.5};
  Object.assign(canvas,{app,stage:app.stage,ready:true,dimensions:{size:100,uiScale:1}});
  let paints=0, anchor, nextFrame;
  const ctx={setTransform(){paints++},clearRect(){},save(){},restore(){},beginPath(){},
    roundRect(){},fill(){},clip(){},fillRect(){}};
  const makeElement=doc.createElement;
  doc.createElement=tag=>tag==="canvas" ? {style:{},getContext:()=>ctx,remove(){}} : makeElement(tag);
  Object.assign(token,{w:100,h:100,addChild(s){anchor=s},mesh:{texture:{valid:true}},
    actor:{system:{attributes:{hp:{value:5,max:10}}}}});
  PIXI.Sprite.prototype.position={set(x,y){anchor.x=x;anchor.y=y}};
  const {icons,bg,overlay,add}=effectSprites(token,13);
  token.renderFlags={set(){}};
  Object.assign(globalThis,{window,requestAnimationFrame:fn=>{nextFrame(fn);return 1},cancelAnimationFrame(){}});
  try {
    const first=new Promise(resolve=>{nextFrame=resolve});
    refreshBar(token);
    (await first)();
    assert.equal(paints,1);
    assert.equal(bg.y,anchor.y);
    const gap=()=>anchor.y-icons[0].y-icons[0].height;
    const initial=gap();
    assert.ok(initial>0);
    const final=new Promise(resolve=>{nextFrame=resolve});
    app.stage.scale.x=1.6;
    scheduleZoom();
    assert.equal(bg.y,anchor.y);
    assert.ok(Math.abs(gap()-initial)<1e-6);
    const reaction=add();
    reaction.khuzoeReaction=true;
    positionEffectIcons(token);
    const corner=[reaction.x,reaction.y],plate=bg.children[0];
    const layout=()=>icons.flatMap(s=>[s.x,s.width,Math.round((s.y-anchor.y)*1e6)]);
    const aligned=layout();
    for(const scale of [.4,2,.25,.35,1,.15]) {
      app.stage.scale.x=scale;
      scheduleZoom();
      assert.equal(anchor.y+anchor.height,token.h);
      assert.equal(plate.y,anchor.y);
      assert.equal(bg.y,0);
      assert.deepEqual([reaction.x,reaction.y],corner);
      assert.equal(overlay.y,50);
      assert.deepEqual(layout(),aligned);
    }
    assert.equal(paints,1);
    const height=anchor.height;
    assert.ok(Math.abs(height*.15-2.1)<1e-6);
    const before=icons.map(icon=>icon.y);
    (await final)();
    assert.equal(paints,2);
    assert.equal(anchor.height,height);
    assert.equal(anchor.y+height,token.h);
    assert.deepEqual(icons.map(icon=>icon.y),before);
    assert.equal(bg.draws,2);
    assert.equal(plate.draws,0);
    positionEffectIcons(token);
    assert.equal(bg.children.length,1);
    assert.deepEqual(layout(),aligned);
    for(const icon of icons) icon.visible=false;
    positionEffectIcons(token);
    app.stage.scale.x=1;
    scheduleZoom();
    assert.deepEqual([reaction.x,reaction.y],corner);
    assert.equal(plate.y,0);
  } finally {
    clearBars();
    for(const key of ["window","requestAnimationFrame","cancelAnimationFrame"]) delete globalThis[key];
  }
});
