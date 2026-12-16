import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter} from "node:events";
import {installMapPan} from "../scripts/map-pan.mjs";

function setup() {
  const stage=Object.assign(new EventEmitter(),{pivot:{x:0,y:0},scale:{x:1}});
  const win=new EventTarget(), frames=new Set(), calls=[];
  const ticker={started:true,addOnce(fn){frames.add(fn)},remove(fn){frames.delete(fn)}};
  let used=0,freed=0;
  const boundary={
    clonePointerEvent(e){used++;return {...e}},
    freeEvent(){freed++}
  };
  const callbacks={
    dragRightMove(e){calls.push(["move",e.interactionData.destination.x,this===stage]);},
    dragRightDrop(e){calls.push(["drop",e.button,this===stage]);return false}
  };
  const orig={...callbacks};
  const data={origin:{x:0,y:0},destination:{x:0,y:1,clone(){return {...this}}}};
  const manager={layer:stage,state:4,states:{DRAG:4},callbacks,interactionData:data,dragTime:50,_dragRight:true};
  const board={ready:true,stage,mouseInteractionManager:manager,currentMouseManager:manager,
    app:{view:{ownerDocument:{defaultView:win}},ticker}};
  const detach=installMapPan(board);
  function input(x,extra={}) {
    const event={manager:boundary,interactionData:data,pointerType:"mouse",buttons:2,nativeEvent:{isTrusted:true},...extra};
    stage.emit("pointermove",event);
    data.destination.x=x;
    callbacks.dragRightMove.call(stage,event);
  }
  function frame() {
    for(const fn of [...frames]){frames.delete(fn);fn()}
  }
  return {stage,manager,board,callbacks,orig,data,win,input,frame,calls,frames,detach,balanced:()=>used===freed};
}

test("batches the latest permitted move with no idle tick and no retained pooled pointer",()=>{
  const s=setup();
  assert.equal(s.frames.size,0);
  s.input(1);
  s.input(7);
  assert.equal(s.frames.size,1);
  assert.equal(s.manager.dragTime,0);
  s.input(99,{nativeEvent:{isTrusted:false},buttons:0});
  assert.deepEqual(s.calls,[]);
  s.frame();s.frame();
  assert.deepEqual(s.calls,[["move",7,true]]);
  assert.ok(s.balanced());
  s.input(15);s.frame();
  assert.deepEqual(s.calls.at(-1),["move",15,true]);
  s.detach();
});

test("right release flushes the last move before drop, then no delayed movement",()=>{
  const s=setup();
  s.input(23);
  s.manager.state=5;
  s.data.destination.x=28;
  assert.equal(s.callbacks.dragRightDrop.call(s.stage,{button:2,type:"pointerup"}),false);
  s.frame();
  assert.deepEqual(s.calls,[["move",23,true],["drop",2,true]]);
  assert.ok(s.balanced());
  s.detach();
});

test("does not bypass the drag threshold, another manager, left button, a pen, or touch",()=>{
  const s=setup();
  s.manager.state=3;
  s.input(1);
  assert.equal(s.manager.dragTime,50);
  s.manager.state=4;
  s.input(2);
  assert.equal(s.manager.dragTime,50);
  s.frame();
  const send=extra=>{
    s.stage.emit("pointermove",{pointerType:"mouse",buttons:2,...extra});
    assert.equal(s.manager.dragTime,50);
  };
  send({buttons:1});
  send({buttons:3});
  send({pointerType:"pen"});
  send({pointerType:"touch"});
  s.manager._dragRight=false;
  send();
  s.manager._dragRight=true;
  s.board.currentMouseManager={};
  send();
  s.input(3);
  assert.deepEqual(s.calls,[["move",1,true],["move",2,true],["move",3,true]]);
  assert.equal(s.frames.size,0);
  assert.ok(s.balanced());
  s.detach();
});

test("cancel, blur, a different interaction, zoom and external camera moves discard stale input",()=>{
  for (const change of [
    s=>s.win.dispatchEvent(new Event("blur")),
    s=>s.win.dispatchEvent(new Event("pointercancel")),
    s=>s.data.cancelled=true,
    s=>s.manager.interactionData={},
    s=>s.manager.state=1,
    s=>s.board.currentMouseManager={},
    s=>s.board.ready=false,
    s=>s.stage.scale.x=1.2,
    s=>s.stage.pivot.x=12,
    s=>s.stage.pivot.y=12
  ]) {
    const s=setup();
    s.input(22);
    change(s);
    s.frame();
    assert.deepEqual(s.calls,[]);
    assert.ok(s.balanced());
    s.detach();
  }
});

test("cancelled releases cannot flush a pending position",()=>{
  const s=setup();
  s.input(6);
  s.callbacks.dragRightDrop.call(s.stage,{button:2,type:"pointercancel"});
  s.frame();
  assert.deepEqual(s.calls,[["drop",2,true]]);
  assert.ok(s.balanced());
  s.detach();
});

test("falls back synchronously without a running ticker or a cloneable event",()=>{
  const s=setup();
  s.input(1);
  s.input(2,{manager:{}});
  s.board.app.ticker.started=false;
  s.input(3);
  s.frame();
  assert.deepEqual(s.calls,[["move",2,true],["move",3,true]]);
  assert.ok(s.balanced());
  s.detach();
  assert.equal(installMapPan(),undefined);
  assert.equal(installMapPan({...s.board,stage:new EventEmitter()}),undefined);
});

test("teardown cancels the queued move, restores listeners and allows reinstallation",()=>{
  const s=setup();
  s.input(2);
  s.detach();
  assert.equal(s.stage.listenerCount("pointermove"),0);
  assert.equal(s.frames.size,0);
  assert.deepEqual(s.callbacks,s.orig);
  assert.deepEqual(s.calls,[]);
  assert.ok(s.balanced());
  const detach=installMapPan(s.board);
  assert.equal(s.stage.listenerCount("pointermove"),1);
  s.input(3);
  s.frame();
  assert.deepEqual(s.calls,[["move",3,true]]);
  detach();
  assert.deepEqual(s.callbacks,s.orig);
});

test("does not undo a later module's wrapper",()=>{
  const s=setup();
  const prior=s.callbacks.dragRightMove;
  const wrapper=function(e){return prior.call(this,e)};
  s.callbacks.dragRightMove=wrapper;
  s.detach();
  assert.equal(s.callbacks.dragRightMove,wrapper);
  s.input(5);
  assert.deepEqual(s.calls,[["move",5,true]]);
  assert.equal(s.frames.size,0);
});
